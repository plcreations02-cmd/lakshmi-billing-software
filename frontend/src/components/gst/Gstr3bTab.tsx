'use client';

import { Button, Card } from '@pl/ui';
import { Download, Printer, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  downloadGstr3bExport,
  formatINRDisplay,
  getGstr3bReport,
  type Gstr3bReport,
  type GstTaxAmounts,
  type GstTaxBreakup,
} from '@/lib/api-client';
import { formatGstDate } from './gst-helpers';

export interface Gstr3bTabProps {
  isAuthenticated: boolean;
  periodKey: string;
  branchId?: string;
}

function renderBreakupCells(b?: GstTaxBreakup | null) {
  return (
    <>
      <td className="tabular-nums px-4 py-2 text-right">
        {formatINRDisplay(b?.igst ?? '0')}
      </td>
      <td className="tabular-nums px-4 py-2 text-right">
        {formatINRDisplay(b?.cgst ?? '0')}
      </td>
      <td className="tabular-nums px-4 py-2 text-right">
        {formatINRDisplay(b?.sgst ?? '0')}
      </td>
      <td className="tabular-nums px-4 py-2 text-right">
        {formatINRDisplay(b?.cess ?? '0')}
      </td>
    </>
  );
}

function renderTaxAmountRow(label: string, row?: GstTaxAmounts | null) {
  return (
    <tr className="hover:bg-slate-50">
      <td className="px-4 py-2 font-medium text-slate-800">{label}</td>
      <td className="tabular-nums px-4 py-2 text-right">
        {formatINRDisplay(row?.taxableValue ?? '0')}
      </td>
      {renderBreakupCells(row)}
    </tr>
  );
}

