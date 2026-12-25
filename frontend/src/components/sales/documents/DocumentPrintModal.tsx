'use client';

import { Badge, Button } from '@pl/ui';
import {
  AlertTriangle,
  Download,
  ExternalLink,
  Printer,
  Truck,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { formatINRDisplay } from '@/lib/api-client';
import {
  buildPrintableSalesDocumentHtml,
  CHALLAN_REASON_LABELS,
  CHALLAN_STATUS_STYLES,
  downloadHtmlDocument,
  formatDocDate,
  formatDocDateTime,
  formatDocQty,
  PROFORMA_STATUS_STYLES,
  QUOTATION_STATUS_STYLES,
  type PrintableSalesDocument,
} from './sales-documents-helpers';

export interface DocumentPrintModalProps {
  doc: PrintableSalesDocument | null;
  onClose: () => void;
}

export function DocumentPrintModal({ doc, onClose }: DocumentPrintModalProps) {
  if (!doc) return null;

  const isProforma = doc.kind === 'proforma';
  const isChallan = doc.kind === 'challan';
  const isQuotation = doc.kind === 'quotation';

  const docTitle = isQuotation
    ? 'QUOTATION / ESTIMATE'
    : isProforma
      ? 'PROFORMA INVOICE'
      : 'DELIVERY CHALLAN';

  const docNumber = isQuotation
    ? doc.data.quotationNumber
    : isProforma
      ? doc.data.proformaNumber
      : doc.data.challanNumber;

  const statusMeta = isQuotation
    ? QUOTATION_STATUS_STYLES[doc.data.status]
    : isProforma
      ? PROFORMA_STATUS_STYLES[doc.data.status]
      : CHALLAN_STATUS_STYLES[doc.data.status];

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const handleDownloadHtml = () => {
    const html = buildPrintableSalesDocumentHtml(doc);
    const safeName = docNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
    downloadHtmlDocument(html, `${safeName}.html`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${docTitle} ${docNumber} Preview`}
      data-testid="document-print-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6 print:static print:bg-transparent print:p-0"
    >
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          [data-print-sheet="true"],
          [data-print-sheet="true"] * {
            visibility: visible;
          }
          [data-print-sheet="true"] {
            position: absolute;
            inset: 0;
            width: 100%;
            margin: 0;
            padding: 0;
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>

      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Modal Toolbar (hidden on print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-[#121212] px-4 py-3 text-white print:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="truncate text-sm font-bold">{docNumber}</span>
            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={handleDownloadHtml}
              className="border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download HTML</span>
            </Button>
            <Button
              variant="primary"
              onClick={handlePrint}
              className="bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print A4</span>
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="rounded-md p-1.5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="flex-1 overflow-y-auto bg-[#F8FAFC] p-4 sm:p-6 print:overflow-visible print:bg-white print:p-0">
          <div
            data-print-sheet="true"
            className="relative mx-auto max-w-[210mm] overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-8 print:rounded-none print:border-0 print:p-2 print:shadow-none"
          >
            {/* Proforma Watermark */}
            {isProforma && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden select-none"
              >
                <span className="-rotate-25 text-center text-2xl font-black tracking-widest text-orange-500/10 sm:text-4xl">
                  PROFORMA INVOICE — NOT A TAX INVOICE
                </span>
              </div>
            )}

            <div className="relative z-10 space-y-5">
              {/* Proforma Mandatory Non-Tax-Invoice Banner */}
              {isProforma && (
                <div
                  data-testid="proforma-not-tax-invoice-banner"
                  className="rounded-lg border-2 border-[#EA580C] bg-[#FFF7ED] px-4 py-3 text-center"
                >
                  <div className="flex items-center justify-center gap-2 text-sm font-extrabold tracking-wide text-[#9A3412]">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[#EA580C]" />
                    <span>PROFORMA INVOICE — NOT A TAX INVOICE</span>
                  </div>
                  <p className="mt-1 text-xs text-[#9A3412]/90">
                    For estimate &amp; advance payment reference only. No accounting ledger,
                    GST liability, or warehouse inventory impact.
                  </p>
                </div>
              )}

              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#F97316] pb-4">
                <div>
                  <p className="text-[11px] font-bold tracking-widest text-[#F97316]">
                    LAKSHMI BILLING SUITE
                  </p>
                  <h2 className="mt-0.5 text-lg font-bold text-slate-900 sm:text-xl">
                    {doc.data.business.name}
                  </h2>
                  {doc.data.business.legalName &&
                    doc.data.business.legalName !== doc.data.business.name && (
                      <p className="text-xs text-slate-500">
                        {doc.data.business.legalName}
                      </p>
                    )}
                  <p className="mt-1 text-xs text-slate-600">
                    Branch: {doc.data.branch.name} ({doc.data.branch.code})
                  </p>
                  {doc.data.business.gstin && (
                    <p className="text-xs text-slate-600">
                      GSTIN: {doc.data.business.gstin}
                    </p>
                  )}
                </div>

                <div className="text-left sm:text-right">
                  <p className="text-sm font-extrabold tracking-wide text-slate-900">
                    {docTitle}
                  </p>
                  <p className="mt-0.5 text-base font-bold text-[#EA580C]">
                    {docNumber}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">
                    Date:{' '}
                    {isChallan
                      ? formatDocDateTime(doc.data.challanDate)
                      : formatDocDateTime(doc.data.issuedAt)}
                  </p>
                  {!isChallan && doc.data.validUntil && (
                    <p className="text-xs text-slate-600">
                      Valid Until: {formatDocDate(doc.data.validUntil)}
                    </p>
                  )}
                  {isProforma && doc.data.quotation && (
                    <p className="text-xs text-slate-600">
                      Ref Quotation: {doc.data.quotation.quotationNumber}
                    </p>
                  )}
                  {isChallan && (
                    <p className="text-xs text-slate-600">
                      Reason: {CHALLAN_REASON_LABELS[doc.data.reason]}
                    </p>
                  )}
                  {isQuotation && doc.data.convertedInvoice && (
                    <div className="mt-1.5 print:hidden">
                      <Link
                        href={`/sales/${doc.data.convertedInvoice.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700 hover:bg-violet-100"
                      >
                        <span>Invoice: {doc.data.convertedInvoice.invoiceNumber}</span>
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  )}
                </div>
              </div>

              {/* Customer & Logistics Info */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                  <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                    Customer Details
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    {doc.data.customer.name}
                  </p>
                  {doc.data.customer.phone && (
                    <p className="text-slate-600">Phone: {doc.data.customer.phone}</p>
                  )}
                  {doc.data.customer.gstin && (
                    <p className="text-slate-600">GSTIN: {doc.data.customer.gstin}</p>
                  )}
                  {doc.data.customer.address && (
                    <p className="mt-0.5 text-slate-600">
                      {doc.data.customer.address}
                    </p>
                  )}
                </div>

                {isChallan ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                      <Truck className="h-3.5 w-3.5 text-[#F97316]" />
                      <span>Delivery &amp; Transport</span>
                    </div>
                    <p className="mt-1 text-slate-700">
                      <span className="font-medium text-slate-500">Address:</span>{' '}
                      {doc.data.deliveryAddress || doc.data.customer.address || '—'}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-medium text-slate-500">Mode:</span>{' '}
                      {doc.data.transportMode || '—'} ·{' '}
                      <span className="font-medium text-slate-500">Vehicle:</span>{' '}
                      {doc.data.vehicleNumber || '—'}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-medium text-slate-500">Transporter:</span>{' '}
                      {doc.data.transporterName || '—'} ·{' '}
                      <span className="font-medium text-slate-500">LR No:</span>{' '}
                      {doc.data.lrNumber || '—'}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      Warehouse Inventory Deduction:{' '}
                      <strong className="text-slate-700">
                        {doc.data.affectInventory ? 'Enabled' : 'Disabled'}
                      </strong>
                    </p>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
                    <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                      Tax &amp; Document Info
                    </p>
                    <p className="mt-1 text-slate-700">
                      <span className="font-medium text-slate-500">GST Type:</span>{' '}
                      {doc.data.gstType === 'INTER_STATE'
                        ? 'Inter-State (IGST)'
                        : 'Intra-State (CGST + SGST)'}
                    </p>
                    <p className="text-slate-700">
                      <span className="font-medium text-slate-500">Status:</span>{' '}
                      {statusMeta.label}
                    </p>
                    {isQuotation && doc.data.warehouse && (
                      <p className="text-slate-700">
                        <span className="font-medium text-slate-500">Warehouse:</span>{' '}
                        {doc.data.warehouse.name} ({doc.data.warehouse.code})
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Line Items Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                {isChallan ? (
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-center">#</th>
                        <th className="px-3 py-2">Item &amp; HSN</th>
                        <th className="px-3 py-2 text-right">Ordered</th>
                        <th className="px-3 py-2 text-right">Delivered</th>
                        <th className="px-3 py-2 text-right">Pending</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {doc.data.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 text-center text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-semibold text-slate-900">
                              {item.description || item.product.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              SKU: {item.product.sku}
                              {item.product.hsnCode
                                ? ` · HSN ${item.product.hsnCode}`
                                : ''}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatDocQty(item.orderedQuantity)} {item.product.unit}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                            {formatDocQty(item.deliveredQuantity)} {item.product.unit}
                          </td>
                          <td className="px-3 py-2 text-right font-medium text-amber-700">
                            {formatDocQty(item.remainingQuantity)} {item.product.unit}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatINRDisplay(item.unitPrice)}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-900">
                            {formatINRDisplay(item.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <tr>
                        <th className="px-3 py-2 text-center">#</th>
                        <th className="px-3 py-2">Item &amp; HSN</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Rate</th>
                        <th className="px-3 py-2 text-right">Disc</th>
                        <th className="px-3 py-2 text-right">GST</th>
                        <th className="px-3 py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {doc.data.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 text-center text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2">
                            <p className="font-semibold text-slate-900">
                              {item.description || item.product.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              SKU: {item.product.sku}
                              {item.product.hsnCode
                                ? ` · HSN ${item.product.hsnCode}`
                                : ''}
                            </p>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatDocQty(item.quantity)} {item.product.unit}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatINRDisplay(item.unitPrice)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatINRDisplay(item.discountAmount)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {Number.parseFloat(item.taxRate)}%
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-slate-900">
                            {formatINRDisplay(item.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Totals Summary */}
              {!isChallan ? (
                <div className="flex justify-end">
                  <div className="w-full max-w-xs space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs tabular-nums">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span>{formatINRDisplay(doc.data.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Discount</span>
                      <span>-{formatINRDisplay(doc.data.discountAmount)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Taxable Value</span>
                      <span>{formatINRDisplay(doc.data.taxableAmount)}</span>
                    </div>
                    {doc.data.gstType === 'INTER_STATE' ? (
                      <div className="flex justify-between text-slate-600">
                        <span>IGST</span>
                        <span>{formatINRDisplay(doc.data.igstAmount)}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between text-slate-600">
                          <span>CGST</span>
                          <span>{formatINRDisplay(doc.data.cgstAmount)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>SGST</span>
                          <span>{formatINRDisplay(doc.data.sgstAmount)}</span>
                        </div>
                      </>
                    )}
                    {Number.parseFloat(doc.data.roundOff) !== 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Round Off</span>
                        <span>{formatINRDisplay(doc.data.roundOff)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
                      <span>Grand Total</span>
                      <span>{formatINRDisplay(doc.data.totalAmount)}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end">
                  <div className="w-full max-w-xs rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs tabular-nums">
                    <div className="flex justify-between text-sm font-bold text-slate-900">
                      <span>Estimated Goods Value</span>
                      <span>
                        {formatINRDisplay(
                          doc.data.items.reduce(
                            (sum, i) => sum + (Number.parseFloat(i.lineTotal) || 0),
                            0,
                          ),
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Challan Dispatch History */}
              {isChallan && doc.data.dispatches.length > 0 && (
                <div className="rounded-lg border border-slate-200">
                  <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold tracking-wider text-slate-600 uppercase">
                    Dispatch History ({doc.data.dispatches.length})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {doc.data.dispatches.map((dispatch, idx) => (
                      <div key={dispatch.id} className="px-3 py-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">
                            Dispatch #{idx + 1} · {formatDocDateTime(dispatch.dispatchedAt)}
                          </span>
                          {dispatch.notes && (
                            <span className="text-slate-500">{dispatch.notes}</span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-600">
                          {(dispatch.itemsSnapshot || []).map((snap) => (
                            <span
                              key={`${dispatch.id}-${snap.challanItemId}`}
                              className="rounded bg-slate-100 px-2 py-0.5"
                            >
                              {snap.productName}: <strong>{formatDocQty(snap.quantity)}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Quotation Status History */}
              {isQuotation && doc.data.statusHistory.length > 0 && (
                <div className="rounded-lg border border-slate-200">
                  <div className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold tracking-wider text-slate-600 uppercase">
                    Status History
                  </div>
                  <div className="divide-y divide-slate-100">
                    {doc.data.statusHistory.map((entry, idx) => (
                      <div
                        key={`${entry.status}-${entry.at}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-800">
                            {entry.status}
                          </span>
                          {entry.reason && (
                            <span className="text-slate-500">— {entry.reason}</span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500">
                          {formatDocDateTime(entry.at)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Notes & Terms */}
              {(doc.data.notes || doc.data.termsAndConditions) && (
                <div className="space-y-2 border-t border-slate-200 pt-3 text-xs text-slate-600">
                  {doc.data.notes && (
                    <p>
                      <strong className="text-slate-800">Notes:</strong> {doc.data.notes}
                    </p>
                  )}
                  {doc.data.termsAndConditions && (
                    <p>
                      <strong className="text-slate-800">Terms &amp; Conditions:</strong>{' '}
                      {doc.data.termsAndConditions}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
