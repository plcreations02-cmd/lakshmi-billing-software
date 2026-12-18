'use client';

import { Badge, Button, Card } from '@pl/ui';
import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  formatINRDisplay,
  getGstReconciliation,
  type GstReconciliationCheck,
  type GstReconciliationReport,
} from '@/lib/api-client';
import { formatGstDate, toGstNumber } from './gst-helpers';

export interface GstReconciliationTabProps {
  isAuthenticated: boolean;
  periodKey: string;
  branchId?: string;
}

export function GstReconciliationTab({
  isAuthenticated,
  periodKey,
  branchId,
}: GstReconciliationTabProps) {
  const [report, setReport] = useState<GstReconciliationReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReconciliation = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getGstReconciliation({ periodKey, branchId });
      setReport(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load GST reconciliation',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, periodKey, branchId]);

  useEffect(() => {
    void loadReconciliation();
  }, [loadReconciliation]);

  if (!isAuthenticated) {
    return (
      <Card className="p-6 text-center text-sm text-slate-600">
        Sign in to run GST reconciliation across GSTR-1, GSTR-3B, Sales/Purchases, and M19 Ledger accounts for{' '}
        <span className="font-semibold text-slate-900">{periodKey}</span>.
      </Card>
    );
  }

  // Normalize checks whether backend returns explicit `checks` array or structured blocks
  const derivedChecks: GstReconciliationCheck[] = report?.checks?.length
    ? report.checks
    : [
        ...(report?.gstr1VsGstr3b
          ? [
              {
                key: 'gstr1-vs-gstr3b-taxable',
                title: 'GSTR-1 vs GSTR-3B (Outward Taxable)',
                sourceLabel: 'GSTR-1 Taxable',
                targetLabel: 'GSTR-3B Table 3.1(a)',
                sourceAmount: report.gstr1VsGstr3b.gstr1Taxable,
                targetAmount: report.gstr1VsGstr3b.gstr3bTaxable,
                difference: report.gstr1VsGstr3b.taxableDiff,
                matched:
                  Math.abs(toGstNumber(report.gstr1VsGstr3b.taxableDiff)) < 0.01,
              },
              {
                key: 'gstr1-vs-gstr3b-tax',
                title: 'GSTR-1 vs GSTR-3B (Output Tax)',
                sourceLabel: 'GSTR-1 Total Tax',
                targetLabel: 'GSTR-3B Output Tax',
                sourceAmount: report.gstr1VsGstr3b.gstr1Tax,
                targetAmount: report.gstr1VsGstr3b.gstr3bTax,
                difference: report.gstr1VsGstr3b.taxDiff,
                matched:
                  Math.abs(toGstNumber(report.gstr1VsGstr3b.taxDiff)) < 0.01,
              },
            ]
          : []),
        ...(report?.gstr1VsSales
          ? [
              {
                key: 'gstr1-vs-sales',
                title: 'GSTR-1 vs Sales & Sales Returns',
                sourceLabel: 'GSTR-1 Net Outward',
                targetLabel: 'Sales − Credit Notes',
                sourceAmount: report.gstr1VsSales.gstr1Total,
                targetAmount: report.gstr1VsSales.salesNetTotal,
                difference: report.gstr1VsSales.difference,
                matched: report.gstr1VsSales.matched,
              },
            ]
          : []),
        ...(report?.gstr3bItcVsPurchases
          ? [
              {
                key: 'gstr3b-vs-purchases',
                title: 'GSTR-3B ITC vs Purchases & Purchase Returns',
                sourceLabel: 'GSTR-3B Table 4 Net ITC',
                targetLabel: 'Purchase Bills − Debit Notes ITC',
                sourceAmount: report.gstr3bItcVsPurchases.gstr3bItc,
                targetAmount: report.gstr3bItcVsPurchases.purchaseNetItc,
                difference: report.gstr3bItcVsPurchases.difference,
                matched: report.gstr3bItcVsPurchases.matched,
              },
            ]
          : []),
        ...(report?.gstVsLedger
          ? [
              {
                key: 'gst-vs-ledger-output',
                title: 'GST Output Tax vs M19 Ledger (OUTPUT_*)',
                sourceLabel: 'GST Return Output Tax',
                targetLabel: 'Ledger OUTPUT_* Accounts',
                sourceAmount: report.gstVsLedger.outputGstReport,
                targetAmount: report.gstVsLedger.outputGstLedger,
                difference: report.gstVsLedger.outputDiff,
                matched:
                  Math.abs(toGstNumber(report.gstVsLedger.outputDiff)) < 0.01,
              },
              {
                key: 'gst-vs-ledger-input',
                title: 'GST Input ITC vs M19 Ledger (INPUT_*)',
                sourceLabel: 'GSTR-3B Eligible ITC',
                targetLabel: 'Ledger INPUT_* Accounts',
                sourceAmount: report.gstVsLedger.inputItcReport,
                targetAmount: report.gstVsLedger.inputItcLedger,
                difference: report.gstVsLedger.inputDiff,
                matched:
                  Math.abs(toGstNumber(report.gstVsLedger.inputDiff)) < 0.01,
              },
            ]
          : []),
      ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              GST Cross-Verification &amp; Ledger Reconciliation
            </h2>
            {report && (
              <Badge tone={report.isReconciled ? 'green' : 'amber'} className="gap-1">
                {report.isReconciled ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>All Matched</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Differences Found</span>
                  </>
                )}
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Period: <span className="font-medium text-slate-700">{periodKey}</span>
            {report?.fromDate && report?.toDate
              ? ` (${formatGstDate(report.fromDate)} – ${formatGstDate(report.toDate)})`
              : ''}
          </p>
        </div>

        <Button
          variant="secondary"
          onClick={() => void loadReconciliation()}
          disabled={loading}
          className="text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Re-run Check</span>
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-500">
            Running reconciliation checks...
          </div>
        ) : derivedChecks.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No reconciliation data available for {periodKey}.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Reconciliation Check</th>
                  <th className="px-4 py-2.5">Source</th>
                  <th className="px-4 py-2.5 text-right">Source Amount</th>
                  <th className="px-4 py-2.5">Comparison Target</th>
                  <th className="px-4 py-2.5 text-right">Target Amount</th>
                  <th className="px-4 py-2.5 text-right">Difference</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {derivedChecks.map((chk) => {
                  const hasDiff =
                    !chk.matched || Math.abs(toGstNumber(chk.difference)) >= 0.01;
                  return (
                    <tr
                      key={chk.key}
                      className={hasDiff ? 'bg-amber-50/60' : 'hover:bg-slate-50'}
                    >
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <p>{chk.title}</p>
                        {chk.details && (
                          <p className="mt-0.5 text-[11px] font-normal text-slate-500">
                            {chk.details}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{chk.sourceLabel}</td>
                      <td className="tabular-nums px-4 py-3 text-right font-medium">
                        {formatINRDisplay(chk.sourceAmount)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{chk.targetLabel}</td>
                      <td className="tabular-nums px-4 py-3 text-right font-medium">
                        {formatINRDisplay(chk.targetAmount)}
                      </td>
                      <td
                        className={`tabular-nums px-4 py-3 text-right font-bold ${
                          hasDiff ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatINRDisplay(chk.difference)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={hasDiff ? 'amber' : 'green'}>
                          {hasDiff ? 'Mismatch' : 'Matched'}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