export function Gstr3bTab({
  isAuthenticated,
  periodKey,
  branchId,
}: Gstr3bTabProps) {
  const [report, setReport] = useState<Gstr3bReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getGstr3bReport({ periodKey, branchId });
      setReport(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load GSTR-3B report',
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
      await downloadGstr3bExport({ periodKey, branchId, format });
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
        Sign in to generate and export GSTR-3B summary tables for{' '}
        <span className="font-semibold text-slate-900">{periodKey}</span>.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            GSTR-3B — Consolidated Return Summary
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

      {loading ? (
        <Card className="p-6 text-center text-xs text-slate-500">
          Loading GSTR-3B tables...
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Table 3.1 */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Table 3.1 — Outward Supplies &amp; Inward Supplies Liable to Reverse Charge
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Nature of Supplies</th>
                    <th className="px-4 py-2 text-right">Taxable Value</th>
                    <th className="px-4 py-2 text-right">IGST</th>
                    <th className="px-4 py-2 text-right">CGST</th>
                    <th className="px-4 py-2 text-right">SGST</th>
                    <th className="px-4 py-2 text-right">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {renderTaxAmountRow(
                    '(a) Outward taxable supplies (other than zero rated, nil rated & exempted)',
                    report?.table3_1?.outwardTaxable,
                  )}
                  {renderTaxAmountRow(
                    '(b) Outward taxable supplies (zero rated)',
                    report?.table3_1?.outwardZeroRated,
                  )}
                  {renderTaxAmountRow(
                    '(c) Other outward supplies (Nil rated, exempted)',
                    report?.table3_1?.outwardNilExempt,
                  )}
                  {renderTaxAmountRow(
                    '(d) Inward supplies (liable to reverse charge)',
                    report?.table3_1?.inwardRcm,
                  )}
                  {renderTaxAmountRow(
                    '(e) Non-GST outward supplies',
                    report?.table3_1?.nonGstOutward,
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Table 3.1.1 */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Table 3.1.1 — Supplies Notified Under Section 9(5) (ECO)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Nature of Supplies</th>
                    <th className="px-4 py-2 text-right">Taxable Value</th>
                    <th className="px-4 py-2 text-right">IGST</th>
                    <th className="px-4 py-2 text-right">CGST</th>
                    <th className="px-4 py-2 text-right">SGST</th>
                    <th className="px-4 py-2 text-right">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {renderTaxAmountRow(
                    '(i) Taxable supplies on which ECO pays tax u/s 9(5)',
                    report?.table3_1_1?.ecoSection9_5,
                  )}
                  {renderTaxAmountRow(
                    '(ii) Taxable supplies made by registered person through ECO',
                    report?.table3_1_1?.registeredThroughEco,
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Table 3.2 */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Table 3.2 — Inter-State Supplies to Unregistered, Composition &amp; UIN Holders
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Place of Supply</th>
                    <th className="px-4 py-2 text-right">Unreg. Taxable</th>
                    <th className="px-4 py-2 text-right">Unreg. IGST</th>
                    <th className="px-4 py-2 text-right">Comp. Taxable</th>
                    <th className="px-4 py-2 text-right">Comp. IGST</th>
                    <th className="px-4 py-2 text-right">UIN Taxable</th>
                    <th className="px-4 py-2 text-right">UIN IGST</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(report?.table3_2 ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                        No inter-state B2C / composition / UIN supplies in {periodKey}.
                      </td>
                    </tr>
                  ) : (
                    report!.table3_2.map((row, idx) => (
                      <tr key={`${row.placeOfSupply}-${idx}`} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-medium">{row.placeOfSupply}</td>
                        <td className="tabular-nums px-4 py-2 text-right">
                          {formatINRDisplay(row.unregisteredTaxable)}
                        </td>
                        <td className="tabular-nums px-4 py-2 text-right">
                          {formatINRDisplay(row.unregisteredIgst)}
                        </td>
                        <td className="tabular-nums px-4 py-2 text-right">
                          {formatINRDisplay(row.compositionTaxable)}
                        </td>
                        <td className="tabular-nums px-4 py-2 text-right">
                          {formatINRDisplay(row.compositionIgst)}
                        </td>
                        <td className="tabular-nums px-4 py-2 text-right">
                          {formatINRDisplay(row.uinTaxable)}
                        </td>
                        <td className="tabular-nums px-4 py-2 text-right">
                          {formatINRDisplay(row.uinIgst)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Table 4 */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Table 4 — Eligible, Reversed &amp; Ineligible Input Tax Credit (ITC)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Details</th>
                    <th className="px-4 py-2 text-right">IGST</th>
                    <th className="px-4 py-2 text-right">CGST</th>
                    <th className="px-4 py-2 text-right">SGST</th>
                    <th className="px-4 py-2 text-right">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-slate-50/60 font-semibold text-slate-700">
                    <td colSpan={5} className="px-4 py-1.5">
                      (A) ITC Available
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(1) Import of goods</td>
                    {renderBreakupCells(report?.table4?.itcAvailable?.importGoods)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(2) Import of services</td>
                    {renderBreakupCells(report?.table4?.itcAvailable?.importServices)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(3) Inward supplies liable to reverse charge</td>
                    {renderBreakupCells(report?.table4?.itcAvailable?.inwardRcm)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(4) Inward supplies from ISD</td>
                    {renderBreakupCells(report?.table4?.itcAvailable?.inwardIsd)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(5) All other ITC</td>
                    {renderBreakupCells(report?.table4?.itcAvailable?.allOtherItc)}
                  </tr>
                  <tr className="bg-slate-50/60 font-semibold text-slate-700">
                    <td colSpan={5} className="px-4 py-1.5">
                      (B) ITC Reversed
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(1) As per rules 42 &amp; 43 of CGST Rules</td>
                    {renderBreakupCells(report?.table4?.itcReversed?.rule42_43)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(2) Others</td>
                    {renderBreakupCells(report?.table4?.itcReversed?.others)}
                  </tr>
                  <tr className="bg-emerald-50/70 font-bold text-emerald-800">
                    <td className="px-4 py-2">(C) Net ITC Available (A - B)</td>
                    {renderBreakupCells(report?.table4?.netItcAvailable)}
                  </tr>
                  <tr className="bg-slate-50/60 font-semibold text-slate-700">
                    <td colSpan={5} className="px-4 py-1.5">
                      (D) Ineligible ITC
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(1) As per section 17(5)</td>
                    {renderBreakupCells(report?.table4?.ineligibleItc?.section17_5)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2">(2) Others</td>
                    {renderBreakupCells(report?.table4?.ineligibleItc?.others)}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          {/* Table 5 */}
          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Table 5 — Values of Exempt, Nil-Rated &amp; Non-GST Inward Supplies
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Nature of Supplies</th>
                    <th className="px-4 py-2 text-right">Inter-State</th>
                    <th className="px-4 py-2 text-right">Intra-State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-medium">
                      From a supplier under composition scheme, Exempt &amp; Nil rated supply
                    </td>
                    <td className="tabular-nums px-4 py-2 text-right">
                      {formatINRDisplay(
                        report?.table5?.compositionExemptNil?.interState ?? '0',
                      )}
                    </td>
                    <td className="tabular-nums px-4 py-2 text-right">
                      {formatINRDisplay(
                        report?.table5?.compositionExemptNil?.intraState ?? '0',
                      )}
                    </td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-medium">Non-GST supply</td>
                    <td className="tabular-nums px-4 py-2 text-right">
                      {formatINRDisplay(
                        report?.table5?.nonGstInward?.interState ?? '0',
                      )}
                    </td>
                    <td className="tabular-nums px-4 py-2 text-right">
                      {formatINRDisplay(
                        report?.table5?.nonGstInward?.intraState ?? '0',
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          {/* Table 6 */}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Table 6 — Payment of Tax (Liability, ITC Utilisation &amp; Net Cash Payable)
              </h3>
              <span className="tabular-nums text-sm font-bold text-[#EA580C]">
                Total Cash Payable:{' '}
                {formatINRDisplay(report?.table6?.totalCashPayable ?? '0')}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-2">Component</th>
                    <th className="px-4 py-2 text-right">IGST</th>
                    <th className="px-4 py-2 text-right">CGST</th>
                    <th className="px-4 py-2 text-right">SGST</th>
                    <th className="px-4 py-2 text-right">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-medium">
                      Output Tax Liability (Forward Charge)
                    </td>
                    {renderBreakupCells(report?.table6?.outputTaxLiability)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-medium text-emerald-700">
                      Paid Through ITC (Utilised)
                    </td>
                    {renderBreakupCells(report?.table6?.itcUtilised)}
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="px-4 py-2 font-medium">
                      Reverse Charge Payable in Cash
                    </td>
                    {renderBreakupCells(report?.table6?.reverseChargePayable)}
                  </tr>
                  <tr className="bg-orange-50/70 font-bold text-[#EA580C]">
                    <td className="px-4 py-2.5">Net Tax Payable in Cash</td>
                    {renderBreakupCells(report?.table6?.netCashPayable)}
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
