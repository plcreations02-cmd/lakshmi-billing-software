'use client';

import type { BranchSummary } from '@pl/shared';
import { Badge, Button, Card } from '@pl/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiClientError,
  createJournalEntry,
  formatINRDisplay,
  getJournalEntry,
  listAccountingAccounts,
  listJournalEntries,
  postJournalEntry,
  reverseJournalEntry,
  type AccountingAccount,
  type JournalEntryRecord,
  type JournalSourceType,
  type JournalStatus,
} from '@/lib/api-client';
import {
  formatAccountingDate,
  getTodayIsoDate,
  JOURNAL_SOURCE_LABELS,
  JOURNAL_STATUS_TONE,
  toNumber,
} from './accounting-helpers';

interface JournalEntriesTabProps {
  isAuthenticated: boolean;
  branches: BranchSummary[];
  branchId?: string;
  createModalTrigger: number;
  onJournalsChanged: () => void;
}

interface DraftLine {
  key: string;
  accountId: string;
  description: string;
  debit: string;
  credit: string;
}

const SOURCE_TYPE_OPTIONS: JournalSourceType[] = [
  'MANUAL',
  'OPENING_BALANCE',
  'SALES_INVOICE',
  'PURCHASE_BILL',
  'PAYMENT_RECEIPT',
  'PAYMENT_PAYOUT',
  'EXPENSE',
  'SALES_RETURN',
  'PURCHASE_RETURN',
  'JOURNAL_REVERSAL',
];

