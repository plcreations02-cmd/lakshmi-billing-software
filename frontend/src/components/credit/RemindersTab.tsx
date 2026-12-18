'use client';

import { Badge, Button, Card } from '@pl/ui';
import { BellRing, Loader2, Search, Send, Settings2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatINRDisplay,
  getReminderCandidates,
  getReminderSettings,
  sendPaymentReminder,
  updateReminderSettings,
  type ReminderCandidate,
  type ReminderChannel,
  type ReminderSettings,
} from '@/lib/api-client';

const CHANNELS: ReminderChannel[] = ['IN_APP', 'EMAIL', 'SMS', 'WHATSAPP'];

export interface RemindersTabProps {
  isAuthenticated: boolean;
  branchId?: string;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
  onReminderSent?: () => void;
}

export function RemindersTab({
  isAuthenticated,
  branchId,
  onError,
  onNotice,
  onReminderSent,
}: RemindersTabProps) {
  const [loading, setLoading] = useState(false);
  const [candidates, setCandidates] = useState<ReminderCandidate[]>([]);
  const [settings, setSettings] = useState<ReminderSettings | null>(null);

  const [search, setSearch] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState<'UPCOMING' | 'OVERDUE' | ''>(
    '',
  );

  // Settings form
  const [upcomingDaysBefore, setUpcomingDaysBefore] = useState('3');
  const [overdueIntervalsText, setOverdueIntervalsText] = useState('1, 7, 15, 30');
  const [defaultChannel, setDefaultChannel] = useState<ReminderChannel>('IN_APP');
  const [autoRemindersEnabled, setAutoRemindersEnabled] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // Send Reminder Modal
  const [activeCandidate, setActiveCandidate] =
    useState<ReminderCandidate | null>(null);
  const [sendChannel, setSendChannel] = useState<ReminderChannel>('IN_APP');
  const [sendMessage, setSendMessage] = useState('');
  const [sending, setSending] = useState(false);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) {
      setCandidates([]);
      setSettings(null);
      return;
    }

    setLoading(true);
    try {
      const [candResp, settingsResp] = await Promise.all([
        getReminderCandidates({
          branchId,
          search: search.trim() || undefined,
          urgency: urgencyFilter || undefined,
        }),
        getReminderSettings(),
      ]);
      setCandidates(candResp);
      setSettings(settingsResp);
      setUpcomingDaysBefore(String(settingsResp.upcomingDaysBefore ?? 3));
      setOverdueIntervalsText(
        (settingsResp.overdueIntervalsDays ?? [1, 7, 15, 30]).join(', '),
      );
      setDefaultChannel(settingsResp.defaultChannel ?? 'IN_APP');
      setAutoRemindersEnabled(Boolean(settingsResp.autoRemindersEnabled));
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to load payment reminders.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, branchId, search, urgencyFilter, onError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const days = Number.parseInt(upcomingDaysBefore, 10);
    if (!Number.isFinite(days) || days < 0 || days > 60) {
      onError('Upcoming reminder days must be between 0 and 60.');
      return;
    }

    const intervals = overdueIntervalsText
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (intervals.length === 0) {
      onError('Enter at least one positive overdue interval (e.g. 1, 7, 15, 30).');
      return;
    }

    setSavingSettings(true);
    onError(null);
    try {
      const updated = await updateReminderSettings({
        upcomingDaysBefore: days,
        overdueIntervalsDays: intervals,
        defaultChannel,
        autoRemindersEnabled,
      });
      setSettings(updated);
      onNotice('Reminder settings saved.');
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to save reminder settings.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const openSendModal = (cand: ReminderCandidate) => {
    setActiveCandidate(cand);
    setSendChannel(cand.suggestedChannel ?? settings?.defaultChannel ?? 'IN_APP');
    setSendMessage(cand.defaultMessage);
  };

  const handleSendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCandidate) return;

    setSending(true);
    onError(null);
    try {
      await sendPaymentReminder({
        invoiceId: activeCandidate.invoiceId,
        channel: sendChannel,
        message: sendMessage.trim() || undefined,
      });
      onNotice(
        `Reminder sent for ${activeCandidate.invoiceNumber} via ${sendChannel}.`,
      );
      setActiveCandidate(null);
      await loadData();
      onReminderSent?.();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to send payment reminder.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Reminder Settings Panel */}
      <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#EA580C]">
            <Settings2 className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Reminder Settings
            </h2>
            <p className="text-xs text-slate-500">
              Configure upcoming due alerts, overdue cadence, and default channel.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleSaveSettings}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
        >
          <div>
            <label
              htmlFor="rem-upcoming-days"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Upcoming Days Before Due
            </label>
            <input
              id="rem-upcoming-days"
              type="number"
              min="0"
              max="60"
              disabled={!isAuthenticated}
              value={upcomingDaysBefore}
              onChange={(e) => setUpcomingDaysBefore(e.target.value)}
              className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="rem-overdue-intervals"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Overdue Intervals (Days)
            </label>
            <input
              id="rem-overdue-intervals"
              type="text"
              disabled={!isAuthenticated}
              value={overdueIntervalsText}
              onChange={(e) => setOverdueIntervalsText(e.target.value)}
              placeholder="1, 7, 15, 30"
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="rem-default-channel"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Default Channel
            </label>
            <select
              id="rem-default-channel"
              disabled={!isAuthenticated}
              value={defaultChannel}
              onChange={(e) =>
                setDefaultChannel(e.target.value as ReminderChannel)
              }
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              {CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2">
            <input
              id="rem-auto-enabled"
              type="checkbox"
              disabled={!isAuthenticated}
              checked={autoRemindersEnabled}
              onChange={(e) => setAutoRemindersEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
            />
            <label
              htmlFor="rem-auto-enabled"
              className="text-xs font-medium text-slate-800"
            >
              Auto-reminders enabled
            </label>
          </div>

          <div>
            <Button
              type="submit"
              disabled={!isAuthenticated || savingSettings}
              className="w-full bg-[#EA580C] text-white hover:bg-[#C2410C]"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Candidates List */}
      <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Upcoming &amp; Overdue Reminder Candidates
              </h2>
              <p className="text-xs text-slate-500">
                Duplicate sends within the same reminder period are prevented.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer or invoice..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none sm:w-52"
              />
            </div>

            <select
              aria-label="Filter reminder urgency"
              value={urgencyFilter}
              onChange={(e) =>
                setUrgencyFilter(
                  e.target.value as 'UPCOMING' | 'OVERDUE' | '',
                )
              }
              className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">All Urgencies</option>
              <option value="OVERDUE">Overdue</option>
              <option value="UPCOMING">Upcoming</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-14 animate-pulse rounded-lg bg-[#F8FAFC]" />
            ))}
          </div>
        ) : candidates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-8 text-center text-sm text-slate-500">
            {isAuthenticated
              ? 'No upcoming or overdue invoices require a reminder right now.'
              : 'Sign in to view reminder candidates.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {candidates.map((cand) => (
              <div
                key={cand.invoiceId}
                className="flex flex-col justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {cand.partyName}
                    </span>
                    <span className="text-xs font-medium text-slate-600">
                      {cand.invoiceNumber}
                    </span>
                    <Badge
                      tone={cand.urgency === 'OVERDUE' ? 'red' : 'amber'}
                    >
                      {cand.urgency === 'OVERDUE'
                        ? `${cand.daysOverdue}d overdue`
                        : cand.daysUntilDue === 0
                          ? 'Due today'
                          : `Due in ${cand.daysUntilDue ?? 0}d`}
                    </Badge>
                    {cand.alreadySentForPeriod && (
                      <Badge tone="neutral">Sent ({cand.periodKey})</Badge>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    Outstanding:{' '}
                    <span className="tabular-nums font-semibold text-slate-900">
                      {formatINRDisplay(cand.outstandingAmount)}
                    </span>
                    {cand.dueDate &&
                      ` · Due ${new Date(cand.dueDate).toLocaleDateString('en-IN')}`}
                  </p>
                </div>

                <div className="shrink-0">
                  <Button
                    type="button"
                    disabled={cand.alreadySentForPeriod}
                    onClick={() => openSendModal(cand)}
                    className="w-full bg-[#EA580C] text-white hover:bg-[#C2410C] disabled:bg-slate-200 disabled:text-slate-500 sm:w-auto"
                  >
                    <Send className="mr-1.5 h-3.5 w-3.5" />
                    {cand.alreadySentForPeriod ? 'Already Sent' : 'Send Reminder'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Send Reminder Modal */}
      {activeCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setActiveCandidate(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Send reminder for ${activeCandidate.invoiceNumber}`}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Send Payment Reminder
                </h3>
                <p className="text-xs text-slate-500">
                  {activeCandidate.partyName} · {activeCandidate.invoiceNumber} (
                  {formatINRDisplay(activeCandidate.outstandingAmount)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveCandidate(null)}
                aria-label="Close send reminder modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSendReminder} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="send-rem-channel"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Channel
                </label>
                <select
                  id="send-rem-channel"
                  value={sendChannel}
                  onChange={(e) =>
                    setSendChannel(e.target.value as ReminderChannel)
                  }
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
                >
                  {CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="send-rem-message"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Custom Message
                </label>
                <textarea
                  id="send-rem-message"
                  rows={4}
                  value={sendMessage}
                  onChange={(e) => setSendMessage(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-3">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setActiveCandidate(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={sending}
                  className="bg-[#EA580C] text-white hover:bg-[#C2410C]"
                >
                  {sending ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Sending...
                    </span>
                  ) : (
                    'Confirm & Send'
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
