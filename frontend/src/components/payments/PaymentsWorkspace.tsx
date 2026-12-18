'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  CreditCard,
  Eye,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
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
  getParty,
  listPayments,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type PaymentDirection,
  type PaymentMode,
  type PaymentRecord,
  type PaymentStatus,
} from '@/lib/api-client';
import {
  formatPaymentDateTime,
  getPaymentModeLabel,
  PAYMENT_DIRECTION_STYLES,
  PAYMENT_FILTER_MODES,
  PAYMENT_STATUS_STYLES,
} from './payments-helpers';

type DirectionFilter = 'ALL' | PaymentDirection;
type ModeFilter = 'ALL' | PaymentMode;
type StatusFilter = 'ALL' | PaymentStatus;

export function PaymentsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryPartyId = searchParams.get('partyId')?.trim() || '';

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
  const [partyFilterId, setPartyFilterId] = useState(queryPartyId);
  const [partyFilterName, setPartyFilterName] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('ALL');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;

  // Data state
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summaryReceipts, setSummaryReceipts] = useState('0.00');
  const [summaryPayouts, setSummaryPayouts] = useState('0.00');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setPartyFilterId(queryPartyId);
    setPage(1);
  }, [queryPartyId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadWorkspaceContext = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      setAlertCount(0);
      return false;
    }

    setIsAuthenticated(true);
    try {
      const [myBusinesses, overview] = await Promise.all([
        fetchMyBusinesses(),
        fetchDashboardOverview('7d').catch(() => null),
      ]);
      setBusinesses(myBusinesses);
      if (overview) {
        setBranches(overview.context.branches ?? []);
        setBranchId((prev) => prev ?? overview.context.activeBranchId);
        setAlertCount(
          (overview.alerts.lowStock.length ?? 0) +
            (overview.alerts.expiringSoon.length ?? 0) +
            (overview.alerts.paymentReminders.length ?? 0),
        );
      }
      return true;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setBusinesses([]);
        setBranches([]);
        return false;
      }
      return true;
    }
  }, []);

  const loadPayments = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setPayments([]);
      setTotal(0);
      setTotalPages(1);
      setSummaryReceipts('0.00');
      setSummaryPayouts('0.00');
      setLoading(false);
      setError(null);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);

    try {
      const res = await listPayments({
        direction: directionFilter === 'ALL' ? undefined : directionFilter,
        mode: modeFilter === 'ALL' ? undefined : modeFilter,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        partyId: partyFilterId || undefined,
        branchId,
        search: debouncedSearch || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        page,
        limit,
      });

      setPayments(res.items);
      setTotal(res.total);
      setTotalPages(Math.max(1, res.totalPages || 1));
      setSummaryReceipts(res.summary?.totalReceipts ?? '0.00');
      setSummaryPayouts(res.summary?.totalPayouts ?? '0.00');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setPayments([]);
        setTotal(0);
        setTotalPages(1);
        setSummaryReceipts('0.00');
        setSummaryPayouts('0.00');
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load payment records.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [
    directionFilter,
    modeFilter,
    statusFilter,
    partyFilterId,
    branchId,
    debouncedSearch,
    fromDate,
    toDate,
    page,
  ]);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  useEffect(() => {
    if (!partyFilterId || !isAuthenticated) {
      setPartyFilterName(null);
      return;
    }
    let cancelled = false;
    void getParty(partyFilterId)
      .then((p) => {
        if (!cancelled) setPartyFilterName(p.name);
      })
      .catch(() => {
        if (!cancelled) setPartyFilterName(null);
      });
    return () => {
      cancelled = true;
    };
  }, [partyFilterId, isAuthenticated]);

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
    void loadWorkspaceContext().then(() => loadPayments());
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setBranchId(undefined);
    setPayments([]);
    setTotal(0);
    setTotalPages(1);
    setSummaryReceipts('0.00');
    setSummaryPayouts('0.00');
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const handleClearPartyFilter = () => {
    setPartyFilterId('');
    setPartyFilterName(null);
    setPage(1);
    router.replace('/payments');
  };

  const netCashFlow = useMemo(() => {
    const receiptsNum = Number.parseFloat(summaryReceipts) || 0;
    const payoutsNum = Number.parseFloat(summaryPayouts) || 0;
    return Math.round((receiptsNum - payoutsNum) * 100) / 100;
  }, [summaryReceipts, summaryPayouts]);

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Payments"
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
          onNewBill={() => router.push('/sales/new')}
          onPrint={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          onBellClick={() =>
            setNotice(
              alertCount > 0
                ? `${alertCount} active alert${alertCount === 1 ? '' : 's'} require attention.`
                : 'No pending stock, expiry, or payment alerts.',
            )
          }
          onHelpClick={() =>
            setNotice(
              'Use Receive Payment for customer collections and Pay Supplier for vendor settlements.',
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
          {/* Page Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                Payments &amp; Settlements
              </h1>
              <p className="text-xs text-slate-500">
                Track customer receipts, supplier payouts, invoice allocations, and
                advance balances
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={
                  partyFilterId
                    ? `/payments/pay?partyId=${encodeURIComponent(partyFilterId)}`
                    : '/payments/pay'
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs transition-colors hover:bg-slate-50"
              >
                <Plus className="h-4 w-4 text-[#DC2626]" />
                <span>Pay Supplier</span>
              </Link>
              <Link
                href={
                  partyFilterId
                    ? `/payments/receive?partyId=${encodeURIComponent(partyFilterId)}`
                    : '/payments/receive'
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
              >
                <Plus className="h-4 w-4" />
                <span>Receive Payment</span>
              </Link>
            </div>
          </div>

          {/* Unauthenticated empty-state notice */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to record and track customer
                  receipts and supplier payouts.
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
                  className="border-[#FED7AA] bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-orange-50"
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
              <div className="flex items-center gap-2.5 text-xs font-medium text-[#DC2626]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <Button
                variant="secondary"
                onClick={() => void loadPayments()}
                className="border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {/* Status Notice */}
          {notice && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs text-slate-700 shadow-xs">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" />
                <span>{notice}</span>
              </div>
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
            aria-label="Payments Summary"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Card className="rounded-xl border-[#BBF7D0] bg-[#F0FDF4] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Receipts
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#16A34A]">
                  <ArrowDownLeft className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatINRDisplay(isAuthenticated ? summaryReceipts : 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Posted customer collections
              </p>
            </Card>

            <Card className="rounded-xl border-[#FED7AA] bg-[#FFF7ED] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Payouts
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFEDD5] text-[#EA580C]">
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatINRDisplay(isAuthenticated ? summaryPayouts : 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Posted supplier settlements
              </p>
            </Card>

            <Card className="rounded-xl border-[#BFDBFE] bg-[#EFF6FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Net Cash Flow
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#2563EB]">
                  <Wallet className="h-4 w-4" />
                </span>
              </div>
              <p
                className={`mt-2 text-2xl font-bold tabular-nums ${
                  netCashFlow < 0 ? 'text-[#DC2626]' : 'text-slate-900'
                }`}
              >
                {netCashFlow < 0 ? '-' : ''}
                {formatINRDisplay(isAuthenticated ? Math.abs(netCashFlow) : 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Receipts minus payouts
              </p>
            </Card>

            <Card className="rounded-xl border-[#DDD6FE] bg-[#F5F3FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Transactions
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EDE9FE] text-[#7C3AED]">
                  <CreditCard className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {isAuthenticated ? total : 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Matching current filters
              </p>
            </Card>
          </section>

          {/* Filter & Table Card */}
          <Card className="overflow-hidden rounded-xl border-[#E5E7EB] bg-[#FFFFFF]">
            {/* Filter Bar */}
            <div className="space-y-3 border-b border-[#E5E7EB] p-4">
              {partyFilterId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#FED7AA] bg-[#FFF7ED] px-3 py-2 text-xs text-slate-700">
                  <span>
                    Filtered by party:{' '}
                    <strong className="text-slate-900">
                      {partyFilterName || partyFilterId}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleClearPartyFilter}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold text-[#C2410C] hover:bg-[#FFEDD5]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Clear party filter</span>
                  </button>
                </div>
              )}

              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="relative flex-1 lg:max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    aria-label="Search payments"
                    placeholder="Search ref #, party name, phone, notes..."
                    className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Direction Segmented Control */}
                  <div
                    role="group"
                    aria-label="Filter by direction"
                    className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-0.5 text-xs"
                  >
                    {(
                      [
                        { value: 'ALL', label: 'All' },
                        { value: 'IN', label: 'Receipts' },
                        { value: 'OUT', label: 'Payouts' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setDirectionFilter(opt.value);
                          setPage(1);
                        }}
                        aria-pressed={directionFilter === opt.value}
                        className={`rounded-md px-2.5 py-1.5 font-semibold transition-colors ${
                          directionFilter === opt.value
                            ? 'bg-[#121212] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <select
                    aria-label="Filter by payment mode"
                    value={modeFilter}
                    onChange={(e) => {
                      setModeFilter(e.target.value as ModeFilter);
                      setPage(1);
                    }}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="ALL">All Modes</option>
                    {PAYMENT_FILTER_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by payment status"
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value as StatusFilter);
                      setPage(1);
                    }}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="ALL">All Status</option>
                    <option value="POSTED">Posted</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>

                  <input
                    type="date"
                    aria-label="From date"
                    value={fromDate}
                    onChange={(e) => {
                      setFromDate(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                  />
                  <input
                    type="date"
                    aria-label="To date"
                    value={toDate}
                    onChange={(e) => {
                      setToDate(e.target.value);
                      setPage(1);
                    }}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Content Area */}
            {!isAuthenticated ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF7ED] text-[#F97316]">
                  <CreditCard className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-sm font-semibold text-slate-900">
                  Sign in to manage payments &amp; settlements
                </h2>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Record customer receipts, supplier payouts, multi-invoice
                  allocations, and print GST-ready receipts.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      setAuthModalMode('login');
                      setAuthModalOpen(true);
                    }}
                    className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    Sign In
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setAuthModalMode('register');
                      setAuthModalOpen(true);
                    }}
                    className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Register Business
                  </Button>
                </div>
              </div>
            ) : loading ? (
              <div className="flex items-center justify-center gap-2 px-6 py-12 text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                <span>Loading payments...</span>
              </div>
            ) : payments.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  No payment transactions found
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Record a customer receipt or supplier payout to see transactions here.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <Link
                    href="/payments/receive"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Receive Payment</span>
                  </Link>
                  <Link
                    href="/payments/pay"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Pay Supplier</span>
                  </Link>
                </div>
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Reference #</th>
                        <th className="px-4 py-3">Date &amp; Time</th>
                        <th className="px-4 py-3">Party</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Mode</th>
                        <th className="px-4 py-3">Allocations</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {payments.map((payment) => {
                        const dirStyle = PAYMENT_DIRECTION_STYLES[payment.direction];
                        const statusStyle = PAYMENT_STATUS_STYLES[payment.status];
                        const allocCount = payment.allocations.length;
                        const hasAdvance =
                          Number.parseFloat(payment.unallocatedAmount) > 0;

                        return (
                          <tr
                            key={payment.id}
                            className="transition-colors hover:bg-[#F8FAFC]"
                          >
                            <td className="px-4 py-3 font-semibold text-slate-900">
                              <Link
                                href={`/payments/${payment.id}`}
                                className="hover:text-[#F97316] hover:underline"
                              >
                                {payment.referenceNumber}
                              </Link>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                              {formatPaymentDateTime(payment.paidAt)}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-900">
                                {payment.party?.name || 'Walk-in / General'}
                              </p>
                              {payment.party?.phone && (
                                <p className="text-[11px] text-slate-500">
                                  {payment.party.phone}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${dirStyle.badgeClass}`}
                              >
                                {dirStyle.shortLabel}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {getPaymentModeLabel(payment.mode)}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {allocCount > 0 ? (
                                <span>
                                  {allocCount}{' '}
                                  {payment.direction === 'IN'
                                    ? allocCount === 1
                                      ? 'invoice'
                                      : 'invoices'
                                    : allocCount === 1
                                      ? 'bill'
                                      : 'bills'}
                                  {hasAdvance ? ' + Advance' : ''}
                                </span>
                              ) : (
                                <span className="text-slate-500">
                                  On-account / Advance
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                              >
                                {statusStyle.label}
                              </span>
                            </td>
                            <td
                              className={`tabular-nums whitespace-nowrap px-4 py-3 text-right font-bold ${
                                payment.status === 'CANCELLED'
                                  ? 'text-slate-400 line-through'
                                  : payment.direction === 'IN'
                                    ? 'text-[#15803D]'
                                    : 'text-[#C2410C]'
                              }`}
                            >
                              {payment.direction === 'IN' ? '+' : '-'}
                              {formatINRDisplay(payment.amount)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Link
                                href={`/payments/${payment.id}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#F97316] hover:text-[#F97316]"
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
                  {payments.map((payment) => {
                    const dirStyle = PAYMENT_DIRECTION_STYLES[payment.direction];
                    const statusStyle = PAYMENT_STATUS_STYLES[payment.status];

                    return (
                      <Link
                        key={payment.id}
                        href={`/payments/${payment.id}`}
                        className="block p-4 transition-colors hover:bg-[#F8FAFC]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-slate-900">
                              {payment.referenceNumber}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-600">
                              {payment.party?.name || 'Walk-in / General'}
                            </p>
                          </div>
                          <span
                            className={`tabular-nums shrink-0 text-sm font-bold ${
                              payment.status === 'CANCELLED'
                                ? 'text-slate-400 line-through'
                                : payment.direction === 'IN'
                                  ? 'text-[#15803D]'
                                  : 'text-[#C2410C]'
                            }`}
                          >
                            {payment.direction === 'IN' ? '+' : '-'}
                            {formatINRDisplay(payment.amount)}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 font-semibold ${dirStyle.badgeClass}`}
                          >
                            {dirStyle.shortLabel}
                          </span>
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 font-semibold ${statusStyle.badgeClass}`}
                          >
                            {statusStyle.label}
                          </span>
                          <span className="rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-0.5 text-slate-600">
                            {getPaymentModeLabel(payment.mode)}
                          </span>
                          <span className="ml-auto text-slate-500">
                            {formatPaymentDateTime(payment.paidAt)}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>

                {/* Pagination */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] px-4 py-3 text-xs text-slate-600">
                  <span>
                    Showing page <strong className="text-slate-900">{page}</strong> of{' '}
                    <strong className="text-slate-900">{totalPages}</strong> ({total}{' '}
                    total)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Next
                    </Button>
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
