'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  IndianRupee,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  listPurchaseBills,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type InvoiceStatus,
  type PaymentMode,
  type PurchaseBillRecord,
} from '@/lib/api-client';
import {
  formatPurchaseDate,
  getPaymentModeLabel,
  PAYMENT_MODES,
  PURCHASE_STATUS_STYLES,
} from './purchases-helpers';

const STATUS_OPTIONS: Array<{ value: '' | InvoiceStatus; label: string }> = [
  { value: '', label: 'All Statuses' },
  { value: 'PAID', label: 'Paid' },
  { value: 'PARTIAL', label: 'Partial' },
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function PurchasesHistoryWorkspace() {
  const router = useRouter();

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

  // Filters & Pagination
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | InvoiceStatus>('');
  const [paymentModeFilter, setPaymentModeFilter] = useState<'' | PaymentMode>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [bills, setBills] = useState<PurchaseBillRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadWorkspaceContext = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      return;
    }

    setIsAuthenticated(true);
    try {
      const [myBiz, overview] = await Promise.all([
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d', targetBranchId).catch(() => null),
      ]);
      setBusinesses(myBiz);
      if (overview) {
        setBranches(overview.context.branches);
        if (!targetBranchId && overview.context.activeBranchId) {
          setBranchId(overview.context.activeBranchId);
        }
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
      }
    }
  }, []);

  const loadBills = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBills([]);
      setTotal(0);
      setTotalPages(1);
      setLoading(false);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);
    try {
      const resp = await listPurchaseBills({
        search: debouncedSearch || undefined,
        status: statusFilter || undefined,
        paymentMode: paymentModeFilter || undefined,
        branchId: branchId || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page,
        limit,
      });
      setBills(resp.items);
      setTotal(resp.total);
      setTotalPages(Math.max(1, resp.totalPages));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setBills([]);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load purchase bills.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, statusFilter, paymentModeFilter, branchId, fromDate, toDate, page]);

  useEffect(() => {
    void loadWorkspaceContext(branchId);
  }, [loadWorkspaceContext, branchId]);

  useEffect(() => {
    void loadBills();
  }, [loadBills]);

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

  const kpis = useMemo(() => {
    let paidCount = 0;
    let pendingCount = 0;
    let totalPurchased = 0;

    for (const bill of bills) {
      if (bill.status === 'PAID') paidCount += 1;
      if (
        bill.status === 'PARTIAL' ||
        bill.status === 'UNPAID' ||
        bill.status === 'OVERDUE'
      ) {
        pendingCount += 1;
      }
      if (bill.status !== 'CANCELLED') {
        const amt = Number.parseFloat(bill.totalAmount);
        if (Number.isFinite(amt)) totalPurchased += amt;
      }
    }

    return {
      totalBills: total,
      paidCount,
      pendingCount,
      totalPurchased,
    };
  }, [bills, total]);

  const hasActiveFilters = Boolean(
    searchInput.trim() || statusFilter || paymentModeFilter || fromDate || toDate,
  );

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('');
    setPaymentModeFilter('');
    setFromDate('');
    setToDate('');
    setPage(1);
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
    setBranchId(undefined);
    void loadWorkspaceContext(undefined);
    void loadBills();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setBills([]);
    setTotal(0);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Purchases"
        onSelectNav={() => {}}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextId) => {
          setBranchId(nextId || undefined);
          setPage(1);
        }}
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
                ? `${alertCount} active business alert${alertCount === 1 ? '' : 's'} require attention.`
                : 'No pending stock or payment alerts.',
            )
          }
          onHelpClick={() =>
            setNotice(
              'Filter supplier bills by status, payment mode, or date range. Click any bill to view, print, or cancel.',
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
            } else {
              setNotice(`Selected ${hit.entityType}: ${hit.title}`);
            }
          }}
        />

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Purchases &amp; Supplier Bills
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Record supplier invoices, restock inventory batches, and track payables.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/purchases/returns"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-xs transition-colors hover:border-[#F97316] hover:text-[#F97316]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Purchase Returns</span>
              </Link>
              <Link
                href="/purchases/new"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
              >
                <Plus className="h-4 w-4" />
                <span>New Purchase</span>
              </Link>
            </div>
          </div>

          {/* Unauthenticated Banner */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to view and manage live
                  supplier purchase bills.
                </span>
              </div>
              <div className="flex items-center gap-2">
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
                <Button
                  variant="secondary"
                  onClick={() => {
                    setAuthModalMode('register');
                    setAuthModalOpen(true);
                  }}
                  className="border-[#FED7AA] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-orange-50"
                >
                  Register Business
                </Button>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[#DC2626]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadBills()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

          {/* Notice Banner */}
          {notice && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs text-slate-700 shadow-xs">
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

          {/* Summary KPI Cards */}
          <section
            aria-label="Purchases Summary"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Total Bills
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-[#F97316]">
                  <ShoppingBag className="h-4 w-4" />
                </div>
              </div>
              <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                {kpis.totalBills}
              </p>
            </Card>

            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">Paid</span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
              <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                {kpis.paidCount}
              </p>
            </Card>

            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Partial / Unpaid
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#B45309]">
                  <Clock className="h-4 w-4" />
                </div>
              </div>
              <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                {kpis.pendingCount}
              </p>
            </Card>

            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Total Purchased
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]">
                  <IndianRupee className="h-4 w-4" />
                </div>
              </div>
              <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                {formatINRDisplay(kpis.totalPurchased)}
              </p>
            </Card>
          </section>

          {/* Filter Bar */}
          <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
            <div className="grid gap-3 md:grid-cols-12">
              <div className="relative md:col-span-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search bill #, supplier, invoice #..."
                  aria-label="Search purchase bills"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as '' | InvoiceStatus);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value || 'all'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Filter by payment mode"
                  value={paymentModeFilter}
                  onChange={(e) => {
                    setPaymentModeFilter(e.target.value as '' | PaymentMode);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">All Modes</option>
                  {PAYMENT_MODES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <input
                  type="date"
                  aria-label="From date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <input
                  type="date"
                  aria-label="To date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                />
              </div>
            </div>

            {hasActiveFilters && (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#F97316] hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Clear filters</span>
                </button>
              </div>
            )}
          </Card>

          {/* Purchase Bills List */}
          <Card className="overflow-hidden border border-[#E5E7EB] bg-white shadow-xs">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                <span>Loading purchase bills...</span>
              </div>
            ) : bills.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-900">
                  No purchase bills found
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  {hasActiveFilters
                    ? 'Try adjusting your search or filter criteria.'
                    : 'Record your first supplier purchase bill to restock inventory and track payables.'}
                </p>
                <Link
                  href="/purchases/new"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Purchase</span>
                </Link>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Bill #</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Supplier</th>
                        <th className="px-4 py-3">Mode</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Total</th>
                        <th className="px-4 py-3 text-right">Paid</th>
                        <th className="px-4 py-3 text-right">Balance</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {bills.map((bill) => {
                        const statusStyle = PURCHASE_STATUS_STYLES[bill.status];
                        return (
                          <tr
                            key={bill.id}
                            className="transition-colors hover:bg-slate-50/80"
                          >
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              <Link
                                href={`/purchases/${bill.id}`}
                                className="hover:text-[#F97316] hover:underline"
                              >
                                {bill.billNumber}
                              </Link>
                              <p className="text-[11px] font-normal text-slate-500">
                                {bill.supplierInvoiceNumber
                                  ? `Inv: ${bill.supplierInvoiceNumber} · `
                                  : ''}
                                {bill.itemCount} item{bill.itemCount === 1 ? '' : 's'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {formatPurchaseDate(bill.billedAt)}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">
                                {bill.supplier.name}
                              </p>
                              {bill.supplier.phone && (
                                <p className="text-[11px] text-slate-500">
                                  {bill.supplier.phone}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {getPaymentModeLabel(bill.paymentMode)}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                              >
                                {statusStyle.label}
                              </span>
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900">
                              {formatINRDisplay(bill.totalAmount)}
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right text-[#15803D]">
                              {formatINRDisplay(bill.paidAmount)}
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right font-medium text-[#B45309]">
                              {formatINRDisplay(bill.balanceDue)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Link
                                href={`/purchases/${bill.id}`}
                                aria-label={`View ${bill.billNumber}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-[#F97316] hover:text-[#F97316]"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>View</span>
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards */}
                <div className="divide-y divide-[#E5E7EB] md:hidden">
                  {bills.map((bill) => {
                    const statusStyle = PURCHASE_STATUS_STYLES[bill.status];
                    return (
                      <Link
                        key={bill.id}
                        href={`/purchases/${bill.id}`}
                        className="block p-4 transition-colors hover:bg-slate-50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-slate-900">
                              {bill.billNumber}
                            </p>
                            <p className="truncate text-xs text-slate-600">
                              {bill.supplier.name}
                            </p>
                            {bill.supplierInvoiceNumber && (
                              <p className="truncate text-[11px] text-slate-500">
                                Inv: {bill.supplierInvoiceNumber}
                              </p>
                            )}
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                          >
                            {statusStyle.label}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
                          <span>
                            {formatPurchaseDate(bill.billedAt)} ·{' '}
                            {getPaymentModeLabel(bill.paymentMode)}
                          </span>
                          <span className="tabular-nums text-sm font-bold text-slate-900">
                            {formatINRDisplay(bill.totalAmount)}
                          </span>
                        </div>
                        {Number.parseFloat(bill.balanceDue) > 0 && (
                          <p className="tabular-nums mt-1 text-right text-[11px] font-medium text-[#B45309]">
                            Balance Due: {formatINRDisplay(bill.balanceDue)}
                          </p>
                        )}
                      </Link>
                    );
                  })}
                </div>

                {/* Pagination */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page <strong className="text-slate-900">{page}</strong> of{' '}
                    <strong className="text-slate-900">{totalPages}</strong> ({total}{' '}
                    bill{total === 1 ? '' : 's'})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </Card>
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
