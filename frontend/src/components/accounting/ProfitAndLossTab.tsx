'use client';

import { Button, Card } from '@pl/ui';
import { Download, Loader2, Printer, TrendingUp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiClientError,
  formatINRDisplay,
  getProfitAndLoss,
  type ProfitAndLossResponse,
} from '@/lib/api-client';
import {
  downloadCsv,
  getCurrentIndianFyKey,
  getIndianFyOptions,
  toNumber,
} from './accounting-helpers';

interface ProfitAndLossTabProps {
  isAuthenticated: boolean;
  branchId?: string;
}

export function ProfitAndLossTab({
  isAuthenticated,
  branchId,
}: ProfitAndLossTabProps) {
  const fyOptions = useMemo(() => getIndianFyOptions(), []);
  const defaultFy = useMemo(() => {
    const key = getCurrentIndianFyKey();
    return fyOptions.find((f) => f.label === key) ?? fyOptions[fyOptions.length - 1];
  }, [fyOptions]);

  const [selectedFy, setSelectedFy] = useState(defaultFy.label);
  const [fromDate, setFromDate] = useState(defaultFy.fromDate);
  const [toDate, setToDate] = useState(defaultFy.toDate);
  const [data, setData] = useState<ProfitAndLossResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFyChange = (label: string) => {
    setSelectedFy(label);
    const found = fyOptions.find((f) => f.label === label);
    if (found) {
      setFromDate(found.fromDate);
      setToDate(found.toDate);
    }
  };

  const loadReport = useCallback(async () => {
    if (!isAuthenticated) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getProfitAndLoss({
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        branchId,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load Profit & Loss',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, fromDate, toDate, branchId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleExportCsv = () => {
    if (!data) return;
    const rows: Array<Array<string | number>> = [
      ['Sales Revenue', data.salesRevenue],
      ['Sales Returns', data.salesReturns],
      ['Net Revenue', data.netRevenue],
      ['Cost of Goods Sold (COGS)', data.cogs],
      ['Gross Profit', data.grossProfit],
      ['Operating Expenses', data.operatingExpenses],
      ['Other Expenses', data.otherExpenses ?? '0'],
      ['Total Expenses', data.totalExpenses],
      ['Net Profit / Loss', data.netProfit],
    ];
    downloadCsv(
      `profit-and-loss-${data.fromDate.slice(0, 10)}-to-${data.toDate.slice(0, 10)}.csv`,
      ['Line Item', 'Amount (INR)'],
      rows,
    );
  };

  const netProfitPositive = toNumber(data?.netProfit) >= 0;

  return (
    <div className="space-y-4">
      <Card className="no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Profit &amp; Loss Statement
              </h2>
              <p className="text-xs text-slate-500">
                Income, Cost of Goods Sold, Gross Profit, and Operating Expenses by Indian Financial Year or custom dates.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="pnl-fy"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Indian Financial Year
            </label>
            <select
              id="pnl-fy"
              value={selectedFy}
              onChange={(e) => handleFyChange(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              {fyOptions.map((fy) => (
                <option key={fy.label} value={fy.label}>
                  {fy.label} (Apr–Mar)
                </option>
              ))}
              <option value="CUSTOM">Custom Date Range</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="pnl-from"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              From Date
            </label>
            <input
              id="pnl-from"
              type="date"
              value={fromDate}
              onChange={(e) => {
                setSelectedFy('CUSTOM');
                setFromDate(e.target.value);
              }}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="pnl-to"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              To Date
            </label>
            <input
              id="pnl-to"
              type="date"
              value={toDate}
              onChange={(e) => {
                setSelectedFy('CUSTOM');
                setToDate(e.target.value);
              }}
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

      <Card className="print-container p-5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#EA580C]" />
            <span>Generating Profit &amp; Loss Statement...</span>
          </div>
        ) : !data ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'No Profit & Loss data available.'
              : 'Sign in to view the Profit & Loss Statement.'}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Statement of Profit &amp; Loss
                </h3>
                <p className="text-xs text-slate-500">
                  Period: {data.fromDate.slice(0, 10)} to {data.toDate.slice(0, 10)}
                </p>
              </div>
              <div
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                  netProfitPositive
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {netProfitPositive ? 'Net Profit: ' : 'Net Loss: '}
                <span className="tabular-nums">{formatINRDisplay(data.netProfit)}</span>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              {/* Revenue */}
              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Revenue
                </h4>
                <dl className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-700">Sales Revenue</dt>
                    <dd className="tabular-nums font-medium text-slate-900">
                      {formatINRDisplay(data.salesRevenue)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-700">Less: Sales Returns</dt>
                    <dd className="tabular-nums font-medium text-rose-600">
                      ({formatINRDisplay(data.salesReturns)})
                    </dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                    <dt>Net Revenue</dt>
                    <dd className="tabular-nums">{formatINRDisplay(data.netRevenue)}</dd>
                  </div>
                </dl>
              </div>

              {/* COGS & Gross Profit */}
              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Cost of Goods Sold &amp; Gross Profit
                </h4>
                <dl className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-700">Cost of Goods Sold (COGS)</dt>
                    <dd className="tabular-nums font-medium text-slate-900">
                      {formatINRDisplay(data.cogs)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                    <dt>Gross Profit</dt>
                    <dd className="tabular-nums text-emerald-700">
                      {formatINRDisplay(data.grossProfit)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Operating & Other Expenses */}
              <div className="rounded-lg border border-slate-200 p-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Operating &amp; Other Expenses
                </h4>
                <dl className="mt-2.5 space-y-2">
                  {(data.expenseItems ?? []).map((item, idx) => (
                    <div
                      key={item.accountId ?? `${item.name}-${idx}`}
                      className="flex items-center justify-between"
                    >
                      <dt className="text-slate-700">
                        {item.code ? `${item.code} — ` : ''}
                        {item.name}
                      </dt>
                      <dd className="tabular-nums font-medium text-slate-900">
                        {formatINRDisplay(item.amount)}
                      </dd>
                    </div>
                  ))}
                  {(!data.expenseItems || data.expenseItems.length === 0) && (
                    <>
                      <div className="flex items-center justify-between">
                        <dt className="text-slate-700">Operating Expenses</dt>
                        <dd className="tabular-nums font-medium text-slate-900">
                          {formatINRDisplay(data.operatingExpenses)}
                        </dd>
                      </div>
                      {toNumber(data.otherExpenses) > 0 && (
                        <div className="flex items-center justify-between">
                          <dt className="text-slate-700">Other Expenses</dt>
                          <dd className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(data.otherExpenses ?? '0')}
                          </dd>
                        </div>
                      )}
                    </>
                  )}
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                    <dt>Total Operating &amp; Other Expenses</dt>
                    <dd className="tabular-nums">{formatINRDisplay(data.totalExpenses)}</dd>
                  </div>
                </dl>
              </div>

              {/* Net Profit / Loss */}
              <div className="flex items-center justify-between rounded-lg border border-orange-200 bg-orange-50/50 p-4 text-sm font-bold text-slate-900">
                <span>Net Profit / (Loss)</span>
                <span
                  className={`tabular-nums ${
                    netProfitPositive ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatINRDisplay(data.netProfit)}
                </span>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
