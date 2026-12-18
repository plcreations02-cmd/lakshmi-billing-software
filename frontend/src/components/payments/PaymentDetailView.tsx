'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Download,
  FileText,
  Loader2,
  LogIn,
  Printer,
  Receipt,
  RefreshCw,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  cancelPayment,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getPayment,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type PaymentDetailRecord,
} from '@/lib/api-client';
import {
  buildStandalonePaymentReceiptHtml,
  DOCUMENT_STATUS_STYLES,
  formatPaymentDate,
  formatPaymentDateTime,
  getPaymentModeLabel,
  PAYMENT_DIRECTION_STYLES,
  PAYMENT_STATUS_STYLES,
} from './payments-helpers';

type PrintLayout = 'a4' | 'thermal';

export function PaymentDetailView({ paymentId }: { paymentId: string }) {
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

  const [payment, setPayment] = useState<PaymentDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [layout, setLayout] = useState<PrintLayout>(initialFormat);

  // Cancel modal state
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadContextAndPayment = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setPayment(null);
      setLoading(false);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);
    try {
      const [detail, myBiz, overview] = await Promise.all([
        getPayment(paymentId),
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
      ]);
      setPayment(detail);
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
        setPayment(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load payment details.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [paymentId]);

  useEffect(() => {
    void loadContextAndPayment();
  }, [loadContextAndPayment]);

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

  const handleDownloadReceipt = () => {
    if (!payment) return;
    const html = buildStandalonePaymentReceiptHtml(payment, layout);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payment.referenceNumber}-${layout}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice(
      `Downloaded ${payment.referenceNumber}-${layout}.html printable receipt.`,
    );
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!payment) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Cancellation reason must be at least 3 characters.');
      return;
    }

    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelPayment(payment.id, trimmed);
      setPayment(updated);
      setCancelModalOpen(false);
      setCancelReason('');
      setNotice(
        `Payment ${updated.referenceNumber} has been cancelled and document allocations reversed.`,
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setCancelError(err.message);
      } else {
        setCancelError(
          err instanceof Error ? err.message : 'Failed to cancel payment.',
        );
      }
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
    void loadContextAndPayment();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setPayment(null);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName =
    payment?.business.name || businesses[0]?.name || 'Lakshmi Traders';
  const isReceipt = payment?.direction === 'IN';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Payments"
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
          onNewBill={() => router.push('/sales/new')}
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
              'Switch between A4 Receipt and Thermal 80mm before printing or downloading.',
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
                href="/payments"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Payment History</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {payment
                  ? `${isReceipt ? 'Payment Receipt' : 'Payment Voucher'} ${payment.referenceNumber}`
                  : 'Payment Receipt'}
              </h1>
            </div>

            {payment && (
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
                    <span>A4 Receipt</span>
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
                  onClick={handleDownloadReceipt}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Receipt</span>
                </button>

                {payment.status !== 'CANCELLED' && (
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
                    <span>Cancel Payment</span>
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
                <span>Sign in to view this payment receipt.</span>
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
                onClick={() => void loadContextAndPayment()}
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
              <span>Loading payment receipt...</span>
            </Card>
          ) : payment ? (
            layout === 'a4' ? (
              /* A4 PAYMENT RECEIPT SHEET */
              <div
                data-testid="payment-sheet-a4"
                className="print-a4 mx-auto max-w-[210mm] rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xs sm:p-8"
              >
                {/* Top Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#F97316] pb-5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-widest text-[#F97316]">
                      LAKSHMI BILLING SUITE
                    </p>
                    <h2 className="mt-1 text-xl font-bold text-slate-900">
                      {payment.business.name}
                    </h2>
                    {payment.business.legalName &&
                      payment.business.legalName !== payment.business.name && (
                        <p className="text-xs text-slate-500">
                          {payment.business.legalName}
                        </p>
                      )}
                    <p className="mt-1 text-xs text-slate-600">
                      Branch: {payment.branch.name} ({payment.branch.code})
                    </p>
                    {payment.business.gstin && (
                      <p className="text-xs text-slate-600">
                        GSTIN:{' '}
                        <span className="font-medium">
                          {payment.business.gstin}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-lg font-bold tracking-tight text-slate-900">
                      {isReceipt ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER'}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-800">
                      {payment.referenceNumber}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Paid At: {formatPaymentDateTime(payment.paidAt)}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 sm:justify-end">
                      <span
                        data-testid="payment-status-badge"
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          PAYMENT_STATUS_STYLES[payment.status].badgeClass
                        }`}
                      >
                        {PAYMENT_STATUS_STYLES[payment.status].label}
                      </span>
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          PAYMENT_DIRECTION_STYLES[payment.direction].badgeClass
                        }`}
                      >
                        {PAYMENT_DIRECTION_STYLES[payment.direction].label}
                      </span>
                      <span className="rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {getPaymentModeLabel(payment.mode)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Cancellation Banner */}
                {payment.status === 'CANCELLED' && (
                  <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
                    <p className="font-semibold">
                      Payment Cancelled
                      {payment.cancelledAt
                        ? ` on ${formatPaymentDateTime(payment.cancelledAt)}`
                        : ''}
                    </p>
                    {payment.cancellationReason && (
                      <p className="mt-0.5">Reason: {payment.cancellationReason}</p>
                    )}
                  </div>
                )}

                {/* Party & Summary Info */}
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      {isReceipt ? 'Received From' : 'Paid To'}
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {payment.party?.name || 'Walk-in / General Party'}
                    </p>
                    {payment.party?.phone && (
                      <p className="text-xs text-slate-600">
                        Phone: {payment.party.phone}
                      </p>
                    )}
                    {payment.party?.email && (
                      <p className="text-xs text-slate-600">
                        Email: {payment.party.email}
                      </p>
                    )}
                    {payment.party?.gstin && (
                      <p className="text-xs text-slate-600">
                        GSTIN: {payment.party.gstin}
                      </p>
                    )}
                    {payment.party?.address && (
                      <p className="mt-1 text-xs text-slate-600">
                        {payment.party.address}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Payment Overview
                    </p>
                    <div className="mt-1.5 space-y-1">
                      <p className="flex justify-between">
                        <span>Payment Mode:</span>
                        <span className="font-semibold text-slate-900">
                          {getPaymentModeLabel(payment.mode)}
                        </span>
                      </p>
                      <p className="flex justify-between">
                        <span>Currency:</span>
                        <span className="font-semibold text-slate-900">
                          {payment.business.currency || 'INR'}
                        </span>
                      </p>
                      <p className="flex justify-between">
                        <span>Allocated Documents:</span>
                        <span className="font-semibold text-slate-900">
                          {payment.allocations.length}
                        </span>
                      </p>
                      {payment.party?.currentBalance !== undefined && (
                        <p className="flex justify-between">
                          <span>Party Current Balance:</span>
                          <span className="tabular-nums font-semibold text-slate-900">
                            {formatINRDisplay(payment.party.currentBalance)}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Allocations Breakdown Table */}
                <div className="mt-6">
                  <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    {isReceipt
                      ? 'Allocated Sales Invoices'
                      : 'Allocated Purchase Bills'}
                  </h3>

                  {payment.allocations.length === 0 ? (
                    <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-5 text-center text-xs text-slate-500">
                      Recorded as an On-Account / Advance payment with no specific
                      invoice or bill allocations.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-[#E5E7EB]">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2.5">
                              {isReceipt ? 'Invoice #' : 'Bill #'}
                            </th>
                            <th className="px-3 py-2.5">Date</th>
                            <th className="px-3 py-2.5 text-right">Doc Total</th>
                            <th className="px-3 py-2.5 text-right">Allocated</th>
                            <th className="px-3 py-2.5 text-right">Remaining Due</th>
                            <th className="px-3 py-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {payment.allocations.map((alloc) => {
                            const inv = alloc.salesInvoice;
                            const bill = alloc.purchaseBill;
                            const docNumber =
                              inv?.invoiceNumber ||
                              bill?.billNumber ||
                              alloc.salesInvoiceId ||
                              alloc.purchaseBillId ||
                              'Document';
                            const docHref = inv
                              ? `/sales/${inv.id}`
                              : bill
                                ? `/purchases/${bill.id}`
                                : null;
                            const docDate = inv?.issuedAt || bill?.billedAt;
                            const docTotal = inv?.totalAmount || bill?.totalAmount || '0';
                            const docBalance = inv?.balanceDue || bill?.balanceDue || '0';
                            const docStatus = inv?.status || bill?.status || 'UNPAID';
                            const docStatusStyle = DOCUMENT_STATUS_STYLES[docStatus];

                            return (
                              <tr key={alloc.id}>
                                <td className="px-3 py-2.5 font-semibold text-slate-900">
                                  {docHref ? (
                                    <Link
                                      href={docHref}
                                      className="hover:text-[#F97316] hover:underline"
                                    >
                                      {docNumber}
                                    </Link>
                                  ) : (
                                    docNumber
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600">
                                  {formatPaymentDate(docDate)}
                                </td>
                                <td className="tabular-nums px-3 py-2.5 text-right text-slate-700">
                                  {formatINRDisplay(docTotal)}
                                </td>
                                <td className="tabular-nums px-3 py-2.5 text-right font-semibold text-slate-900">
                                  {formatINRDisplay(alloc.allocatedAmount)}
                                </td>
                                <td className="tabular-nums px-3 py-2.5 text-right text-slate-700">
                                  {formatINRDisplay(docBalance)}
                                </td>
                                <td className="px-3 py-2.5">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${docStatusStyle.badgeClass}`}
                                  >
                                    {docStatusStyle.label}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Notes & Totals */}
                <div className="mt-6 grid gap-6 sm:grid-cols-12">
                  <div className="sm:col-span-7">
                    {payment.notes && (
                      <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs text-slate-600">
                        <p className="font-semibold text-slate-800">Notes</p>
                        <p className="mt-1 whitespace-pre-wrap">{payment.notes}</p>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-5">
                    <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Total Allocated</span>
                        <span className="tabular-nums font-semibold text-slate-900">
                          {formatINRDisplay(payment.allocatedAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Unallocated / Advance</span>
                        <span className="tabular-nums font-semibold text-[#B45309]">
                          {formatINRDisplay(payment.unallocatedAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between border-t border-[#E5E7EB] pt-2.5 text-sm font-bold text-slate-900">
                        <span>Payment Amount</span>
                        <span
                          className={`tabular-nums ${
                            isReceipt ? 'text-[#15803D]' : 'text-[#F97316]'
                          }`}
                        >
                          {formatINRDisplay(payment.amount)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-8 border-t border-[#E5E7EB] pt-4 text-center text-[11px] text-slate-500">
                  Computer-generated payment receipt powered by{' '}
                  <span className="font-semibold text-slate-700">
                    LAKSHMI BILLING SUITE
                  </span>
                  .
                </div>
              </div>
            ) : (
              /* THERMAL 80MM RECEIPT SHEET */
              <div
                data-testid="payment-sheet-thermal"
                className="print-thermal mx-auto w-full max-w-[320px] rounded-xl border border-[#E5E7EB] bg-white p-4 font-mono text-xs text-slate-900 shadow-xs"
              >
                <div className="text-center">
                  <p className="text-[10px] font-bold tracking-widest text-[#F97316]">
                    LAKSHMI BILLING SUITE
                  </p>
                  <p className="mt-0.5 text-sm font-bold">
                    {payment.business.name}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {payment.branch.name} ({payment.branch.code})
                  </p>
                  {payment.business.gstin && (
                    <p className="text-[11px] text-slate-600">
                      GSTIN: {payment.business.gstin}
                    </p>
                  )}
                  <p className="mt-1 text-xs font-bold uppercase">
                    {isReceipt ? 'PAYMENT RECEIPT' : 'PAYMENT VOUCHER'}
                  </p>
                </div>

                <div className="my-2.5 border-t border-dashed border-slate-300" />

                <div className="space-y-0.5 text-[11px]">
                  <div className="flex justify-between">
                    <span>Ref #:</span>
                    <span className="font-bold">{payment.referenceNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{formatPaymentDateTime(payment.paidAt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{isReceipt ? 'Customer:' : 'Supplier:'}</span>
                    <span className="truncate pl-2 font-semibold">
                      {payment.party?.name || 'General'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Mode:</span>
                    <span>{getPaymentModeLabel(payment.mode)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Status:</span>
                    <span data-testid="payment-status-badge" className="font-bold">
                      {payment.status}
                    </span>
                  </div>
                </div>

                <div className="my-2.5 border-t border-dashed border-slate-300" />

                {payment.allocations.length === 0 ? (
                  <p className="py-1 text-center text-[11px] text-slate-500">
                    On-account / Advance Payment
                  </p>
                ) : (
                  <div className="space-y-1.5 text-[11px]">
                    <div className="flex justify-between font-bold">
                      <span>Document</span>
                      <span>Allocated</span>
                    </div>
                    {payment.allocations.map((alloc) => {
                      const docNum =
                        alloc.salesInvoice?.invoiceNumber ||
                        alloc.purchaseBill?.billNumber ||
                        'Doc';
                      return (
                        <div key={alloc.id} className="flex justify-between gap-2">
                          <span className="truncate">{docNum}</span>
                          <span className="tabular-nums shrink-0 font-semibold">
                            {formatINRDisplay(alloc.allocatedAmount)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="my-2.5 border-t border-dashed border-slate-300" />

                <div className="space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span>Allocated:</span>
                    <span className="tabular-nums">
                      {formatINRDisplay(payment.allocatedAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Advance:</span>
                    <span className="tabular-nums">
                      {formatINRDisplay(payment.unallocatedAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-300 pt-1 text-xs font-bold">
                    <span>TOTAL PAID:</span>
                    <span className="tabular-nums">
                      {formatINRDisplay(payment.amount)}
                    </span>
                  </div>
                </div>

                {payment.notes && (
                  <p className="mt-2 border-t border-dashed border-slate-300 pt-2 text-[10px] text-slate-600">
                    Notes: {payment.notes}
                  </p>
                )}

                <p className="mt-3 text-center text-[10px] text-slate-500">
                  Thank you — LAKSHMI BILLING SUITE
                </p>
              </div>
            )
          ) : null}
        </main>
      </div>

      {/* Cancel Payment Modal */}
      {cancelModalOpen && payment && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => !cancelling && setCancelModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Cancel Payment"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                Cancel Payment {payment.referenceNumber}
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
                Cancelling this payment will reverse all linked{' '}
                {isReceipt ? 'sales invoice' : 'purchase bill'} allocations and restore
                the party&apos;s outstanding balance.
              </p>

              <div>
                <label
                  htmlFor="cancel-reason-input"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Cancellation Reason <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  id="cancel-reason-input"
                  rows={3}
                  maxLength={250}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setCancelError(null);
                  }}
                  placeholder="Enter reason (at least 3 characters)..."
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#DC2626] focus:outline-none"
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

              <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={cancelling}
                  onClick={() => setCancelModalOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Keep Payment
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={cancelling}
                  className="bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  {cancelling ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Cancelling...</span>
                    </span>
                  ) : (
                    'Confirm Cancellation'
                  )}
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
