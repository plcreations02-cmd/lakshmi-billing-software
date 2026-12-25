import { EmailProviderType } from '@prisma/client';
import {
  DisabledEmailAdapter,
  FREE_EMAIL_PROVIDER_METADATA,
  getProviderCredentialStatus,
  resolveEmailAdapter,
  SafeTestEmailAdapter,
} from './email-adapters';
import {
  assertNoOtpContent,
  computeNextRetryAt,
  DEFAULT_NOTIFICATION_TEMPLATES,
  renderTemplate,
  validateTemplatePlaceholders,
} from './notifications.util';

describe('M23 Notifications Utility & Free Email Adapters', () => {
  describe('renderTemplate & variable validation', () => {
    it('interpolates allowed variables cleanly for plain text', () => {
      const rendered = renderTemplate(
        'Invoice {{invoiceNumber}} for {{customerName}} ({{totalAmount}})',
        {
          invoiceNumber: 'INV-001',
          customerName: 'Ramesh & Sons',
          totalAmount: '1250.00',
        },
        ['invoiceNumber', 'customerName', 'totalAmount'],
      );
      expect(rendered).toBe('Invoice INV-001 for Ramesh & Sons (1250.00)');
    });

    it('HTML-escapes interpolated values when htmlEscape is true', () => {
      const rendered = renderTemplate(
        'Hello {{customerName}}',
        { customerName: '<script>alert("xss")</script>' },
        ['customerName'],
        { htmlEscape: true },
      );
      expect(rendered).toBe(
        'Hello &lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;',
      );
    });

    it('rejects templates referencing unknown variables', () => {
      expect(() =>
        validateTemplatePlaceholders(
          'Invoice {{invoiceNumber}} {{secretField}}',
          ['invoiceNumber'],
        ),
      ).toThrow(/Unknown variable/);
    });

    it('rejects unallowed supplied variable keys', () => {
      expect(() =>
        renderTemplate(
          'Invoice {{invoiceNumber}}',
          { invoiceNumber: 'INV-1', injected: 'bad' },
          ['invoiceNumber'],
        ),
      ).toThrow(/Unallowed template variable/);
    });
  });

  describe('OTP compliance guard & default templates', () => {
    it('rejects OTP-related content', () => {
      expect(() => assertNoOtpContent('LOGIN_OTP', 'code')).toThrow(/OTP/);
      expect(() =>
        assertNoOtpContent('Your one-time password is 1234', 'body'),
      ).toThrow(/OTP/);
      expect(() =>
        assertNoOtpContent('Enter your verification code', 'body'),
      ).toThrow(/OTP/);
    });

    it('contains zero OTP templates in DEFAULT_NOTIFICATION_TEMPLATES', () => {
      expect(DEFAULT_NOTIFICATION_TEMPLATES.length).toBeGreaterThanOrEqual(10);
      for (const tpl of DEFAULT_NOTIFICATION_TEMPLATES) {
        expect(() => assertNoOtpContent(tpl.code, 'code')).not.toThrow();
        expect(() =>
          assertNoOtpContent(tpl.subjectTemplate, 'subject'),
        ).not.toThrow();
        expect(() => assertNoOtpContent(tpl.bodyTemplate, 'body')).not.toThrow();
        expect(() =>
          validateTemplatePlaceholders(tpl.subjectTemplate, tpl.allowedVariables),
        ).not.toThrow();
        expect(() =>
          validateTemplatePlaceholders(tpl.bodyTemplate, tpl.allowedVariables),
        ).not.toThrow();
      }
    });
  });

  describe('computeNextRetryAt exponential backoff', () => {
    it('doubles delay starting at 30s and caps at 1 hour', () => {
      const base = new Date('2026-01-01T00:00:00.000Z');
      expect(computeNextRetryAt(1, base).getTime() - base.getTime()).toBe(
        30_000,
      );
      expect(computeNextRetryAt(2, base).getTime() - base.getTime()).toBe(
        60_000,
      );
      expect(computeNextRetryAt(3, base).getTime() - base.getTime()).toBe(
        120_000,
      );
      expect(computeNextRetryAt(10, base).getTime() - base.getTime()).toBe(
        3_600_000,
      );
    });
  });

  describe('Free email providers metadata & adapters', () => {
    it('exposes only permanent free/safe providers with no credit card required', () => {
      expect(Object.keys(FREE_EMAIL_PROVIDER_METADATA).sort()).toEqual([
        EmailProviderType.BREVO_FREE,
        EmailProviderType.DISABLED,
        EmailProviderType.RESEND_FREE,
        EmailProviderType.SAFE_TEST,
      ]);

      expect(FREE_EMAIL_PROVIDER_METADATA.BREVO_FREE.dailyFreeLimit).toBe(300);
      expect(FREE_EMAIL_PROVIDER_METADATA.BREVO_FREE.creditCardRequired).toBe(
        false,
      );
      expect(FREE_EMAIL_PROVIDER_METADATA.RESEND_FREE.dailyFreeLimit).toBe(100);
      expect(FREE_EMAIL_PROVIDER_METADATA.RESEND_FREE.monthlyFreeLimit).toBe(
        3000,
      );
      expect(FREE_EMAIL_PROVIDER_METADATA.RESEND_FREE.creditCardRequired).toBe(
        false,
      );
    });

    it('SafeTestEmailAdapter simulates acceptance and *@fail.test failure', async () => {
      const adapter = resolveEmailAdapter(EmailProviderType.SAFE_TEST);
      expect(adapter).toBeInstanceOf(SafeTestEmailAdapter);

      const okRes = await adapter.send({
        fromName: 'Lakshmi Billing',
        fromEmail: 'noreply@lakshmibilling.local',
        toEmail: 'customer@example.com',
        subject: 'Hello',
        textBody: 'Body',
      });
      expect(okRes.accepted).toBe(true);
      expect(okRes.deliveryState).toBe('SIMULATED_TEST');
      expect(okRes.providerMessageId).toMatch(/^safe-test-/);

      const failRes = await adapter.send({
        fromName: 'Lakshmi Billing',
        fromEmail: 'noreply@lakshmibilling.local',
        toEmail: 'bounce@fail.test',
        subject: 'Hello',
        textBody: 'Body',
      });
      expect(failRes.accepted).toBe(false);
      expect(failRes.deliveryState).toBe('FAILED');
    });

    it('DisabledEmailAdapter always rejects delivery cleanly', async () => {
      const adapter = resolveEmailAdapter(EmailProviderType.DISABLED);
      expect(adapter).toBeInstanceOf(DisabledEmailAdapter);
      const res = await adapter.send({
        fromName: 'Lakshmi Billing',
        fromEmail: 'noreply@lakshmibilling.local',
        toEmail: 'customer@example.com',
        subject: 'Hello',
        textBody: 'Body',
      });
      expect(res.accepted).toBe(false);
      expect(res.deliveryState).toBe('FAILED');
      expect(getProviderCredentialStatus(EmailProviderType.SAFE_TEST)).toBe(
        true,
      );
      expect(getProviderCredentialStatus(EmailProviderType.DISABLED)).toBe(
        false,
      );
    });
  });
});
