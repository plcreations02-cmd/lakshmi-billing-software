'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Landmark,
  Loader2,
  Printer,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  formatINRDisplay,
  getBalanceSheet,
  type BalanceSheetResponse,
} from '@/lib/api-client';
import { downloadCsv, getTodayIsoDate } from './accounting-helpers';

interface BalanceSheetTabProps {
  isAuthenticated: boolean;
  branchId?: string;
}

export function BalanceSheetTab({
  isAuthenticated,
  branchId,
}: BalanceSheetTabProps) {
  const [asOfDate, setAsOfDate] = useState(getTodayIsoDate());
  const [data, setData] = useState<BalanceSheetResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    if (!isAuthenticated) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getBalanceSheet({
        asOfDate: asOfDate || undefined,
        branchId,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load Balance Sheet',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, asOfDate, branchId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleExportCsv = () => {
    if (!data) return;
    const rows: Array<Array<string | number>> = [
      ['ASSETS', '', ''],
      ...data.assets.map((a) => ['Asset', a.code ? `${a.code} - ${a.name}` : a.name, a.amount]),
      ['Total Assets', '', data.totalAssets],
      ['LIABILITIES', '', ''],
      ...data.liabilities.map((l) => [
        'Liability',
        l.code ? `${l.code} - ${l.name}` : l.name,
        l.amount,
      ]),
      ['Total Liabilities', '', data.totalLiabilities],
      ['EQUITY', '', ''],
      ...data.equity.map((eq) => [
        'Equity',
        eq.code ? `${eq.code} - ${eq.name}` : eq.name,
        eq.amount,
      ]),
      ['Equity', 'Current Period Profit / Loss', data.currentPeriodProfitLoss],
      ['Total Equity', '', data.totalEquity],
      ['Total Liabilities & Equity', '', data.totalLiabilitiesAndEquity],
    ];
    downloadCsv(
      `balance-sheet-${data.asOfDate.slice(0, 10)}.csv`,
      ['Section', 'Account', 'Amount (INR)'],
      rows,
    );
  };

  return (
    <div className="space-y-4">
      <Card className="no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Balance Sheet
              </h2>
              <p className="text-xs text-slate-500">
                Statement of financial position verifying Assets = Liabilities + Equity.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data && (
              <Badge tone={data.isBalanced ? 'green' : 'red'}>
                {data.isBalanced ? (
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Assets = Liabilities + Equity
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" /> Diff:{' '}
                    {formatINRDisplay(data.difference)}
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

        <div className="mt-4 max-w-xs">
          <label
            htmlFor="bs-asof"
            className="mb-1 block text-xs font-medium text-slate-700"
          >
            As-of Date
          </label>
          <input
            id="bs-asof"
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          />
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
            <span>Generating Balance Sheet...</span>
          </div>
        ) : !data ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'No Balance Sheet data available.'
              : 'Sign in to view the Balance Sheet.'}
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Assets Column */}
            <div className="flex flex-col justify-between rounded-lg border border-slate-200 p-4">
              <div>
                <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-900">
                  Assets
                </h3>
                <dl className="mt-3 space-y-2 text-xs">
                  {data.assets.length === 0 ? (
                    <p className="text-slate-500">No asset balances recorded.</p>
                  ) : (
                    data.assets.map((item, idx) => (
                      <div
                        key={item.accountId ?? `${item.name}-${idx}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <dt className="text-slate-700">
                          {item.code ? `${item.code} — ` : ''}
                          {item.name}
                        </dt>
                        <dd className="tabular-nums font-medium text-slate-900">
                          {formatINRDisplay(item.amount)}
                        </dd>
                      </div>
                    ))
                  )}
                </dl>
              </div>
              <div className="mt-4 flex items-center justify-between border-t-2 border-slate-300 pt-3 text-sm font-bold text-slate-900">
                <span>Total Assets</span>
                <span className="tabular-nums text-[#EA580C]">
                  {formatINRDisplay(data.totalAssets)}
                </span>
              </div>
            </div>

            {/* Liabilities & Equity Column */}
            <div className="flex flex-col justify-between rounded-lg border border-slate-200 p-4">
              <div className="space-y-5">
                <div>
                  <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-900">
                    Liabilities
                  </h3>
                  <dl className="mt-3 space-y-2 text-xs">
                    {data.liabilities.length === 0 ? (
                      <p className="text-slate-500">No liability balances recorded.</p>
                    ) : (
                      data.liabilities.map((item, idx) => (
                        <div
                          key={item.accountId ?? `${item.name}-${idx}`}
                          className="flex items-center justify-between gap-2"
                        >
                          <dt className="text-slate-700">
                            {item.code ? `${item.code} — ` : ''}
                            {item.name}
                          </dt>
                          <dd className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(item.amount)}
                          </dd>
                        </div>
                      ))
                    )}
                    <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                      <dt>Total Liabilities</dt>
                      <dd className="tabular-nums">
                        {formatINRDisplay(data.totalLiabilities)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h3 className="border-b border-slate-200 pb-2 text-sm font-semibold text-slate-900">
                    Equity
                  </h3>
                  <dl className="mt-3 space-y-2 text-xs">
                    {data.equity.map((item, idx) => (
                      <div
                        key={item.accountId ?? `${item.name}-${idx}`}
                        className="flex items-center justify-between gap-2"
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
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-700">Current Period Profit / (Loss)</dt>
                      <dd className="tabular-nums font-medium text-slate-900">
                        {formatINRDisplay(data.currentPeriodProfitLoss)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
                      <dt>Total Equity</dt>
                      <dd className="tabular-nums">{formatINRDisplay(data.totalEquity)}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t-2 border-slate-300 pt-3 text-sm font-bold text-slate-900">
                <span>Total Liabilities &amp; Equity</span>
                <span className="tabular-nums text-[#EA580C]">
                  {formatINRDisplay(data.totalLiabilitiesAndEquity)}
                </span>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
