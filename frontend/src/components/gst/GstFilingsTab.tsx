'use client';

import { Badge, Button, Card } from '@pl/ui';
import { CheckCircle2, Info, Lock, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  confirmGstFiling,
  listGstFilings,
  reopenGstFiling,
  reviewGstFiling,
  type GstFilingRecord,
  type GstReturnType,
} from '@/lib/api-client';
import {
  FILING_STATUS_LABELS,
  FILING_STATUS_TONE,
  formatGstDate,
} from './gst-helpers';

export interface GstFilingsTabProps {
  isAuthenticated: boolean;
  periodKey: string;
  branchId?: string;
}

export function GstFilingsTab({
  isAuthenticated,
  periodKey,
  branchId,
}: GstFilingsTabProps) {
  const [filings, setFilings] = useState<GstFilingRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [fileModal, setFileModal] = useState<{
    returnType: GstReturnType;
    periodKey: string;
  } | null>(null);
  const [ackNumber, setAckNumber] = useState('');
  const [fileNotes, setFileNotes] = useState('');

  const [reopenModal, setReopenModal] = useState<{
    id?: string;
    returnType: GstReturnType;
    periodKey: string;
  } | null>(null);
  const [reopenReason, setReopenReason] = useState('');

  const loadFilings = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listGstFilings({ branchId });
      setFilings(data);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load GST filing history',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, branchId]);

  useEffect(() => {
    void loadFilings();
  }, [loadFilings]);

  const handleReview = async (returnType: GstReturnType, targetPeriod: string) => {
    setBusyKey(`review-${returnType}-${targetPeriod}`);
    setError(null);
    setSuccessMsg(null);
    try {
      await reviewGstFiling({
        returnType,
        periodKey: targetPeriod,
        branchId,
      });
      setSuccessMsg(`${returnType} for ${targetPeriod} marked as Reviewed.`);
      await loadFilings();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to mark reviewed',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileModal) return;
    const trimmedAck = ackNumber.trim();
    if (!trimmedAck) {
      setError('Acknowledgement number is required.');
      return;
    }
    setBusyKey(`file-${fileModal.returnType}-${fileModal.periodKey}`);
    setError(null);
    setSuccessMsg(null);
    try {
      await confirmGstFiling({
        returnType: fileModal.returnType,
        periodKey: fileModal.periodKey,
        branchId,
        acknowledgementNumber: trimmedAck,
        notes: fileNotes.trim() || undefined,
      });
      setSuccessMsg(
        `${fileModal.returnType} for ${fileModal.periodKey} recorded as Filed (ARN: ${trimmedAck}).`,
      );
      setFileModal(null);
      setAckNumber('');
      setFileNotes('');
      await loadFilings();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to record filing',
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenModal) return;
    const trimmedReason = reopenReason.trim();
    if (!trimmedReason) {
      setError('Reopen reason is mandatory.');
      return;
    }
    setBusyKey(`reopen-${reopenModal.returnType}-${reopenModal.periodKey}`);
    setError(null);
    setSuccessMsg(null);
    try {
      await reopenGstFiling({
        id: reopenModal.id,
        returnType: reopenModal.returnType,
        periodKey: reopenModal.periodKey,
        branchId,
        reason: trimmedReason,
      });
      setSuccessMsg(
        `${reopenModal.returnType} for ${reopenModal.periodKey} reopened.`,
      );
      setReopenModal(null);
      setReopenReason('');
      await loadFilings();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to reopen filing',
      );
    } finally {
      setBusyKey(null);
    }
  };

  if (!isAuthenticated) {
    return (
      <Card className="p-6 text-center text-sm text-slate-600">
        Sign in to manage GST return review, filing acknowledgements, and history.
      </Card>
    );
  }

  const currentPeriodReturns: GstReturnType[] = ['GSTR1', 'GSTR3B'];

  return (
    <div className="space-y-4">
      {/* Honest GSTN Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs text-blue-800">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
        <p>
          <strong>Offline Filing Tracker:</strong> Recording a return as Filed here stores your acknowledgement number (ARN) and locks the period locally for audit compliance. It does <strong>not</strong> transmit data directly to the GSTN portal.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
          {successMsg}
        </div>
      )}

      {/* Current Period Filing Controls */}
      <div className="grid gap-4 md:grid-cols-2">
        {currentPeriodReturns.map((returnType) => {
          const rec = filings.find(
            (f) => f.returnType === returnType && f.periodKey === periodKey,
          );
          const status = rec?.status ?? 'DRAFT';
          return (
            <Card key={returnType} className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    {returnType === 'GSTR1' ? 'GSTR-1' : 'GSTR-3B'} — {periodKey}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {rec?.acknowledgementNumber
                      ? `ARN: ${rec.acknowledgementNumber}`
                      : 'No acknowledgement recorded yet'}
                  </p>
                </div>
                <Badge tone={FILING_STATUS_TONE[status]}>
                  {FILING_STATUS_LABELS[status]}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {(status === 'DRAFT' || status === 'REOPENED') && (
                  <Button
                    variant="secondary"
                    onClick={() => void handleReview(returnType, periodKey)}
                    disabled={busyKey !== null}
                    className="text-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Mark Reviewed</span>
                  </Button>
                )}
                {status !== 'FILED' && (
                  <Button
                    onClick={() => {
                      setAckNumber(rec?.acknowledgementNumber ?? '');
                      setFileNotes(rec?.notes ?? '');
                      setFileModal({ returnType, periodKey });
                    }}
                    disabled={busyKey !== null}
                    className="text-xs"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Confirm Filed</span>
                  </Button>
                )}
                {status === 'FILED' && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setReopenReason('');
                      setReopenModal({ returnType, periodKey });
                    }}
                    disabled={busyKey !== null}
                    className="text-xs"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reopen</span>
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Historical Filing Table */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Historical Filing Log
          </h3>
          <Button
            variant="secondary"
            onClick={() => void loadFilings()}
            disabled={loading}
            className="text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Return</th>
                <th className="px-4 py-2.5">Period</th>
                <th className="px-4 py-2.5">FY</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Acknowledgement #</th>
                <th className="px-4 py-2.5">Reviewed</th>
                <th className="px-4 py-2.5">Filed</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filings.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    No filing records yet. Mark a return as Reviewed or Filed above.
                  </td>
                </tr>
              ) : (
                filings.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {row.returnType === 'GSTR1' ? 'GSTR-1' : 'GSTR-3B'}
                    </td>
                    <td className="px-4 py-2.5 font-mono">{row.periodKey}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {row.financialYear}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={FILING_STATUS_TONE[row.status]}>
                        {FILING_STATUS_LABELS[row.status]}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-700">
                      {row.acknowledgementNumber || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {formatGstDate(row.reviewedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {formatGstDate(row.filedAt)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {row.status === 'FILED' ? (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setReopenReason('');
                            setReopenModal({
                              id: row.id,
                              returnType: row.returnType,
                              periodKey: row.periodKey,
                            });
                          }}
                          className="text-xs"
                        >
                          Reopen
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          onClick={() => {
                            setAckNumber(row.acknowledgementNumber ?? '');
                            setFileNotes(row.notes ?? '');
                            setFileModal({
                              returnType: row.returnType,
                              periodKey: row.periodKey,
                            });
                          }}
                          className="text-xs text-[#EA580C]"
                        >
                          Confirm Filed
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Confirm Filed Modal */}
      {fileModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm GST Return Filed"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="w-full max-w-md space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Confirm {fileModal.returnType === 'GSTR1' ? 'GSTR-1' : 'GSTR-3B'} Filed ({fileModal.periodKey})
              </h3>
              <button
                type="button"
                onClick={() => setFileModal(null)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Recording this status updates your local compliance log only and does not submit to the GSTN portal.
            </p>
            <form onSubmit={(e) => void handleConfirmFile(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="gst-ack-number"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Acknowledgement Number (ARN) *
                </label>
                <input
                  id="gst-ack-number"
                  type="text"
                  required
                  value={ackNumber}
                  onChange={(e) => setAckNumber(e.target.value)}
                  placeholder="e.g. AA2712260012345"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="gst-file-notes"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Notes (optional)
                </label>
                <textarea
                  id="gst-file-notes"
                  rows={2}
                  value={fileNotes}
                  onChange={(e) => setFileNotes(e.target.value)}
                  placeholder="Filed via GST portal"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => setFileModal(null)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={busyKey !== null}
                  className="text-xs"
                >
                  Save Filing Record
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* Reopen Modal */}
      {reopenModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reopen GST Return"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="w-full max-w-md space-y-4 p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">
                Reopen {reopenModal.returnType === 'GSTR1' ? 'GSTR-1' : 'GSTR-3B'} ({reopenModal.periodKey})
              </h3>
              <button
                type="button"
                onClick={() => setReopenModal(null)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleReopen(e)} className="space-y-3">
              <div>
                <label
                  htmlFor="gst-reopen-reason"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Mandatory Reason for Reopening *
                </label>
                <textarea
                  id="gst-reopen-reason"
                  required
                  rows={3}
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder="e.g. Amendment required for missed B2B invoice"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => setReopenModal(null)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={busyKey !== null}
                  className="text-xs"
                >
                  Confirm Reopen
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
