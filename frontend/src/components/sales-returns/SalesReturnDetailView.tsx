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
  approveSalesReturn,
  cancelSalesReturn,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getSalesReturn,
  searchDashboard,
  updateSalesReturn,
  type AuthSessionResponse,
  type BusinessMembership,
  type ReturnReason,
  type SalesReturnDetailRecord,
} from '@/lib/api-client';
import {
  buildStandaloneCreditNoteHtml,
  formatInvoiceDate,
  formatInvoiceDateTime,
  formatQty,
  formatReturnAuditAction,
  getPaymentModeLabel,
  RETURN_CONDITION_STYLES,
  RETURN_REASON_LABELS,
  RETURN_REASONS,
  SALES_RETURN_STATUS_STYLES,
  SETTLEMENT_TYPE_LABELS,
} from './sales-returns-helpers';

type PrintLayout = 'a4' | 'thermal';

export function SalesReturnDetailView({ returnId }: { returnId: string }) {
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

  const [creditNote, setCreditNote] = useState<SalesReturnDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [layout, setLayout] = useState<PrintLayout>(initialFormat);

  // Approve action
  const [approving, setApproving] = useState(false);

  // Edit modal (PENDING only)
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editReason, setEditReason] = useState<ReturnReason>('OTHER');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Cancel modal
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadContextAndReturn = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setCreditNote(null);
      setLoading(false);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);
    try {
      const [detail, myBiz, overview] = await Promise.all([
        getSalesReturn(returnId),
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
      ]);
      setCreditNote(detail);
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
        setCreditNote(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load sales return details.',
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

  const handleDownloadCreditNote = () => {
    if (!creditNote) return;
    const html = buildStandaloneCreditNoteHtml(creditNote, layout);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${creditNote.creditNoteNumber}-${layout}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice(
      `Downloaded ${creditNote.creditNoteNumber}-${layout}.html printable credit note.`,
    );
  };

  const handleApprove = async () => {
    if (!creditNote || approving) return;
    setApproving(true);
    setError(null);
    try {
      const updated = await approveSalesReturn(creditNote.id);
      setCreditNote(updated);
      setNotice(
        `Credit Note ${updated.creditNoteNumber} approved. Saleable items restocked and settlement applied.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to approve sales return.',
      );
    } finally {
      setApproving(false);
    }
  };

  const openEditModal = () => {
    if (!creditNote) return;
    setEditReason(creditNote.reason);
    setEditNotes(creditNote.notes ?? '');
    setEditError(null);
    setEditModalOpen(true);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditNote) return;
    setSavingEdit(true);
    setEditError(null);
    try {
      const updated = await updateSalesReturn(creditNote.id, {
        reason: editReason,
        notes: editNotes.trim() || null,
      });
      setCreditNote(updated);
      setEditModalOpen(false);
      setNotice(`Updated return ${updated.creditNoteNumber}.`);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Failed to update sales return.',
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditNote) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Cancellation reason must be at least 3 characters.');
      return;
    }

    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelSalesReturn(creditNote.id, trimmed);
      setCreditNote(updated);
      setCancelModalOpen(false);
      setCancelReason('');
      setNotice(
        `Credit Note ${updated.creditNoteNumber} has been cancelled and any restocked inventory/settlement reversed.`,
      );
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : 'Failed to cancel sales return.',
      );
    } finally {
      setCancelling(false);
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
    setCreditNote(null);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName =
    creditNote?.business?.name || businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Sales & Billing"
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
              'Switch between A4 Credit Note and Thermal 80mm before printing or downloading.',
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
                href="/sales/returns"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Sales Returns</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {creditNote
                  ? `Credit Note ${creditNote.creditNoteNumber}`
                  : 'Sales Return & Credit Note'}
              </h1>
            </div>

            {creditNote && (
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
                    <span>A4 Credit Note</span>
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

                {creditNote.status === 'PENDING' && (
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
                  onClick={handleDownloadCreditNote}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Credit Note</span>
                </button>

                {creditNote.status !== 'CANCELLED' && (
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
                <span>Sign in to view this credit note.</span>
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
              <span>Loading credit note details...</span>
            </Card>
          ) : creditNote ? (
            <>
              {layout === 'a4' ? (
                /* A4 CREDIT NOTE SHEET */
                <div
                  data-testid="credit-note-sheet-a4"
                  className="print-a4 mx-auto max-w-[210mm] rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xs sm:p-8"
                >
                  {/* Top Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#F97316] pb-5">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-widest text-[#F97316]">
                        LAKSHMI BILLING SUITE
                      </p>
                      <h2 className="mt-1 text-xl font-bold text-slate-900">
                        {creditNote.business?.name || businessName}
                      </h2>
                      {creditNote.business?.legalName &&
                        creditNote.business.legalName !== creditNote.business.name && (
                          <p className="text-xs text-slate-500">
                            {creditNote.business.legalName}
                          </p>
                        )}
                      <p className="mt-1 text-xs text-slate-600">
                        Branch: {creditNote.branch.name} ({creditNote.branch.code}) ·
                        Warehouse: {creditNote.warehouse.name}
                      </p>
                      {creditNote.business?.gstin && (
                        <p className="text-xs text-slate-600">
                          GSTIN:{' '}
                          <span className="font-medium">
                            {creditNote.business.gstin}
                          </span>
                        </p>
                      )}
                    </div>

                    <div className="text-left sm:text-right">
                      <p className="text-lg font-bold tracking-tight text-[#C2410C]">
                        CREDIT NOTE
                      </p>
                      <p className="mt-0.5 text-sm font-semibold text-slate-800">
                        {creditNote.creditNoteNumber}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        Original Invoice:{' '}
                        <Link
                          href={`/sales/${creditNote.originalInvoice.id}`}
                          className="font-semibold text-[#F97316] hover:underline"
                        >
                          {creditNote.originalInvoice.invoiceNumber}
                        </Link>
                      </p>
                      <p className="text-xs text-slate-600">
                        Date: {formatInvoiceDateTime(creditNote.returnedAt)}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 sm:justify-end">
                        <span
                          data-testid="return-status-badge"
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            SALES_RETURN_STATUS_STYLES[creditNote.status].badgeClass
                          }`}
                        >
                          {SALES_RETURN_STATUS_STYLES[creditNote.status].label}
                        </span>
                        <span className="rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {RETURN_REASON_LABELS[creditNote.reason] ?? creditNote.reason}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Customer & Settlement Info */}
                  <div className="mt-5 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Credit Issued To
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {creditNote.customer.name}
                      </p>
                      {creditNote.customer.phone && (
                        <p className="text-xs text-slate-600">
                          Phone: {creditNote.customer.phone}
                        </p>
                      )}
                      {creditNote.customer.gstin && (
                        <p className="text-xs text-slate-600">
                          GSTIN: {creditNote.customer.gstin}
                        </p>
                      )}
                      {creditNote.customer.address && (
                        <p className="mt-1 text-xs text-slate-600">
                          {creditNote.customer.address}
                        </p>
                      )}
                    </div>

                    <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Settlement &amp; Tax Details
                      </p>
                      <div className="mt-1.5 space-y-1">
                        <p>
                          Settlement:{' '}
                          <span className="font-semibold text-slate-900">
                            {SETTLEMENT_TYPE_LABELS[creditNote.settlementType]}
                            {creditNote.settlementType === 'REFUND' &&
                            creditNote.refundMode
                              ? ` (${getPaymentModeLabel(creditNote.refundMode)})`
                              : ''}
                          </span>
                        </p>
                        <p>
                          Tax Type:{' '}
                          <span className="font-semibold text-slate-900">
                            {creditNote.gstType === 'INTER_STATE'
                              ? 'Inter-State (IGST)'
                              : 'Intra-State (CGST + SGST)'}
                          </span>
                        </p>
                        <p>
                          Original Invoice Date:{' '}
                          <span className="font-semibold text-slate-900">
                            {formatInvoiceDate(creditNote.originalInvoice.issuedAt)}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Returned Items Table */}
                  <div className="mt-6 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-y border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-2.5 py-2.5 text-center">#</th>
                          <th className="px-2.5 py-2.5">Item &amp; Condition</th>
                          <th className="px-2.5 py-2.5 text-right">Qty</th>
                          <th className="px-2.5 py-2.5 text-right">Rate</th>
                          <th className="px-2.5 py-2.5 text-right">Disc</th>
                          <th className="px-2.5 py-2.5 text-right">GST</th>
                          <th className="px-2.5 py-2.5 text-right">Credit Amt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {creditNote.items.map((item, idx) => {
                          const condStyle = RETURN_CONDITION_STYLES[item.condition];
                          return (
                            <tr key={item.id}>
                              <td className="px-2.5 py-3 text-center text-slate-500">
                                {idx + 1}
                              </td>
                              <td className="px-2.5 py-3">
                                <p className="font-semibold text-slate-900">
                                  {item.product.name}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  SKU: {item.product.sku}
                                  {item.product.hsnCode
                                    ? ` · HSN: ${item.product.hsnCode}`
                                    : ''}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${condStyle.badgeClass}`}
                                  >
                                    {condStyle.shortLabel}
                                  </span>
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                      item.restockedToWarehouse
                                        ? 'border-[#BBF7D0] bg-[#ECFDF5] text-[#15803D]'
                                        : item.condition === 'DAMAGED'
                                          ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                                          : 'border-slate-200 bg-slate-50 text-slate-600'
                                    }`}
                                  >
                                    {item.restockedToWarehouse
                                      ? `Restocked (${creditNote.warehouse.code})`
                                      : item.condition === 'DAMAGED'
                                        ? 'Quarantine (Not Restocked)'
                                        : 'Pending Restock'}
                                  </span>
                                </div>
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right text-slate-700">
                                {formatQty(item.quantity)} {item.product.unit}
                              </td>
                              <td className="tabular-nums px-2.5 py-3 text-right text-slate-700">
                                {formatINRDisplay(item.unitPrice)}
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
                      {creditNote.notes && (
                        <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs text-slate-600">
                          <p className="font-semibold text-slate-800">Notes</p>
                          <p className="mt-1 whitespace-pre-wrap">{creditNote.notes}</p>
                        </div>
                      )}
                      {creditNote.cancellationReason && (
                        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
                          <p className="font-semibold">Cancellation Reason</p>
                          <p className="mt-1">{creditNote.cancellationReason}</p>
                        </div>
                      )}
                      {creditNote.paymentTransaction && (
                        <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs">
                          <p className="font-semibold text-slate-800">
                            Refund Payout Transaction
                          </p>
                          <p className="mt-1 text-slate-600">
                            Ref:{' '}
                            <strong className="text-slate-900">
                              {creditNote.paymentTransaction.referenceNumber}
                            </strong>{' '}
                            · {getPaymentModeLabel(creditNote.paymentTransaction.mode)}{' '}
                            ·{' '}
                            <span className="tabular-nums font-semibold text-[#DC2626]">
                              {formatINRDisplay(creditNote.paymentTransaction.amount)}
                            </span>
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-5">
                      <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(creditNote.subtotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Pro-Rata Discount</span>
                          <span className="tabular-nums font-medium text-slate-700">
                            -{formatINRDisplay(creditNote.discountAmount)}
                          </span>
                        </div>
                        {creditNote.gstType === 'INTER_STATE' ? (
                          <div className="flex justify-between text-slate-600">
                            <span>IGST</span>
                            <span className="tabular-nums font-medium text-slate-900">
                              {formatINRDisplay(creditNote.igstAmount)}
                            </span>
                          </div>
                        ) : (
                          <>
                            <div className="flex justify-between text-slate-600">
                              <span>CGST</span>
                              <span className="tabular-nums font-medium text-slate-900">
                                {formatINRDisplay(creditNote.cgstAmount)}
                              </span>
                            </div>
                            <div className="flex justify-between text-slate-600">
                              <span>SGST</span>
                              <span className="tabular-nums font-medium text-slate-900">
                                {formatINRDisplay(creditNote.sgstAmount)}
                              </span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-between border-t border-[#E5E7EB] pt-2.5 text-sm font-bold text-slate-900">
                          <span>Total Credit Note</span>
                          <span className="tabular-nums text-[#F97316]">
                            {formatINRDisplay(creditNote.totalAmount)}
                          </span>
                        </div>
                        {Number.parseFloat(creditNote.refundAmount) > 0 && (
                          <div className="flex justify-between text-[#15803D]">
                            <span>Refund Payout</span>
                            <span className="tabular-nums font-semibold">
                              {formatINRDisplay(creditNote.refundAmount)}
                            </span>
                          </div>
                        )}
                        {Number.parseFloat(creditNote.creditAmount) > 0 && (
                          <div className="flex justify-between text-[#2563EB]">
                            <span>Customer Credit</span>
                            <span className="tabular-nums font-semibold">
                              {formatINRDisplay(creditNote.creditAmount)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="mt-8 border-t border-[#E5E7EB] pt-4 text-center text-[11px] text-slate-500">
                    Computer-generated GST Credit Note powered by{' '}
                    <span className="font-semibold text-slate-700">
                      LAKSHMI BILLING SUITE
                    </span>
                    .
                  </div>
                </div>
              ) : (
                /* THERMAL 80MM CREDIT NOTE SHEET */
                <div
                  data-testid="credit-note-sheet-thermal"
                  className="print-thermal mx-auto w-full max-w-[320px] rounded-xl border border-[#E5E7EB] bg-white p-4 font-mono text-xs text-slate-900 shadow-xs"
                >
                  <div className="text-center">
                    <p className="text-[10px] font-bold tracking-widest text-[#F97316]">
                      LAKSHMI BILLING SUITE
                    </p>
                    <p className="mt-0.5 text-sm font-bold">
                      {creditNote.business?.name || businessName}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {creditNote.branch.name} ({creditNote.branch.code})
                    </p>
                    <p className="mt-1 text-xs font-bold text-[#C2410C]">
                      CREDIT NOTE
                    </p>
                  </div>

                  <div className="my-2.5 border-t border-dashed border-slate-300" />

                  <div className="space-y-0.5 text-[11px]">
                    <div className="flex justify-between">
                      <span>CN #:</span>
                      <span className="font-bold">{creditNote.creditNoteNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Orig Inv:</span>
                      <span>{creditNote.originalInvoice.invoiceNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Date:</span>
                      <span>{formatInvoiceDateTime(creditNote.returnedAt)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Cust:</span>
                      <span className="truncate pl-2 font-semibold">
                        {creditNote.customer.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Status:</span>
                      <span data-testid="return-status-badge" className="font-bold">
                        {creditNote.status}
                      </span>
                    </div>
                  </div>

                  <div className="my-2.5 border-t border-dashed border-slate-300" />

                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="border-b border-dashed border-slate-300">
                        <th className="py-1 text-left">Item</th>
                        <th className="py-1 text-right">Credit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {creditNote.items.map((item) => (
                        <tr key={item.id}>
                          <td className="py-1.5 pr-2 align-top">
                            <div className="font-semibold">{item.product.name}</div>
                            <div className="text-[10px] text-slate-600">
                              {formatQty(item.quantity)} {item.product.unit} ×{' '}
                              {formatINRDisplay(item.unitPrice)} · {item.condition}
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
                        {formatINRDisplay(creditNote.subtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Discount</span>
                      <span className="tabular-nums">
                        -{formatINRDisplay(creditNote.discountAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>GST</span>
                      <span className="tabular-nums">
                        {formatINRDisplay(creditNote.taxAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-dashed border-slate-300 pt-1.5 text-xs font-bold">
                      <span>TOTAL CREDIT</span>
                      <span className="tabular-nums">
                        {formatINRDisplay(creditNote.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 text-center text-[10px] text-slate-500">
                    Powered by LAKSHMI BILLING SUITE
                  </div>
                </div>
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
                  {!creditNote.inventoryMovements ||
                  creditNote.inventoryMovements.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No inventory movements recorded yet. Movements are posted when a return is approved or cancelled.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB] text-xs">
                      {creditNote.inventoryMovements.map((mv) => {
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
                              {mv.isSaleable ? 'Saleable Stock' : 'Damaged Quarantine'}{' '}
                              · {formatInvoiceDateTime(mv.createdAt)}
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
                  {!creditNote.auditLogs || creditNote.auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No audit events recorded yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB] text-xs">
                      {creditNote.auditLogs.map((log) => (
                        <li key={log.id} className="py-2.5 first:pt-0 last:pb-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              {formatReturnAuditAction(log.action)}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {formatInvoiceDateTime(log.createdAt)}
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
      {editModalOpen && creditNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => !savingEdit && setEditModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Edit Return Notes and Reason"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                Edit Return Details
              </h2>
              <button
                type="button"
                onClick={() => !savingEdit && setEditModalOpen(false)}
                aria-label="Close edit modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="space-y-4 p-6 text-xs">
              <div>
                <label
                  htmlFor="edit-return-reason"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Return Reason
                </label>
                <select
                  id="edit-return-reason"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value as ReturnReason)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#F97316] focus:outline-none"
                >
                  {RETURN_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="edit-return-notes"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Notes
                </label>
                <textarea
                  id="edit-return-notes"
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:bg-white focus:outline-none"
                />
              </div>

              {editError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
                >
                  {editError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingEdit}
                  onClick={() => setEditModalOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={savingEdit}
                  className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Return Modal */}
      {cancelModalOpen && creditNote && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => !cancelling && setCancelModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Cancel Sales Return"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                Cancel Sales Return
              </h2>
              <button
                type="button"
                onClick={() => !cancelling && setCancelModalOpen(false)}
                aria-label="Close cancel modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCancelSubmit} className="space-y-4 p-6 text-xs">
              <p className="text-slate-600">
                Cancelling{' '}
                <strong className="text-slate-900">
                  {creditNote.creditNoteNumber}
                </strong>{' '}
                will reverse any restocked inventory and customer credit or refund transaction.
              </p>

              <div>
                <label
                  htmlFor="cancel-return-reason"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Cancellation Reason (min 3 characters)
                </label>
                <textarea
                  id="cancel-return-reason"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Enter reason for cancelling this credit note..."
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:bg-white focus:outline-none"
                />
              </div>

              {cancelError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
                >
                  {cancelError}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={cancelling}
                  onClick={() => setCancelModalOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Keep Return
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={cancelling}
                  className="bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                </Button>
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
