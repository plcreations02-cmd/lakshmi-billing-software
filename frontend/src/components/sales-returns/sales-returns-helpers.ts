import {
  formatINRDisplay,
  type GstType,
  type PaymentMode,
  type RefundSettlementType,
  type ReturnItemCondition,
  type ReturnReason,
  type SalesInvoiceItemRecord,
  type SalesReturnDetailRecord,
  type SalesReturnStatus,
} from '@/lib/api-client';
import {
  formatInvoiceDate,
  formatInvoiceDateTime,
  formatQty,
  getPaymentModeLabel,
} from '@/components/sales/sales-helpers';

export { formatInvoiceDate, formatInvoiceDateTime, formatQty, getPaymentModeLabel };

export const SALES_RETURN_STATUS_STYLES: Record<
  SalesReturnStatus,
  { label: string; badgeClass: string }
> = {
  PENDING: {
    label: 'Pending Approval',
    badgeClass: 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
  },
  APPROVED: {
    label: 'Approved',
    badgeClass: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]',
  },
  CANCELLED: {
    label: 'Cancelled',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-600 line-through',
  },
};

export const RETURN_REASONS: Array<{ value: ReturnReason; label: string }> = [
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'DEFECTIVE', label: 'Defective' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'UNOPENED', label: 'Unopened' },
  { value: 'OTHER', label: 'Other' },
];

export const RETURN_REASON_LABELS: Record<ReturnReason, string> = {
  DAMAGED: 'Damaged',
  DEFECTIVE: 'Defective',
  EXPIRED: 'Expired',
  UNOPENED: 'Unopened',
  OTHER: 'Other',
};

export const RETURN_CONDITION_STYLES: Record<
  ReturnItemCondition,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  SALEABLE: {
    label: 'Saleable (Restock)',
    shortLabel: 'Saleable',
    badgeClass: 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]',
  },
  DAMAGED: {
    label: 'Damaged (Quarantine)',
    shortLabel: 'Damaged',
    badgeClass: 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
  },
};

export const SETTLEMENT_TYPE_LABELS: Record<RefundSettlementType, string> = {
  REFUND: 'Direct Refund',
  CUSTOMER_CREDIT: 'Customer Credit',
};

export const REFUND_PAYMENT_MODES: Array<{ value: PaymentMode; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
];

