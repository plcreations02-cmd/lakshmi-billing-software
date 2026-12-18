import {
  formatINRDisplay,
  type GstType,
  type InvoiceStatus,
  type PaymentMode,
  type SalesInvoiceDetailRecord,
} from '@/lib/api-client';

export const PAYMENT_MODES: Array<{ value: PaymentMode; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CREDIT', label: 'Credit' },
];

export const INVOICE_STATUS_STYLES: Record<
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

export function formatInvoiceDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatInvoiceDateTime(iso: string | null | undefined): string {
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

export function formatQty(value: string | number): string {
  const num = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(num)) return '0';
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(3).replace(/\.?0+$/, '');
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `inv-${crypto.randomUUID()}`;
  }
  return `inv-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface DraftLineItem {
  productId: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  unit: string;
  availableStock: number;
  quantity: string;
  unitPrice: string;
  baseUnitPrice?: string;
  pricingSource?: 'CUSTOMER_PRODUCT' | 'TIER_PRODUCT' | 'TIER_DEFAULT' | 'BASE_PRICE';
  pricingTierName?: string | null;
  discountAmount: string;
  taxRate: string;
}

export interface ComputedDraftLine {
  lineSubtotal: number;
  lineDiscount: number;
  allocatedInvoiceDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface ComputedDraftSummary {
  lines: ComputedDraftLine[];
  subtotal: number;
  itemDiscountTotal: number;
  invoiceDiscount: number;
  totalDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  loyaltyDiscountAmount: number;
  grandTotal: number;
  effectivePaid: number;
  balanceDue: number;
  changeAmount: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseNonNegative(val: string): number {
  const parsed = Number.parseFloat(val);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

export function computeDraftSummary(
  items: DraftLineItem[],
  invoiceDiscountStr: string,
  gstType: GstType,
  paymentMode: PaymentMode,
  paidAmountStr: string,
  paidAmountTouched: boolean,
  loyaltyDiscountInput = 0,
): ComputedDraftSummary {
  const prelim = items.map((item) => {
    const qty = Math.max(parseNonNegative(item.quantity), 0);
    const unitPrice = round2(parseNonNegative(item.unitPrice));
    const taxRate = Math.min(round2(parseNonNegative(item.taxRate)), 100);
    const lineSubtotal = round2(qty * unitPrice);
    const lineDiscount = round2(
      Math.min(parseNonNegative(item.discountAmount), lineSubtotal),
    );
    const netBefore = round2(lineSubtotal - lineDiscount);
    return {
      lineSubtotal,
      lineDiscount,
      netBefore,
      taxRate,
    };
  });

  const totalNetBefore = round2(
    prelim.reduce((acc, l) => acc + l.netBefore, 0),
  );
  const cappedInvoiceDiscount = round2(
    Math.min(parseNonNegative(invoiceDiscountStr), totalNetBefore),
  );

  let lastPositiveIdx = -1;
  for (let i = prelim.length - 1; i >= 0; i -= 1) {
    if (prelim[i].netBefore > 0) {
      lastPositiveIdx = i;
      break;
    }
  }

  let allocatedSoFar = 0;
  const lines: ComputedDraftLine[] = prelim.map((l, idx) => {
    let allocatedInvoiceDiscount = 0;
    if (cappedInvoiceDiscount > 0 && totalNetBefore > 0 && l.netBefore > 0) {
      if (idx === lastPositiveIdx) {
        allocatedInvoiceDiscount = round2(
          Math.min(Math.max(cappedInvoiceDiscount - allocatedSoFar, 0), l.netBefore),
        );
      } else {
        allocatedInvoiceDiscount = round2(
          Math.min(
            (cappedInvoiceDiscount * l.netBefore) / totalNetBefore,
            l.netBefore,
          ),
        );
        allocatedSoFar = round2(allocatedSoFar + allocatedInvoiceDiscount);
      }
    }
    const taxableAmount = round2(l.netBefore - allocatedInvoiceDiscount);
    const taxAmount = round2((taxableAmount * l.taxRate) / 100);
    const lineTotal = round2(taxableAmount + taxAmount);

    return {
      lineSubtotal: l.lineSubtotal,
      lineDiscount: l.lineDiscount,
      allocatedInvoiceDiscount,
      taxableAmount,
      taxAmount,
      lineTotal,
    };
  });

  const subtotal = round2(lines.reduce((s, l) => s + l.lineSubtotal, 0));
  const itemDiscountTotal = round2(
    lines.reduce((s, l) => s + l.lineDiscount, 0),
  );
  const totalDiscount = round2(itemDiscountTotal + cappedInvoiceDiscount);
  const taxableAmount = round2(lines.reduce((s, l) => s + l.taxableAmount, 0));
  const taxAmount = round2(lines.reduce((s, l) => s + l.taxAmount, 0));
  const rawGrandTotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const loyaltyDiscountAmount = round2(
    Math.min(Math.max(loyaltyDiscountInput, 0), rawGrandTotal),
  );
  const grandTotal = round2(Math.max(0, rawGrandTotal - loyaltyDiscountAmount));

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  if (gstType === 'INTER_STATE') {
    igstAmount = taxAmount;
  } else {
    cgstAmount = round2(taxAmount / 2);
    sgstAmount = round2(taxAmount - cgstAmount);
  }

  let effectivePaid = 0;
  let changeAmount = 0;
  const trimmedPaid = paidAmountStr.trim();

  if (!paidAmountTouched && trimmedPaid === '') {
    if (paymentMode === 'CREDIT') {
      effectivePaid = 0;
      changeAmount = 0;
    } else {
      effectivePaid = grandTotal;
      changeAmount = 0;
    }
  } else {
    const tendered = round2(parseNonNegative(trimmedPaid));
    effectivePaid = Math.min(tendered, grandTotal);
    changeAmount = round2(Math.max(0, tendered - grandTotal));
  }

  const balanceDue = round2(Math.max(0, grandTotal - effectivePaid));

  return {
    lines,
    subtotal,
    itemDiscountTotal,
    invoiceDiscount: cappedInvoiceDiscount,
    totalDiscount,
    taxableAmount,
    taxAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    loyaltyDiscountAmount,
    grandTotal,
    effectivePaid,
    balanceDue,
    changeAmount,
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

export function buildStandaloneReceiptHtml(
  invoice: SalesInvoiceDetailRecord,
  format: 'a4' | 'thermal',
): string {
  const isThermal = format === 'thermal';
  const rowsHtml = invoice.items
    .map((item, idx) => {
      const name = escapeHtml(item.description || item.product.name);
      const sku = escapeHtml(item.product.sku);
      const hsn = item.product.hsnCode ? ` · HSN ${escapeHtml(item.product.hsnCode)}` : '';
      if (isThermal) {
        return `
          <tr>
            <td style="padding:4px 0;vertical-align:top;">
              <div style="font-weight:600;">${name}</div>
              <div style="font-size:10px;color:#475569;">${formatQty(item.quantity)} ${escapeHtml(item.product.unit)} × ${formatINRDisplay(item.unitPrice)} (GST ${Number.parseFloat(item.taxRate)}%)</div>
            </td>
            <td style="padding:4px 0;text-align:right;vertical-align:top;font-weight:600;white-space:nowrap;">${formatINRDisplay(item.lineTotal)}</td>
          </tr>`;
      }
      return `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;">${idx + 1}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;">
            <div style="font-weight:600;color:#0f172a;">${name}</div>
            <div style="font-size:11px;color:#64748b;">SKU: ${sku}${hsn}</div>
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
    invoice.taxType === 'INTER_STATE'
      ? `<tr><td style="padding:3px 0;color:#475569;">IGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(invoice.igstAmount)}</td></tr>`
      : `<tr><td style="padding:3px 0;color:#475569;">CGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(invoice.cgstAmount)}</td></tr>
         <tr><td style="padding:3px 0;color:#475569;">SGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(invoice.sgstAmount)}</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Invoice ${escapeHtml(invoice.invoiceNumber)} - LAKSHMI BILLING SUITE</title>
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
        <div style="font-size:${isThermal ? '15px' : '20px'};font-weight:700;margin-top:2px;">${escapeHtml(invoice.business.name)}</div>
        <div style="font-size:11px;color:#475569;">Branch: ${escapeHtml(invoice.branch.name)} (${escapeHtml(invoice.branch.code)})</div>
        ${invoice.business.gstin ? `<div style="font-size:11px;color:#475569;">GSTIN: ${escapeHtml(invoice.business.gstin)}</div>` : ''}
      </div>
      <div style="${isThermal ? 'margin-top:8px;' : 'text-align:right;'}">
        <div style="font-size:${isThermal ? '13px' : '16px'};font-weight:700;">TAX INVOICE</div>
        <div style="font-size:12px;font-weight:600;color:#0f172a;">${escapeHtml(invoice.invoiceNumber)}</div>
        <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(formatInvoiceDateTime(invoice.issuedAt))}</div>
        <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(invoice.status)} · ${escapeHtml(getPaymentModeLabel(invoice.paymentMode))}</div>
      </div>
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <div style="margin-bottom:14px;font-size:12px;">
      <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.05em;">Bill To</div>
      <div style="font-weight:600;margin-top:2px;">${escapeHtml(invoice.customer.name)}</div>
      ${invoice.customer.phone ? `<div style="color:#475569;">Phone: ${escapeHtml(invoice.customer.phone)}</div>` : ''}
      ${invoice.customer.gstin ? `<div style="color:#475569;">GSTIN: ${escapeHtml(invoice.customer.gstin)}</div>` : ''}
      ${invoice.customer.address ? `<div style="color:#475569;">${escapeHtml(invoice.customer.address)}</div>` : ''}
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <table>
      ${
        isThermal
          ? `<thead><tr style="border-bottom:1px solid #cbd5e1;"><th style="text-align:left;padding:4px 0;font-size:11px;">Item</th><th style="text-align:right;padding:4px 0;font-size:11px;">Amt</th></tr></thead>`
          : `<thead><tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
               <th style="padding:8px;text-align:center;">#</th>
               <th style="padding:8px;text-align:left;">Item &amp; HSN</th>
               <th style="padding:8px;text-align:right;">Qty</th>
               <th style="padding:8px;text-align:right;">Rate</th>
               <th style="padding:8px;text-align:right;">Disc</th>
               <th style="padding:8px;text-align:right;">GST</th>
               <th style="padding:8px;text-align:right;">Total</th>
             </tr></thead>`
      }
      <tbody>${rowsHtml}</tbody>
    </table>

    ${isThermal ? '<div class="divider"></div>' : '<div style="margin-top:18px;"></div>'}

    <table style="${isThermal ? '' : 'width:320px;margin-left:auto;'}font-size:12px;">
      <tbody>
        <tr><td style="padding:3px 0;color:#475569;">Subtotal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(invoice.subtotal)}</td></tr>
        <tr><td style="padding:3px 0;color:#475569;">Discount</td><td style="padding:3px 0;text-align:right;">-${formatINRDisplay(invoice.discountAmount)}</td></tr>
        ${gstLines}
        <tr style="border-top:1px solid #cbd5e1;font-size:14px;font-weight:700;">
          <td style="padding:8px 0 4px;">Grand Total</td>
          <td style="padding:8px 0 4px;text-align:right;">${formatINRDisplay(invoice.totalAmount)}</td>
        </tr>
        <tr><td style="padding:2px 0;color:#15803d;">Paid</td><td style="padding:2px 0;text-align:right;color:#15803d;font-weight:600;">${formatINRDisplay(invoice.paidAmount)}</td></tr>
        <tr><td style="padding:2px 0;color:#b45309;">Balance Due</td><td style="padding:2px 0;text-align:right;color:#b45309;font-weight:600;">${formatINRDisplay(invoice.balanceDue)}</td></tr>
      </tbody>
    </table>

    ${invoice.notes ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:11px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(invoice.notes)}</div>` : ''}
    <div style="margin-top:18px;text-align:center;font-size:11px;color:#64748b;">Thank you for your business! Powered by LAKSHMI BILLING SUITE.</div>
  </div>
</body>
</html>`;
}
