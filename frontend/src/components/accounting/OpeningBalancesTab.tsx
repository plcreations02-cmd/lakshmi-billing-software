'use client';

import type { BranchSummary } from '@pl/shared';
import { Badge, Button, Card } from '@pl/ui';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiClientError,
  formatINRDisplay,
  listAccountingAccounts,
  postOpeningBalances,
  type AccountingAccount,
} from '@/lib/api-client';
import {
  CATEGORY_LABELS,
  getTodayIsoDate,
  toNumber,
} from './accounting-helpers';

interface OpeningBalancesTabProps {
  isAuthenticated: boolean;
  branches: BranchSummary[];
  branchId?: string;
  onPosted: () => void;
}

interface BalanceInputMap {
  [accountId: string]: { debit: string; credit: string };
}

export function OpeningBalancesTab({
  isAuthenticated,
  branches,
  branchId,
  onPosted,
}: OpeningBalancesTabProps) {
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [entryDate, setEntryDate] = useState(getTodayIsoDate());
  const [selectedBranchId, setSelectedBranchId] = useState(branchId ?? '');
  const [description, setDescription] = useState('Opening Balances');
  const [inputs, setInputs] = useState<BalanceInputMap>({});
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    if (!isAuthenticated) {
      setAccounts([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listAccountingAccounts({ isActive: true });
      setAccounts(res.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load accounts',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const totals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    for (const val of Object.values(inputs)) {
      totalDebit += toNumber(val.debit);
      totalCredit += toNumber(val.credit);
    }
    const diff = Math.abs(totalDebit - totalCredit);
    const isBalanced = totalDebit > 0 && diff < 0.005;
    return { totalDebit, totalCredit, diff, isBalanced };
  }, [inputs]);

  const setAccountValue = (
    accountId: string,
    field: 'debit' | 'credit',
    value: string,
  ) => {
    setInputs((prev) => {
      const current = prev[accountId] ?? { debit: '', credit: '' };
      return {
        ...prev,
        [accountId]: {
          debit: field === 'debit' ? value : value ? '' : current.debit,
          credit: field === 'credit' ? value : value ? '' : current.credit,
        },
      };
    });
  };

  const handlePost = async () => {
    const lines = Object.entries(inputs)
      .map(([accountId, val]) => ({
        accountId,
        debit: toNumber(val.debit),
        credit: toNumber(val.credit),
      }))
      .filter((l) => l.debit > 0 || l.credit > 0);

    if (lines.length < 2) {
      setError('Enter opening balances for at least two accounts.');
      return;
    }
    if (!totals.isBalanced) {
      setError('Total Opening Debit must equal Total Opening Credit.');
      return;
    }

    setPosting(true);
    setError(null);
    setNotice(null);
    try {
      const journal = await postOpeningBalances({
        entryDate,
        branchId: selectedBranchId || undefined,
        description: description.trim() || 'Opening Balances',
        lines,
      });
      setNotice(
        `Opening balances posted successfully (${journal.journalNumber}).`,
      );
      setInputs({});
      onPosted();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to post opening balances',
      );
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Opening Balances
              </h2>
              <p className="text-xs text-slate-500">
                Post initial debit and credit balances across accounts as of your go-live date.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={totals.isBalanced ? 'green' : 'amber'}>
              {totals.isBalanced ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Balanced
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> Diff:{' '}
                  {formatINRDisplay(totals.diff)}
                </span>
              )}
            </Badge>
            {isAuthenticated && (
              <Button
                disabled={posting || !totals.isBalanced}
                onClick={handlePost}
                className="text-xs"
              >
                {posting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Posting...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    <span>Post Opening Balances</span>
                  </>
                )}
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="ob-date"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Opening Date
            </label>
            <input
              id="ob-date"
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="ob-branch"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Branch
            </label>
            <select
              id="ob-branch"
              value={selectedBranchId}
              onChange={(e) => setSelectedBranchId(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">All / Business-wide</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="ob-desc"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Memo
            </label>
            <input
              id="ob-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>
        </div>
      </Card>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#EA580C]" />
            <span>Loading accounts...</span>
          </div>
        ) : accounts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'No active accounts found.'
              : 'Sign in to enter opening balances.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Account Name</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Opening Debit (₹)</th>
                  <th className="px-4 py-2.5 text-right">Opening Credit (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {accounts.map((acc) => {
                  const val = inputs[acc.id] ?? { debit: '', credit: '' };
                  return (
                    <tr key={acc.id} className="hover:bg-[#F8FAFC]">
                      <td className="whitespace-nowrap px-4 py-2 font-mono font-semibold text-slate-800">
                        {acc.code}
                      </td>
                      <td className="px-4 py-2 font-medium text-slate-900">
                        {acc.name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-slate-500">
                        {CATEGORY_LABELS[acc.category]}
                      </td>
                      <td className="px-4 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`${acc.name} opening debit`}
                          value={val.debit}
                          onChange={(e) =>
                            setAccountValue(acc.id, 'debit', e.target.value)
                          }
                          placeholder="0.00"
                          className="tabular-nums w-32 rounded border border-slate-200 px-2.5 py-1.5 text-right text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`${acc.name} opening credit`}
                          value={val.credit}
                          onChange={(e) =>
                            setAccountValue(acc.id, 'credit', e.target.value)
                          }
                          placeholder="0.00"
                          className="tabular-nums w-32 rounded border border-slate-200 px-2.5 py-1.5 text-right text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-[#F8FAFC] font-bold text-slate-900">
                  <td colSpan={3} className="px-4 py-3 text-right">
                    Totals
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-[#EA580C]">
                    {formatINRDisplay(totals.totalDebit)}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-right text-[#EA580C]">
                    {formatINRDisplay(totals.totalCredit)}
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