function makeEmptyLine(index: number): DraftLine {
  return {
    key: `line-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    accountId: '',
    description: '',
    debit: '',
    credit: '',
  };
}

export function JournalEntriesTab({
  isAuthenticated,
  branches,
  branchId,
  createModalTrigger,
  onJournalsChanged,
}: JournalEntriesTabProps) {
  const [entries, setEntries] = useState<JournalEntryRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'ALL' | JournalStatus>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | JournalSourceType>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [entryDate, setEntryDate] = useState(getTodayIsoDate());
  const [entryBranchId, setEntryBranchId] = useState(branchId ?? '');
  const [description, setDescription] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([makeEmptyLine(1), makeEmptyLine(2)]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Detail modal
  const [detailEntry, setDetailEntry] = useState<JournalEntryRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [showReverseForm, setShowReverseForm] = useState(false);

  const loadAccounts = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await listAccountingAccounts({ isActive: true });
      setAccounts(res.items);
    } catch {
      // Non-blocking
    }
  }, [isAuthenticated]);

  const loadEntries = useCallback(async () => {
    if (!isAuthenticated) {
      setEntries([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listJournalEntries({
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        sourceType: sourceFilter === 'ALL' ? undefined : sourceFilter,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        branchId,
        search: search.trim() || undefined,
        page,
        limit: 20,
      });
      setEntries(res.items);
      setTotalPages(res.totalPages);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load journal entries',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, statusFilter, sourceFilter, fromDate, toDate, branchId, search, page]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  const openCreateModal = useCallback(() => {
    setEntryDate(getTodayIsoDate());
    setEntryBranchId(branchId ?? '');
    setDescription('');
    setSourceReference('');
    setLines([makeEmptyLine(1), makeEmptyLine(2)]);
    setCreateError(null);
    setCreateOpen(true);
  }, [branchId]);

  useEffect(() => {
    if (createModalTrigger > 0 && isAuthenticated) {
      openCreateModal();
    }
  }, [createModalTrigger, isAuthenticated, openCreateModal]);

  const totals = useMemo(() => {
    let totalDebit = 0;
    let totalCredit = 0;
    for (const line of lines) {
      totalDebit += toNumber(line.debit);
      totalCredit += toNumber(line.credit);
    }
    const diff = Math.abs(totalDebit - totalCredit);
    const isBalanced = totalDebit > 0 && diff < 0.005;
    return { totalDebit, totalCredit, diff, isBalanced };
  }, [lines]);

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const handleSubmitCreate = async (autoPost: boolean) => {
    if (!description.trim()) {
      setCreateError('Journal description is required.');
      return;
    }
    const validLines = lines.filter(
      (l) => l.accountId && (toNumber(l.debit) > 0 || toNumber(l.credit) > 0),
    );
    if (validLines.length < 2) {
      setCreateError('At least two non-zero journal lines are required.');
      return;
    }
    if (!totals.isBalanced) {
      setCreateError('Total Debit must equal Total Credit before saving.');
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const created = await createJournalEntry({
        entryDate,
        branchId: entryBranchId || undefined,
        description: description.trim(),
        sourceReference: sourceReference.trim() || undefined,
        autoPost,
        lines: validLines.map((l) => ({
          accountId: l.accountId,
          description: l.description.trim() || undefined,
          debit: toNumber(l.debit),
          credit: toNumber(l.credit),
        })),
      });
      setCreateOpen(false);
      setNotice(
        `Journal ${created.journalNumber} ${created.status === 'POSTED' ? 'posted' : 'saved as draft'}.`,
      );
      await loadEntries();
      onJournalsChanged();
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : 'Failed to create journal entry',
      );
    } finally {
      setCreating(false);
    }
  };

  const openDetail = async (entry: JournalEntryRecord) => {
    setDetailEntry(entry);
    setShowReverseForm(false);
    setReverseReason('');
    setDetailLoading(true);
    try {
      const full = await getJournalEntry(entry.id);
      setDetailEntry(full);
    } catch {
      // Keep summary entry if detail fetch fails
    } finally {
      setDetailLoading(false);
    }
  };

  const handlePostDraft = async (id: string) => {
    setActionBusy(true);
    setError(null);
    try {
      const updated = await postJournalEntry(id);
      setDetailEntry(updated);
      setNotice(`Journal ${updated.journalNumber} posted to ledger.`);
      await loadEntries();
      onJournalsChanged();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to post journal');
    } finally {
      setActionBusy(false);
    }
  };

  const handleReverseJournal = async (id: string) => {
    setActionBusy(true);
    setError(null);
    try {
      const reversed = await reverseJournalEntry(id, {
        reason: reverseReason.trim() || 'Manual reversal',
        entryDate: getTodayIsoDate(),
      });
      setShowReverseForm(false);
      setNotice(
        `Journal reversed (reversal entry ${reversed.journalNumber}).`,
      );
      const refreshed = await getJournalEntry(id).catch(() => null);
      if (refreshed) setDetailEntry(refreshed);
      await loadEntries();
      onJournalsChanged();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to reverse journal',
      );
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Journal Entries
              </h2>
              <p className="text-xs text-slate-500">
                Double-entry journal vouchers from billing, payments, expenses, and manual adjustments.
              </p>
            </div>
          </div>
          {isAuthenticated && (
            <Button onClick={openCreateModal} className="text-xs">
              <Plus className="h-3.5 w-3.5" />
              <span>New Manual Journal</span>
            </Button>
          )}
        </div>

        {/* Filters */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search journal # or memo..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by journal status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'ALL' | JournalStatus);
              setPage(1);
            }}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="POSTED">Posted</option>
            <option value="REVERSED">Reversed</option>
          </select>

          <select
            aria-label="Filter by source type"
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value as 'ALL' | JournalSourceType);
              setPage(1);
            }}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          >
            <option value="ALL">All Sources</option>
            {SOURCE_TYPE_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {JOURNAL_SOURCE_LABELS[st]}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          />

          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          />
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
            <span>Loading journal entries...</span>
          </div>
        ) : entries.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'No journal entries found for the selected filters.'
              : 'Sign in to view and create journal entries.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Journal #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3 text-right">Debit</th>
                  <th className="px-4 py-3 text-right">Credit</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#F8FAFC]">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-slate-900">
                      {entry.journalNumber}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                      {formatAccountingDate(entry.entryDate)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                      <span>{JOURNAL_SOURCE_LABELS[entry.sourceType] ?? entry.sourceType}</span>
                      {entry.sourceReference && (
                        <span className="ml-1.5 text-[11px] text-slate-400">
                          ({entry.sourceReference})
                        </span>
                      )}
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-slate-800">
                      {entry.description}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-4 py-2.5 text-right font-medium text-slate-900">
                      {formatINRDisplay(entry.totalDebit)}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-4 py-2.5 text-right font-medium text-slate-900">
                      {formatINRDisplay(entry.totalCredit)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <Badge tone={JOURNAL_STATUS_TONE[entry.status]}>
                        {entry.status}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openDetail(entry)}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-[#EA580C]/40 hover:text-[#EA580C]"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 text-xs"
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 text-xs"
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Create Manual Journal Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Manual Journal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-3xl overflow-y-auto p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  New Manual Journal Entry
                </h3>
                <p className="text-xs text-slate-500">
                  Add balanced debit and credit lines. Total Debit must equal Total Credit.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {createError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {createError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="je-date"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Entry Date *
                  </label>
                  <input
                    id="je-date"
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="je-branch"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Branch
                  </label>
                  <select
                    id="je-branch"
                    value={entryBranchId}
                    onChange={(e) => setEntryBranchId(e.target.value)}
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
                    htmlFor="je-ref"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Reference (Optional)
                  </label>
                  <input
                    id="je-ref"
                    type="text"
                    value={sourceReference}
                    onChange={(e) => setSourceReference(e.target.value)}
                    placeholder="e.g. ADJ-001"
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="je-desc"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Description / Narration *
                </label>
                <input
                  id="je-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Monthly office rent accrual"
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              {/* Lines */}
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                      <th className="px-3 py-2">Account</th>
                      <th className="px-3 py-2">Line Memo</th>
                      <th className="px-3 py-2 text-right">Debit (₹)</th>
                      <th className="px-3 py-2 text-right">Credit (₹)</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {lines.map((line, idx) => (
                      <tr key={line.key}>
                        <td className="p-2">
                          <select
                            aria-label={`Line ${idx + 1} account`}
                            value={line.accountId}
                            onChange={(e) =>
                              updateLine(line.key, { accountId: e.target.value })
                            }
                            className="w-full min-w-[180px] rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                          >
                            <option value="">Select account...</option>
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            aria-label={`Line ${idx + 1} memo`}
                            value={line.description}
                            onChange={(e) =>
                              updateLine(line.key, { description: e.target.value })
                            }
                            placeholder="Optional memo"
                            className="w-full min-w-[120px] rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Line ${idx + 1} debit`}
                            value={line.debit}
                            onChange={(e) =>
                              updateLine(line.key, {
                                debit: e.target.value,
                                credit: e.target.value ? '' : line.credit,
                              })
                            }
                            placeholder="0.00"
                            className="tabular-nums w-28 rounded border border-slate-200 px-2 py-1.5 text-right text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Line ${idx + 1} credit`}
                            value={line.credit}
                            onChange={(e) =>
                              updateLine(line.key, {
                                credit: e.target.value,
                                debit: e.target.value ? '' : line.debit,
                              })
                            }
                            placeholder="0.00"
                            className="tabular-nums w-28 rounded border border-slate-200 px-2 py-1.5 text-right text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                          />
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            disabled={lines.length <= 2}
                            onClick={() =>
                              setLines((prev) => prev.filter((l) => l.key !== line.key))
                            }
                            aria-label={`Remove line ${idx + 1}`}
                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button
                  variant="secondary"
                  onClick={() =>
                    setLines((prev) => [...prev, makeEmptyLine(prev.length + 1)])
                  }
                  className="text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Line</span>
                </Button>

                <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs">
                  <span>
                    Debit:{' '}
                    <strong className="tabular-nums text-slate-900">
                      {formatINRDisplay(totals.totalDebit)}
                    </strong>
                  </span>
                  <span>
                    Credit:{' '}
                    <strong className="tabular-nums text-slate-900">
                      {formatINRDisplay(totals.totalCredit)}
                    </strong>
                  </span>
                  <Badge tone={totals.isBalanced ? 'green' : 'red'}>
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
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setCreateOpen(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  variant="secondary"
                  disabled={creating || !totals.isBalanced}
                  onClick={() => handleSubmitCreate(false)}
                  className="text-xs"
                >
                  Save as Draft
                </Button>
                <Button
                  disabled={creating || !totals.isBalanced}
                  onClick={() => handleSubmitCreate(true)}
                  className="text-xs"
                >
                  {creating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Posting...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" />
                      <span>Save &amp; Post</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Journal Detail Modal */}
      {detailEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Journal ${detailEntry.journalNumber}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="max-h-[90vh] w-full max-w-2xl overflow-y-auto p-5 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-mono text-base font-bold text-slate-900">
                    {detailEntry.journalNumber}
                  </h3>
                  <Badge tone={JOURNAL_STATUS_TONE[detailEntry.status]}>
                    {detailEntry.status}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {formatAccountingDate(detailEntry.entryDate)} ·{' '}
                  {JOURNAL_SOURCE_LABELS[detailEntry.sourceType] ?? detailEntry.sourceType}
                  {detailEntry.sourceReference ? ` · Ref: ${detailEntry.sourceReference}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailEntry(null)}
                aria-label="Close journal detail"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="rounded-lg border border-slate-200 bg-[#F8FAFC] p-3 text-xs">
                <p className="font-medium text-slate-800">{detailEntry.description}</p>
                {detailEntry.reversalReason && (
                  <p className="mt-1 text-amber-700">
                    Reversal reason: {detailEntry.reversalReason}
                  </p>
                )}
              </div>

              {detailLoading ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#EA580C]" />
                  <span>Loading journal lines...</span>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Account</th>
                        <th className="px-3 py-2">Description</th>
                        <th className="px-3 py-2 text-right">Debit</th>
                        <th className="px-3 py-2 text-right">Credit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(detailEntry.lines ?? []).map((line) => (
                        <tr key={line.id}>
                          <td className="px-3 py-2 text-slate-500">{line.lineNumber}</td>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {line.accountCode ?? line.account?.code ?? ''}{' '}
                            {line.accountName ?? line.account?.name ?? line.accountId}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {line.description || '—'}
                          </td>
                          <td className="tabular-nums px-3 py-2 text-right font-medium text-slate-900">
                            {toNumber(line.debit) > 0 ? formatINRDisplay(line.debit) : '—'}
                          </td>
                          <td className="tabular-nums px-3 py-2 text-right font-medium text-slate-900">
                            {toNumber(line.credit) > 0 ? formatINRDisplay(line.credit) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-slate-200 bg-[#F8FAFC] font-semibold text-slate-900">
                        <td colSpan={3} className="px-3 py-2 text-right">
                          Totals
                        </td>
                        <td className="tabular-nums px-3 py-2 text-right">
                          {formatINRDisplay(detailEntry.totalDebit)}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-right">
                          {formatINRDisplay(detailEntry.totalCredit)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              {showReverseForm && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                  <label
                    htmlFor="reverse-reason"
                    className="block text-xs font-medium text-amber-900"
                  >
                    Reversal Reason
                  </label>
                  <input
                    id="reverse-reason"
                    type="text"
                    value={reverseReason}
                    onChange={(e) => setReverseReason(e.target.value)}
                    placeholder="e.g. Entered against wrong expense account"
                    className="w-full rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => setShowReverseForm(false)}
                      className="text-xs"
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="danger"
                      disabled={actionBusy}
                      onClick={() => handleReverseJournal(detailEntry.id)}
                      className="text-xs"
                    >
                      {actionBusy ? 'Reversing...' : 'Confirm Reversal'}
                    </Button>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
                {detailEntry.status === 'DRAFT' && (
                  <Button
                    disabled={actionBusy}
                    onClick={() => handlePostDraft(detailEntry.id)}
                    className="text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Post Draft</span>
                  </Button>
                )}
                {detailEntry.status === 'POSTED' && !showReverseForm && (
                  <Button
                    variant="secondary"
                    disabled={actionBusy}
                    onClick={() => setShowReverseForm(true)}
                    className="text-xs text-rose-700 hover:bg-rose-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reverse Journal</span>
                  </Button>
                )}
                <Button
                  variant="secondary"
                  onClick={() => setDetailEntry(null)}
                  className="text-xs"
                >
                  Close
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
