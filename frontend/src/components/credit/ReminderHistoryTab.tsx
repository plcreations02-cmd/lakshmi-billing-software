'use client';

import { Badge, Button, Card } from '@pl/ui';
import { History, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatINRDisplay,
  getReminderHistory,
  type ReminderChannel,
  type ReminderHistoryResponse,
  type ReminderStatus,
} from '@/lib/api-client';

const STATUS_TONE: Record<ReminderStatus, 'green' | 'amber' | 'red'> = {
  SENT: 'green',
  RECORDED: 'amber',
  FAILED: 'red',
};

export interface ReminderHistoryTabProps {
  isAuthenticated: boolean;
  branchId?: string;
  refreshSignal?: number;
  onError: (msg: string | null) => void;
}

export function ReminderHistoryTab({
  isAuthenticated,
  branchId,
  refreshSignal = 0,
  onError,
}: ReminderHistoryTabProps) {
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<ReminderHistoryResponse | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ReminderStatus | ''>('');
  const [channelFilter, setChannelFilter] = useState<ReminderChannel | ''>('');
  const [page, setPage] = useState(1);

  const loadHistory = useCallback(async () => {
    if (!isAuthenticated) {
      setHistory(null);
      return;
    }

    setLoading(true);
    try {
      const resp = await getReminderHistory({
        search: search.trim() || undefined,
        status: statusFilter || undefined,
        channel: channelFilter || undefined,
        branchId,
        page,
        limit: 20,
      });
      setHistory(resp);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to load reminder history.',
      );
    } finally {
      setLoading(false);
    }
  }, [
    isAuthenticated,
    search,
    statusFilter,
    channelFilter,
    branchId,
    page,
    refreshSignal,
    onError,
  ]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const items = history?.items ?? [];

  return (
    <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#EA580C]" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Reminder History
            </h2>
            <p className="text-xs text-slate-500">
              Audit log of sent and recorded customer payment reminders.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search customer or invoice..."
              className="w-48 rounded-lg border border-[#E5E7EB] bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by reminder status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as ReminderStatus | '');
              setPage(1);
            }}
            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#EA580C] focus:outline-none"
          >
            <option value="">All Statuses</option>
            <option value="SENT">SENT</option>
            <option value="RECORDED">RECORDED</option>
            <option value="FAILED">FAILED</option>
          </select>

          <select
            aria-label="Filter by reminder channel"
            value={channelFilter}
            onChange={(e) => {
              setChannelFilter(e.target.value as ReminderChannel | '');
              setPage(1);
            }}
            className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#EA580C] focus:outline-none"
          >
            <option value="">All Channels</option>
            <option value="IN_APP">IN_APP</option>
            <option value="EMAIL">EMAIL</option>
            <option value="SMS">SMS</option>
            <option value="WHATSAPP">WHATSAPP</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="h-12 animate-pulse rounded-lg bg-[#F8FAFC]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-8 text-center text-sm text-slate-500">
          {isAuthenticated
            ? 'No payment reminders logged yet.'
            : 'Sign in to view reminder history.'}
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="pb-2.5 pr-3">Date</th>
                  <th className="pb-2.5 pr-3">Customer</th>
                  <th className="pb-2.5 pr-3">Invoice</th>
                  <th className="pb-2.5 pr-3">Channel</th>
                  <th className="pb-2.5 pr-3">Status</th>
                  <th className="pb-2.5 pr-3 text-right">Outstanding</th>
                  <th className="pb-2.5">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F8FAFC]">
                    <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">
                      {new Date(item.sentAt || item.createdAt).toLocaleString(
                        'en-IN',
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-900">
                      {item.partyName}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700">
                      {item.invoiceNumber ?? '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone="neutral">{item.channel}</Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>
                        {item.status}
                      </Badge>
                    </td>
                    <td className="tabular-nums py-2.5 pr-3 text-right font-semibold text-slate-900">
                      {formatINRDisplay(item.outstandingSnapshot)}
                    </td>
                    <td className="max-w-xs truncate py-2.5 text-slate-600">
                      {item.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-2.5 md:hidden">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {item.partyName}
                  </span>
                  <Badge tone={STATUS_TONE[item.status] ?? 'neutral'}>
                    {item.status}
                  </Badge>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    {item.invoiceNumber ?? '—'} · {item.channel}
                  </span>
                  <span className="tabular-nums font-semibold text-slate-900">
                    {formatINRDisplay(item.outstandingSnapshot)}
                  </span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-[11px] text-slate-600">
                  {item.message}
                </p>
              </div>
            ))}
          </div>

          {history && history.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs text-slate-600">
              <span>
                Page {history.page} of {history.totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={page >= history.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
