import {
  formatINRDisplay,
  type ExpenseDetailRecord,
  type ExpensePaymentMode,
  type ExpenseStatus,
  type PaymentMode,
} from '@/lib/api-client';

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Internet',
  'Salary',
  'Transport',
  'Packaging',
  'Maintenance',
  'Marketing',
  'Office Supplies',
  'Travel',
  'Miscellaneous',
] as const;

export const EXPENSE_PAYMENT_MODES: Array<{
  value: ExpensePaymentMode;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
];

export const EXPENSE_STATUS_STYLES: Record<
  ExpenseStatus,
  { label: string; badgeClass: string }
> = {
  POSTED: {
    label: 'Posted',
    badgeClass: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]',
  },
  CANCELLED: {
    label: 'Cancelled',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600 line-through',
  },
};

export function getExpensePaymentModeLabel(mode: PaymentMode): string {
  switch (mode) {
    case 'CASH':
      return 'Cash';
    case 'UPI':
      return 'UPI';
    case 'CARD':
      return 'Card';
    case 'BANK_TRANSFER':
      return 'Bank Transfer';
    case 'CREDIT':
      return 'Credit';
    default:
      return mode;
  }
}

export function formatExpenseDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatExpenseDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatExpenseMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = Number.parseInt(parts[0], 10);
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx)) return ym;
  const d = new Date(Date.UTC(year, monthIdx, 1));
  return d.toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return getTodayDateInputValue();
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return getTodayDateInputValue();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function generateExpenseIdempotencyKey(isPettyCash: boolean): string {
  const prefix = isPettyCash ? 'pc' : 'exp';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildStandaloneExpenseVoucherHtml(
  expense: ExpenseDetailRecord,
  businessName: string,
): string {
  const voucherTitle = expense.isPettyCash
    ? 'PETTY CASH VOUCHER'
    : 'EXPENSE VOUCHER';
  const refNum = expense.referenceNumber || expense.id;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(voucherTitle)} ${escapeHtml(refNum)} - LAKSHMI BILLING SUITE</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-variant-numeric: tabular-nums;
    }
    .sheet {
      margin: 0 auto;
      max-width: 210mm;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 28px;
    }
    table { width: 100%; border-collapse: collapse; }
    @media print {
      body { padding: 0; }
      .sheet { border: none; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #f97316;padding-bottom:16px;margin-bottom:16px;">
      <div>
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#f97316;">LAKSHMI BILLING SUITE</div>
        <div style="font-size:20px;font-weight:700;margin-top:2px;">${escapeHtml(businessName)}</div>
        <div style="font-size:11px;color:#475569;">Branch: ${escapeHtml(expense.branch.name)} (${escapeHtml(expense.branch.code)})</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:16px;font-weight:700;">${escapeHtml(voucherTitle)}</div>
        <div style="font-size:12px;font-weight:600;color:#0f172a;">${escapeHtml(refNum)}</div>
        <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(formatExpenseDate(expense.incurredAt))}</div>
        <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(expense.status)} · ${escapeHtml(getExpensePaymentModeLabel(expense.paymentMode))}</div>
      </div>
    </div>

    ${
      expense.status === 'CANCELLED'
        ? `<div style="margin-bottom:14px;padding:8px 12px;border:1px solid #fecaca;background:#fef2f2;border-radius:8px;font-size:12px;color:#b91c1c;"><strong>CANCELLED:</strong> ${escapeHtml(expense.cancellationReason || 'Expense cancelled')}</div>`
        : ''
    }

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:18px;font-size:12px;">
      <div>
        <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;">Paid To / Vendor</div>
        <div style="font-weight:600;margin-top:2px;">${escapeHtml(expense.payeeName || 'General Payee / Cash Counter')}</div>
      </div>
      <div>
        <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;">Category &amp; Type</div>
        <div style="font-weight:600;margin-top:2px;">${escapeHtml(expense.category)} · ${expense.isPettyCash ? 'Petty Cash' : 'Regular Expense'}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
          <th style="padding:10px 8px;text-align:left;">Description</th>
          <th style="padding:10px 8px;text-align:left;">Category</th>
          <th style="padding:10px 8px;text-align:left;">Payment Mode</th>
          <th style="padding:10px 8px;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="padding:12px 8px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#0f172a;">${escapeHtml(expense.title)}</td>
          <td style="padding:12px 8px;border-bottom:1px solid #e5e7eb;color:#475569;">${escapeHtml(expense.category)}</td>
          <td style="padding:12px 8px;border-bottom:1px solid #e5e7eb;color:#475569;">${escapeHtml(getExpensePaymentModeLabel(expense.paymentMode))}</td>
          <td style="padding:12px 8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:700;color:#f97316;">${formatINRDisplay(expense.amount)}</td>
        </tr>
      </tbody>
    </table>

    <table style="width:300px;margin-left:auto;margin-top:16px;font-size:12px;">
      <tbody>
        ${
          expense.paymentTransaction
            ? `<tr><td style="padding:4px 0;color:#475569;">Payment Ref</td><td style="padding:4px 0;text-align:right;font-weight:600;">${escapeHtml(expense.paymentTransaction.referenceNumber)}</td></tr>`
            : ''
        }
        <tr style="border-top:1px solid #cbd5e1;font-size:15px;font-weight:700;">
          <td style="padding:8px 0 4px;">Total Paid</td>
          <td style="padding:8px 0 4px;text-align:right;color:#f97316;">${formatINRDisplay(expense.amount)}</td>
        </tr>
      </tbody>
    </table>

    ${
      expense.receiptAttachment
        ? `<div style="margin-top:14px;padding:10px;border:1px solid #e5e7eb;border-radius:8px;background:#f8fafc;font-size:11px;color:#475569;"><strong>Receipt Attachment:</strong> ${escapeHtml(expense.receiptAttachment.fileName)} (${escapeHtml(expense.receiptAttachment.mimeType)} · ${escapeHtml(formatFileSize(expense.receiptAttachment.sizeBytes))})</div>`
        : ''
    }

    ${
      expense.notes
        ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:11px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(expense.notes)}</div>`
        : ''
    }

    <div style="margin-top:24px;display:flex;justify-content:space-between;font-size:11px;color:#64748b;">
      <span>Prepared By: Authorized Staff</span>
      <span>Receiver Signature: ______________________</span>
    </div>
    <div style="margin-top:18px;text-align:center;font-size:11px;color:#64748b;">Computer-generated expense voucher powered by LAKSHMI BILLING SUITE.</div>
  </div>
</body>
</html>`;
}
