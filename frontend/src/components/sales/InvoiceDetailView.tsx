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
  RotateCcw,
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
  cancelSalesInvoice,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getSalesInvoice,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type SalesInvoiceDetailRecord,
} from '@/lib/api-client';
import {
  buildStandaloneReceiptHtml,
  formatInvoiceDate,
  formatInvoiceDateTime,
  formatQty,
  getPaymentModeLabel,
  INVOICE_STATUS_STYLES,
} from './sales-helpers';

type PrintLayout = 'a4' | 'thermal';

export function InvoiceDetailView({ invoiceId }: { invoiceId: string }) {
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

  const [invoice, setInvoice] = useState<SalesInvoiceDetailRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [layout, setLayout] = useState<PrintLayout>(initialFormat);

  // Cancel modal state
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadContextAndInvoice = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setInvoice(null);
      setLoading(false);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);
    try {
      const [detail, myBiz, overview] = await Promise.all([
        getSalesInvoice(invoiceId),
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
      ]);
      setInvoice(detail);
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
        setInvoice(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load invoice details.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [invoiceId]);

  useEffect(() => {
    void loadContextAndInvoice();
  }, [loadContextAndInvoice]);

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
    if (!invoice) return;
    const html = buildStandaloneReceiptHtml(invoice, layout);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${invoice.invoiceNumber}-${layout}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice(
      `Downloaded ${invoice.invoiceNumber}-${layout}.html printable receipt.`,
    );
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Cancellation reason must be at least 3 characters.');
      return;
    }

    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await cancelSalesInvoice(invoice.id, trimmed);
      setInvoice(updated);
      setCancelModalOpen(false);
      setCancelReason('');
      setNotice(
        `Invoice ${updated.invoiceNumber} has been cancelled and inventory stock restored.`,
      );
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : 'Failed to cancel invoice.',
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
    void loadContextAndInvoice();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setInvoice(null);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName =
    invoice?.business.name || businesses[0]?.name || 'Lakshmi Traders';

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
            setNotice('Switch between A4 Invoice and Thermal 80mm before printing or downloading.')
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
                href="/sales"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Sales History</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {invoice ? `Invoice ${invoice.invoiceNumber}` : 'Sales Invoice'}
              </h1>
            </div>

            {invoice && (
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
                    <span>A4 Invoice</span>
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

                {invoice.status !== 'CANCELLED' && (
                  <>
                    <Link
                      href={`/sales/returns/new?invoiceId=${encodeURIComponent(invoice.id)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2 text-xs font-semibold text-[#C2410C] transition-colors hover:bg-orange-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Create Return</span>
                    </Link>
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
                      <span>Cancel Invoice</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Unauthenticated */}
          {!isAuthenticated && !loading && (
            <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>Sign in to view this sales invoice.</span>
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
                onClick={() => void loadContextAndInvoice()}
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
              <span>Loading invoice details...</span>
            </Card>
          ) : invoice ? (
            layout === 'a4' ? (
              /* A4 INVOICE SHEET */
              <div
                data-testid="invoice-sheet-a4"
                className="print-a4 mx-auto max-w-[210mm] rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-xs sm:p-8"
              >
                {/* Top Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#F97316] pb-5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-widest text-[#F97316]">
                      LAKSHMI BILLING SUITE
                    </p>
                    <h2 className="mt-1 text-xl font-bold text-slate-900">
                      {invoice.business.name}
                    </h2>
                    {invoice.business.legalName &&
                      invoice.business.legalName !== invoice.business.name && (
                        <p className="text-xs text-slate-500">
                          {invoice.business.legalName}
                        </p>
                      )}
                    <p className="mt-1 text-xs text-slate-600">
                      Branch: {invoice.branch.name} ({invoice.branch.code})
                      {invoice.warehouse
                        ? ` · Warehouse: ${invoice.warehouse.name}`
                        : ''}
                    </p>
                    {invoice.business.gstin && (
                      <p className="text-xs text-slate-600">
                        GSTIN: <span className="font-medium">{invoice.business.gstin}</span>
                      </p>
                    )}
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-lg font-bold tracking-tight text-slate-900">
                      TAX INVOICE
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-slate-800">
                      {invoice.invoiceNumber}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Issued: {formatInvoiceDateTime(invoice.issuedAt)}
                    </p>
                    {invoice.dueDate && (
                      <p className="text-xs text-slate-600">
                        Due: {formatInvoiceDate(invoice.dueDate)}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-2 sm:justify-end">
                      <span
                        data-testid="invoice-status-badge"
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          INVOICE_STATUS_STYLES[invoice.status].badgeClass
                        }`}
                      >
                        {INVOICE_STATUS_STYLES[invoice.status].label}
                      </span>
                      <span className="rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                        {getPaymentModeLabel(invoice.paymentMode)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Bill To & Tax Info */}
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Bill To
                    </p>
                    <p className="mt-1 text-sm font-bold text-slate-900">
                      {invoice.customer.name}
                    </p>
                    {invoice.customer.phone && (
                      <p className="text-xs text-slate-600">
                        Phone: {invoice.customer.phone}
                      </p>
                    )}
                    {invoice.customer.email && (
                      <p className="text-xs text-slate-600">
                        Email: {invoice.customer.email}
                      </p>
                    )}
                    {invoice.customer.gstin && (
                      <p className="text-xs text-slate-600">
                        GSTIN: {invoice.customer.gstin}
                      </p>
                    )}
                    {invoice.customer.address && (
                      <p className="mt-1 text-xs text-slate-600">
                        {invoice.customer.address}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 text-xs text-slate-600">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Tax &amp; Supply Details
                    </p>
                    <div className="mt-1.5 space-y-1">
                      <p>
                        Supply Type:{' '}
                        <span className="font-semibold text-slate-900">
                          {invoice.taxType === 'INTER_STATE'
                            ? 'Inter-State (IGST)'
                            : 'Intra-State (CGST + SGST)'}
                        </span>
                      </p>
                      <p>
                        Currency:{' '}
                        <span className="font-semibold text-slate-900">
                          {invoice.business.currency || 'INR'}
                        </span>
                      </p>
                      <p>
                        Line Items:{' '}
                        <span className="font-semibold text-slate-900">
                          {invoice.items.length}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="mt-6 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-2.5 py-2.5 text-center">#</th>
                        <th className="px-2.5 py-2.5">Item &amp; HSN</th>
                        <th className="px-2.5 py-2.5 text-right">Qty</th>
                        <th className="px-2.5 py-2.5 text-right">Rate</th>
                        <th className="px-2.5 py-2.5 text-right">Disc</th>
                        <th className="px-2.5 py-2.5 text-right">GST</th>
                        <th className="px-2.5 py-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {invoice.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="px-2.5 py-3 text-center text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-3">
                            <p className="font-semibold text-slate-900">
                              {item.description || item.product.name}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              SKU: {item.product.sku}
                              {item.product.hsnCode
                                ? ` · HSN: ${item.product.hsnCode}`
                                : ''}
                            </p>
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
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Totals & GST Breakdown */}
                <div className="mt-6 grid gap-6 sm:grid-cols-12">
                  <div className="sm:col-span-7">
                    {invoice.notes && (
                      <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs text-slate-600">
                        <p className="font-semibold text-slate-800">Notes</p>
                        <p className="mt-1 whitespace-pre-wrap">{invoice.notes}</p>
                      </div>
                    )}

                    {/* Payment Records */}
                    <div className="mt-4">
                      <p className="text-xs font-bold text-slate-800">
                        Payment Transactions
                      </p>
                      {invoice.paymentTransactions.length === 0 ? (
                        <p className="mt-1 text-xs text-slate-500">
                          No payment transactions recorded yet.
                        </p>
                      ) : (
                        <ul className="mt-2 divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB] text-xs">
                          {invoice.paymentTransactions.map((txn) => (
                            <li
                              key={txn.id}
                              className="flex items-center justify-between gap-2 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-900">
                                  {txn.referenceNumber} ·{' '}
                                  {getPaymentModeLabel(txn.mode)}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {formatInvoiceDateTime(txn.paidAt)} ·{' '}
                                  {txn.direction === 'OUT'
                                    ? 'Reversal / Refund'
                                    : 'Received'}
                                </p>
                              </div>
                              <span
                                className={`tabular-nums shrink-0 font-semibold ${
                                  txn.direction === 'OUT'
                                    ? 'text-[#DC2626]'
                                    : 'text-[#15803D]'
                                }`}
                              >
                                {txn.direction === 'OUT' ? '-' : '+'}
                                {formatINRDisplay(txn.amount)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-5">
                    <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="tabular-nums font-medium text-slate-900">
                          {formatINRDisplay(invoice.subtotal)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Discount</span>
                        <span className="tabular-nums font-medium text-slate-700">
                          -{formatINRDisplay(invoice.discountAmount)}
                        </span>
                      </div>
                      {invoice.taxType === 'INTER_STATE' ? (
                        <div className="flex justify-between text-slate-600">
                          <span>IGST</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(invoice.igstAmount)}
                          </span>
                        </div>
                      ) : (
                        <>
                          <div className="flex justify-between text-slate-600">
                            <span>CGST</span>
                            <span className="tabular-nums font-medium text-slate-900">
                              {formatINRDisplay(invoice.cgstAmount)}
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-600">
                            <span>SGST</span>
                            <span className="tabular-nums font-medium text-slate-900">
                              {formatINRDisplay(invoice.sgstAmount)}
                            </span>
                          </div>
                        </>
                      )}

                      <div className="flex justify-between border-t border-[#E5E7EB] pt-2.5 text-sm font-bold text-slate-900">
                        <span>Grand Total</span>
                        <span className="tabular-nums text-[#F97316]">
                          {formatINRDisplay(invoice.totalAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#15803D]">
                        <span>Paid Amount</span>
                        <span className="tabular-nums font-semibold">
                          {formatINRDisplay(invoice.paidAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#B45309]">
                        <span>Balance Due</span>
                        <span className="tabular-nums font-semibold">
                          {formatINRDisplay(invoice.balanceDue)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-8 border-t border-[#E5E7EB] pt-4 text-center text-[11px] text-slate-500">
                  Thank you for your business! Computer-generated GST invoice powered by{' '}
                  <span className="font-semibold text-slate-700">
                    LAKSHMI BILLING SUITE
                  </span>
                  .
                </div>
              </div>
            ) : (
              /* THERMAL 80MM RECEIPT SHEET */
              <div
                data-testid="invoice-sheet-thermal"
                className="print-thermal mx-auto w-full max-w-[320px] rounded-xl border border-[#E5E7EB] bg-white p-4 font-mono text-xs text-slate-900 shadow-xs"
              >
                <div className="text-center">
                  <p className="text-[10px] font-bold tracking-widest text-[#F97316]">
                    LAKSHMI BILLING SUITE
                  </p>
                  <p className="mt-0.5 text-sm font-bold">{invoice.business.name}</p>
                  <p className="text-[11px] text-slate-600">
                    {invoice.branch.name} ({invoice.branch.code})
                  </p>
                  {invoice.business.gstin && (
                    <p className="text-[11px] text-slate-600">
                      GSTIN: {invoice.business.gstin}
                    </p>
                  )}
                </div>

                <div className="my-2.5 border-t border-dashed border-slate-300" />

                <div className="space-y-0.5 text-[11px]">
                  <div className="flex justify-between">
                    <span>Inv #:</span>
                    <span className="font-bold">{invoice.invoiceNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{formatInvoiceDateTime(invoice.issuedAt)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Cust:</span>
                    <span className="truncate pl-2 font-semibold">
                      {invoice.customer.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Status:</span>
                    <span data-testid="invoice-status-badge" className="font-bold">
                      {invoice.status} ({getPaymentModeLabel(invoice.paymentMode)})
                    </span>
                  </div>
                </div>

                <div className="my-2.5 border-t border-dashed border-slate-300" />

                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="border-b border-dashed border-slate-300">
                      <th className="py-1 text-left">Item</th>
                      <th className="py-1 text-right">Amt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-1.5 pr-2 align-top">
                          <div className="font-semibold">
                            {item.description || item.product.name}
                          </div>
                          <div className="text-[10px] text-slate-600">
                            {formatQty(item.quantity)} {item.product.unit} ×{' '}
                            {formatINRDisplay(item.unitPrice)} (GST{' '}
                            {Number.parseFloat(item.taxRate)}%)
                          </div>
                        </td>
                        <td className="tabular-nums py-1.5 text-right align-top font-semibold whitespace-nowrap">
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
                      {formatINRDisplay(invoice.subtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Discount</span>
                    <span className="tabular-nums">
                      -{formatINRDisplay(invoice.discountAmount)}
                    </span>
                  </div>
                  {invoice.taxType === 'INTER_STATE' ? (
                    <div className="flex justify-between">
                      <span>IGST</span>
                      <span className="tabular-nums">
                        {formatINRDisplay(invoice.igstAmount)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <span>CGST</span>
                        <span className="tabular-nums">
                          {formatINRDisplay(invoice.cgstAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>SGST</span>
                        <span className="tabular-nums">
                          {formatINRDisplay(invoice.sgstAmount)}
                        </span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between border-t border-dashed border-slate-300 pt-1.5 text-xs font-bold">
                    <span>TOTAL</span>
                    <span className="tabular-nums">
                      {formatINRDisplay(invoice.totalAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Paid</span>
                    <span className="tabular-nums">
                      {formatINRDisplay(invoice.paidAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>Balance</span>
                    <span className="tabular-nums">
                      {formatINRDisplay(invoice.balanceDue)}
                    </span>
                  </div>
                </div>

                <div className="my-2.5 border-t border-dashed border-slate-300" />
                <p className="text-center text-[10px] text-slate-500">
                  Thank you! Visit again.
                </p>
              </div>
            )
          ) : null}
        </main>
      </div>

      {/* Cancel Invoice Modal */}
      {cancelModalOpen && invoice && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-invoice-title"
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="cancel-invoice-title"
                  className="text-base font-bold text-slate-900"
                >
                  Cancel Invoice
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Cancelling <strong>{invoice.invoiceNumber}</strong> will restore
                  inventory stock and reverse any unpaid customer balance.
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
                  htmlFor="cancel-reason-input"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Cancellation Reason <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  id="cancel-reason-input"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => {
                    setCancelReason(e.target.value);
                    setCancelError(null);
                  }}
                  placeholder="e.g. Customer returned items at counter"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                />
                {cancelError && (
                  <p className="mt-1 text-xs font-medium text-[#DC2626]">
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
                  Keep Invoice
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
