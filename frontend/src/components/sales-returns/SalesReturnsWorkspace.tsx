'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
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
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getSalesReturnSummary,
  listSalesReturns,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type RefundSettlementType,
  type ReturnReason,
  type SalesReturnRecord,
  type SalesReturnStatus,
  type SalesReturnSummaryResponse,
} from '@/lib/api-client';
import {
  formatInvoiceDate,
  getPaymentModeLabel,
  RETURN_REASON_LABELS,
  RETURN_REASONS,
  SALES_RETURN_STATUS_STYLES,
  SETTLEMENT_TYPE_LABELS,
} from './sales-returns-helpers';

const STATUS_TABS: Array<{ value: '' | SalesReturnStatus; label: string }> = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function SalesReturnsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCustomerId = searchParams.get('customerId') || '';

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

  // Filters & pagination
  const [customerIdFilter, setCustomerIdFilter] = useState(initialCustomerId);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | SalesReturnStatus>('');
  const [reasonFilter, setReasonFilter] = useState<'' | ReturnReason>('');
  const [settlementFilter, setSettlementFilter] = useState<'' | RefundSettlementType>('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [returnsList, setReturnsList] = useState<SalesReturnRecord[]>([]);
  const [summary, setSummary] = useState<SalesReturnSummaryResponse | null>(null);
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

  const loadReturns = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setReturnsList([]);
      setSummary(null);
      setTotal(0);
      setTotalPages(1);
      setLoading(false);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);
    try {
      const [listRes, summaryRes] = await Promise.all([
        listSalesReturns({
          search: debouncedSearch || undefined,
          status: statusFilter || undefined,
          reason: reasonFilter || undefined,
          settlementType: settlementFilter || undefined,
          branchId: branchId || undefined,
          customerId: customerIdFilter || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          page,
          limit,
        }),
        getSalesReturnSummary({
          branchId: branchId || undefined,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        }).catch(() => null),
      ]);
      setReturnsList(listRes.items);
      setTotal(listRes.total);
      setTotalPages(Math.max(1, listRes.totalPages || 1));
      setSummary(summaryRes);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setReturnsList([]);
        setSummary(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load sales returns.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [
    debouncedSearch,
    statusFilter,
    reasonFilter,
    settlementFilter,
    branchId,
    customerIdFilter,
    fromDate,
    toDate,
    page,
  ]);

  useEffect(() => {
    void loadWorkspaceContext(branchId);
  }, [loadWorkspaceContext, branchId]);

  useEffect(() => {
    void loadReturns();
  }, [loadReturns]);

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

  const hasActiveFilters = Boolean(
    searchInput.trim() ||
      statusFilter ||
      reasonFilter ||
      settlementFilter ||
      customerIdFilter ||
      fromDate ||
      toDate,
  );

  const clearFilters = () => {
    setSearchInput('');
    setDebouncedSearch('');
    setStatusFilter('');
    setReasonFilter('');
    setSettlementFilter('');
    setCustomerIdFilter('');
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
    void loadReturns();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setReturnsList([]);
    setSummary(null);
    setTotal(0);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Sales & Billing"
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
              'Track GST credit notes, approve pending returns to restock saleable items, or issue refunds.',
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
              <Link
                href="/sales"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Sales &amp; Billing</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Sales Returns &amp; Credit Notes
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Process partial or full returns, restock saleable items, quarantine damaged goods, and issue GST credit notes.
              </p>
            </div>
            <Link
              href="/sales/returns/new"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
            >
              <Plus className="h-4 w-4" />
              <span>New Sales Return</span>
            </Link>
          </div>

          {/* Unauthenticated Banner */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to view and manage live sales returns and credit notes.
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
                onClick={() => void loadReturns()}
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

          {/* 4 Summary KPI Cards */}
          <section
            aria-label="Sales Returns Summary"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Total Returns
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-50 text-[#F97316]">
                  <RotateCcw className="h-4 w-4" />
                </div>
              </div>
              <p
                data-testid="kpi-total-returns"
                className="tabular-nums mt-2 text-2xl font-bold text-slate-900"
              >
                {isAuthenticated ? (summary?.totalReturnsCount ?? total) : 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Credit notes recorded
              </p>
            </Card>

            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Approved Credit Notes
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#15803D]">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
              <p
                data-testid="kpi-approved-credit-notes"
                className="tabular-nums mt-2 text-2xl font-bold text-slate-900"
              >
                {formatINRDisplay(
                  isAuthenticated ? (summary?.totalApprovedAmount ?? '0') : '0',
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isAuthenticated ? (summary?.approvedCount ?? 0) : 0} approved
              </p>
            </Card>

            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Pending Approval
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFFBEB] text-[#B45309]">
                  <Clock className="h-4 w-4" />
                </div>
              </div>
              <p
                data-testid="kpi-pending-approval"
                className="tabular-nums mt-2 text-2xl font-bold text-slate-900"
              >
                {isAuthenticated ? (summary?.pendingCount ?? 0) : 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {formatINRDisplay(
                  isAuthenticated ? (summary?.totalPendingAmount ?? '0') : '0',
                )}{' '}
                awaiting review
              </p>
            </Card>

            <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  This Month Returns
                </span>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]">
                  <Calendar className="h-4 w-4" />
                </div>
              </div>
              <p
                data-testid="kpi-month-returns"
                className="tabular-nums mt-2 text-2xl font-bold text-slate-900"
              >
                {formatINRDisplay(
                  isAuthenticated ? (summary?.thisMonthAmount ?? '0') : '0',
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isAuthenticated ? (summary?.thisMonthCount ?? 0) : 0} this month
              </p>
            </Card>
          </section>

          {/* Status Tabs & Filter Bar */}
          <Card className="space-y-3 border border-[#E5E7EB] bg-white p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="tablist"
                aria-label="Filter returns by status"
                className="inline-flex flex-wrap rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-0.5"
              >
                {STATUS_TABS.map((tab) => {
                  const active = statusFilter === tab.value;
                  return (
                    <button
                      key={tab.value || 'ALL'}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setStatusFilter(tab.value);
                        setPage(1);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-[#121212] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {customerIdFilter && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-2.5 py-1 text-[11px] font-medium text-[#C2410C]">
                  <span>Filtered by customer</span>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerIdFilter('');
                      setPage(1);
                    }}
                    aria-label="Clear customer filter"
                    className="rounded-full p-0.5 hover:bg-orange-200/60"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            <div className="grid gap-3 md:grid-cols-12">
              <div className="relative md:col-span-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search credit note #, invoice #, customer..."
                  aria-label="Search sales returns"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Filter by return reason"
                  value={reasonFilter}
                  onChange={(e) => {
                    setReasonFilter(e.target.value as '' | ReturnReason);
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">All Reasons</option>
                  {RETURN_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Filter by settlement type"
                  value={settlementFilter}
                  onChange={(e) => {
                    setSettlementFilter(
                      e.target.value as '' | RefundSettlementType,
                    );
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">All Settlements</option>
                  <option value="CUSTOMER_CREDIT">Customer Credit</option>
                  <option value="REFUND">Direct Refund</option>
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
              <div className="flex justify-end">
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

          {/* Returns List */}
          <Card className="overflow-hidden border border-[#E5E7EB] bg-white shadow-xs">
            {loading ? (
              <div className="flex items-center justify-center gap-2 py-14 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                <span>Loading sales returns...</span>
              </div>
            ) : returnsList.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                  <RotateCcw className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-900">
                  No sales returns found
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  {hasActiveFilters
                    ? 'Try adjusting your search or filter criteria.'
                    : 'Initiate a sales return against any invoice to issue a GST credit note and restock or quarantine items.'}
                </p>
                <Link
                  href="/sales/returns/new"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Sales Return</span>
                </Link>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Credit Note #</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Original Invoice</th>
                        <th className="px-4 py-3">Customer</th>
                        <th className="px-4 py-3">Reason</th>
                        <th className="px-4 py-3">Settlement</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {returnsList.map((ret) => {
                        const statusStyle = SALES_RETURN_STATUS_STYLES[ret.status];
                        return (
                          <tr
                            key={ret.id}
                            className="transition-colors hover:bg-slate-50/80"
                          >
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              <Link
                                href={`/sales/returns/${ret.id}`}
                                className="hover:text-[#F97316] hover:underline"
                              >
                                {ret.creditNoteNumber}
                              </Link>
                              {ret.itemCount !== undefined && (
                                <p className="text-[11px] font-normal text-slate-500">
                                  {ret.itemCount} item{ret.itemCount === 1 ? '' : 's'}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {formatInvoiceDate(ret.returnedAt)}
                            </td>
                            <td className="px-4 py-3">
                              <Link
                                href={`/sales/${ret.originalInvoice.id}`}
                                className="font-medium text-slate-800 hover:text-[#F97316] hover:underline"
                              >
                                {ret.originalInvoice.invoiceNumber}
                              </Link>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">
                                {ret.customer.name}
                              </p>
                              {ret.customer.phone && (
                                <p className="text-[11px] text-slate-500">
                                  {ret.customer.phone}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {RETURN_REASON_LABELS[ret.reason] ?? ret.reason}
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              <p className="font-medium">
                                {SETTLEMENT_TYPE_LABELS[ret.settlementType]}
                              </p>
                              {ret.settlementType === 'REFUND' && ret.refundMode && (
                                <p className="text-[11px] text-slate-500">
                                  {getPaymentModeLabel(ret.refundMode)}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                              >
                                {statusStyle.label}
                              </span>
                            </td>
                            <td className="tabular-nums px-4 py-3 text-right font-semibold text-slate-900">
                              {formatINRDisplay(ret.totalAmount)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Link
                                href={`/sales/returns/${ret.id}`}
                                aria-label={`View ${ret.creditNoteNumber}`}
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
                  {returnsList.map((ret) => {
                    const statusStyle = SALES_RETURN_STATUS_STYLES[ret.status];
                    return (
                      <Link
                        key={ret.id}
                        href={`/sales/returns/${ret.id}`}
                        className="block p-4 transition-colors hover:bg-slate-50"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-slate-900">
                              {ret.creditNoteNumber}
                            </p>
                            <p className="truncate text-xs text-slate-600">
                              {ret.customer.name} · Inv {ret.originalInvoice.invoiceNumber}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                          >
                            {statusStyle.label}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-center justify-between text-xs text-slate-500">
                          <span>
                            {formatInvoiceDate(ret.returnedAt)} ·{' '}
                            {RETURN_REASON_LABELS[ret.reason] ?? ret.reason}
                          </span>
                          <span className="tabular-nums text-sm font-bold text-slate-900">
                            {formatINRDisplay(ret.totalAmount)}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>

                {/* Pagination */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3 text-xs text-slate-600">
                  <span>
                    Page <strong className="text-slate-900">{page}</strong> of{' '}
                    <strong className="text-slate-900">{totalPages}</strong> ({total}{' '}
                    return{total === 1 ? '' : 's'})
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
