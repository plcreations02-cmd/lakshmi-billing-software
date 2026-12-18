'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Coins,
  Eye,
  FolderOpen,
  Loader2,
  LogIn,
  Paperclip,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Tag,
  TrendingDown,
  Wallet,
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
  getExpenseCategories,
  getExpenseSummary,
  listExpenses,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type ExpenseCategoriesResponse,
  type ExpensePaymentMode,
  type ExpenseRecord,
  type ExpenseStatus,
  type ExpenseSummaryResponse,
} from '@/lib/api-client';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_MODES,
  EXPENSE_STATUS_STYLES,
  formatExpenseDate,
  formatExpenseMonthLabel,
  getExpensePaymentModeLabel,
} from './expenses-helpers';

type ActiveTab = 'all' | 'petty-cash' | 'reports' | 'categories';
type ModeFilter = 'ALL' | ExpensePaymentMode;
type StatusFilter = 'ALL' | ExpenseStatus;

export function ExpensesWorkspace() {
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

  // Tabs & Filters
  const [activeTab, setActiveTab] = useState<ActiveTab>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const limit = 20;

  // Report-specific filters
  const [reportCategory, setReportCategory] = useState('');
  const [reportFromDate, setReportFromDate] = useState('');
  const [reportToDate, setReportToDate] = useState('');

  // Data state
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState<ExpenseSummaryResponse | null>(null);
  const [reportSummary, setReportSummary] = useState<ExpenseSummaryResponse | null>(
    null,
  );
  const [categoriesData, setCategoriesData] =
    useState<ExpenseCategoriesResponse | null>(null);

  const [loading, setLoading] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const loadExpensesData = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setExpenses([]);
      setTotal(0);
      setTotalPages(1);
      setSummary(null);
      setCategoriesData(null);
      setLoading(false);
      setError(null);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);

    try {
      const [listRes, summaryRes, catsRes] = await Promise.all([
        listExpenses({
          search: debouncedSearch || undefined,
          category: categoryFilter || undefined,
          paymentMode: modeFilter === 'ALL' ? undefined : modeFilter,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          isPettyCash: activeTab === 'petty-cash' ? true : undefined,
          branchId,
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
          page,
          limit,
        }),
        getExpenseSummary({ branchId }),
        getExpenseCategories(),
      ]);

      setExpenses(listRes.items);
      setTotal(listRes.total);
      setTotalPages(Math.max(1, listRes.totalPages || 1));
      setSummary(summaryRes);
      setCategoriesData(catsRes);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setExpenses([]);
        setTotal(0);
        setTotalPages(1);
        setSummary(null);
        setCategoriesData(null);
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load expenses.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    debouncedSearch,
    categoryFilter,
    modeFilter,
    statusFilter,
    branchId,
    fromDate,
    toDate,
    page,
  ]);

  const loadReportSummary = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setReportSummary(null);
      return;
    }
    setReportLoading(true);
    try {
      const res = await getExpenseSummary({
        branchId,
        category: reportCategory || undefined,
        fromDate: reportFromDate || undefined,
        toDate: reportToDate || undefined,
      });
      setReportSummary(res);
    } catch {
      setReportSummary(null);
    } finally {
      setReportLoading(false);
    }
  }, [branchId, reportCategory, reportFromDate, reportToDate]);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext]);

  useEffect(() => {
    void loadExpensesData();
  }, [loadExpensesData]);

  useEffect(() => {
    if (activeTab === 'reports' && isAuthenticated) {
      void loadReportSummary();
    }
  }, [activeTab, isAuthenticated, loadReportSummary]);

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
    void loadWorkspaceContext().then(() => loadExpensesData());
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setBranchId(undefined);
    setExpenses([]);
    setTotal(0);
    setTotalPages(1);
    setSummary(null);
    setReportSummary(null);
    setCategoriesData(null);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const allCategories = useMemo(() => {
    if (categoriesData?.all && categoriesData.all.length > 0) {
      return categoriesData.all;
    }
    return [...DEFAULT_EXPENSE_CATEGORIES];
  }, [categoriesData]);

  const defaultCategories = useMemo(
    () => categoriesData?.defaults ?? [...DEFAULT_EXPENSE_CATEGORIES],
    [categoriesData],
  );

  const customCategories = useMemo(
    () => categoriesData?.custom ?? [],
    [categoriesData],
  );

  const categoryStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { amount: string; count: number; percentage: number }
    >();
    for (const item of summary?.categoryBreakdown ?? []) {
      map.set(item.category.toLowerCase(), {
        amount: item.amount,
        count: item.count,
        percentage: item.percentage,
      });
    }
    return map;
  }, [summary]);

  const pettyCashSharePct = useMemo(() => {
    const totalNum = Number.parseFloat(summary?.totalExpenses ?? '0') || 0;
    const pcNum = Number.parseFloat(summary?.pettyCashTotal ?? '0') || 0;
    if (totalNum <= 0) return 0;
    return Math.round((pcNum / totalNum) * 1000) / 10;
  }, [summary]);

  const effectiveReport = reportSummary ?? summary;
  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  const handleFilterByCategory = (category: string) => {
    setCategoryFilter(category);
    setPage(1);
    setActiveTab('all');
  };

  const renderExpenseListSection = (isPettyCashView: boolean) => (
    <Card className="overflow-hidden rounded-xl border-[#E5E7EB] bg-[#FFFFFF]">
      {/* Filter Bar */}
      <div className="space-y-3 border-b border-[#E5E7EB] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label={
                isPettyCashView ? 'Search petty cash' : 'Search expenses'
              }
              placeholder="Search ref #, title, category, payee, notes..."
              className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
            >
              <option value="">All Categories</option>
              {allCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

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
              {EXPENSE_PAYMENT_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by status"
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

            {(categoryFilter ||
              modeFilter !== 'ALL' ||
              statusFilter !== 'ALL' ||
              fromDate ||
              toDate ||
              searchInput) && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setDebouncedSearch('');
                  setCategoryFilter('');
                  setModeFilter('ALL');
                  setStatusFilter('ALL');
                  setFromDate('');
                  setToDate('');
                  setPage(1);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Content Area */}
      {!isAuthenticated ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF7ED] text-[#F97316]">
            <Wallet className="h-6 w-6" />
          </div>
          <h2 className="mt-3 text-sm font-semibold text-slate-900">
            Sign in to manage expenses &amp; petty cash
          </h2>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Record business expenses, track petty cash disbursements, attach
            receipts, and view category &amp; monthly spend reports.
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
          <span>Loading expenses...</span>
        </div>
      ) : expenses.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-900">
            {isPettyCashView
              ? 'No petty cash transactions found'
              : 'No expense records found'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {isPettyCashView
              ? 'Record a petty cash voucher to track small daily cash outflows.'
              : 'Add your first business expense or petty cash entry to see it here.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link
              href={isPettyCashView ? '/expenses/new?pettyCash=1' : '/expenses/new'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isPettyCashView ? 'Add Petty Cash' : 'Add Expense'}</span>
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
                  <th className="px-4 py-3">Voucher #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Description &amp; Payee</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Mode</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {expenses.map((expense) => {
                  const statusStyle = EXPENSE_STATUS_STYLES[expense.status];
                  const refLabel = expense.referenceNumber || expense.id.slice(0, 10);

                  return (
                    <tr
                      key={expense.id}
                      className="transition-colors hover:bg-[#F8FAFC]"
                    >
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">
                        <Link
                          href={`/expenses/${expense.id}`}
                          className="hover:text-[#F97316] hover:underline"
                        >
                          {refLabel}
                        </Link>
                        {expense.isPettyCash && (
                          <span className="ml-1.5 inline-flex rounded border border-[#DDD6FE] bg-[#F5F3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#7C3AED]">
                            Petty Cash
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {formatExpenseDate(expense.incurredAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/expenses/${expense.id}`}
                            className="font-semibold text-slate-900 hover:text-[#F97316]"
                          >
                            {expense.title}
                          </Link>
                          {expense.receiptAttachment && (
                            <span
                              title={`Receipt attached: ${expense.receiptAttachment.fileName}`}
                              className="text-slate-400"
                            >
                              <Paperclip className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {expense.payeeName || 'General Payee'}
                          {expense.branch?.name ? ` · ${expense.branch.name}` : ''}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="inline-flex rounded-full border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                          {expense.category}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                        {getExpensePaymentModeLabel(expense.paymentMode)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                        >
                          {statusStyle.label}
                        </span>
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-4 py-3 text-right font-bold text-slate-900">
                        {formatINRDisplay(expense.amount)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Link
                          href={`/expenses/${expense.id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-[#F97316] hover:text-[#F97316]"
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
            {expenses.map((expense) => {
              const statusStyle = EXPENSE_STATUS_STYLES[expense.status];
              const refLabel = expense.referenceNumber || expense.id.slice(0, 10);

              return (
                <Link
                  key={expense.id}
                  href={`/expenses/${expense.id}`}
                  className="block p-4 transition-colors hover:bg-[#F8FAFC]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900">
                          {refLabel}
                        </span>
                        {expense.isPettyCash && (
                          <span className="rounded border border-[#DDD6FE] bg-[#F5F3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#7C3AED]">
                            Petty Cash
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                        {expense.title}
                      </p>
                      <p className="text-xs text-slate-500">
                        {expense.category} · {expense.payeeName || 'General Payee'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tabular-nums text-sm font-bold text-slate-900">
                        {formatINRDisplay(expense.amount)}
                      </p>
                      <span
                        className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusStyle.badgeClass}`}
                      >
                        {statusStyle.label}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{formatExpenseDate(expense.incurredAt)}</span>
                    <span>{getExpensePaymentModeLabel(expense.paymentMode)}</span>
                  </div>
                </Link>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-xs text-slate-600">
              <span>
                Page <strong>{page}</strong> of <strong>{totalPages}</strong> ·{' '}
                {total} total records
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="border-[#E5E7EB] bg-white px-3 py-1.5 text-xs"
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="border-[#E5E7EB] bg-white px-3 py-1.5 text-xs"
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

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Expenses"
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
              'Use + Add Expense for business bills or + Petty Cash for small daily cash outlays.',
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
                Expenses &amp; Petty Cash
              </h1>
              <p className="text-xs text-slate-500">
                Track business operating costs, petty cash vouchers, receipts,
                and category spend summaries
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/expenses/new?pettyCash=1"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs transition-colors hover:bg-slate-50"
              >
                <Plus className="h-4 w-4 text-[#7C3AED]" />
                <span>Petty Cash</span>
              </Link>
              <Link
                href="/expenses/new"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
              >
                <Plus className="h-4 w-4" />
                <span>Add Expense</span>
              </Link>
            </div>
          </div>

          {/* Unauthenticated empty-state notice */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to record and track
                  business expenses and petty cash.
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
                onClick={() => void loadExpensesData()}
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
            aria-label="Expenses Summary"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <Card className="rounded-xl border-[#FED7AA] bg-[#FFF7ED] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Expenses
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFEDD5] text-[#EA580C]">
                  <TrendingDown className="h-4 w-4" />
                </span>
              </div>
              <p
                data-testid="kpi-total-expenses"
                className="mt-2 text-2xl font-bold tabular-nums text-slate-900"
              >
                {formatINRDisplay(
                  isAuthenticated ? (summary?.totalExpenses ?? 0) : 0,
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {isAuthenticated ? (summary?.expenseCount ?? 0) : 0} posted
                entries
              </p>
            </Card>

            <Card className="rounded-xl border-[#BFDBFE] bg-[#EFF6FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  This Month
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#2563EB]">
                  <Calendar className="h-4 w-4" />
                </span>
              </div>
              <p
                data-testid="kpi-month-expenses"
                className="mt-2 text-2xl font-bold tabular-nums text-slate-900"
              >
                {formatINRDisplay(
                  isAuthenticated ? (summary?.currentMonthTotal ?? 0) : 0,
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Current month posted spend
              </p>
            </Card>

            <Card className="rounded-xl border-[#DDD6FE] bg-[#F5F3FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Petty Cash
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EDE9FE] text-[#7C3AED]">
                  <Coins className="h-4 w-4" />
                </span>
              </div>
              <p
                data-testid="kpi-petty-cash"
                className="mt-2 text-2xl font-bold tabular-nums text-slate-900"
              >
                {formatINRDisplay(
                  isAuthenticated ? (summary?.pettyCashTotal ?? 0) : 0,
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {pettyCashSharePct}% of total expenses
              </p>
            </Card>

            <Card className="rounded-xl border-[#BBF7D0] bg-[#F0FDF4] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  This Year
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#16A34A]">
                  <Receipt className="h-4 w-4" />
                </span>
              </div>
              <p
                data-testid="kpi-year-expenses"
                className="mt-2 text-2xl font-bold tabular-nums text-slate-900"
              >
                {formatINRDisplay(
                  isAuthenticated ? (summary?.currentYearTotal ?? 0) : 0,
                )}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Year-to-date posted spend
              </p>
            </Card>
          </section>

          {/* 4-Tab Switcher */}
          <div
            role="tablist"
            aria-label="Expense Views"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white p-1.5"
          >
            {(
              [
                { id: 'all', label: 'All Expenses', icon: Wallet },
                { id: 'petty-cash', label: 'Petty Cash', icon: Coins },
                {
                  id: 'reports',
                  label: 'Reports & Summaries',
                  icon: BarChart3,
                },
                { id: 'categories', label: 'Categories', icon: Tag },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[#121212] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab 1: All Expenses */}
          {activeTab === 'all' && renderExpenseListSection(false)}

          {/* Tab 2: Petty Cash */}
          {activeTab === 'petty-cash' && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">
                    Total Petty Cash Spend
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-[#7C3AED]">
                    {formatINRDisplay(
                      isAuthenticated ? (summary?.pettyCashTotal ?? 0) : 0,
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    All posted petty cash vouchers
                  </p>
                </Card>

                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">
                    Regular Business Expenses
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                    {formatINRDisplay(
                      isAuthenticated
                        ? (summary?.regularExpensesTotal ?? 0)
                        : 0,
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Non-petty-cash operating expenses
                  </p>
                </Card>

                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <p className="text-xs font-medium text-slate-500">
                    Petty Cash Share
                  </p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                    {pettyCashSharePct}%
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Share of overall posted spend
                  </p>
                </Card>
              </div>

              {renderExpenseListSection(true)}
            </div>
          )}

          {/* Tab 3: Reports & Summaries */}
          {activeTab === 'reports' && (
            <div className="space-y-4">
              <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Expense Report Filters
                    </h2>
                    <p className="text-xs text-slate-500">
                      Filter monthly, yearly, and category summaries by date
                      range or category
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Report category filter"
                      value={reportCategory}
                      onChange={(e) => setReportCategory(e.target.value)}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="">All Categories</option>
                      {allCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      aria-label="Report from date"
                      value={reportFromDate}
                      onChange={(e) => setReportFromDate(e.target.value)}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                    />
                    <input
                      type="date"
                      aria-label="Report to date"
                      value={reportToDate}
                      onChange={(e) => setReportToDate(e.target.value)}
                      className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                    />
                    {(reportCategory || reportFromDate || reportToDate) && (
                      <button
                        type="button"
                        onClick={() => {
                          setReportCategory('');
                          setReportFromDate('');
                          setReportToDate('');
                        }}
                        className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
              </Card>

              {!isAuthenticated ? (
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-8 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    Sign in to view expense reports &amp; summaries
                  </p>
                </Card>
              ) : reportLoading ? (
                <Card className="flex items-center justify-center gap-2 rounded-xl border-[#E5E7EB] bg-white p-10 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                  <span>Computing expense summaries...</span>
                </Card>
              ) : (
                <div className="grid gap-4 lg:grid-cols-12">
                  {/* Category Breakdown */}
                  <Card className="rounded-xl border-[#E5E7EB] bg-white p-5 lg:col-span-6">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Category Breakdown
                        </h3>
                        <p className="text-xs text-slate-500">
                          Total:{' '}
                          <span className="tabular-nums font-semibold text-slate-800">
                            {formatINRDisplay(
                              effectiveReport?.totalExpenses ?? 0,
                            )}
                          </span>{' '}
                          across {effectiveReport?.expenseCount ?? 0} posted
                          entries
                        </p>
                      </div>
                    </div>

                    {!effectiveReport ||
                    effectiveReport.categoryBreakdown.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                        No posted expenses match the selected report filters.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {effectiveReport.categoryBreakdown.map((item) => (
                          <div key={item.category} className="space-y-1">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-900">
                                {item.category}{' '}
                                <span className="font-normal text-slate-500">
                                  ({item.count})
                                </span>
                              </span>
                              <span className="tabular-nums font-semibold text-slate-900">
                                {formatINRDisplay(item.amount)}{' '}
                                <span className="font-normal text-slate-500">
                                  ({item.percentage.toFixed(1)}%)
                                </span>
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-[#F97316]"
                                style={{
                                  width: `${Math.min(100, Math.max(4, item.percentage))}%`,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>

                  {/* Monthly & Yearly Summary */}
                  <Card className="rounded-xl border-[#E5E7EB] bg-white p-5 lg:col-span-6">
                    <div className="mb-3 flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Monthly &amp; Yearly Summary
                        </h3>
                        <p className="text-xs text-slate-500">
                          This Month:{' '}
                          <strong className="tabular-nums text-slate-800">
                            {formatINRDisplay(
                              effectiveReport?.currentMonthTotal ?? 0,
                            )}
                          </strong>{' '}
                          · This Year:{' '}
                          <strong className="tabular-nums text-slate-800">
                            {formatINRDisplay(
                              effectiveReport?.currentYearTotal ?? 0,
                            )}
                          </strong>
                        </p>
                      </div>
                    </div>

                    {!effectiveReport ||
                    effectiveReport.monthlyBreakdown.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                        No monthly expense records found yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <tr>
                              <th className="pb-2 pr-3">Month</th>
                              <th className="pb-2 pr-3 text-right">Regular</th>
                              <th className="pb-2 pr-3 text-right">
                                Petty Cash
                              </th>
                              <th className="pb-2 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB]">
                            {effectiveReport.monthlyBreakdown.map((m) => (
                              <tr key={m.month} className="hover:bg-[#F8FAFC]">
                                <td className="py-2.5 pr-3 font-medium text-slate-900">
                                  {formatExpenseMonthLabel(m.month)}{' '}
                                  <span className="text-[11px] text-slate-500">
                                    ({m.count})
                                  </span>
                                </td>
                                <td className="tabular-nums py-2.5 pr-3 text-right text-slate-700">
                                  {formatINRDisplay(m.regularAmount)}
                                </td>
                                <td className="tabular-nums py-2.5 pr-3 text-right text-[#7C3AED]">
                                  {formatINRDisplay(m.pettyCashAmount)}
                                </td>
                                <td className="tabular-nums py-2.5 text-right font-semibold text-slate-900">
                                  {formatINRDisplay(m.amount)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                </div>
              )}
            </div>
          )}

          {/* Tab 4: Categories */}
          {activeTab === 'categories' && (
            <div className="space-y-4">
              <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Default Expense Categories ({defaultCategories.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Standard Indian business expense heads. Click any category
                      to filter matching expenses.
                    </p>
                  </div>
                  <Link
                    href="/expenses/new"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Expense</span>
                  </Link>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {defaultCategories.map((cat) => {
                    const stats = categoryStatsMap.get(cat.toLowerCase());
                    return (
                      <div
                        key={cat}
                        className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-slate-900">
                            {cat}
                          </p>
                          <p className="tabular-nums mt-0.5 text-[11px] text-slate-500">
                            {stats
                              ? `${formatINRDisplay(stats.amount)} · ${stats.count} ${stats.count === 1 ? 'entry' : 'entries'}`
                              : '₹0 · 0 entries'}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleFilterByCategory(cat)}
                          className="shrink-0 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#F97316] hover:text-[#F97316]"
                        >
                          Filter
                        </button>
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                <div className="mb-3 flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-[#F97316]" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Custom Categories ({customCategories.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Custom categories created automatically when recording
                      expenses
                    </p>
                  </div>
                </div>

                {customCategories.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
                    No custom categories yet. Choose &ldquo;Custom
                    Category&rdquo; when adding an expense to create one.
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {customCategories.map((cat) => {
                      const stats = categoryStatsMap.get(cat.toLowerCase());
                      return (
                        <div
                          key={cat}
                          className="flex items-center justify-between gap-3 rounded-lg border border-[#FED7AA] bg-[#FFF7ED] p-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {cat}
                            </p>
                            <p className="tabular-nums mt-0.5 text-[11px] text-slate-600">
                              {stats
                                ? `${formatINRDisplay(stats.amount)} · ${stats.count} ${stats.count === 1 ? 'entry' : 'entries'}`
                                : '₹0 · 0 entries'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleFilterByCategory(cat)}
                            className="shrink-0 rounded-md border border-[#FED7AA] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#C2410C] hover:bg-orange-50"
                          >
                            Filter
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          )}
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
