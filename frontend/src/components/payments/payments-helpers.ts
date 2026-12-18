import {
  formatINRDisplay,
  type InvoiceStatus,
  type PaymentDetailRecord,
  type PaymentDirection,
  type PaymentMode,
  type PaymentStatus,
  type SettlementPaymentMode,
} from '@/lib/api-client';

export const SETTLEMENT_PAYMENT_MODES: Array<{
  value: SettlementPaymentMode;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
];

export const PAYMENT_FILTER_MODES: Array<{
  value: PaymentMode;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CREDIT', label: 'Credit' },
];

export const PAYMENT_STATUS_STYLES: Record<
  PaymentStatus,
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

export const PAYMENT_DIRECTION_STYLES: Record<
  PaymentDirection,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  IN: {
    label: 'Customer Receipt',
    shortLabel: 'Receipt',
    badgeClass: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#059669]',
  },
  OUT: {
    label: 'Supplier Payout',
    shortLabel: 'Payout',
    badgeClass: 'border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]',
  },
};

export const DOCUMENT_STATUS_STYLES: Record<
  InvoiceStatus,
  { label: string; badgeClass: string }
> = {
  PAID: {
    label: 'Paid',
    badgeClass: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]',
  },
  PARTIAL: {
    label: 'Partial',
    badgeClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  },
  UNPAID: {
    label: 'Unpaid',
    badgeClass: 'border-[#FED7AA] bg-[#FFF7ED] text-[#C2410C]',
  },
  OVERDUE: {
    label: 'Overdue',
    badgeClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
  },
  CANCELLED: {
    label: 'Cancelled',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600 line-through',
  },
};