export function generateReturnIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `cn-${crypto.randomUUID()}`;
  }
  return `cn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatReturnAuditAction(action: string): string {
  return action
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseNonNegative(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const num = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return num;
}

export interface ReturnDraftLineInput {
  invoiceItem: SalesInvoiceItemRecord;
  returnQty: string;
  condition: ReturnItemCondition;
  reason: ReturnReason;
}

export interface ComputedReturnLine {
  originalInvoiceItemId: string;
  returnQty: number;
  lineSubtotal: number;
  proRataDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface ComputedReturnSummary {
  lines: ComputedReturnLine[];
  selectedItemCount: number;
  totalReturnQty: number;
  saleableQty: number;
  damagedQty: number;
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
}

export function computeReturnDraftSummary(
  draftLines: ReturnDraftLineInput[],
  gstType: GstType,
): ComputedReturnSummary {
  let selectedItemCount = 0;
  let totalReturnQty = 0;
  let saleableQty = 0;
  let damagedQty = 0;

  const lines: ComputedReturnLine[] = draftLines.map((line) => {
    const returnQty = parseNonNegative(line.returnQty);
    const soldQty = parseNonNegative(line.invoiceItem.quantity);
    const unitPrice = round2(parseNonNegative(line.invoiceItem.unitPrice));
    const origDiscount = round2(parseNonNegative(line.invoiceItem.discountAmount));
    const taxRate = Math.min(round2(parseNonNegative(line.invoiceItem.taxRate)), 100);

    if (returnQty <= 0) {
      return {
        originalInvoiceItemId: line.invoiceItem.id,
        returnQty: 0,
        lineSubtotal: 0,
        proRataDiscount: 0,
        taxableAmount: 0,
        taxAmount: 0,
        lineTotal: 0,
      };
    }

    selectedItemCount += 1;
    totalReturnQty += returnQty;
    if (line.condition === 'SALEABLE') {
      saleableQty += returnQty;
    } else {
      damagedQty += returnQty;
    }

    const lineSubtotal = round2(returnQty * unitPrice);
    const proRataDiscount =
      soldQty > 0
        ? round2(Math.min((origDiscount * returnQty) / soldQty, lineSubtotal))
        : 0;
    const taxableAmount = round2(Math.max(0, lineSubtotal - proRataDiscount));
    const taxAmount = round2((taxableAmount * taxRate) / 100);
    const lineTotal = round2(taxableAmount + taxAmount);

    return {
      originalInvoiceItemId: line.invoiceItem.id,
      returnQty,
      lineSubtotal,
      proRataDiscount,
      taxableAmount,
      taxAmount,
      lineTotal,
    };
  });

  const subtotal = round2(lines.reduce((s, l) => s + l.lineSubtotal, 0));
  const discountAmount = round2(lines.reduce((s, l) => s + l.proRataDiscount, 0));
  const taxableAmount = round2(lines.reduce((s, l) => s + l.taxableAmount, 0));
  const taxAmount = round2(lines.reduce((s, l) => s + l.taxAmount, 0));
  const totalAmount = round2(lines.reduce((s, l) => s + l.lineTotal, 0));

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  if (gstType === 'INTER_STATE') {
    igstAmount = taxAmount;
  } else {
    cgstAmount = round2(taxAmount / 2);
    sgstAmount = round2(taxAmount - cgstAmount);
  }

  return {
    lines,
    selectedItemCount,
    totalReturnQty,
    saleableQty,
    damagedQty,
    subtotal,
    discountAmount,
    taxableAmount,
    taxAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalAmount,
  };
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

export function buildStandaloneCreditNoteHtml(
  creditNote: SalesReturnDetailRecord,
  format: 'a4' | 'thermal',
): string {
  const isThermal = format === 'thermal';
  const rowsHtml = creditNote.items
    .map((item, idx) => {
      const name = escapeHtml(item.product.name);
      const sku = escapeHtml(item.product.sku);
      const hsn = item.product.hsnCode
        ? ` · HSN ${escapeHtml(item.product.hsnCode)}`
        : '';
      const condLabel =
        item.condition === 'SALEABLE'
          ? item.restockedToWarehouse
            ? 'Saleable (Restocked)'
            : 'Saleable'
          : 'Damaged (Quarantine)';
      if (isThermal) {
        return `
          <tr>
            <td style="padding:4px 0;vertical-align:top;">
              <div style="font-weight:600;">${name}</div>
              <div style="font-size:10px;color:#475569;">${formatQty(item.quantity)} ${escapeHtml(item.product.unit)} × ${formatINRDisplay(item.unitPrice)} (GST ${Number.parseFloat(item.taxRate)}%) · ${condLabel}</div>
            </td>
            <td style="padding:4px 0;text-align:right;vertical-align:top;font-weight:600;white-space:nowrap;">${formatINRDisplay(item.lineTotal)}</td>
          </tr>`;
      }
      return `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;">${idx + 1}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;">
            <div style="font-weight:600;color:#0f172a;">${name}</div>
            <div style="font-size:11px;color:#64748b;">SKU: ${sku}${hsn} · ${condLabel}</div>
          </td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatQty(item.quantity)} ${escapeHtml(item.product.unit)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.unitPrice)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.discountAmount)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${Number.parseFloat(item.taxRate)}%</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${formatINRDisplay(item.lineTotal)}</td>
        </tr>`;
    })
    .join('');

  const gstLines =
    creditNote.gstType === 'INTER_STATE'
      ? `<tr><td style="padding:3px 0;color:#475569;">IGST Reversal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(creditNote.igstAmount)}</td></tr>`
      : `<tr><td style="padding:3px 0;color:#475569;">CGST Reversal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(creditNote.cgstAmount)}</td></tr>
         <tr><td style="padding:3px 0;color:#475569;">SGST Reversal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(creditNote.sgstAmount)}</td></tr>`;

  const settlementText =
    creditNote.settlementType === 'REFUND'
      ? `Direct Refund (${creditNote.refundMode ? getPaymentModeLabel(creditNote.refundMode) : 'Cash'})`
      : 'Customer Credit / Ledger Adjustment';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Credit Note ${escapeHtml(creditNote.creditNoteNumber)} - LAKSHMI BILLING SUITE</title>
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
        <div style="font-size:${isThermal ? '15px' : '20px'};font-weight:700;margin-top:2px;">${escapeHtml(creditNote.business.name)}</div>
        <div style="font-size:11px;color:#475569;">Branch: ${escapeHtml(creditNote.branch.name)} (${escapeHtml(creditNote.branch.code)}) · Warehouse: ${escapeHtml(creditNote.warehouse.name)}</div>
        ${creditNote.business.gstin ? `<div style="font-size:11px;color:#475569;">GSTIN: ${escapeHtml(creditNote.business.gstin)}</div>` : ''}
      </div>
      <div style="${isThermal ? 'margin-top:8px;' : 'text-align:right;'}">
        <div style="font-size:${isThermal ? '13px' : '16px'};font-weight:700;color:#c2410c;">CREDIT NOTE</div>
        <div style="font-size:12px;font-weight:600;color:#0f172a;">${escapeHtml(creditNote.creditNoteNumber)}</div>
        <div style="font-size:11px;color:#475569;">Original Invoice: ${escapeHtml(creditNote.originalInvoice.invoiceNumber)}</div>
        <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(formatInvoiceDateTime(creditNote.returnedAt))}</div>
        <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(creditNote.status)} · ${escapeHtml(RETURN_REASON_LABELS[creditNote.reason])}</div>
      </div>
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <div style="margin-bottom:14px;font-size:12px;">
      <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.05em;">Credit Issued To</div>
      <div style="font-weight:600;margin-top:2px;">${escapeHtml(creditNote.customer.name)}</div>
      ${creditNote.customer.phone ? `<div style="color:#475569;">Phone: ${escapeHtml(creditNote.customer.phone)}</div>` : ''}
      ${creditNote.customer.gstin ? `<div style="color:#475569;">GSTIN: ${escapeHtml(creditNote.customer.gstin)}</div>` : ''}
      ${creditNote.customer.address ? `<div style="color:#475569;">${escapeHtml(creditNote.customer.address)}</div>` : ''}
      <div style="color:#475569;margin-top:4px;">Settlement: <strong>${escapeHtml(settlementText)}</strong></div>
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <table>
      ${
        isThermal
          ? `<thead><tr style="border-bottom:1px solid #cbd5e1;"><th style="text-align:left;padding:4px 0;font-size:11px;">Returned Item</th><th style="text-align:right;padding:4px 0;font-size:11px;">Credit</th></tr></thead>`
          : `<thead><tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
               <th style="padding:8px;text-align:center;">#</th>
               <th style="padding:8px;text-align:left;">Item &amp; Condition</th>
               <th style="padding:8px;text-align:right;">Qty</th>
               <th style="padding:8px;text-align:right;">Rate</th>
               <th style="padding:8px;text-align:right;">Disc</th>
               <th style="padding:8px;text-align:right;">GST</th>
               <th style="padding:8px;text-align:right;">Credit Amt</th>
             </tr></thead>`
      }
      <tbody>${rowsHtml}</tbody>
    </table>

    ${isThermal ? '<div class="divider"></div>' : '<div style="margin-top:18px;"></div>'}

    <table style="${isThermal ? '' : 'width:320px;margin-left:auto;'}font-size:12px;">
      <tbody>
        <tr><td style="padding:3px 0;color:#475569;">Subtotal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(creditNote.subtotal)}</td></tr>
        <tr><td style="padding:3px 0;color:#475569;">Pro-Rata Discount</td><td style="padding:3px 0;text-align:right;">-${formatINRDisplay(creditNote.discountAmount)}</td></tr>
        ${gstLines}
        <tr style="border-top:1px solid #cbd5e1;font-size:14px;font-weight:700;">
          <td style="padding:8px 0 4px;">Total Credit Note Value</td>
          <td style="padding:8px 0 4px;text-align:right;color:#f97316;">${formatINRDisplay(creditNote.totalAmount)}</td>
        </tr>
        ${
          Number.parseFloat(creditNote.refundAmount) > 0
            ? `<tr><td style="padding:2px 0;color:#15803d;">Refund Paid</td><td style="padding:2px 0;text-align:right;color:#15803d;font-weight:600;">${formatINRDisplay(creditNote.refundAmount)}</td></tr>`
            : ''
        }
        ${
          Number.parseFloat(creditNote.creditAmount) > 0
            ? `<tr><td style="padding:2px 0;color:#2563eb;">Customer Credit Applied</td><td style="padding:2px 0;text-align:right;color:#2563eb;font-weight:600;">${formatINRDisplay(creditNote.creditAmount)}</td></tr>`
            : ''
        }
      </tbody>
    </table>

    ${creditNote.notes ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:11px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(creditNote.notes)}</div>` : ''}
    <div style="margin-top:18px;text-align:center;font-size:11px;color:#64748b;">Computer-generated GST Credit Note powered by LAKSHMI BILLING SUITE.</div>
  </div>
</body>
</html>`;
}
