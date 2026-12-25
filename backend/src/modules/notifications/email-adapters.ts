import * as crypto from 'node:crypto';
import { EmailProviderType } from '@prisma/client';

export type EmailDeliveryState =
  | 'PROVIDER_ACCEPTED'
  | 'SIMULATED_TEST'
  | 'FAILED';

export interface EmailSendRequest {
  fromName: string;
  fromEmail: string;
  replyToEmail?: string | null;
  toEmail: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
}

export interface EmailSendResult {
  accepted: boolean;
  deliveryState: EmailDeliveryState;
  providerMessageId?: string;
  httpStatus?: number;
  responseSummary?: Record<string, unknown>;
  errorMessage?: string;
}

export interface EmailProviderAdapter {
  readonly provider: EmailProviderType;
  send(request: EmailSendRequest): Promise<EmailSendResult>;
}

export interface FreeEmailProviderMetadata {
  provider: EmailProviderType;
  displayName: string;
  requiresApiKey: boolean;
  envVarName: string | null;
  freeTierSummary: string;
  dailyFreeLimit: number | null;
  monthlyFreeLimit: number | null;
  creditCardRequired: boolean;
  isExternal: boolean;
}

export const FREE_EMAIL_PROVIDER_METADATA: Record<
  EmailProviderType,
  FreeEmailProviderMetadata
> = {
  [EmailProviderType.DISABLED]: {
    provider: EmailProviderType.DISABLED,
    displayName: 'Disabled',
    requiresApiKey: false,
    envVarName: null,
    freeTierSummary: 'External email delivery is disabled.',
    dailyFreeLimit: 0,
    monthlyFreeLimit: 0,
    creditCardRequired: false,
    isExternal: false,
  },
  [EmailProviderType.SAFE_TEST]: {
    provider: EmailProviderType.SAFE_TEST,
    displayName: 'Safe Test Mode (Local)',
    requiresApiKey: false,
    envVarName: null,
    freeTierSummary:
      'Local safe development/test mode. Zero external network calls; marks emails as SIMULATED_TEST. Recipients matching *@fail.test simulate delivery failure.',
    dailyFreeLimit: null,
    monthlyFreeLimit: null,
    creditCardRequired: false,
    isExternal: false,
  },
  [EmailProviderType.BREVO_FREE]: {
    provider: EmailProviderType.BREVO_FREE,
    displayName: 'Brevo (Permanent Free Tier)',
    requiresApiKey: true,
    envVarName: 'BREVO_API_KEY',
    freeTierSummary:
      'Permanent free tier: up to 300 transactional emails/day, no credit card required.',
    dailyFreeLimit: 300,
    monthlyFreeLimit: null,
    creditCardRequired: false,
    isExternal: true,
  },
  [EmailProviderType.RESEND_FREE]: {
    provider: EmailProviderType.RESEND_FREE,
    displayName: 'Resend (Permanent Free Tier)',
    requiresApiKey: true,
    envVarName: 'RESEND_API_KEY',
    freeTierSummary:
      'Permanent free tier: up to 3,000 emails/month and 100 emails/day, no credit card required.',
    dailyFreeLimit: 100,
    monthlyFreeLimit: 3000,
    creditCardRequired: false,
    isExternal: true,
  },
};

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmailAddress(email: string): boolean {
  return SIMPLE_EMAIL_REGEX.test(email.trim());
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function defaultHtmlFromText(text: string): string {
  return `<div style="font-family: sans-serif; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(text)}</div>`;
}

export class DisabledEmailAdapter implements EmailProviderAdapter {
  readonly provider = EmailProviderType.DISABLED;

  async send(): Promise<EmailSendResult> {
    return {
      accepted: false,
      deliveryState: 'FAILED',
      errorMessage: 'External email delivery is disabled',
    };
  }
}

export class SafeTestEmailAdapter implements EmailProviderAdapter {
  readonly provider = EmailProviderType.SAFE_TEST;

  async send(request: EmailSendRequest): Promise<EmailSendResult> {
    const toEmail = request.toEmail.trim().toLowerCase();
    if (!isValidEmailAddress(toEmail)) {
      return {
        accepted: false,
        deliveryState: 'FAILED',
        httpStatus: 400,
        errorMessage: `Invalid recipient email address: "${request.toEmail}"`,
      };
    }

    if (toEmail.endsWith('@fail.test')) {
      return {
        accepted: false,
        deliveryState: 'FAILED',
        httpStatus: 503,
        responseSummary: {
          simulated: true,
          recipient: toEmail,
          reason: 'SIMULATED_TEST_FAILURE',
        },
        errorMessage: `Simulated SAFE_TEST delivery failure for ${toEmail}`,
      };
    }

    const messageId = `safe-test-${crypto.randomUUID()}`;
    return {
      accepted: true,
      deliveryState: 'SIMULATED_TEST',
      providerMessageId: messageId,
      httpStatus: 200,
      responseSummary: {
        simulated: true,
        recipient: toEmail,
        subject: request.subject,
        messageId,
      },
    };
  }
}

export class BrevoFreeEmailAdapter implements EmailProviderAdapter {
  readonly provider = EmailProviderType.BREVO_FREE;

  async send(request: EmailSendRequest): Promise<EmailSendResult> {
    const apiKey = process.env.BREVO_API_KEY?.trim();
    if (!apiKey) {
      return {
        accepted: false,
        deliveryState: 'FAILED',
        errorMessage:
          'BREVO_API_KEY environment variable is not configured on the server',
      };
    }

    if (!isValidEmailAddress(request.toEmail)) {
      return {
        accepted: false,
        deliveryState: 'FAILED',
        httpStatus: 400,
        errorMessage: `Invalid recipient email address: "${request.toEmail}"`,
      };
    }

    const payload: Record<string, unknown> = {
      sender: {
        name: request.fromName,
        email: request.fromEmail,
      },
      to: [{ email: request.toEmail.trim() }],
      subject: request.subject,
      textContent: request.textBody,
      htmlContent: request.htmlBody ?? defaultHtmlFromText(request.textBody),
    };

    if (request.replyToEmail?.trim()) {
      payload.replyTo = { email: request.replyToEmail.trim() };
    }

    try {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });

      const rawText = await response.text();
      let parsedBody: Record<string, unknown> = {};
      try {
        const parsed: unknown = rawText ? JSON.parse(rawText) : {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedBody = parsed as Record<string, unknown>;
        }
      } catch {
        parsedBody = { raw: rawText.slice(0, 500) };
      }

      const messageId =
        typeof parsedBody.messageId === 'string' &&
        parsedBody.messageId.trim().length > 0
          ? parsedBody.messageId.trim()
          : undefined;

      if (response.ok && messageId) {
        return {
          accepted: true,
          deliveryState: 'PROVIDER_ACCEPTED',
          providerMessageId: messageId,
          httpStatus: response.status,
          responseSummary: {
            provider: 'BREVO_FREE',
            messageId,
            status: response.status,
          },
        };
      }

      const providerError =
        typeof parsedBody.message === 'string'
          ? parsedBody.message
          : response.ok
            ? 'Brevo returned 2xx without a messageId'
            : `Brevo API returned HTTP ${response.status}`;

      return {
        accepted: false,
        deliveryState: 'FAILED',
        httpStatus: response.status,
        responseSummary: {
          provider: 'BREVO_FREE',
          status: response.status,
          code: parsedBody.code ?? null,
          message: providerError,
        },
        errorMessage: providerError,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unknown Brevo network/timeout error';
      return {
        accepted: false,
        deliveryState: 'FAILED',
        errorMessage: `Brevo request failed: ${message}`,
      };
    }
  }
}

