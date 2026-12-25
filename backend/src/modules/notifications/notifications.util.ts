import { BadRequestException } from '@nestjs/common';
import { NotificationChannel } from '@prisma/client';

export type TemplateVariableValue = string | number | boolean;

const VARIABLE_PLACEHOLDER_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
const OTP_DISALLOWED_REGEX =
  /(?:^|[^a-z])otp(?:$|[^a-z])|one[\s_-]?time[\s_-]?pass(?:word|code)|verification[\s_-]?code/i;

export function assertNoOtpContent(value: string, fieldName: string): void {
  if (OTP_DISALLOWED_REGEX.test(value)) {
    throw new BadRequestException(
      `OTP-related content is strictly prohibited in ${fieldName}`,
    );
  }
}

export function extractTemplateVariables(template: string): string[] {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  const regex = new RegExp(VARIABLE_PLACEHOLDER_REGEX.source, 'g');
  while ((match = regex.exec(template)) !== null) {
    if (match[1]) {
      found.add(match[1]);
    }
  }
  return Array.from(found);
}

export function escapeHtmlValue(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function validateTemplatePlaceholders(
  template: string,
  allowedVariables: string[],
  fieldLabel = 'template',
): void {
  const allowedSet = new Set(allowedVariables);
  const referenced = extractTemplateVariables(template);
  const unknown = referenced.filter((v) => !allowedSet.has(v));
  if (unknown.length > 0) {
    throw new BadRequestException(
      `Unknown variable(s) in ${fieldLabel}: ${unknown.join(', ')}. Allowed variables: ${allowedVariables.join(', ') || 'none'}`,
    );
  }
}

export function renderTemplate(
  template: string,
  variables: Record<string, TemplateVariableValue>,
  allowedVariables: string[],
  options?: { htmlEscape?: boolean },
): string {
  const allowedSet = new Set(allowedVariables);

  // Reject any supplied variable key that is not in allowedVariables
  const suppliedKeys = Object.keys(variables);
  const unallowedSupplied = suppliedKeys.filter((k) => !allowedSet.has(k));
  if (unallowedSupplied.length > 0) {
    throw new BadRequestException(
      `Unallowed template variable(s) supplied: ${unallowedSupplied.join(', ')}`,
    );
  }

  // Reject any placeholder in template that is not in allowedVariables
  validateTemplatePlaceholders(template, allowedVariables);

  const shouldEscape = Boolean(options?.htmlEscape);

  return template.replace(
    VARIABLE_PLACEHOLDER_REGEX,
    (_fullMatch, rawName: string) => {
      const value = variables[rawName];
      if (value === undefined || value === null) {
        return '';
      }
      const stringValue = String(value);
      return shouldEscape ? escapeHtmlValue(stringValue) : stringValue;
    },
  );
}

const BASE_BACKOFF_MS = 30 * 1000; // 30 seconds
const MAX_BACKOFF_MS = 60 * 60 * 1000; // 1 hour

export function computeNextRetryAt(attempts: number, now = new Date()): Date {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  const delayMs = Math.min(
    BASE_BACKOFF_MS * Math.pow(2, safeAttempts - 1),
    MAX_BACKOFF_MS,
  );
  return new Date(now.getTime() + delayMs);
}

export interface DefaultNotificationTemplateSeed {
  code: string;
  name: string;
  channel: NotificationChannel;
  category: string;
  subjectTemplate: string;
  bodyTemplate: string;
  allowedVariables: string[];
}

export const DEFAULT_NOTIFICATION_TEMPLATES: DefaultNotificationTemplateSeed[] = [
  {
    code: 'INVOICE_CREATED',
    name: 'Sales Invoice Created',
    channel: NotificationChannel.BOTH,
    category: 'SALES',
    subjectTemplate: 'Invoice {{invoiceNumber}} created for {{customerName}}',
    bodyTemplate:
      'Sales invoice {{invoiceNumber}} for {{customerName}} totaling {{totalAmount}} has been created (Status: {{status}}).',
    allowedVariables: ['invoiceNumber', 'customerName', 'totalAmount', 'status'],
  },
  {
    code: 'PAYMENT_RECEIVED',
    name: 'Payment Received',
    channel: NotificationChannel.BOTH,
    category: 'PAYMENTS',
    subjectTemplate: 'Payment {{referenceNumber}} received from {{partyName}}',
    bodyTemplate:
      'Payment {{referenceNumber}} of {{amount}} via {{mode}} has been recorded for {{partyName}}.',
    allowedVariables: ['referenceNumber', 'partyName', 'amount', 'mode'],
  },
  {
    code: 'PAYMENT_FAILED',
    name: 'Payment Failed',
    channel: NotificationChannel.BOTH,
    category: 'PAYMENTS',
    subjectTemplate: 'Payment failed for {{referenceNumber}}',
    bodyTemplate:
      'Payment {{referenceNumber}} of {{amount}} for {{partyName}} could not be processed. Reason: {{reason}}.',
    allowedVariables: ['referenceNumber', 'partyName', 'amount', 'reason'],
  },
  {
    code: 'SALES_RETURN_APPROVED',
    name: 'Sales Return Approved',
    channel: NotificationChannel.BOTH,
    category: 'RETURNS',
    subjectTemplate: 'Credit Note {{creditNoteNumber}} approved',
    bodyTemplate:
      'Sales return {{creditNoteNumber}} for {{customerName}} amounting to {{totalAmount}} has been approved.',
    allowedVariables: ['creditNoteNumber', 'customerName', 'totalAmount'],
  },
  {
    code: 'PURCHASE_RETURN_APPROVED',
    name: 'Purchase Return Approved',
    channel: NotificationChannel.BOTH,
    category: 'RETURNS',
    subjectTemplate: 'Debit Note {{debitNoteNumber}} approved',
    bodyTemplate:
      'Purchase return {{debitNoteNumber}} for {{supplierName}} amounting to {{totalAmount}} has been approved.',
    allowedVariables: ['debitNoteNumber', 'supplierName', 'totalAmount'],
  },
  {
    code: 'CREDIT_WARNING',
    name: 'Customer Credit Limit Warning',
    channel: NotificationChannel.BOTH,
    category: 'CREDIT',
    subjectTemplate: 'Credit warning for {{customerName}}',
    bodyTemplate:
      'Customer {{customerName}} has reached {{utilizationPercent}}% of their credit limit (Outstanding: {{outstandingAmount}} / Limit: {{creditLimit}}).',
    allowedVariables: [
      'customerName',
      'utilizationPercent',
      'outstandingAmount',
      'creditLimit',
    ],
  },
  {
    code: 'OVERDUE_REMINDER',
    name: 'Overdue Payment Reminder',
    channel: NotificationChannel.BOTH,
    category: 'CREDIT',
    subjectTemplate: 'Overdue payment reminder for {{customerName}}',
    bodyTemplate:
      'Invoice {{invoiceNumber}} for {{customerName}} is overdue by {{daysOverdue}} day(s). Balance due: {{balanceDue}}.',
    allowedVariables: [
      'invoiceNumber',
      'customerName',
      'daysOverdue',
      'balanceDue',
    ],
  },
  {
    code: 'QUOTATION_ACCEPTED',
    name: 'Quotation Accepted',
    channel: NotificationChannel.BOTH,
    category: 'SALES_DOCUMENTS',
    subjectTemplate: 'Quotation {{quotationNumber}} accepted',
    bodyTemplate:
      'Quotation {{quotationNumber}} for {{customerName}} totaling {{totalAmount}} has been accepted and is ready for invoicing.',
    allowedVariables: ['quotationNumber', 'customerName', 'totalAmount'],
  },
  {
    code: 'QUOTATION_EXPIRED',
    name: 'Quotation Expired',
    channel: NotificationChannel.IN_APP,
    category: 'SALES_DOCUMENTS',
    subjectTemplate: 'Quotation {{quotationNumber}} expired',
    bodyTemplate:
      'Quotation {{quotationNumber}} for {{customerName}} has expired on {{validUntil}}.',
    allowedVariables: ['quotationNumber', 'customerName', 'validUntil'],
  },
  {
    code: 'CHALLAN_UPDATED',
    name: 'Delivery Challan Updated',
    channel: NotificationChannel.IN_APP,
    category: 'SALES_DOCUMENTS',
    subjectTemplate: 'Delivery Challan {{challanNumber}} is {{status}}',
    bodyTemplate:
      'Delivery challan {{challanNumber}} for {{customerName}} has been updated to status {{status}}.',
    allowedVariables: ['challanNumber', 'customerName', 'status'],
  },
  {
    code: 'GST_FILING_UPDATED',
    name: 'GST Filing Status Updated',
    channel: NotificationChannel.BOTH,
    category: 'GST',
    subjectTemplate: 'GST {{returnType}} ({{periodKey}}) marked {{status}}',
    bodyTemplate:
      'GST return {{returnType}} for period {{periodKey}} has been marked {{status}} (Acknowledgement: {{acknowledgementNumber}}).',
    allowedVariables: [
      'returnType',
      'periodKey',
      'status',
      'acknowledgementNumber',
    ],
  },
  {
    code: 'SECURITY_ALERT',
    name: 'Account Security Alert',
    channel: NotificationChannel.BOTH,
    category: 'SECURITY',
    subjectTemplate: 'Security alert: {{eventTitle}}',
    bodyTemplate:
      'A security event was detected for {{businessName}}: {{eventSummary}}.',
    allowedVariables: ['eventTitle', 'businessName', 'eventSummary'],
  },
];
