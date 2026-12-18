'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Download,
  Edit2,
  FileText,
  History,
  Loader2,
  LogIn,
  Package,
  Printer,
  Receipt,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  applySupplierCredit,
  approvePurchaseReturn,
  cancelPurchaseReturn,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getPurchaseReturn,
  listPurchaseBills,
  searchDashboard,
  updatePurchaseReturn,
  type AuthSessionResponse,
  type BusinessMembership,
  type PurchaseBillRecord,
  type PurchaseReturnDetailRecord,
  type PurchaseReturnReason,
} from '@/lib/api-client';
import {
  buildStandaloneDebitNoteHtml,
  formatPurchaseDate,
  formatPurchaseDateTime,
  formatPurchaseReturnAuditAction,
  formatQty,
  getPaymentModeLabel,
  PURCHASE_RETURN_CONDITION_STYLES,
  PURCHASE_RETURN_REASON_LABELS,
  PURCHASE_RETURN_REASONS,
  PURCHASE_RETURN_STATUS_STYLES,
  PURCHASE_SETTLEMENT_TYPE_LABELS,
} from './purchase-returns-helpers';

type PrintLayout = 'a4' | 'thermal';

export function PurchaseReturnDetailView({ returnId }: { returnId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialFormat: PrintLayout =
    searchParams.get('format') === 'thermal' ? 'thermal' : 'a4';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [businesses, setBusinesses] = useState<BusinessMembership[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [alertCount, setAlertCount] = useState(0);

  const [topSearchQuery, setTopSearchQuery] = useState('');
  const [topSearchHits, setTopSearchHits] = useState<DashboardSearchHit[]>([]);
  const [topSearchLoading, setTopSearchLoading] = useState(false);

  const [debitNote, setDebitNote] = useState<PurchaseReturnDetailRecord | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [layout, setLayout] = useState<PrintLayout>(initialFormat);

  // Approve action
  const [approving, setApproving] = useState(false);

  // Edit modal (PENDING only)
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editReason, setEditReason] = useState<PurchaseReturnReason>('OTHER');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Cancel modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // Apply Supplier Credit modal
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [openBills, setOpenBills] = useState<PurchaseBillRecord[]>([]);
  const [loadingOpenBills, setLoadingOpenBills] = useState(false);
  const [selectedTargetBillId, setSelectedTargetBillId] = useState('');
  const [applyAmount, setApplyAmount] = useState('');
  const [applyNotes, setApplyNotes] = useState('');
  const [applyError, setApplyError] = useState<string | null>(null);
  const [applyingCredit, setApplyingCredit] = useState(false);

  const loadContextAndReturn = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setDebitNote(null);
      setLoading(false);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);
    try {
      const [detail, myBiz, overview] = await Promise.all([
        getPurchaseReturn(returnId),
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
      ]);
      setDebitNote(detail);
      setBusinesses(myBiz);
      if (overview) {
        setBranches(overview.context.branches);
        setBranchId(overview.context.activeBranchId);
        setAlertCount(
          overview.alerts.lowStock.length +
            overview.alerts.expiringSoon.length +
            overview.alerts.paymentReminders.length,
        );
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setDebitNote(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load purchase return details.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [returnId]);

  useEffect(() => {
    void loadContextAndReturn();
  }, [loadContextAndReturn]);

  useEffect(() => {
    const trimmed = topSearchQuery.trim();
    if (!trimmed || !isAuthenticated) {
      setTopSearchHits([]);
      setTopSearchLoading(false);
      return;
    }
    let cancelled = false;
    setTopSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchDashboard(trimmed, branchId);
        if (!cancelled) setTopSearchHits(result.hits);
      } catch {
        if (!cancelled) setTopSearchHits([]);
      } finally {
        if (!cancelled) setTopSearchLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [topSearchQuery, branchId, isAuthenticated]);

  const handleDownloadDebitNote = () => {
    if (!debitNote) return;
    const html = buildStandaloneDebitNoteHtml(debitNote, layout);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${debitNote.debitNoteNumber}-${layout}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice(
      `Downloaded ${debitNote.debitNoteNumber}-${layout}.html printable debit note.`,
    );
  };

  const handleApprove = async () => {
    if (!debitNote || approving) return;
    setApproving(true);
    setError(null);
    try {
      const updated = await approvePurchaseReturn(debitNote.id);
      setDebitNote(updated);
      setNotice(
        `Debit Note ${updated.debitNoteNumber} approved. Warehouse stock updated and supplier settlement recorded.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to approve purchase return.',
      );
    } finally {
      setApproving(false);
    }
  };

  const openEditModal = () => {
    if (!debitNote) return;
    setEditReason(debitNote.reason);
    setEditNotes(debitNote.notes ?? '');
    setEditError(null);
    setEditModalOpen(true);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debitNote) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await updatePurchaseReturn(debitNote.id, {
        reason: editReason,
        notes: editNotes.trim() || null,
      });
      setDebitNote(updated);
      setEditModalOpen(false);
      setNotice(`Updated debit note ${updated.debitNoteNumber}.`);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Failed to update purchase return.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debitNote) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Cancellation reason must be at least 3 characters.');
      return;
    }

    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelPurchaseReturn(debitNote.id, trimmed);
      setDebitNote(updated);
      setCancelModalOpen(false);
      setCancelReason('');
      setNotice(
        `Debit Note ${updated.debitNoteNumber} has been cancelled and any stock deductions or supplier settlement reversed.`,
      );
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : 'Failed to cancel purchase return.',
      );
    } finally {
      setCancelling(false);
    }
  };

  const openApplyCreditModal = async () => {
    if (!debitNote) return;
    setApplyModalOpen(true);
    setApplyError(null);
    setApplyNotes('');
    setSelectedTargetBillId('');
    setApplyAmount('');
    setLoadingOpenBills(true);
    try {
      const res = await listPurchaseBills({
        supplierId: debitNote.supplierId,
        limit: 50,
      });
      const eligible = res.items.filter(
        (b) =>
          b.status !== 'CANCELLED' &&
          b.status !== 'PAID' &&
          Number.parseFloat(b.balanceDue) > 0,
      );
      setOpenBills(eligible);
      if (eligible.length > 0) {
        const first = eligible[0];
        setSelectedTargetBillId(first.id);
        const remCredit = Number.parseFloat(debitNote.remainingCreditAmount);
        const billDue = Number.parseFloat(first.balanceDue);
        const defaultAmt = Math.min(
          Number.isFinite(remCredit) ? remCredit : 0,
          Number.isFinite(billDue) ? billDue : 0,
        );
        setApplyAmount(defaultAmt > 0 ? defaultAmt.toFixed(2) : '');
      }
    } catch (err) {
      setApplyError(
        err instanceof Error
          ? err.message
          : 'Failed to load open purchase bills for this supplier.',
      );
      setOpenBills([]);
    } finally {
      setLoadingOpenBills(false);
    }
  };

  const handleSelectTargetBill = (billId: string) => {
    setSelectedTargetBillId(billId);
    setApplyError(null);
    if (!debitNote) return;
    const found = openBills.find((b) => b.id === billId);
    if (found) {
      const remCredit = Number.parseFloat(debitNote.remainingCreditAmount);
      const billDue = Number.parseFloat(found.balanceDue);
      const defaultAmt = Math.min(
        Number.isFinite(remCredit) ? remCredit : 0,
        Number.isFinite(billDue) ? billDue : 0,
      );
      setApplyAmount(defaultAmt > 0 ? defaultAmt.toFixed(2) : '');
    }
  };

  const handleApplyCreditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!debitNote) return;
    if (!selectedTargetBillId) {
      setApplyError('Please select a target purchase bill.');
      return;
    }
    const amt = Number.parseFloat(applyAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setApplyError('Enter a valid positive amount to apply.');
      return;
    }
    setApplyingCredit(true);
    setApplyError(null);
    try {
      const updated = await applySupplierCredit(debitNote.id, {
        purchaseBillId: selectedTargetBillId,
        amount: amt.toFixed(2),
        notes: applyNotes.trim() || null,
      });
      setDebitNote(updated);
      setApplyModalOpen(false);
      setNotice(
        `Applied ${formatINRDisplay(amt)} supplier credit from ${updated.debitNoteNumber}.`,
      );
    } catch (err) {
      setApplyError(
        err instanceof Error ? err.message : 'Failed to apply supplier credit.',
      );
    } finally {
      setApplyingCredit(false);
    }
  };

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileMenuOpen((prev) => !prev);
    } else {
      setDesktopCollapsed((prev) => !prev);
    }
  };

  const handleAuthSuccess = (session: AuthSessionResponse) => {
    setIsAuthenticated(true);
    setUserEmail(session.user?.email ?? null);
    void loadContextAndReturn();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setDebitNote(null);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName =
    debitNote?.business?.name || businesses[0]?.name || 'Lakshmi Traders';

  const canApplyCredit =
    Boolean(debitNote) &&
    debitNote?.status === 'APPROVED' &&
    debitNote?.settlementType === 'SUPPLIER_CREDIT' &&
    Number.parseFloat(debitNote?.remainingCreditAmount || '0') > 0;

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Purchases"
        onSelectNav={() => {}}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextId) => setBranchId(nextId || undefined)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopCollapsed}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={handleToggleSidebar}
          searchQuery={topSearchQuery}
          onSearchChange={setTopSearchQuery}
          searchHits={topSearchHits}
          searchLoading={topSearchLoading}
          isAuthenticated={isAuthenticated}
          userEmail={userEmail}
          businessName={businessName}
          alertCount={alertCount}
          onPrint={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          onBellClick={() =>
            setNotice(
              alertCount > 0
                ? `${alertCount} active alert${alertCount === 1 ? '' : 's'} require attention.`
                : 'No pending alerts.',
            )
          }
          onHelpClick={() =>
            setNotice(
              'Switch between A4 Debit Note and Thermal 80mm before printing or downloading.',
            )
          }
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onSignOut={handleSignOut}
          onSelectSearchHit={(hit) => {
            if (hit.entityType === 'INVOICE') {
              router.push(`/sales/${hit.id}`);
            } else if (hit.entityType === 'PRODUCT') {
              router.push(`/inventory/${hit.id}`);
            }
          }}
        />

        <main className="print-container flex-1 space-y-5 p-4 sm:p-6">
          {/* Action Toolbar */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div>
              <Link
                href="/purchases/returns"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Purchase Returns</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {debitNote
                  ? `Debit Note ${debitNote.debitNoteNumber}`
                  : 'Purchase Return & Debit Note'}
              </h1>
            </div>

            {debitNote && (
              <div className="flex flex-wrap items-center gap-2">
                {/* Layout Switcher */}
                <div
                  role="group"
                  aria-label="Print layout"
                  className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5"
                >
                  <button
                    type="button"
                    onClick={() => setLayout('a4')}
                    aria-pressed={layout === 'a4'}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      layout === 'a4'
                        ? 'bg-[#121212] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>A4 Debit Note</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLayout('thermal')}
                    aria-pressed={layout === 'thermal'}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      layout === 'thermal'
                        ? 'bg-[#121212] text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    <span>Thermal 80mm</span>
                  </button>
                </div>

                {debitNote.status === 'PENDING' && (
                  <>
                    <button
                      type="button"
                      disabled={approving}
                      onClick={() => void handleApprove()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#15803D] disabled:opacity-50"
                    >
                      {approving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      <span>Approve Return</span>
                    </button>

                    <button
                      type="button"
                      onClick={openEditModal}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                      <span>Edit Notes/Reason</span>
                    </button>
                  </>
                )}

                {canApplyCredit && (
                  <button
                    type="button"
                    onClick={() => void openApplyCreditModal()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-xs font-semibold text-[#1D4ED8] transition-colors hover:bg-blue-100"
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    <span>Apply Credit to Bill</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') window.print();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / Save PDF</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadDebitNote}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Debit Note</span>
                </button>

                {debitNote.status !== 'CANCELLED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelError(null);
                      setCancelReason('');
                      setCancelModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626] transition-colors hover:bg-red-100"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>Cancel Return</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Unauthenticated */}
          {!isAuthenticated && !loading && (
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>Sign in to view this debit note.</span>
              </div>
              <Button
                variant="primary"
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
                className="bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Sign In
              </Button>
            </div>
          )}

          {/* Error */}
          {error && (
            <div
              role="alert"
              className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[#DC2626]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadContextAndReturn()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* Notice */}
          {notice && (
            <div className="no-print flex items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs text-slate-700 shadow-xs">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {loading ? (
            <Card className="flex items-center justify-center gap-2 border border-[#E5E7EB] bg-white py-16 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
              <span>Loading debit note details...</span>
            </Card>
          ) : debitNote ? (
            <>
              {layout === 'a4' ? (
                /* A4 DEBIT NOTE SHEET */
                <div
                  data-testid="debit-note-sheet-a4"
                  className="print-a4 mx-auto max-w-[210mm] rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xs sm:p-8"
                >
                  {/* Top Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#F97316] pb-5">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-[#F97316]">
                        LAKSHMI BILLING SUITE
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">
                        {debitNote.business?.name || businessName}
                      </h2>
                      {debitNote.business?.legalName &&
                        debitNote.business.legalName !== debitNote.business.name && (
                          <p className="text-xs text-slate-500">
                            {debitNote.business.legalName}
                          </p>
                        )}
                      <p className="mt-1 text-xs text-slate-600">
                        Branch: {debitNote.branch.name} ({debitNote.branch.code}) ·
                        Warehouse: {debitNote.warehouse.name}
                      </p>
                      {debitNote.business?.gstin && (
                        <p className="text-xs text-slate-600">
                          GSTIN:{' '}
                          <span className="font-medium">
                            {debitNote.business.gstin}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="text-left sm:text-right">
                      <p className="text-lg font-bold tracking-tight text-[#C2410C]">
                        DEBIT NOTE
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-800">
                        {debitNote.debitNoteNumber}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        Original Purchase Bill:{' '}
                        <Link
                          href={`/purchases/${debitNote.originalBill.id}`}
                          className="font-semibold text-[#F97316] hover:underline"
                        >
                          {debitNote.originalBill.billNumber}
                        </Link>
                      </p>
                      <p className="text-xs text-slate-600">
                        Date: {formatPurchaseDateTime(debitNote.returnedAt)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 sm:justify-end">
                        <span
                          data-testid="purchase-return-status-badge"
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            PURCHASE_RETURN_STATUS_STYLES[debitNote.status]
                              .badgeClass
                          }`}
                        >
                          {PURCHASE_RETURN_STATUS_STYLES[debitNote.status].label}
                        </span>
                        <span className="rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {PURCHASE_RETURN_REASON_LABELS[debitNote.reason]}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Supplier & Settlement Info */}
                  <div className="mt-5 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Debit Issued To Supplier
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {debitNote.supplier.name}
                      </p>
                      {debitNote.supplier.phone && (
                        <p className="text-xs text-slate-600">
                          Phone: {debitNote.supplier.phone}
                        </p>
                      )}
                      {debitNote.supplier.gstin && (
                        <p className="text-xs text-slate-600">
                          GSTIN: {debitNote.supplier.gstin}
                        </p>
                      )}
                      {debitNote.supplier.address && (
                        <p className="mt-1 text-xs text-slate-600">
                          {debitNote.supplier.address}
                        </p>
                      )}
                    </div>

                    <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Settlement &amp; GST Details
                      </p>
                      <div className="mt-1.5 space-y-1">
                        <p>
                          Settlement:{' '}
                          <span className="font-semibold text-slate-900">
                            {
                              PURCHASE_SETTLEMENT_TYPE_LABELS[
                                debitNote.settlementType
                              ]
                            }
                            {debitNote.settlementType === 'SUPPLIER_REFUND' &&
                            debitNote.refundMode
                              ? ` (${getPaymentModeLabel(debitNote.refundMode)})`
                              : ''}
                          </span>
                        </p>
                        <p>
                          Supply Type:{' '}
                          <span className="font-semibold text-slate-900">
                            {debitNote.gstType === 'INTER_STATE'
                              ? 'Inter-State (IGST)'
                              : 'Intra-State (CGST + SGST)'}
                          </span>
                        </p>
                        {debitNote.settlementType === 'SUPPLIER_CREDIT' && (
                          <p>
                            Remaining Credit:{' '}
                            <span
                              data-testid="remaining-supplier-credit"
                              className="tabular-nums font-semibold text-[#2563EB]"
                            >
                              {formatINRDisplay(debitNote.remainingCreditAmount)}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <div className="mt-6 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-y border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-2.5 py-2.5 text-center">#</th>
                          <th className="px-2.5 py-2.5">Item &amp; Condition</th>
                          <th className="px-2.5 py-2.5 text-right">Qty</th>
                          <th className="px-2.5 py-2.5 text-right">Unit Cost</th>
                          <th className="px-2.5 py-2.5 text-right">Disc</th>
                          <th className="px-2.5 py-2.5 text-right">GST</th>
                          <th className="px-2.5 py-2.5 text-right">Debit Amt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {debitNote.items.map((item, idx) => {
                          const condStyle =
                            PURCHASE_RETURN_CONDITION_STYLES[item.condition];
                          return (
                            <tr key={item.id}>
                              <td className="px-2.5 py-3 text-center text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-3">
                                <p className="font-semibold text-slate-900">
                                  {item.product.name}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                  <span>SKU: {item.product.sku}</span>
                                  {item.batchNumber && (
                                    <span>· Batch: {item.batchNumber}</span>
                                  )}
                                  <span
                                    className={`inline-flex rounded-full border px-1.5 py-0.25 text-[10px] font-semibold ${condStyle.badgeClass}`}
                                  >
                                    {condStyle.shortLabel}
                                    {item.condition === 'SALEABLE' &&
                                    item.deductedFromWarehouse
                                      ? ' (Stock Deducted)'
                                      : ''}
                                  </span>
                                </div>
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right text-slate-700">
                                {formatQty(item.quantity)} {item.product.unit}
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right text-slate-700">
                                {formatINRDisplay(item.unitCost)}
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right text-slate-600">
                                {formatINRDisplay(item.discountAmount)}
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right text-slate-600">
                                {Number.parseFloat(item.taxRate)}% (
                                {formatINRDisplay(item.taxAmount)})
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right font-semibold text-slate-900">
                                {formatINRDisplay(item.lineTotal)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Totals & Notes */}
                  <div className="mt-6 grid gap-6 sm:grid-cols-12">
                    <div className="space-y-3 sm:col-span-7">
                      {debitNote.notes && (
                        <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs text-slate-600">
                          <p className="font-semibold text-slate-800">Notes</p>
                          <p className="mt-1 whitespace-pre-wrap">
                            {debitNote.notes}
                          </p>
                        </div>
                      )}
                      {debitNote.cancellationReason && (
                        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
                          <p className="font-semibold">Cancellation Reason</p>
                          <p className="mt-1">{debitNote.cancellationReason}</p>
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-5">
                      <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(debitNote.subtotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Pro-Rata Discount</span>
                          <span className="tabular-nums font-medium text-slate-700">
                            -{formatINRDisplay(debitNote.discountAmount)}
                          </span>
                        </div>
                        {debitNote.gstType === 'INTER_STATE' ? (
                          <div className="flex justify-between text-slate-600">
                            <span>IGST</span>
                            <span className="tabular-nums font-medium text-slate-900">
                              {formatINRDisplay(debitNote.igstAmount)}
                            </span>
                          </div>
                        ) : (
                          <>
                            <div className="flex justify-between text-slate-600">
                              <span>CGST</span>
                              <span className="tabular-nums font-medium text-slate-900">
                                {formatINRDisplay(debitNote.cgstAmount)}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                              <span>SGST</span>
                              <span className="tabular-nums font-medium text-slate-900">
                                {formatINRDisplay(debitNote.sgstAmount)}
                              </span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-between border-t border-[#E5E7EB] pt-2.5 text-sm font-bold text-slate-900">
                          <span>Total Debit Note</span>
                          <span className="tabular-nums text-[#F97316]">
                            {formatINRDisplay(debitNote.totalAmount)}
                          </span>
                        </div>
                        {Number.parseFloat(debitNote.refundAmount) > 0 && (
                          <div className="flex justify-between text-[#15803D]">
                            <span>Supplier Refund</span>
                            <span className="tabular-nums font-semibold">
                              {formatINRDisplay(debitNote.refundAmount)}
                            </span>
                          </div>
                        )}
                        {Number.parseFloat(debitNote.creditAmount) > 0 && (
                          <div className="flex justify-between text-[#2563EB]">
                            <span>Supplier Credit</span>
                            <span className="tabular-nums font-semibold">
                              {formatINRDisplay(debitNote.creditAmount)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-8 border-t border-[#E5E7EB] pt-4 text-center text-[11px] text-slate-500">
                    Computer-generated GST Debit Note powered by{' '}
                    <span className="font-semibold text-slate-700">
                      LAKSHMI BILLING SUITE
                    </span>
                    .
                  </div>
                </div>
              ) : (
                /* THERMAL 80MM DEBIT NOTE SHEET */
                <div
                  data-testid="debit-note-sheet-thermal"
                  className="print-thermal mx-auto w-full max-w-[320px] rounded-xl border border-[#E5E7EB] bg-white p-4 font-mono text-xs text-slate-900 shadow-xs"
                >
                  <div className="text-center">
                    <p className="text-[10px] font-bold tracking-widest text-[#F97316]">
                      LAKSHMI BILLING SUITE
                    </p>
                    <p className="mt-0.5 text-sm font-bold">
                      {debitNote.business?.name || businessName}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {debitNote.branch.name} ({debitNote.branch.code})
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#C2410C]">
                      DEBIT NOTE
                    </p>
                  </div>

                  <div className="my-2.5 border-t border-dashed border-slate-300" />

                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span>DN #:</span>
                      <span className="font-bold">{debitNote.debitNoteNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Orig Bill:</span>
                      <span>{debitNote.originalBill.billNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Date:</span>
                      <span>{formatPurchaseDateTime(debitNote.returnedAt)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Supplier:</span>
                      <span className="truncate pl-2 font-semibold">
                        {debitNote.supplier.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Status:</span>
                      <span
                        data-testid="purchase-return-status-badge"
                        className="font-bold"
                      >
                        {debitNote.status}
                      </span>
                    </div>
                  </div>

                  <div className="my-2.5 border-t border-dashed border-slate-300" />

                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-dashed border-slate-300">
                        <th className="py-1 text-left">Item</th>
                        <th className="py-1 text-right">Debit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {debitNote.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-1.5 pr-2 align-top">
                            <div className="font-semibold">{item.product.name}</div>
                            <div className="text-[10px] text-slate-600">
                              {formatQty(item.quantity)} {item.product.unit} ×{' '}
                              {formatINRDisplay(item.unitCost)} · {item.condition}
                            </div>
                          </td>
                          <td className="tabular-nums py-1.5 text-right align-top font-semibold">
                            {formatINRDisplay(item.lineTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  <div className="my-2.5 border-t border-dashed border-slate-300" />

                  <div className="space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span className="tabular-nums">
                        {formatINRDisplay(debitNote.subtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Discount</span>
                      <span className="tabular-nums">
                        -{formatINRDisplay(debitNote.discountAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST</span>
                      <span className="tabular-nums">
                        {formatINRDisplay(debitNote.taxAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-dashed border-slate-300 pt-1.5 text-xs font-bold">
                      <span>TOTAL DEBIT</span>
                      <span className="tabular-nums">
                        {formatINRDisplay(debitNote.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 text-center text-[10px] text-slate-500">
                    Powered by LAKSHMI BILLING SUITE
                  </div>
                </div>
              )}

              {/* Supplier Credit Applications Section (Non-printable) */}
              {debitNote.settlementType === 'SUPPLIER_CREDIT' && (
                <Card
                  data-testid="supplier-credit-section"
                  className="no-print mx-auto max-w-[210mm] border border-[#E5E7EB] bg-white p-5 shadow-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Wallet className="h-4 w-4 text-[#F97316]" />
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          Supplier Credit Applications
                        </h2>
                        <p className="text-xs text-slate-500">
                          Credit Issued:{' '}
                          <strong className="tabular-nums text-slate-900">
                            {formatINRDisplay(debitNote.creditAmount)}
                          </strong>{' '}
                          · Remaining Available:{' '}
                          <strong className="tabular-nums text-[#2563EB]">
                            {formatINRDisplay(debitNote.remainingCreditAmount)}
                          </strong>
                        </p>
                      </div>
                    </div>
                    {canApplyCredit && (
                      <button
                        type="button"
                        onClick={() => void openApplyCreditModal()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#EA580C]"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        <span>Apply Credit to Purchase Bill</span>
                      </button>
                    )}
                  </div>

                  {!debitNote.creditApplications ||
                  debitNote.creditApplications.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      No supplier credit has been applied to purchase bills yet.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB] text-xs">
                      {debitNote.creditApplications.map((app) => (
                        <li
                          key={app.id}
                          className="flex items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <Link
                              href={`/purchases/${app.purchaseBillId}`}
                              className="font-semibold text-slate-900 hover:text-[#F97316] hover:underline"
                            >
                              {app.purchaseBill?.billNumber || app.purchaseBillId}
                            </Link>
                            <p className="text-[11px] text-slate-500">
                              {formatPurchaseDateTime(app.createdAt)}
                              {app.notes ? ` · ${app.notes}` : ''}
                            </p>
                          </div>
                          <span className="tabular-nums shrink-0 font-bold text-[#15803D]">
                            {formatINRDisplay(app.appliedAmount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}

              {/* Inventory Movements & Audit Trail (Non-printable) */}
              <div className="no-print mx-auto grid max-w-[210mm] gap-4 lg:grid-cols-2">
                <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
                  <div className="mb-3 flex items-center gap-2">
                    <Package className="h-4 w-4 text-[#F97316]" />
                    <h2 className="text-sm font-bold text-slate-900">
                      Inventory Movements
                    </h2>
                  </div>
                  {!debitNote.inventoryMovements ||
                  debitNote.inventoryMovements.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No inventory movements recorded yet. Movements are posted when a purchase return is approved or cancelled.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB] text-xs">
                      {debitNote.inventoryMovements.map((mv) => {
                        const delta = Number.parseFloat(mv.quantityDelta);
                        return (
                          <li key={mv.id} className="py-2.5 first:pt-0 last:pb-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {mv.product?.name || mv.productId}
                              </span>
                              <span
                                className={`tabular-nums font-bold ${
                                  !mv.isSaleable
                                    ? 'text-[#B91C1C]'
                                    : delta >= 0
                                      ? 'text-[#15803D]'
                                      : 'text-[#B45309]'
                                }`}
                              >
                                {delta >= 0 ? '+' : ''}
                                {formatQty(mv.quantityDelta)}{' '}
                                {mv.product?.unit || ''}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {mv.movementType} ·{' '}
                              {mv.isSaleable
                                ? 'Saleable Stock'
                                : 'Damaged Quarantine'}{' '}
                              · {formatPurchaseDateTime(mv.createdAt)}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>

                <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
                  <div className="mb-3 flex items-center gap-2">
                    <History className="h-4 w-4 text-[#F97316]" />
                    <h2 className="text-sm font-bold text-slate-900">Audit Log</h2>
                  </div>
                  {!debitNote.auditLogs || debitNote.auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No audit events recorded yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB] text-xs">
                      {debitNote.auditLogs.map((log) => (
                        <li key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {formatPurchaseReturnAuditAction(log.action)}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {formatPurchaseDateTime(log.createdAt)}
                            </span>
                          </div>
                          {log.actorUser && (
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              By {log.actorUser.fullName} ({log.actorUser.email})
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </>
          ) : null}
        </main>
      </div>

      {/* Edit Notes/Reason Modal */}
      {editModalOpen && debitNote && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-purchase-return-title"
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="edit-purchase-return-title"
                  className="text-base font-bold text-slate-900"
                >
                  Edit Purchase Return
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Update reason or notes for{' '}
                  <strong>{debitNote.debitNoteNumber}</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                aria-label="Close modal"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="edit-purchase-return-reason"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Return Reason
                </label>
                <select
                  id="edit-purchase-return-reason"
                  value={editReason}
                  onChange={(e) =>
                    setEditReason(e.target.value as PurchaseReturnReason)
                  }
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                >
                  {PURCHASE_RETURN_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-purchase-return-notes"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Notes
                </label>
                <textarea
                  id="edit-purchase-return-notes"
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              {editError && (
                <p
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-xs font-medium text-[#DC2626]"
                >
                  {editError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C] disabled:opacity-50"
                >
                  {savingEdit ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Apply Supplier Credit Modal */}
      {applyModalOpen && debitNote && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="apply-credit-title"
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="apply-credit-title"
                  className="text-base font-bold text-slate-900"
                >
                  Apply Supplier Credit to Purchase Bill
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Available credit from{' '}
                  <strong>{debitNote.debitNoteNumber}</strong>:{' '}
                  <strong className="tabular-nums text-[#2563EB]">
                    {formatINRDisplay(debitNote.remainingCreditAmount)}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApplyModalOpen(false)}
                aria-label="Close modal"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleApplyCreditSubmit} className="mt-4 space-y-4">
              {loadingOpenBills ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                  <span>Loading open purchase bills...</span>
                </div>
              ) : openBills.length === 0 ? (
                <p className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs text-slate-600">
                  No open unpaid or partial purchase bills found for{' '}
                  {debitNote.supplier.name}.
                </p>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="apply-credit-bill"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Target Purchase Bill <span className="text-[#DC2626]">*</span>
                    </label>
                    <select
                      id="apply-credit-bill"
                      value={selectedTargetBillId}
                      onChange={(e) => handleSelectTargetBill(e.target.value)}
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                    >
                      {openBills.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.billNumber} · Due {formatINRDisplay(b.balanceDue)} (
                          {formatPurchaseDate(b.billedAt)})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="apply-credit-amount"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Amount to Apply (INR){' '}
                      <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      id="apply-credit-amount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={applyAmount}
                      onChange={(e) => {
                        setApplyAmount(e.target.value);
                        setApplyError(null);
                      }}
                      className="tabular-nums w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="apply-credit-notes"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Notes (Optional)
                    </label>
                    <input
                      id="apply-credit-notes"
                      type="text"
                      value={applyNotes}
                      onChange={(e) => setApplyNotes(e.target.value)}
                      placeholder="e.g. Adjusted against next supplier bill"
                      className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                </>
              )}

              {applyError && (
                <p
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-xs font-medium text-[#DC2626]"
                >
                  {applyError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setApplyModalOpen(false)}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                {openBills.length > 0 && (
                  <button
                    type="submit"
                    disabled={applyingCredit}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C] disabled:opacity-50"
                  >
                    {applyingCredit ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Applying...</span>
                      </>
                    ) : (
                      <span>Confirm Credit Application</span>
                    )}
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Purchase Return Modal */}
      {cancelModalOpen && debitNote && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-purchase-return-title"
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="cancel-purchase-return-title"
                  className="text-base font-bold text-slate-900"
                >
                  Cancel Purchase Return
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Cancelling <strong>{debitNote.debitNoteNumber}</strong> will
                  reverse any stock deductions and supplier settlement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                aria-label="Close modal"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCancelSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="cancel-purchase-return-reason-input"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Cancellation Reason <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  id="cancel-purchase-return-reason-input"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setCancelError(null);
                  }}
                  placeholder="e.g. Supplier rejected return claim"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                />
                {cancelError && (
                  <p
                    role="alert"
                    className="mt-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-2 text-xs font-medium text-[#DC2626]"
                  >
                    {cancelError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelModalOpen(false)}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Keep Debit Note
                </button>
                <button
                  type="submit"
                  disabled={cancelling}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {cancelling ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Cancelling...</span>
                    </>
                  ) : (
                    <span>Confirm Cancellation</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
