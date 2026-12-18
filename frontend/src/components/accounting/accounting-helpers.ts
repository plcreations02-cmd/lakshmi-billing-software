import type {
  AccountCategory,
  JournalSourceType,
  JournalStatus,
  NormalBalance,
} from '@/lib/api-client';

export const ACCOUNT_CATEGORIES: AccountCategory[] = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'INCOME',
  'EXPENSE',
];

export const CATEGORY_LABELS: Record<AccountCategory, string> = {
  ASSET: 'Asset',
  LIABILITY: 'Liability',
  EQUITY: 'Equity',
  INCOME: 'Income',
  EXPENSE: 'Expense',
};

export const CATEGORY_DEFAULT_NORMAL_BALANCE: Record<
  AccountCategory,
  NormalBalance
> = {
  ASSET: 'DEBIT',
  EXPENSE: 'DEBIT',
  LIABILITY: 'CREDIT',
  EQUITY: 'CREDIT',
  INCOME: 'CREDIT',
};

export const CATEGORY_BADGE_TONE: Record<
  AccountCategory,
  'blue' | 'amber' | 'purple' | 'green' | 'red'
> = {
  ASSET: 'blue',
  LIABILITY: 'amber',
  EQUITY: 'purple',
  INCOME: 'green',
  EXPENSE: 'red',
};

export const JOURNAL_STATUS_TONE: Record<
  JournalStatus,
  'amber' | 'green' | 'neutral'
> = {
  DRAFT: 'amber',
  POSTED: 'green',
  REVERSED: 'neutral',
};

export const JOURNAL_SOURCE_LABELS: Record<JournalSourceType, string> = {
  MANUAL: 'Manual Journal',
  OPENING_BALANCE: 'Opening Balance',
  SALES_INVOICE: 'Sales Invoice',
  SALES_INVOICE_CANCEL: 'Invoice Cancelled',
  PURCHASE_BILL: 'Purchase Bill',
  PURCHASE_BILL_CANCEL: 'Purchase Cancelled',
  PAYMENT_RECEIPT: 'Payment Receipt',
  PAYMENT_PAYOUT: 'Payment Payout',
  PAYMENT_CANCEL: 'Payment Cancelled',
  EXPENSE: 'Expense',
  EXPENSE_CANCEL: 'Expense Cancelled',
  SALES_RETURN: 'Sales Return',
  SALES_RETURN_CANCEL: 'Sales Return Cancelled',
  PURCHASE_RETURN: 'Purchase Return',
  PURCHASE_RETURN_CANCEL: 'Purchase Return Cancelled',
  JOURNAL_REVERSAL: 'Journal Reversal',
};

export function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function formatAccountingDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getCurrentIndianFyKey(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY ${startYear}-${endYearShort}`;
}

export interface IndianFyOption {
  label: string;
  fromDate: string;
  toDate: string;
}

export function getIndianFyOptions(): IndianFyOption[] {
  const now = new Date();
  const year = now.getFullYear();
  const currentStartYear = now.getMonth() + 1 >= 4 ? year : year - 1;
  const years = [
    currentStartYear - 2,
    currentStartYear - 1,
    currentStartYear,
    currentStartYear + 1,
  ];
  return years.map((startYear) => {
    const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
    return {
      label: `FY ${startYear}-${endYearShort}`,
      fromDate: `${startYear}-04-01`,
      toDate: `${startYear + 1}-03-31`,
    };
  });
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const escapeCell = (cell: string | number | null | undefined): string => {
    const str = cell === null || cell === undefined ? '' : String(cell);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((row) => row.map(escapeCell).join(',')),
  ];
  const blob = new Blob([csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
