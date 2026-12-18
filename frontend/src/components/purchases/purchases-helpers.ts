import {
  formatINRDisplay,
  type GstType,
  type InvoiceStatus,
  type PaymentMode,
  type PurchaseBillDetailRecord,
} from '@/lib/api-client';

export const PAYMENT_MODES: Array<{ value: PaymentMode; label: string }> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'CREDIT', label: 'Credit' },
];

export const PURCHASE_STATUS_STYLES: Record<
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

export function formatPurchaseDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatPurchaseDateTime(iso: string | null | undefined): string {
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

export function generatePurchaseIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pur-${crypto.randomUUID()}`;
  }
  return `pur-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getTodayDateInputValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export interface DraftPurchaseLineItem {
  productId: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  unit: string;
  currentStock: number;
  quantity: string;
  unitCost: string;
  discountAmount: string;
  taxRate: string;
  batchNumber: string;
  expiryDate: string;
}

export interface ComputedPurchaseDraftLine {
  lineSubtotal: number;
  lineDiscount: number;
  allocatedBillDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
}

export interface ComputedPurchaseDraftSummary {
  lines: ComputedPurchaseDraftLine[];
  subtotal: number;
  itemDiscountTotal: number;
  billDiscount: number;
  totalDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  grandTotal: number;
  effectivePaid: number;
  balanceDue: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseNonNegative(val: string): number {
  const parsed = Number.parseFloat(val);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

export function computePurchaseDraftSummary(
  items: DraftPurchaseLineItem[],
  billDiscountStr: string,
  gstType: GstType,
  paymentMode: PaymentMode,
  paidAmountStr: string,
  paidAmountTouched: boolean,
): ComputedPurchaseDraftSummary {
  const prelim = items.map((item) => {
    const qty = Math.max(parseNonNegative(item.quantity), 0);
    const unitCost = round2(parseNonNegative(item.unitCost));
    const taxRate = Math.min(round2(parseNonNegative(item.taxRate)), 100);
    const lineSubtotal = round2(qty * unitCost);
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
  const cappedBillDiscount = round2(
    Math.min(parseNonNegative(billDiscountStr), totalNetBefore),
  );

  let lastPositiveIdx = -1;
  for (let i = prelim.length - 1; i >= 0; i -= 1) {
    if (prelim[i].netBefore > 0) {
      lastPositiveIdx = i;
      break;
    }
  }

  let allocatedSoFar = 0;
  const lines: ComputedPurchaseDraftLine[] = prelim.map((l, idx) => {
    let allocatedBillDiscount = 0;
    if (cappedBillDiscount > 0 && totalNetBefore > 0 && l.netBefore > 0) {
      if (idx === lastPositiveIdx) {
        allocatedBillDiscount = round2(
          Math.min(Math.max(cappedBillDiscount - allocatedSoFar, 0), l.netBefore),
        );
      } else {
        allocatedBillDiscount = round2(
          Math.min(
            (cappedBillDiscount * l.netBefore) / totalNetBefore,
            l.netBefore,
          ),
        );
        allocatedSoFar = round2(allocatedSoFar + allocatedBillDiscount);
      }
    }
    const taxableAmount = round2(l.netBefore - allocatedBillDiscount);
    const taxAmount = round2((taxableAmount * l.taxRate) / 100);
    const lineTotal = round2(taxableAmount + taxAmount);

    return {
      lineSubtotal: l.lineSubtotal,
      lineDiscount: l.lineDiscount,
      allocatedBillDiscount,
      taxableAmount,
      taxAmount,
      lineTotal,
    };
  });

  const subtotal = round2(lines.reduce((s, l) => s + l.lineSubtotal, 0));
  const itemDiscountTotal = round2(
    lines.reduce((s, l) => s + l.lineDiscount, 0),
  );
  const totalDiscount = round2(itemDiscountTotal + cappedBillDiscount);
  const taxableAmount = round2(lines.reduce((s, l) => s + l.taxableAmount, 0));
  const taxAmount = round2(lines.reduce((s, l) => s + l.taxAmount, 0));
  const grandTotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));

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
  const trimmedPaid = paidAmountStr.trim();

  if (!paidAmountTouched && trimmedPaid === '') {
    effectivePaid = paymentMode === 'CREDIT' ? 0 : grandTotal;
  } else {
    const tendered = round2(parseNonNegative(trimmedPaid));
    effectivePaid = Math.min(tendered, grandTotal);
  }

  const balanceDue = round2(Math.max(0, grandTotal - effectivePaid));

  return {
    lines,
    subtotal,
    itemDiscountTotal,
    billDiscount: cappedBillDiscount,
    totalDiscount,
    taxableAmount,
    taxAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    grandTotal,
    effectivePaid,
    balanceDue,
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

export function buildStandalonePurchaseReceiptHtml(
  bill: PurchaseBillDetailRecord,
  format: 'a4' | 'thermal',
): string {
  const isThermal = format === 'thermal';
  const rowsHtml = bill.items
    .map((item, idx) => {
      const name = escapeHtml(item.product.name);
      const sku = escapeHtml(item.product.sku);
      const hsn = item.product.hsnCode
        ? ` · HSN ${escapeHtml(item.product.hsnCode)}`
        : '';
      const batchInfo = item.batchNumber
        ? `Batch: ${escapeHtml(item.batchNumber)}`
        : 'Batch: DEFAULT';
      const expiryInfo = item.expiryDate
        ? ` · Exp: ${escapeHtml(formatPurchaseDate(item.expiryDate))}`
        : '';

      if (isThermal) {
        return `
          <tr>
            <td style="padding:4px 0;vertical-align:top;">
              <div style="font-weight:600;">${name}</div>
              <div style="font-size:10px;color:#475569;">${formatQty(item.quantity)} ${escapeHtml(item.product.unit)} × ${formatINRDisplay(item.unitCost)} (GST ${Number.parseFloat(item.taxRate)}%)</div>
              <div style="font-size:10px;color:#64748b;">${batchInfo}${expiryInfo}</div>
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
            <div style="font-size:11px;color:#64748b;">${batchInfo}${expiryInfo}</div>
          </td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatQty(item.quantity)} ${escapeHtml(item.product.unit)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.unitCost)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.discountAmount)}</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${Number.parseFloat(item.taxRate)}%</td>
          <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${formatINRDisplay(item.lineTotal)}</td>
        </tr>`;
    })
    .join('');

  const gstLines =
    bill.taxType === 'INTER_STATE'
      ? `<tr><td style="padding:3px 0;color:#475569;">IGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(bill.igstAmount)}</td></tr>`
      : `<tr><td style="padding:3px 0;color:#475569;">CGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(bill.cgstAmount)}</td></tr>
         <tr><td style="padding:3px 0;color:#475569;">SGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(bill.sgstAmount)}</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Purchase Bill ${escapeHtml(bill.billNumber)} - LAKSHMI BILLING SUITE</title>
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
        <div style="font-size:${isThermal ? '15px' : '20px'};font-weight:700;margin-top:2px;">${escapeHtml(bill.business.name)}</div>
        <div style="font-size:11px;color:#475569;">Branch: ${escapeHtml(bill.branch.name)} (${escapeHtml(bill.branch.code)})</div>
        ${bill.business.gstin ? `<div style="font-size:11px;color:#475569;">GSTIN: ${escapeHtml(bill.business.gstin)}</div>` : ''}
      </div>
      <div style="${isThermal ? 'margin-top:8px;' : 'text-align:right;'}">
        <div style="font-size:${isThermal ? '13px' : '16px'};font-weight:700;">PURCHASE BILL</div>
        <div style="font-size:12px;font-weight:600;color:#0f172a;">${escapeHtml(bill.billNumber)}</div>
        ${bill.supplierInvoiceNumber ? `<div style="font-size:11px;color:#475569;">Supplier Inv: ${escapeHtml(bill.supplierInvoiceNumber)}</div>` : ''}
        <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(formatPurchaseDateTime(bill.billedAt))}</div>
        <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(bill.status)} · ${escapeHtml(getPaymentModeLabel(bill.paymentMode))}</div>
      </div>
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <div style="margin-bottom:14px;font-size:12px;">
      <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.05em;">Supplier</div>
      <div style="font-weight:600;margin-top:2px;">${escapeHtml(bill.supplier.name)}</div>
      ${bill.supplier.phone ? `<div style="color:#475569;">Phone: ${escapeHtml(bill.supplier.phone)}</div>` : ''}
      ${bill.supplier.gstin ? `<div style="color:#475569;">GSTIN: ${escapeHtml(bill.supplier.gstin)}</div>` : ''}
      ${bill.supplier.address ? `<div style="color:#475569;">${escapeHtml(bill.supplier.address)}</div>` : ''}
    </div>

    ${isThermal ? '<div class="divider"></div>' : ''}

    <table>
      ${
        isThermal
          ? `<thead><tr style="border-bottom:1px solid #cbd5e1;"><th style="text-align:left;padding:4px 0;font-size:11px;">Item</th><th style="text-align:right;padding:4px 0;font-size:11px;">Amt</th></tr></thead>`
          : `<thead><tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
               <th style="padding:8px;text-align:center;">#</th>
               <th style="padding:8px;text-align:left;">Item, Batch &amp; Expiry</th>
               <th style="padding:8px;text-align:right;">Qty</th>
               <th style="padding:8px;text-align:right;">Unit Cost</th>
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
        <tr><td style="padding:3px 0;color:#475569;">Subtotal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(bill.subtotal)}</td></tr>
        <tr><td style="padding:3px 0;color:#475569;">Discount</td><td style="padding:3px 0;text-align:right;">-${formatINRDisplay(bill.discountAmount)}</td></tr>
        ${gstLines}
        <tr style="border-top:1px solid #cbd5e1;font-size:14px;font-weight:700;">
          <td style="padding:8px 0 4px;">Grand Total</td>
          <td style="padding:8px 0 4px;text-align:right;">${formatINRDisplay(bill.totalAmount)}</td>
        </tr>
        <tr><td style="padding:2px 0;color:#15803d;">Paid</td><td style="padding:2px 0;text-align:right;color:#15803d;font-weight:600;">${formatINRDisplay(bill.paidAmount)}</td></tr>
        <tr><td style="padding:2px 0;color:#b45309;">Balance Due</td><td style="padding:2px 0;text-align:right;color:#b45309;font-weight:600;">${formatINRDisplay(bill.balanceDue)}</td></tr>
      </tbody>
    </table>

    ${bill.notes ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:11px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(bill.notes)}</div>` : ''}
    <div style="margin-top:18px;text-align:center;font-size:11px;color:#64748b;">Recorded with LAKSHMI BILLING SUITE.</div>
  </div>
</body>
</html>`;
}
