'use client';

import type { BranchSummary } from '@pl/shared';
import { Badge, Card } from '@pl/ui';
import { Calendar, FileText, Search, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  formatINRDisplay,
  getPayablesAging,
  getReceivablesAging,
  type AgingBucketKey,
  type AgingReportResponse,
} from '@/lib/api-client';

const BUCKET_META: Array<{ key: AgingBucketKey; label: string; color: string }> = [
  { key: 'CURRENT', label: 'Current', color: 'text-[#15803D]' },
  { key: 'DAYS_1_30', label: '1–30 Days', color: 'text-[#D97706]' },
  { key: 'DAYS_31_60', label: '31–60 Days', color: 'text-[#EA580C]' },
  { key: 'DAYS_61_90', label: '61–90 Days', color: 'text-[#DC2626]' },
  { key: 'DAYS_90_PLUS', label: '>90 Days', color: 'text-[#991B1B]' },
];

export interface AgingReportTabProps {
  mode: 'AR' | 'AP';
  isAuthenticated: boolean;
  branches: BranchSummary[];
  defaultBranchId?: string;
  onError: (msg: string | null) => void;
}

export function AgingReportTab({
  mode,
  isAuthenticated,
  branches,
  defaultBranchId,
  onError,
}: AgingReportTabProps) {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [asOfDate, setAsOfDate] = useState(todayIso);
  const [branchFilter, setBranchFilter] = useState(defaultBranchId ?? '');
  const [search, setSearch] = useState('');
  const [bucketFilter, setBucketFilter] = useState<AgingBucketKey | ''>('');
  const [breakdownView, setBreakdownView] = useState<'party' | 'document'>(
    'party',
  );
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<AgingReportResponse | null>(null);

  useEffect(() => {
    if (defaultBranchId && !branchFilter) {
      setBranchFilter(defaultBranchId);
    }
  }, [defaultBranchId, branchFilter]);

  const loadAging = useCallback(async () => {
    if (!isAuthenticated) {
      setReport(null);
      return;
    }

    setLoading(true);
    try {
      const fetcher = mode === 'AR' ? getReceivablesAging : getPayablesAging;
      const resp = await fetcher({
        asOfDate: asOfDate || undefined,
        branchId: branchFilter || undefined,
        search: search.trim() || undefined,
        bucket: bucketFilter || undefined,
      });
      setReport(resp);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : `Failed to load ${mode === 'AR' ? 'AR' : 'AP'} aging report.`,
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, mode, asOfDate, branchFilter, search, bucketFilter, onError]);

  useEffect(() => {
    void loadAging();
  }, [loadAging]);

  const partyLabel = mode === 'AR' ? 'Customer' : 'Supplier';
  const docLabel = mode === 'AR' ? 'Invoice' : 'Bill';

  const bucketMap = useMemo(() => {
    const map = new Map<AgingBucketKey, { amount: string; count: number }>();
    for (const b of report?.buckets ?? []) {
      map.set(b.bucket, { amount: b.amount, count: b.count });
    }
    return map;
  }, [report]);

  return (
    <div className="space-y-4">
      {/* Filter Bar */}
      <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
          <div>
            <label
              htmlFor={`aging-date-${mode}`}
              className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700"
            >
              <Calendar className="h-3.5 w-3.5 text-[#EA580C]" />
              <span>As of Date</span>
            </label>
            <input
              id={`aging-date-${mode}`}
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={`aging-branch-${mode}`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Branch
            </label>
            <select
              id={`aging-branch-${mode}`}
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={`aging-bucket-${mode}`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Bucket Filter
            </label>
            <select
              id={`aging-bucket-${mode}`}
              value={bucketFilter}
              onChange={(e) =>
                setBucketFilter(e.target.value as AgingBucketKey | '')
              }
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">All Buckets</option>
              {BUCKET_META.map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor={`aging-search-${mode}`}
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Search {partyLabel} / {docLabel}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                id={`aging-search-${mode}`}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${partyLabel.toLowerCase()}...`}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-right">
            <p className="text-[11px] font-medium text-slate-500">
              Total {mode === 'AR' ? 'Receivable' : 'Payable'}
            </p>
            <p
              data-testid={`aging-total-${mode}`}
              className="tabular-nums text-sm font-bold text-slate-900"
            >
              {formatINRDisplay(report?.totalOutstanding ?? '0')}
            </p>
          </div>
        </div>
      </Card>

      {/* 5-Bucket Summary Cards */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-5">
        {BUCKET_META.map((meta) => {
          const stats = bucketMap.get(meta.key) ?? { amount: '0', count: 0 };
          const active = bucketFilter === meta.key;
          return (
            <button
              key={meta.key}
              type="button"
              onClick={() =>
                setBucketFilter((prev) => (prev === meta.key ? '' : meta.key))
              }
              className={`rounded-xl border p-3.5 text-left transition-all ${
                active
                  ? 'border-[#EA580C] bg-[#FFF7ED] shadow-xs'
                  : 'border-[#E5E7EB] bg-white hover:border-slate-300'
              }`}
            >
              <p className="text-xs font-medium text-slate-500">{meta.label}</p>
              <p className={`tabular-nums mt-1 text-lg font-bold ${meta.color}`}>
                {formatINRDisplay(stats.amount)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {stats.count} {docLabel.toLowerCase()}
                {stats.count === 1 ? '' : 's'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Breakdown Toggle + Table */}
      <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              {mode === 'AR'
                ? 'Accounts Receivable Aging Breakdown'
                : 'Accounts Payable Aging Breakdown'}
            </h2>
            <p className="text-xs text-slate-500">
              Reconciled as of {report?.asOfDate || asOfDate}
            </p>
          </div>

          <div
            role="group"
            aria-label="Aging breakdown view"
            className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-1"
          >
            <button
              type="button"
              onClick={() => setBreakdownView('party')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                breakdownView === 'party'
                  ? 'bg-[#EA580C] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>{partyLabel}-wise</span>
            </button>
            <button
              type="button"
              onClick={() => setBreakdownView('document')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                breakdownView === 'document'
                  ? 'bg-[#EA580C] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>{docLabel}-wise</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-10 animate-pulse rounded-lg bg-[#F8FAFC]" />
            ))}
          </div>
        ) : !isAuthenticated ? (
          <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-8 text-center text-sm text-slate-600">
            Sign in to view {mode === 'AR' ? 'receivables' : 'payables'} aging.
          </div>
        ) : breakdownView === 'party' ? (
          (report?.byParty ?? []).length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-8 text-center text-sm text-slate-500">
              No outstanding {mode === 'AR' ? 'receivables' : 'payables'} found for
              the selected filters.
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="pb-2.5 pr-3">{partyLabel}</th>
                      <th className="pb-2.5 pr-3 text-right">Current</th>
                      <th className="pb-2.5 pr-3 text-right">1–30d</th>
                      <th className="pb-2.5 pr-3 text-right">31–60d</th>
                      <th className="pb-2.5 pr-3 text-right">61–90d</th>
                      <th className="pb-2.5 pr-3 text-right">&gt;90d</th>
                      <th className="pb-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB]">
                    {(report?.byParty ?? []).map((row) => (
                      <tr key={row.partyId} className="hover:bg-[#F8FAFC]">
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-slate-900">
                            {row.partyName}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {row.documentCount} {docLabel.toLowerCase()}
                            {row.documentCount === 1 ? '' : 's'}
                            {row.phone ? ` · ${row.phone}` : ''}
                          </p>
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right text-slate-700">
                          {formatINRDisplay(row.current)}
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right text-slate-700">
                          {formatINRDisplay(row.days1To30)}
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right text-slate-700">
                          {formatINRDisplay(row.days31To60)}
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right text-slate-700">
                          {formatINRDisplay(row.days61To90)}
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right font-medium text-[#DC2626]">
                          {formatINRDisplay(row.days90Plus)}
                        </td>
                        <td className="tabular-nums py-2.5 text-right font-bold text-slate-900">
                          {formatINRDisplay(row.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2.5 md:hidden">
                {(report?.byParty ?? []).map((row) => (
                  <div
                    key={row.partyId}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {row.partyName}
                      </span>
                      <span className="tabular-nums font-bold text-slate-900">
                        {formatINRDisplay(row.total)}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] text-slate-600">
                      <span>Cur: {formatINRDisplay(row.current)}</span>
                      <span>1-30: {formatINRDisplay(row.days1To30)}</span>
                      <span>31-60: {formatINRDisplay(row.days31To60)}</span>
                      <span>61-90: {formatINRDisplay(row.days61To90)}</span>
                      <span className="text-[#DC2626]">
                        &gt;90: {formatINRDisplay(row.days90Plus)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )
        ) : (report?.byDocument ?? []).length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-8 text-center text-sm text-slate-500">
            No open {docLabel.toLowerCase()}s found for the selected filters.
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="pb-2.5 pr-3">{docLabel} #</th>
                    <th className="pb-2.5 pr-3">{partyLabel}</th>
                    <th className="pb-2.5 pr-3">Due Date</th>
                    <th className="pb-2.5 pr-3">Bucket</th>
                    <th className="pb-2.5 pr-3 text-right">Total</th>
                    <th className="pb-2.5 text-right">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {(report?.byDocument ?? []).map((doc) => (
                    <tr key={doc.documentId} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">
                        {doc.documentNumber}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {doc.partyName}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {doc.dueDate
                          ? new Date(doc.dueDate).toLocaleDateString('en-IN')
                          : 'On receipt'}
                        {doc.daysPastDue > 0 && (
                          <span className="ml-1.5 text-[11px] font-semibold text-[#DC2626]">
                            ({doc.daysPastDue}d)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge
                          tone={
                            doc.bucket === 'CURRENT'
                              ? 'green'
                              : doc.bucket === 'DAYS_1_30' ||
                                  doc.bucket === 'DAYS_31_60'
                                ? 'amber'
                                : 'red'
                          }
                        >
                          {BUCKET_META.find((b) => b.key === doc.bucket)?.label ??
                            doc.bucket}
                        </Badge>
                      </td>
                      <td className="tabular-nums py-2.5 pr-3 text-right text-slate-600">
                        {formatINRDisplay(doc.totalAmount)}
                      </td>
                      <td className="tabular-nums py-2.5 text-right font-bold text-slate-900">
                        {formatINRDisplay(doc.outstandingAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-2.5 md:hidden">
              {(report?.byDocument ?? []).map((doc) => (
                <div
                  key={doc.documentId}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {doc.documentNumber}
                    </span>
                    <span className="tabular-nums font-bold text-slate-900">
                      {formatINRDisplay(doc.outstandingAmount)}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{doc.partyName}</p>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      Due:{' '}
                      {doc.dueDate
                        ? new Date(doc.dueDate).toLocaleDateString('en-IN')
                        : 'On receipt'}
                    </span>
                    <span>
                      {BUCKET_META.find((b) => b.key === doc.bucket)?.label ??
                        doc.bucket}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
