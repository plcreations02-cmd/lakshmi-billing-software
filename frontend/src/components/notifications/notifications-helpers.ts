import type { BadgeTone } from '@pl/ui';
import type {
  EmailHealthStatus,
  EmailProviderType,
  NotificationChannel,
  NotificationType,
  OutboxStatus,
} from '@/lib/api-client';

export type NotificationsTabKey =
  | 'inbox'
  | 'preferences'
  | 'templates'
  | 'outbox'
  | 'email';

export interface NotificationCategoryOption {
  key: string;
  label: string;
  description: string;
}

export const NOTIFICATION_CATEGORIES: NotificationCategoryOption[] = [
  {
    key: 'INVOICE',
    label: 'Invoices',
    description: 'Sales invoice creation, updates, and billing alerts.',
  },
  {
    key: 'PAYMENT',
    label: 'Payments',
    description: 'Payment receipts, settlements, and failed payment notices.',
  },
  {
    key: 'RETURN',
    label: 'Returns',
    description: 'Sales returns (Credit Notes) and purchase returns (Debit Notes).',
  },
  {
    key: 'CREDIT',
    label: 'Credit & Aging',
    description: 'Customer credit limit warnings and overdue payment reminders.',
  },
  {
    key: 'QUOTATION',
    label: 'Quotations',
    description: 'Quotation approvals, conversions, and expiry alerts.',
  },
  {
    key: 'CHALLAN',
    label: 'Delivery Challans',
    description: 'Challan dispatch, delivery, and status updates.',
  },
  {
    key: 'GST',
    label: 'GST & Compliance',
    description: 'GSTR-1 / GSTR-3B review and filing status updates.',
  },
  {
    key: 'SECURITY',
    label: 'Security',
    description: 'Account access and business security notifications.',
  },
  {
    key: 'SYSTEM',
    label: 'System',
    description: 'General operational updates and test notifications.',
  },
];

const CATEGORY_LABEL_MAP: Record<string, string> = {
  INVOICE: 'Invoices',
  SALES: 'Sales & Invoices',
  PAYMENT: 'Payments',
  PAYMENTS: 'Payments',
  RETURN: 'Returns',
  RETURNS: 'Returns',
  CREDIT: 'Credit & Aging',
  QUOTATION: 'Quotations',
  CHALLAN: 'Delivery Challans',
  SALES_DOCUMENTS: 'Sales Documents',
  GST: 'GST & Compliance',
  SECURITY: 'Security',
  SYSTEM: 'System',
};

export function getCategoryLabel(category: string): string {
  const normalized = category.trim().toUpperCase();
  return CATEGORY_LABEL_MAP[normalized] || category;
}

export function getNotificationTypeTone(type: NotificationType): BadgeTone {
  switch (type) {
    case 'SUCCESS':
      return 'green';
    case 'WARNING':
      return 'amber';
    case 'ERROR':
      return 'red';
    case 'TRANSACTIONAL':
      return 'brand';
    case 'INFO':
    default:
      return 'blue';
  }
}

export function getChannelTone(channel: NotificationChannel): BadgeTone {
  switch (channel) {
    case 'EMAIL':
      return 'purple';
    case 'BOTH':
      return 'brand';
    case 'IN_APP':
    default:
      return 'blue';
  }
}

export function getChannelLabel(channel: NotificationChannel): string {
  switch (channel) {
    case 'IN_APP':
      return 'In-App';
    case 'EMAIL':
      return 'Email';
    case 'BOTH':
      return 'In-App & Email';
  }
}

export function getOutboxStatusTone(status: OutboxStatus): BadgeTone {
  switch (status) {
    case 'SENT':
      return 'green';
    case 'PENDING':
      return 'amber';
    case 'PROCESSING':
      return 'blue';
    case 'FAILED':
      return 'red';
    case 'DEAD_LETTER':
      return 'red';
    default:
      return 'neutral';
  }
}

export function getDeliveryStateTone(state: string): BadgeTone {
  switch (state) {
    case 'PROVIDER_ACCEPTED':
      return 'green';
    case 'SIMULATED_TEST':
      return 'purple';
    case 'FAILED':
    case 'DEAD_LETTER':
      return 'red';
    case 'QUEUED':
    default:
      return 'amber';
  }
}

export function getEmailHealthMeta(health: EmailHealthStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (health) {
    case 'READY_PROVIDER':
      return { label: 'Provider Ready', tone: 'green' };
    case 'READY_SAFE_TEST':
      return { label: 'Safe Test Ready', tone: 'purple' };
    case 'MISSING_CREDENTIALS':
      return { label: 'Missing Server Env Key', tone: 'amber' };
    case 'DISABLED':
    default:
      return { label: 'Disabled', tone: 'neutral' };
  }
}

export function getProviderShortLabel(provider: EmailProviderType): string {
  switch (provider) {
    case 'SAFE_TEST':
      return 'Safe Test Mode';
    case 'BREVO_FREE':
      return 'Brevo Free';
    case 'RESEND_FREE':
      return 'Resend Free';
    case 'DISABLED':
    default:
      return 'Disabled';
  }
}

export function formatNotificationTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
