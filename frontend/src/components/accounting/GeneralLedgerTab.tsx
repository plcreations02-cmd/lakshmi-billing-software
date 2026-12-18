'use client';

import { Button, Card } from '@pl/ui';
import { BookOpen, Download, Loader2, Printer } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  formatINRDisplay,
  getGeneralLedger,
  listAccountingAccounts,
  type AccountingAccount,
  type GeneralLedgerResponse,
} from '@/lib/api-client';
import {
  downloadCsv,
  formatAccountingDate,
  JOURNAL_SOURCE_LABELS,
  toNumber,
} from './accounting-helpers';

interface GeneralLedgerTabProps {
  isAuthenticated: boolean;
  branchId?: string;
  selectedAccountId?: string;
  onSelectAccountId: (accountId: string) => void;
}

export function GeneralLedgerTab({
  isAuthenticated,
  branchId,
  selectedAccountId,
  onSelectAccountId,
}: GeneralLedgerTabProps) {
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [ledger, setLedger] = useState<GeneralLedgerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setAccounts([]);
      return;
    }
    void listAccountingAccounts()
      .then((res) => {
        setAccounts(res.items);
        if (!selectedAccountId && res.items.length > 0) {
          onSelectAccountId(res.items[0].id);
        }
      })
      .catch(() => {
        // Ignore
      });
  }, [isAuthenticated, selectedAccountId, onSelectAccountId]);

  const loadLedger = useCallback(async () => {
    if (!isAuthenticated || !selectedAccountId) {
      setLedger(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getGeneralLedger({
        accountId: selectedAccountId,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        branchId,
      });
      setLedger(res);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load general ledger',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, selectedAccountId, fromDate, toDate, branchId]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleExportCsv = () => {
    if (!ledger) return;
    downloadCsv(
      `general-ledger-${ledger.account.code}.csv`,
      [
        'Date',
        'Journal #',
        'Source',
        'Reference',
        'Description',
        'Debit',
        'Credit',
        'Running Balance',
      ],
      [
        [
          ledger.fromDate || '',
          'OPENING',
          'Opening Balance',
          '',
          `Opening Balance (${ledger.openingBalanceType ?? ledger.account.normalBalance})`,
          '',
          '',
          ledger.openingBalance,
        ],
        ...ledger.entries.map((row) => [
          row.entryDate.slice(0, 10),
          row.journalNumber,
          JOURNAL_SOURCE_LABELS[row.sourceType] ?? row.sourceType,
          row.sourceReference ?? '',
          row.lineDescription || row.description,
          row.debit,
          row.credit,
          row.runningBalance,
        ]),
      ],
    );
  };

  return (
    <div className="space-y-4">
      <Card className="no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                General Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Account-wise transaction history with opening balance and running balance.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={!ledger}
              onClick={handleExportCsv}
              className="text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button
              variant="secondary"
              disabled={!ledger}
              onClick={() => window.print()}
              className="text-xs"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </Button>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <label
              htmlFor="gl-account"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Ledger Account
            </label>
            <select
              id="gl-account"
              value={selectedAccountId ?? ''}
              onChange={(e) => onSelectAccountId(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">Select an account...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} ({a.category})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="gl-from"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              From Date
            </label>
            <input
              id="gl-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="gl-to"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              To Date
            </label>
            <input
              id="gl-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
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
            <span>Loading general ledger...</span>
          </div>
        ) : !ledger ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'Select an account to view its general ledger.'
              : 'Sign in to inspect account general ledgers.'}
          </div>
        ) : (
          <>
            <div className="border-b border-slate-200 bg-[#F8FAFC] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {ledger.account.code} — {ledger.account.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Category: {ledger.account.category} · Normal Balance:{' '}
                    {ledger.account.normalBalance}
                  </p>
                </div>
                <div className="flex flex-wrap gap-4 text-xs">
                  <div>
                    <span className="text-slate-500">Period Debit: </span>
                    <strong className="tabular-nums text-slate-900">
                      {formatINRDisplay(ledger.totalDebit)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Period Credit: </span>
                    <strong className="tabular-nums text-slate-900">
                      {formatINRDisplay(ledger.totalCredit)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Closing Balance: </span>
                    <strong className="tabular-nums text-[#EA580C]">
                      {formatINRDisplay(ledger.closingBalance)}{' '}
                      {ledger.closingBalanceType ?? ledger.account.normalBalance}
                    </strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Journal #</th>
                    <th className="px-4 py-2.5">Source / Ref</th>
                    <th className="px-4 py-2.5">Particulars</th>
                    <th className="px-4 py-2.5 text-right">Debit</th>
                    <th className="px-4 py-2.5 text-right">Credit</th>
                    <th className="px-4 py-2.5 text-right">Running Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr className="bg-slate-50/70 font-medium text-slate-700">
                    <td className="px-4 py-2.5">
                      {ledger.fromDate ? formatAccountingDate(ledger.fromDate) : '—'}
                    </td>
                    <td className="px-4 py-2.5 font-mono">OPENING</td>
                    <td className="px-4 py-2.5">Opening Balance</td>
                    <td className="px-4 py-2.5">Balance brought forward</td>
                    <td className="px-4 py-2.5 text-right">—</td>
                    <td className="px-4 py-2.5 text-right">—</td>
                    <td className="tabular-nums px-4 py-2.5 text-right font-semibold text-slate-900">
                      {formatINRDisplay(ledger.openingBalance)}{' '}
                      <span className="text-[10px] text-slate-500">
                        {ledger.openingBalanceType ?? ledger.account.normalBalance}
                      </span>
                    </td>
                  </tr>

                  {ledger.entries.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="px-4 py-6 text-center text-xs text-slate-500"
                      >
                        No posted transactions in this date range.
                      </td>
                    </tr>
                  ) : (
                    ledger.entries.map((row, idx) => (
                      <tr
                        key={row.lineId ?? `${row.journalEntryId}-${idx}`}
                        className="hover:bg-[#F8FAFC]"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                          {formatAccountingDate(row.entryDate)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">
                          {row.journalNumber}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                          {JOURNAL_SOURCE_LABELS[row.sourceType] ?? row.sourceType}
                          {row.sourceReference ? ` · ${row.sourceReference}` : ''}
                        </td>
                        <td className="max-w-xs truncate px-4 py-2.5 text-slate-800">
                          {row.lineDescription || row.description}
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-2.5 text-right text-slate-900">
                          {toNumber(row.debit) > 0 ? formatINRDisplay(row.debit) : '—'}
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-2.5 text-right text-slate-900">
                          {toNumber(row.credit) > 0 ? formatINRDisplay(row.credit) : '—'}
                        </td>
                        <td className="tabular-nums whitespace-nowrap px-4 py-2.5 text-right font-semibold text-slate-900">
                          {formatINRDisplay(row.runningBalance)}{' '}
                          <span className="text-[10px] text-slate-500">
                            {row.runningBalanceType ?? ledger.account.normalBalance}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
