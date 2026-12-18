'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  Scale,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  formatINRDisplay,
  getTrialBalance,
  type TrialBalanceResponse,
} from '@/lib/api-client';
import {
  CATEGORY_LABELS,
  downloadCsv,
  getTodayIsoDate,
  toNumber,
} from './accounting-helpers';

interface TrialBalanceTabProps {
  isAuthenticated: boolean;
  branchId?: string;
  onDrillDownAccount: (accountId: string) => void;
}

export function TrialBalanceTab({
  isAuthenticated,
  branchId,
  onDrillDownAccount,
}: TrialBalanceTabProps) {
  const [asOfDate, setAsOfDate] = useState(getTodayIsoDate());
  const [fromDate, setFromDate] = useState('');
  const [data, setData] = useState<TrialBalanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTrialBalance = useCallback(async () => {
    if (!isAuthenticated) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getTrialBalance({
        asOfDate: asOfDate || undefined,
        fromDate: fromDate || undefined,
        branchId,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load Trial Balance',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, asOfDate, fromDate, branchId]);

  useEffect(() => {
    void loadTrialBalance();
  }, [loadTrialBalance]);

  const handleExportCsv = () => {
    if (!data) return;
    downloadCsv(
      `trial-balance-${data.asOfDate.slice(0, 10)}.csv`,
      [
        'Code',
        'Account Name',
        'Category',
        'Opening Debit',
        'Opening Credit',
        'Period Debit',
        'Period Credit',
        'Closing Debit',
        'Closing Credit',
      ],
      [
        ...data.rows.map((r) => [
          r.code,
          r.name,
          r.category,
          r.openingDebit,
          r.openingCredit,
          r.periodDebit,
          r.periodCredit,
          r.closingDebit,
          r.closingCredit,
        ]),
        [
          '',
          'TOTAL',
          '',
          data.totals.openingDebit,
          data.totals.openingCredit,
          data.totals.periodDebit,
          data.totals.periodCredit,
          data.totals.closingDebit,
          data.totals.closingCredit,
        ],
      ],
    );
  };

  return (
    <div className="space-y-4">
      <Card className="no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Trial Balance
              </h2>
              <p className="text-xs text-slate-500">
                Click any account row to drill down into its General Ledger.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data && (
              <Badge tone={data.isBalanced ? 'green' : 'red'}>
                {data.isBalanced ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Balanced
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Imbalanced (
                    {formatINRDisplay(data.difference)})
                  </span>
                )}
              </Badge>
            )}
            <Button
              variant="secondary"
              disabled={!data}
              onClick={handleExportCsv}
              className="text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button
              variant="secondary"
              disabled={!data}
              onClick={() => window.print()}
              className="text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="tb-from"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Period Start (Optional)
            </label>
            <input
              id="tb-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="tb-asof"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              As-of Date
            </label>
            <input
              id="tb-asof"
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>
        </div>
      </Card>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      <Card className="print-container overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#EA580C]" />
            <span>Calculating Trial Balance...</span>
          </div>
        ) : !data ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'No trial balance data available.'
              : 'Sign in to view the Trial Balance.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2.5">Code</th>
                  <th className="px-3 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5 text-right">Opening Dr</th>
                  <th className="px-3 py-2.5 text-right">Opening Cr</th>
                  <th className="px-3 py-2.5 text-right">Period Dr</th>
                  <th className="px-3 py-2.5 text-right">Period Cr</th>
                  <th className="px-3 py-2.5 text-right">Closing Dr</th>
                  <th className="px-3 py-2.5 text-right">Closing Cr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {data.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-8 text-center text-xs text-slate-500"
                    >
                      No account balances recorded yet.
                    </td>
                  </tr>
                ) : (
                  data.rows.map((row) => (
                    <tr
                      key={row.accountId}
                      onClick={() => onDrillDownAccount(row.accountId)}
                      className="cursor-pointer hover:bg-orange-50/40"
                    >
                      <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-slate-800">
                        {row.code}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-900 hover:text-[#EA580C]">
                        {row.name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-500">
                        {CATEGORY_LABELS[row.category]}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right text-slate-700">
                        {toNumber(row.openingDebit) > 0
                          ? formatINRDisplay(row.openingDebit)
                          : '—'}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right text-slate-700">
                        {toNumber(row.openingCredit) > 0
                          ? formatINRDisplay(row.openingCredit)
                          : '—'}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right text-slate-700">
                        {toNumber(row.periodDebit) > 0
                          ? formatINRDisplay(row.periodDebit)
                          : '—'}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right text-slate-700">
                        {toNumber(row.periodCredit) > 0
                          ? formatINRDisplay(row.periodCredit)
                          : '—'}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900">
                        {toNumber(row.closingDebit) > 0
                          ? formatINRDisplay(row.closingDebit)
                          : '—'}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900">
                        {toNumber(row.closingCredit) > 0
                          ? formatINRDisplay(row.closingCredit)
                          : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-[#F8FAFC] font-bold text-slate-900">
                  <td colSpan={3} className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <span>Total</span>
                      <Badge tone={data.isBalanced ? 'green' : 'red'}>
                        {data.isBalanced ? 'Balanced' : 'Imbalanced'}
                      </Badge>
                    </div>
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right">
                    {formatINRDisplay(data.totals.openingDebit)}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right">
                    {formatINRDisplay(data.totals.openingCredit)}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right">
                    {formatINRDisplay(data.totals.periodDebit)}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right">
                    {formatINRDisplay(data.totals.periodCredit)}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right text-[#EA580C]">
                    {formatINRDisplay(data.totals.closingDebit)}
                  </td>
                  <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right text-[#EA580C]">
                    {formatINRDisplay(data.totals.closingCredit)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
