import type { BadgeTone } from '@pl/ui';
import {
  formatINRDisplay,
  type DeliveryChallanDetailRecord,
  type DeliveryChallanReason,
  type DeliveryChallanStatus,
  type GstType,
  type ProformaDetailRecord,
  type ProformaStatus,
  type QuotationDetailRecord,
  type QuotationStatus,
} from '@/lib/api-client';

export interface StatusStyleMeta {
  label: string;
  tone: BadgeTone;
  badgeClass: string;
}

export const QUOTATION_STATUS_STYLES: Record<QuotationStatus, StatusStyleMeta> = {
  DRAFT: {
    label: 'Draft',
    tone: 'neutral',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  SENT: {
    label: 'Sent',
    tone: 'blue',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  ACCEPTED: {
    label: 'Accepted',
    tone: 'green',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  REJECTED: {
    label: 'Rejected',
    tone: 'red',
    badgeClass: 'border-red-200 bg-red-50 text-red-700',
  },
  EXPIRED: {
    label: 'Expired',
    tone: 'amber',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  CONVERTED: {
    label: 'Converted',
    tone: 'purple',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-700',
  },
  CANCELLED: {
    label: 'Cancelled',
    tone: 'neutral',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-500 line-through',
  },
};

export const PROFORMA_STATUS_STYLES: Record<ProformaStatus, StatusStyleMeta> = {
  DRAFT: {
    label: 'Draft',
    tone: 'neutral',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  ISSUED: {
    label: 'Issued',
    tone: 'brand',
    badgeClass: 'border-orange-200 bg-orange-50 text-orange-700',
  },
  CANCELLED: {
    label: 'Cancelled',
    tone: 'neutral',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-500 line-through',
  },
};

export const CHALLAN_STATUS_STYLES: Record<DeliveryChallanStatus, StatusStyleMeta> = {
  PENDING: {
    label: 'Pending',
    tone: 'amber',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  PARTIALLY_DELIVERED: {
    label: 'Partially Delivered',
    tone: 'blue',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700',
  },
  DELIVERED: {
    label: 'Delivered',
    tone: 'green',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  CANCELLED: {
    label: 'Cancelled',
    tone: 'neutral',
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-500 line-through',
  },
};

export const CHALLAN_REASON_LABELS: Record<DeliveryChallanReason, string> = {
  SALES_DELIVERY: 'Sales Delivery',
  SUPPLY_ON_APPROVAL: 'Supply on Approval',
  JOB_WORK: 'Job Work',
  STOCK_TRANSFER: 'Stock Transfer',
  DEMO_SAMPLE: 'Demo / Sample',
  OTHER: 'Other',
};

export const CHALLAN_REASON_OPTIONS: Array<{
  value: DeliveryChallanReason;
  label: string;
}> = [
  { value: 'SALES_DELIVERY', label: 'Sales Delivery' },
  { value: 'SUPPLY_ON_APPROVAL', label: 'Supply on Approval' },
  { value: 'JOB_WORK', label: 'Job Work' },
  { value: 'STOCK_TRANSFER', label: 'Stock Transfer' },
  { value: 'DEMO_SAMPLE', label: 'Demo / Sample' },
  { value: 'OTHER', label: 'Other' },
];

export function formatDocDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDocDateTime(iso: string | null | undefined): string {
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

export function formatDocQty(value: string | number): string {
  const num = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(num)) return '0';
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(3).replace(/\.?0+$/, '');
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function generateChallanIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `dc-del-${crypto.randomUUID()}`;
  }
  return `dc-del-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface SalesDocDraftLine {
  productId: string;
  sku: string;
  name: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxRate: string;
  description?: string;
}

export interface ComputedSalesDocTotals {
  subtotal: number;
  itemDiscountTotal: number;
  invoiceDiscount: number;
  totalDiscount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
  roundOff: number;
  grandTotal: number;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function parseNonNeg(val: string): number {
  const n = Number.parseFloat(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function computeSalesDocTotals(
  lines: SalesDocDraftLine[],
  invoiceDiscountStr: string,
  gstType: GstType,
  applyRoundOff: boolean,
): ComputedSalesDocTotals {
  const prelim = lines.map((item) => {
    const qty = parseNonNeg(item.quantity);
    const price = round2(parseNonNeg(item.unitPrice));
    const taxRate = Math.min(round2(parseNonNeg(item.taxRate)), 100);
    const lineSub = round2(qty * price);
    const lineDisc = round2(Math.min(parseNonNeg(item.discountAmount), lineSub));
    const netBefore = round2(lineSub - lineDisc);
    return { lineSub, lineDisc, netBefore, taxRate };
  });

  const totalNetBefore = round2(prelim.reduce((acc, l) => acc + l.netBefore, 0));
  const invoiceDiscount = round2(
    Math.min(parseNonNeg(invoiceDiscountStr), totalNetBefore),
  );

  let lastPosIdx = -1;
  for (let i = prelim.length - 1; i >= 0; i -= 1) {
    if (prelim[i].netBefore > 0) {
      lastPosIdx = i;
      break;
    }
  }

  let allocated = 0;
  let taxableAmount = 0;
  let taxAmount = 0;

  prelim.forEach((l, idx) => {
    let alloc = 0;
    if (invoiceDiscount > 0 && totalNetBefore > 0 && l.netBefore > 0) {
      if (idx === lastPosIdx) {
        alloc = round2(Math.min(Math.max(invoiceDiscount - allocated, 0), l.netBefore));
      } else {
        alloc = round2(Math.min((invoiceDiscount * l.netBefore) / totalNetBefore, l.netBefore));
        allocated = round2(allocated + alloc);
      }
    }
    const lineTaxable = round2(l.netBefore - alloc);
    const lineTax = round2((lineTaxable * l.taxRate) / 100);
    taxableAmount = round2(taxableAmount + lineTaxable);
    taxAmount = round2(taxAmount + lineTax);
  });

  const subtotal = round2(prelim.reduce((acc, l) => acc + l.lineSub, 0));
  const itemDiscountTotal = round2(prelim.reduce((acc, l) => acc + l.lineDisc, 0));
  const totalDiscount = round2(itemDiscountTotal + invoiceDiscount);

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  if (gstType === 'INTER_STATE') {
    igstAmount = taxAmount;
  } else {
    cgstAmount = round2(taxAmount / 2);
    sgstAmount = round2(taxAmount - cgstAmount);
  }

  const rawTotal = round2(taxableAmount + taxAmount);
  const finalTotal = applyRoundOff ? Math.round(rawTotal) : rawTotal;
  const roundOff = round2(finalTotal - rawTotal);

  return {
    subtotal,
    itemDiscountTotal,
    invoiceDiscount,
    totalDiscount,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    taxAmount,
    roundOff,
    grandTotal: finalTotal,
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

export type PrintableSalesDocument =
  | { kind: 'quotation'; data: QuotationDetailRecord }
  | { kind: 'proforma'; data: ProformaDetailRecord }
  | { kind: 'challan'; data: DeliveryChallanDetailRecord };

export function buildPrintableSalesDocumentHtml(doc: PrintableSalesDocument): string {
  const isProforma = doc.kind === 'proforma';
  const isChallan = doc.kind === 'challan';

  const docTitle =
    doc.kind === 'quotation'
      ? 'QUOTATION / ESTIMATE'
      : doc.kind === 'proforma'
        ? 'PROFORMA INVOICE'
        : 'DELIVERY CHALLAN';

  const docNumber =
    doc.kind === 'quotation'
      ? doc.data.quotationNumber
      : doc.kind === 'proforma'
        ? doc.data.proformaNumber
        : doc.data.challanNumber;

  const docDate =
    doc.kind === 'challan'
      ? formatDocDateTime(doc.data.challanDate)
      : formatDocDateTime(doc.data.issuedAt);

  const business = doc.data.business;
  const branch = doc.data.branch;
  const customer = doc.data.customer;

  const proformaBanner = isProforma
    ? `<div style="background:#fff7ed;border:2px solid #ea580c;color:#9a3412;padding:10px 14px;border-radius:8px;margin-bottom:16px;text-align:center;">
         <div style="font-size:14px;font-weight:800;letter-spacing:0.06em;">PROFORMA INVOICE — NOT A TAX INVOICE</div>
         <div style="font-size:11px;margin-top:2px;">This document is for estimate / advance payment reference only. No accounting, GST liability, or inventory impact.</div>
       </div>`
    : '';

  const watermarkCss = isProforma
    ? `.watermark { position: fixed; top: 45%; left: 50%; transform: translate(-50%, -50%) rotate(-32deg); font-size: 44px; font-weight: 800; color: rgba(234, 88, 12, 0.08); white-space: nowrap; pointer-events: none; z-index: 0; }`
    : '';

  let metaRows = '';
  if (doc.kind === 'quotation') {
    metaRows = `
      <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(QUOTATION_STATUS_STYLES[doc.data.status].label)}</div>
      ${doc.data.validUntil ? `<div style="font-size:11px;color:#475569;">Valid Until: ${escapeHtml(formatDocDate(doc.data.validUntil))}</div>` : ''}
      ${doc.data.convertedInvoice ? `<div style="font-size:11px;color:#6d28d9;font-weight:600;">Converted Invoice: ${escapeHtml(doc.data.convertedInvoice.invoiceNumber)}</div>` : ''}
    `;
  } else if (doc.kind === 'proforma') {
    metaRows = `
      <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(PROFORMA_STATUS_STYLES[doc.data.status].label)}</div>
      ${doc.data.validUntil ? `<div style="font-size:11px;color:#475569;">Valid Until: ${escapeHtml(formatDocDate(doc.data.validUntil))}</div>` : ''}
      ${doc.data.quotation ? `<div style="font-size:11px;color:#475569;">Ref Quotation: ${escapeHtml(doc.data.quotation.quotationNumber)}</div>` : ''}
    `;
  } else {
    metaRows = `
      <div style="font-size:11px;color:#475569;">Status: ${escapeHtml(CHALLAN_STATUS_STYLES[doc.data.status].label)}</div>
      <div style="font-size:11px;color:#475569;">Reason: ${escapeHtml(CHALLAN_REASON_LABELS[doc.data.reason])}</div>
      ${doc.data.quotation ? `<div style="font-size:11px;color:#475569;">Ref Quotation: ${escapeHtml(doc.data.quotation.quotationNumber)}</div>` : ''}
      ${doc.data.salesInvoice ? `<div style="font-size:11px;color:#475569;">Ref Invoice: ${escapeHtml(doc.data.salesInvoice.invoiceNumber)}</div>` : ''}
    `;
  }

  let transportSection = '';
  if (isChallan) {
    const c = doc.data;
    transportSection = `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:11px;">
        <div>
          <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;margin-bottom:4px;">Delivery Address</div>
          <div style="color:#0f172a;">${escapeHtml(c.deliveryAddress || c.customer.address || 'Not specified')}</div>
        </div>
        <div>
          <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;margin-bottom:4px;">Transport &amp; Logistics</div>
          <div>Mode: <strong>${escapeHtml(c.transportMode || '—')}</strong></div>
          <div>Vehicle No: <strong>${escapeHtml(c.vehicleNumber || '—')}</strong></div>
          <div>Transporter: <strong>${escapeHtml(c.transporterName || '—')}</strong></div>
          <div>LR / GR No: <strong>${escapeHtml(c.lrNumber || '—')}</strong></div>
        </div>
      </div>`;
  }

  let tableHtml = '';
  let totalsHtml = '';
  let extraHistoryHtml = '';

  if (doc.kind === 'challan') {
    const c = doc.data;
    const rows = c.items
      .map(
        (item, idx) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(item.description || item.product.name)}</div>
          <div style="font-size:11px;color:#64748b;">SKU: ${escapeHtml(item.product.sku)}${item.product.hsnCode ? ` · HSN ${escapeHtml(item.product.hsnCode)}` : ''}</div>
        </td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatDocQty(item.orderedQuantity)} ${escapeHtml(item.product.unit)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;color:#15803d;">${formatDocQty(item.deliveredQuantity)} ${escapeHtml(item.product.unit)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;color:#b45309;">${formatDocQty(item.remainingQuantity)} ${escapeHtml(item.product.unit)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.unitPrice)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${formatINRDisplay(item.lineTotal)}</td>
      </tr>`,
      )
      .join('');

    tableHtml = `
      <table>
        <thead>
          <tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
            <th style="padding:8px;text-align:center;">#</th>
            <th style="padding:8px;text-align:left;">Item &amp; HSN</th>
            <th style="padding:8px;text-align:right;">Ordered</th>
            <th style="padding:8px;text-align:right;">Delivered</th>
            <th style="padding:8px;text-align:right;">Pending</th>
            <th style="padding:8px;text-align:right;">Rate</th>
            <th style="padding:8px;text-align:right;">Value</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;

    const totalVal = c.items.reduce(
      (sum, item) => sum + (Number.parseFloat(item.lineTotal) || 0),
      0,
    );
    totalsHtml = `
      <table style="width:320px;margin-left:auto;margin-top:16px;font-size:12px;">
        <tbody>
          <tr style="border-top:1px solid #cbd5e1;font-size:14px;font-weight:700;">
            <td style="padding:8px 0;">Estimated Goods Value</td>
            <td style="padding:8px 0;text-align:right;">${formatINRDisplay(totalVal)}</td>
          </tr>
        </tbody>
      </table>`;

    if (c.dispatches.length > 0) {
      const dispatchRows = c.dispatches
        .map(
          (d, idx) => `
          <div style="padding:6px 8px;border-bottom:1px solid #e5e7eb;font-size:11px;">
            <strong>Dispatch #${idx + 1}</strong> · ${escapeHtml(formatDocDateTime(d.dispatchedAt))}
            ${d.notes ? ` · ${escapeHtml(d.notes)}` : ''}
            <div style="color:#475569;margin-top:2px;">
              ${(d.itemsSnapshot || [])
                .map((s) => `${escapeHtml(s.productName)}: ${formatDocQty(s.quantity)}`)
                .join(' | ')}
            </div>
          </div>`,
        )
        .join('');
      extraHistoryHtml = `
        <div style="margin-top:16px;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
          <div style="background:#f8fafc;padding:6px 10px;font-size:11px;font-weight:700;color:#475569;">DISPATCH HISTORY (${c.dispatches.length})</div>
          ${dispatchRows}
        </div>`;
    }
  } else {
    const d = doc.data;
    const rows = d.items
      .map(
        (item, idx) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:center;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;">
          <div style="font-weight:600;color:#0f172a;">${escapeHtml(item.description || item.product.name)}</div>
          <div style="font-size:11px;color:#64748b;">SKU: ${escapeHtml(item.product.sku)}${item.product.hsnCode ? ` · HSN ${escapeHtml(item.product.hsnCode)}` : ''}</div>
        </td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatDocQty(item.quantity)} ${escapeHtml(item.product.unit)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.unitPrice)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatINRDisplay(item.discountAmount)}</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;">${Number.parseFloat(item.taxRate)}%</td>
        <td style="padding:8px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600;">${formatINRDisplay(item.lineTotal)}</td>
      </tr>`,
      )
      .join('');

    tableHtml = `
      <table>
        <thead>
          <tr style="background:#f8fafc;border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;font-size:11px;color:#475569;">
            <th style="padding:8px;text-align:center;">#</th>
            <th style="padding:8px;text-align:left;">Item &amp; HSN</th>
            <th style="padding:8px;text-align:right;">Qty</th>
            <th style="padding:8px;text-align:right;">Rate</th>
            <th style="padding:8px;text-align:right;">Disc</th>
            <th style="padding:8px;text-align:right;">GST</th>
            <th style="padding:8px;text-align:right;">Total</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>`;

    const gstLines =
      d.gstType === 'INTER_STATE'
        ? `<tr><td style="padding:3px 0;color:#475569;">IGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(d.igstAmount)}</td></tr>`
        : `<tr><td style="padding:3px 0;color:#475569;">CGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(d.cgstAmount)}</td></tr>
           <tr><td style="padding:3px 0;color:#475569;">SGST</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(d.sgstAmount)}</td></tr>`;

    totalsHtml = `
      <table style="width:320px;margin-left:auto;margin-top:16px;font-size:12px;">
        <tbody>
          <tr><td style="padding:3px 0;color:#475569;">Subtotal</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(d.subtotal)}</td></tr>
          <tr><td style="padding:3px 0;color:#475569;">Discount</td><td style="padding:3px 0;text-align:right;">-${formatINRDisplay(d.discountAmount)}</td></tr>
          <tr><td style="padding:3px 0;color:#475569;">Taxable Value</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(d.taxableAmount)}</td></tr>
          ${gstLines}
          ${Number.parseFloat(d.roundOff) !== 0 ? `<tr><td style="padding:3px 0;color:#475569;">Round Off</td><td style="padding:3px 0;text-align:right;">${formatINRDisplay(d.roundOff)}</td></tr>` : ''}
          <tr style="border-top:1px solid #cbd5e1;font-size:14px;font-weight:700;">
            <td style="padding:8px 0 4px;">Grand Total</td>
            <td style="padding:8px 0 4px;text-align:right;">${formatINRDisplay(d.totalAmount)}</td>
          </tr>
        </tbody>
      </table>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)} ${escapeHtml(docNumber)} - LAKSHMI BILLING SUITE</title>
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
      position: relative;
      margin: 0 auto;
      max-width: 210mm;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 28px;
      background: #ffffff;
      z-index: 1;
    }
    table { width: 100%; border-collapse: collapse; }
    ${watermarkCss}
    @media print {
      body { padding: 0; }
      .sheet { border: none; padding: 0; }
    }
  </style>
</head>
<body>
  ${isProforma ? '<div class="watermark">PROFORMA INVOICE — NOT A TAX INVOICE</div>' : ''}
  <div class="sheet">
    ${proformaBanner}
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #f97316;padding-bottom:16px;margin-bottom:16px;">
      <div>
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#f97316;">LAKSHMI BILLING SUITE</div>
        <div style="font-size:20px;font-weight:700;margin-top:2px;">${escapeHtml(business.name)}</div>
        <div style="font-size:11px;color:#475569;">Branch: ${escapeHtml(branch.name)} (${escapeHtml(branch.code)})</div>
        ${business.gstin ? `<div style="font-size:11px;color:#475569;">GSTIN: ${escapeHtml(business.gstin)}</div>` : ''}
      </div>
      <div style="text-align:right;">
        <div style="font-size:16px;font-weight:700;">${escapeHtml(docTitle)}</div>
        <div style="font-size:13px;font-weight:700;color:#0f172a;">${escapeHtml(docNumber)}</div>
        <div style="font-size:11px;color:#475569;">Date: ${escapeHtml(docDate)}</div>
        ${metaRows}
      </div>
    </div>

    <div style="margin-bottom:14px;font-size:12px;">
      <div style="font-weight:700;color:#475569;text-transform:uppercase;font-size:10px;letter-spacing:0.05em;">Customer</div>
      <div style="font-weight:600;margin-top:2px;">${escapeHtml(customer.name)}</div>
      ${customer.phone ? `<div style="color:#475569;">Phone: ${escapeHtml(customer.phone)}</div>` : ''}
      ${customer.gstin ? `<div style="color:#475569;">GSTIN: ${escapeHtml(customer.gstin)}</div>` : ''}
      ${customer.address ? `<div style="color:#475569;">${escapeHtml(customer.address)}</div>` : ''}
    </div>

    ${transportSection}
    ${tableHtml}
    ${totalsHtml}
    ${extraHistoryHtml}

    ${doc.data.notes ? `<div style="margin-top:14px;padding-top:10px;border-top:1px solid #e5e7eb;font-size:11px;color:#475569;"><strong>Notes:</strong> ${escapeHtml(doc.data.notes)}</div>` : ''}
    ${doc.data.termsAndConditions ? `<div style="margin-top:8px;font-size:11px;color:#475569;"><strong>Terms &amp; Conditions:</strong> ${escapeHtml(doc.data.termsAndConditions)}</div>` : ''}
    <div style="margin-top:20px;text-align:center;font-size:11px;color:#64748b;">Powered by LAKSHMI BILLING SUITE</div>
  </div>
</body>
</html>`;
}

export function downloadHtmlDocument(html: string, filename: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