export function getPaymentModeLabel(mode: PaymentMode): string {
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

export function formatPaymentDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatPaymentDateTime(iso: string | null | undefined): string {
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

export function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function generatePaymentIdempotencyKey(mode: 'RECEIPT' | 'PAYOUT'): string {
  const prefix = mode === 'RECEIPT' ? 'rcpt' : 'pymt';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseMoneyInput(raw: string): number {
  const parsed = Number.parseFloat(raw.trim());
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return roundMoney(parsed);
}

export interface AllocatableDocument {
  id: string;
  documentNumber: string;
  date: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  status: InvoiceStatus;
}

/**
 * Distributes a payment amount across documents in FIFO order (oldest first),
 * capping each allocation at the document's outstanding balanceDue.
 */
export function computeFifoAllocations(
  paymentAmount: number,
  documents: AllocatableDocument[],
): Record<string, string> {
  const result: Record<string, string> = {};
  let remaining = roundMoney(Math.max(0, paymentAmount));
  if (remaining <= 0) {
    return result;
  }

  for (const doc of documents) {
    if (remaining <= 0) break;
    const due = roundMoney(Math.max(0, doc.balanceDue));
    if (due <= 0) continue;
    const alloc = roundMoney(Math.min(remaining, due));
    if (alloc > 0) {
      result[doc.id] = alloc.toFixed(2);
      remaining = roundMoney(Math.max(0, remaining - alloc));
    }
  }

  return result;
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

export function buildStandalonePaymentReceiptHtml(
  payment: PaymentDetailRecord,
  format: 'a4' | 'thermal',
): string {
  const isThermal = format === 'thermal';
  const isReceipt = payment.direction === 'IN';
  const docTitle = isReceipt ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER';
  const partyHeading = isReceipt ? 'Received From' : 'Paid To';

  const allocationsHtml =
    payment.allocations.length === 0
      ? `<tr><td colspan="${isThermal ? 2 : 5}" style="padding:10px 6px;text-align:center;color:#64748b;font-size:${isThermal ? '11px' : '12px'};">On-account / advance payment (no specific document allocations)</td></tr>`
      : payment.allocations
          .map((alloc) => {
            const docNum = escapeHtml(
              alloc.salesInvoice?.invoiceNumber ||
                alloc.purchaseBill?.billNumber ||
                alloc.salesInvoiceId ||
                alloc.purchaseBillId ||
                'Document',
            );
            const docDate = formatPaymentDate(
              alloc.salesInvoice?.issuedAt || alloc.purchaseBill?.billedAt,
            );
            const docTotal =
              alloc.salesInvoice?.totalAmount ||
              alloc.purchaseBill?.totalAmount ||
              '0.00';
            const docBalance =
              alloc.salesInvoice?.balanceDue ||
              alloc.purchaseBill?.balanceDue ||
              '0.00';

            if (isThermal) {
              return `
                <tr>
                  <td style="padding:4px 0;vertical-align:top;">
                    <div style="font-weight:600;">${docNum}</div>
                    <div style="font-size:10px;color:#64748b;">${escapeHtml(docDate)} · Bal: ${formatINRDisplay(docBalance)}</div>
                  </td>
                  <td style="padding:4px 0;text-align:right;vertical-align:top;font-weight:600;white-space:nowrap;">${formatINRDisplay(alloc.allocatedAmount)}</td>
                </tr>`;
            }

            return `
              <tr>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;font-weight:600;color:#0f172a;">${docNum}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;color:#475569;">${escapeHtml(docDate)}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;color:#475569;">${formatINRDisplay(docTotal)}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;color:#0f172a;">${formatINRDisplay(alloc.allocatedAmount)}</td>
                <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;color:#475569;">${formatINRDisplay(docBalance)}</td>
              </tr>`;
          })
          .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)} ${escapeHtml(payment.referenceNumber)} - LAKSHMI BILLING SUITE</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: ${isThermal ? '12px' : '24px'};
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-variant-numeric: tabular-nums;
    }
    .sheet {
      margin: 0 auto;
      max-width: ${isThermal ? '80mm' : '210mm'};
      ${isThermal ? 'font-size:12px;line-height:1.4;' : 'border:1px solid #e5e7eb;border-radius:12px;padding:28px;'}
    }
    table { width: 100%; border-collapse: collapse; }
    .divider { border-top: 1px dashed #cbd5e1; margin: 10px 0; }
    @media print {
      body { padding: 0; }
      .sheet { border: none; padding: ${isThermal ? '4mm 2mm' : '0'}; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div style="${isThermal ? 'text-align:center;' : 'display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #f97316;padding-bottom:16px;margin-bottom:16px;'}">
      <div>
        <div style="font-size:${isThermal ? '11px' : '12px'};font-weight:700;letter-spacing:0.08em;color:#f97316;">LAKSHMI BILLING SUITE</div>
        <div style="font-size:${isThermal ? '15px' : '20px'};font-weight:700;margin-top:2px;">${escapeHtml(payment.business.name)}</div>
        <div style="font-size:11px;color:#475569;">Branch: ${escapeHtml(payment.branch.name)} (${escapeHtml(payment.branch.code)})</div>
        ${payment.business.gstin ? `<div style="font-size:11px;color:#475569;">GSTIN: ${escapeHtml(payment.business.gstin)}</div>` : ''}
      </div>
      <div style="${isThermal ? 'margin-top:8px;' : 'text-align:right;'}">
        <div style="font-size:${isThermal ? '13px' : '16px'};font-weight:700;">${docTitle}</div>
        <div style="font-size:12px;font-weight:600;color:#0f172a;">${escapeHtml(payment.referenceNumber)}</div>
        <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(formatPaymentDateTime(payment.paidAt))}</div>
        <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(payment.status)} · ${escapeHtml(getPaymentModeLabel(payment.mode))}</div>
      </div>
    </div>

    ${payment.status === 'CANCELLED' ? `<div style="margin-bottom:12px;padding:8px 10px;border:1px solid #fecaca;background:#fef2f2;border-radius:8px;font-size:11px;color:#b91c1c;"><strong>CANCELLED:</strong> ${escapeHtml(payment.cancellationReason || 'Payment cancelled')}</div>` : ''}

    ${isThermal ? '<div class="divider"></div>' : ''}

    <div style="margin-bottom:14px;font-size:12px;">
      <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.05em;">${partyHeading}</div>
      <div style="font-weight:600;margin-top:2px;">${escapeHtml(payment.party?.name || 'Walk-in / General Party')}</div>
      ${payment.party?.phone ? `<div style="color:#475569;">Phone: ${escapeHtml(payment.party.phone)}</div>` : ''}
      ${payment.party?.gstin ? `<div style="color:#475569;">GSTIN: ${escapeHtml(payment.party.gstin)}</div>` : ''}
      ${payment.party?.address ? `<div style="color:#475569;">${escapeHtml(payment.party.address)}</div>` : ''}
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <table>
      ${
        isThermal
          ? `<thead><tr style="border-bottom:1px solid #cbd5e1;"><th style="text-align:left;padding:4px 0;font-size:11px;">Document</th><th style="text-align:right;padding:4px 0;font-size:11px;">Allocated</th></tr></thead>`
          : `<thead><tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
               <th style="padding:8px;text-align:left;">Document #</th>
               <th style="padding:8px;text-align:left;">Date</th>
               <th style="padding:8px;text-align:right;">Doc Total</th>
               <th style="padding:8px;text-align:right;">Allocated</th>
               <th style="padding:8px;text-align:right;">Balance Due</th>
             </tr></thead>`
      }
      <tbody>${allocationsHtml}</tbody>
    </table>

    ${isThermal ? '<div class="divider"></div>' : '<div style="margin-top:18px;"></div>'}

    <table style="${isThermal ? '' : 'width:320px;margin-left:auto;'}font-size:12px;">
      <tbody>
        <tr><td style="padding:3px 0;color:#475569;">Total Allocated</td><td style="padding:3px 0;text-align:right;font-weight:600;">${formatINRDisplay(payment.allocatedAmount)}</td></tr>
        <tr><td style="padding:3px 0;color:#475569;">Unallocated / Advance</td><td style="padding:3px 0;text-align:right;font-weight:600;">${formatINRDisplay(payment.unallocatedAmount)}</td></tr>
        <tr style="border-top:1px solid #cbd5e1;font-size:14px;font-weight:700;">
          <td style="padding:8px 0 4px;">Payment Amount</td>
          <td style="padding:8px 0 4px;text-align:right;color:${isReceipt ? '#15803d' : '#f97316'};">${formatINRDisplay(payment.amount)}</td>
        </tr>
      </tbody>
    </table>

    ${payment.notes ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:11px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(payment.notes)}</div>` : ''}
    <div style="margin-top:18px;text-align:center;font-size:11px;color:#64748b;">Computer-generated payment receipt powered by LAKSHMI BILLING SUITE.</div>
  </div>
</body>
</html>`;
}