export class ResendFreeEmailAdapter implements EmailProviderAdapter {
  readonly provider = EmailProviderType.RESEND_FREE;

  async send(request: EmailSendRequest): Promise<EmailSendResult> {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
      return {
        accepted: false,
        deliveryState: 'FAILED',
        errorMessage:
          'RESEND_API_KEY environment variable is not configured on the server',
      };
    }

    if (!isValidEmailAddress(request.toEmail)) {
      return {
        accepted: false,
        deliveryState: 'FAILED',
        httpStatus: 400,
        errorMessage: `Invalid recipient email address: "${request.toEmail}"`,
      };
    }

    const fromHeader = request.fromName.trim()
      ? `${request.fromName.trim()} <${request.fromEmail.trim()}>`
      : request.fromEmail.trim();

    const payload: Record<string, unknown> = {
      from: fromHeader,
      to: [request.toEmail.trim()],
      subject: request.subject,
      text: request.textBody,
      html: request.htmlBody ?? defaultHtmlFromText(request.textBody),
    };

    if (request.replyToEmail?.trim()) {
      payload.reply_to = request.replyToEmail.trim();
    }

    try {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });

      const rawText = await response.text();
      let parsedBody: Record<string, unknown> = {};
      try {
        const parsed: unknown = rawText ? JSON.parse(rawText) : {};
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          parsedBody = parsed as Record<string, unknown>;
        }
      } catch {
        parsedBody = { raw: rawText.slice(0, 500) };
      }

      const messageId =
        typeof parsedBody.id === 'string' && parsedBody.id.trim().length > 0
          ? parsedBody.id.trim()
          : undefined;

      if (response.ok && messageId) {
        return {
          accepted: true,
          deliveryState: 'PROVIDER_ACCEPTED',
          providerMessageId: messageId,
          httpStatus: response.status,
          responseSummary: {
            provider: 'RESEND_FREE',
            id: messageId,
            status: response.status,
          },
        };
      }

      const providerError =
        typeof parsedBody.message === 'string'
          ? parsedBody.message
          : response.ok
            ? 'Resend returned 2xx without an email id'
            : `Resend API returned HTTP ${response.status}`;

      return {
        accepted: false,
        deliveryState: 'FAILED',
        httpStatus: response.status,
        responseSummary: {
          provider: 'RESEND_FREE',
          status: response.status,
          name: parsedBody.name ?? null,
          message: providerError,
        },
        errorMessage: providerError,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Unknown Resend network/timeout error';
      return {
        accepted: false,
        deliveryState: 'FAILED',
        errorMessage: `Resend request failed: ${message}`,
      };
    }
  }
}

const ADAPTERS: Record<EmailProviderType, EmailProviderAdapter> = {
  [EmailProviderType.DISABLED]: new DisabledEmailAdapter(),
  [EmailProviderType.SAFE_TEST]: new SafeTestEmailAdapter(),
  [EmailProviderType.BREVO_FREE]: new BrevoFreeEmailAdapter(),
  [EmailProviderType.RESEND_FREE]: new ResendFreeEmailAdapter(),
};

export function resolveEmailAdapter(
  provider: EmailProviderType,
): EmailProviderAdapter {
  return ADAPTERS[provider] ?? ADAPTERS[EmailProviderType.DISABLED];
}

export function getProviderCredentialStatus(
  provider: EmailProviderType,
): boolean {
  switch (provider) {
    case EmailProviderType.BREVO_FREE:
      return Boolean(process.env.BREVO_API_KEY?.trim());
    case EmailProviderType.RESEND_FREE:
      return Boolean(process.env.RESEND_API_KEY?.trim());
    case EmailProviderType.SAFE_TEST:
      return true;
    case EmailProviderType.DISABLED:
    default:
      return false;
  }
}
