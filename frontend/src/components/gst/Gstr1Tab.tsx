'use client';

import { Badge, Button, Card } from '@pl/ui';
import { Download, ExternalLink, Printer, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  downloadGstr1Export,
  formatINRDisplay,
  getGstr1Report,
  type Gstr1Report,
} from '@/lib/api-client';
import { formatGstDate } from './gst-helpers';

type Gstr1SectionKey =
  | 'b2b'
  | 'b2cLarge'
  | 'b2cOthers'
  | 'cdnr'
  | 'exports'
  | 'nilExempt'
  | 'hsn'
  | 'documents';

export interface Gstr1TabProps {
  isAuthenticated: boolean;
  periodKey: string;
  branchId?: string;
}

export function Gstr1Tab({
  isAuthenticated,
  periodKey,
  branchId,
}: Gstr1TabProps) {
  const [report, setReport] = useState<Gstr1Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<Gstr1SectionKey>('b2b');

  const loadReport = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getGstr1Report({ periodKey, branchId });
      setReport(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load GSTR-1 report',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, periodKey, branchId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    setError(null);
    try {
      await downloadGstr1Export({ periodKey, branchId, format });
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : `Failed to export ${format}`,
      );
    } finally {
      setExporting(null);
    }
  };

  if (!isAuthenticated) {
    return (
      <Card className="p-6 text-center text-sm text-slate-600">
        Sign in to generate and export GSTR-1 outward supply tables for{' '}
        <span className="font-semibold text-slate-900">{periodKey}</span>.
      </Card>
    );
  }

  const sections: Array<{
    key: Gstr1SectionKey;
    label: string;
    count?: number;
  }> = [
    { key: 'b2b', label: 'B2B Invoices', count: report?.b2b.length ?? 0 },
    {
      key: 'b2cLarge',
      label: 'B2C Large',
      count: report?.b2cLarge.length ?? 0,
    },
    {
      key: 'b2cOthers',
      label: 'B2C Others',
      count: report?.b2cOthers.length ?? 0,
    },
    {
      key: 'cdnr',
      label: 'Credit/Debit Notes (CDNR)',
      count: report?.cdnr.length ?? 0,
    },
    { key: 'exports', label: 'Exports', count: report?.exports.length ?? 0 },
    { key: 'nilExempt', label: 'Nil / Exempt / Non-GST' },
    {
      key: 'hsn',
      label: 'HSN Summary',
      count: report?.hsnSummary.length ?? 0,
    },
    {
      key: 'documents',
      label: 'Document Summary',
      count: report?.documentSummary.length ?? 0,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            GSTR-1 — Details of Outward Supplies
          </h2>
          <p className="text-xs text-slate-500">
            Period: <span className="font-medium text-slate-700">{periodKey}</span>
            {report?.fromDate && report?.toDate
              ? ` (${formatGstDate(report.fromDate)} – ${formatGstDate(report.toDate)})`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => void handleExport('xlsx')}
            disabled={exporting !== null || loading}
            className="text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting === 'xlsx' ? 'Exporting...' : 'Export .xlsx'}</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => void handleExport('csv')}
            disabled={exporting !== null || loading}
            className="text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{exporting === 'csv' ? 'Exporting...' : 'Export .csv'}</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => window.print()}
            className="text-xs"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => void loadReport()}
            disabled={loading}
            className="text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Taxable Value</p>
          <p className="tabular-nums mt-1 text-base font-bold text-slate-900">
            {formatINRDisplay(report?.summary?.totalTaxableValue ?? '0')}
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] font-medium text-slate-500">IGST</p>
          <p className="tabular-nums mt-1 text-base font-bold text-slate-900">
            {formatINRDisplay(report?.summary?.totalIgst ?? '0')}
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] font-medium text-slate-500">CGST</p>
          <p className="tabular-nums mt-1 text-base font-bold text-slate-900">
            {formatINRDisplay(report?.summary?.totalCgst ?? '0')}
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] font-medium text-slate-500">SGST</p>
          <p className="tabular-nums mt-1 text-base font-bold text-slate-900">
            {formatINRDisplay(report?.summary?.totalSgst ?? '0')}
          </p>
        </Card>
        <Card className="p-3.5">
          <p className="text-[11px] font-medium text-slate-500">Total Value</p>
          <p className="tabular-nums mt-1 text-base font-bold text-[#EA580C]">
            {formatINRDisplay(report?.summary?.totalInvoiceValue ?? '0')}
          </p>
        </Card>
      </div>

      {/* Section Pills */}
      <div className="no-print flex flex-wrap gap-1.5">
        {sections.map((sec) => {
          const isActive = activeSection === sec.key;
          return (
            <button
              key={sec.key}
              type="button"
              onClick={() => setActiveSection(sec.key)}
              className={
                isActive
                  ? 'inline-flex items-center gap-1.5 rounded-full bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white'
                  : 'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50'
              }
            >
              <span>{sec.label}</span>
              {sec.count !== undefined && (
                <span
                  className={
                    isActive
                      ? 'rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]'
                      : 'rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600'
                  }
                >
                  {sec.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Section Content */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Loading GSTR-1 data...
          </div>
        ) : activeSection === 'b2b' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Customer &amp; GSTIN</th>
                  <th className="px-4 py-2.5">POS</th>
                  <th className="px-4 py-2.5 text-right">Taxable</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">CGST</th>
                  <th className="px-4 py-2.5 text-right">SGST</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.b2b ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-8 text-center text-slate-500"
                    >
                      No B2B invoices found for {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.b2b.map((row, idx) => (
                    <tr key={`${row.invoiceNumber}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium">
                        {row.invoiceId ? (
                          <Link
                            href={`/sales/${row.invoiceId}`}
                            className="inline-flex items-center gap-1 text-[#EA580C] hover:underline"
                          >
                            <span>{row.invoiceNumber}</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        ) : (
                          row.invoiceNumber
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {formatGstDate(row.invoiceDate)}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">
                          {row.customerName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {row.customerGstin}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {row.placeOfSupply || '—'}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.taxableValue)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.igst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.cgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.sgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-slate-900">
                        {formatINRDisplay(row.totalValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeSection === 'b2cLarge' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Place of Supply</th>
                  <th className="px-4 py-2.5 text-right">Rate</th>
                  <th className="px-4 py-2.5 text-right">Taxable</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.b2cLarge ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No B2C Large inter-state invoices (&gt; ₹2.5L) for {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.b2cLarge.map((row, idx) => (
                    <tr key={`${row.invoiceNumber}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium">
                        {row.invoiceId ? (
                          <Link
                            href={`/sales/${row.invoiceId}`}
                            className="inline-flex items-center gap-1 text-[#EA580C] hover:underline"
                          >
                            <span>{row.invoiceNumber}</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        ) : (
                          row.invoiceNumber
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {formatGstDate(row.invoiceDate)}
                      </td>
                      <td className="px-4 py-2.5">{row.placeOfSupply}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {row.taxRate !== undefined ? `${row.taxRate}%` : '—'}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.taxableValue)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.igst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                        {formatINRDisplay(row.totalValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeSection === 'b2cOthers' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Place of Supply</th>
                  <th className="px-4 py-2.5 text-right">Tax Rate</th>
                  <th className="px-4 py-2.5 text-right">Taxable Value</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">CGST</th>
                  <th className="px-4 py-2.5 text-right">SGST</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.b2cOthers ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No B2C Others supplies for {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.b2cOthers.map((row, idx) => (
                    <tr key={`${row.placeOfSupply}-${row.taxRate}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium">{row.placeOfSupply}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {row.taxRate}%
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.taxableValue)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.igst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.cgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.sgst)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeSection === 'cdnr' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Note #</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Customer &amp; GSTIN</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5 text-right">Taxable</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">CGST</th>
                  <th className="px-4 py-2.5 text-right">SGST</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.cdnr ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      No Credit/Debit Notes (CDNR) for {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.cdnr.map((row, idx) => (
                    <tr key={`${row.returnNumber}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium">
                        {row.returnId ? (
                          <Link
                            href={`/sales/returns/${row.returnId}`}
                            className="inline-flex items-center gap-1 text-[#EA580C] hover:underline"
                          >
                            <span>{row.returnNumber}</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        ) : (
                          row.returnNumber
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {formatGstDate(row.returnDate)}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-slate-900">
                          {row.customerName}
                        </p>
                        {row.customerGstin && (
                          <p className="font-mono text-[11px] text-slate-500">
                            {row.customerGstin}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone="amber">{row.noteType || 'CREDIT'}</Badge>
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.taxableValue)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.igst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.cgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.sgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                        {formatINRDisplay(row.totalValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeSection === 'exports' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Invoice #</th>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Export Type</th>
                  <th className="px-4 py-2.5 text-right">Taxable Value</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.exports ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No export invoices for {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.exports.map((row, idx) => (
                    <tr key={`${row.invoiceNumber}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium">
                        {row.invoiceId ? (
                          <Link
                            href={`/sales/${row.invoiceId}`}
                            className="inline-flex items-center gap-1 text-[#EA580C] hover:underline"
                          >
                            <span>{row.invoiceNumber}</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        ) : (
                          row.invoiceNumber
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {formatGstDate(row.invoiceDate)}
                      </td>
                      <td className="px-4 py-2.5">{row.exportType || 'WPAY/WOPAY'}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.taxableValue)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.igst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                        {formatINRDisplay(row.totalValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : activeSection === 'nilExempt' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Supply Category</th>
                  <th className="px-4 py-2.5 text-right">Intra-State</th>
                  <th className="px-4 py-2.5 text-right">Inter-State</th>
                  <th className="px-4 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[
                  {
                    label: 'Nil Rated Supplies',
                    data: report?.nilExemptNonGst?.nilRated,
                  },
                  {
                    label: 'Exempted Supplies',
                    data: report?.nilExemptNonGst?.exempt,
                  },
                  {
                    label: 'Non-GST Supplies',
                    data: report?.nilExemptNonGst?.nonGst,
                  },
                ].map((item) => (
                  <tr key={item.label} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {item.label}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right">
                      {formatINRDisplay(item.data?.intraState ?? '0')}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right">
                      {formatINRDisplay(item.data?.interState ?? '0')}
                    </td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                      {formatINRDisplay(item.data?.total ?? '0')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : activeSection === 'hsn' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">HSN Code</th>
                  <th className="px-4 py-2.5">Description</th>
                  <th className="px-4 py-2.5">UQC</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5 text-right">Taxable</th>
                  <th className="px-4 py-2.5 text-right">IGST</th>
                  <th className="px-4 py-2.5 text-right">CGST</th>
                  <th className="px-4 py-2.5 text-right">SGST</th>
                  <th className="px-4 py-2.5 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.hsnSummary ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      No HSN summary rows for {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.hsnSummary.map((row, idx) => (
                    <tr key={`${row.hsnCode}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        {row.hsnCode}
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {row.description || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {row.uqc || 'NOS'}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {row.totalQuantity}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.taxableValue)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.igst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.cgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {formatINRDisplay(row.sgst)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                        {formatINRDisplay(row.totalValue)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Document Nature</th>
                  <th className="px-4 py-2.5">Sr. No. From</th>
                  <th className="px-4 py-2.5">Sr. No. To</th>
                  <th className="px-4 py-2.5 text-right">Total Issued</th>
                  <th className="px-4 py-2.5 text-right">Cancelled</th>
                  <th className="px-4 py-2.5 text-right">Net Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(report?.documentSummary ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No documents issued in {periodKey}.
                    </td>
                  </tr>
                ) : (
                  report!.documentSummary.map((row, idx) => (
                    <tr key={`${row.documentType}-${idx}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {row.documentType}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {row.srNoFrom || '—'}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {row.srNoTo || '—'}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right">
                        {row.totalIssued}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right text-red-600">
                        {row.cancelled}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right font-semibold">
                        {row.netIssued}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
