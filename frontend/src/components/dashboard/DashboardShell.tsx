'use client';

import type {
  DashboardOverview,
  DashboardRange,
  DashboardSearchHit,
} from '@pl/shared';
import { Button } from '@pl/ui';
import { AlertCircle, LogIn, RefreshCw, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  getAccessToken,
  getExpenseSummary,
  getPurchaseReturnSummary,
  getSalesReturnSummary,
  searchDashboard,
  type AuthSessionResponse,
  type ExpenseSummaryResponse,
  type PurchaseReturnSummaryResponse,
  type SalesReturnSummaryResponse,
} from '@/lib/api-client';
import { AlertsStack } from './AlertsStack';
import { AuthModal } from './AuthModal';
import { BottomRow } from './BottomRow';
import { KpiRow } from './KpiRow';
import { PaymentModeDonut } from './PaymentModeDonut';
import { QuickActionsStrip } from './QuickActionsStrip';
import { SalesTrendChart } from './SalesTrendChart';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

export function DashboardShell() {
  const router = useRouter();
  const [activeNav, setActiveNav] = useState('Dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [range, setRange] = useState<DashboardRange>('7d');
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [expenseSummary, setExpenseSummary] =
    useState<ExpenseSummaryResponse | null>(null);
  const [salesReturnSummary, setSalesReturnSummary] =
    useState<SalesReturnSummaryResponse | null>(null);
  const [purchaseReturnSummary, setPurchaseReturnSummary] =
    useState<PurchaseReturnSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<DashboardSearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const loadDashboard = useCallback(
    async (targetRange: DashboardRange, targetBranchId?: string) => {
      const token = getAccessToken();
      if (!token) {
        setIsAuthenticated(false);
        setOverview(null);
        setExpenseSummary(null);
        setSalesReturnSummary(null);
        setPurchaseReturnSummary(null);
        setError(null);
        setLoading(false);
        return;
      }

      setIsAuthenticated(true);
      setLoading(true);
      setError(null);

      try {
        const [data, , expensesData, returnsData, purchaseReturnsData] =
          await Promise.all([
            fetchDashboardOverview(targetRange, targetBranchId),
            fetchMyBusinesses().catch(() => []),
            getExpenseSummary(
              targetBranchId ? { branchId: targetBranchId } : {},
            ).catch(() => null),
            getSalesReturnSummary(
              targetBranchId ? { branchId: targetBranchId } : {},
            ).catch(() => null),
            getPurchaseReturnSummary(
              targetBranchId ? { branchId: targetBranchId } : {},
            ).catch(() => null),
          ]);
        setOverview(data);
        setExpenseSummary(expensesData);
        setSalesReturnSummary(returnsData);
        setPurchaseReturnSummary(purchaseReturnsData);
        if (!targetBranchId && data.context.activeBranchId) {
          setBranchId(data.context.activeBranchId);
        }
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          clearAccessToken();
          setIsAuthenticated(false);
          setOverview(null);
          setExpenseSummary(null);
          setSalesReturnSummary(null);
          setPurchaseReturnSummary(null);
          setError(null);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load dashboard overview.',
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadDashboard(range, branchId);
  }, [loadDashboard, range, branchId]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || !isAuthenticated) {
      setSearchHits([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    setSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchDashboard(trimmed, branchId);
        if (!cancelled) {
          setSearchHits(result.hits);
        }
      } catch {
        if (!cancelled) {
          setSearchHits([]);
        }
      } finally {
        if (!cancelled) {
          setSearchLoading(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, branchId, isAuthenticated]);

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
    void loadDashboard(range, undefined);
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setOverview(null);
    setExpenseSummary(null);
    setSalesReturnSummary(null);
    setPurchaseReturnSummary(null);
    setBranchId(undefined);
    setSearchHits([]);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const handleWorkflowTrigger = (label: string) => {
    if (label === 'New Bill') {
      router.push('/sales/new');
      return;
    }
    if (label === 'New Purchase') {
      router.push('/purchases/new');
      return;
    }
    if (label === 'All Transactions') {
      router.push('/sales');
      return;
    }
    if (label === 'Add Product') {
      router.push('/inventory?new=1');
      return;
    }
    if (label === 'Add Customer') {
      router.push('/customers?new=1');
      return;
    }
    if (label === 'Add Supplier') {
      router.push('/suppliers?new=1');
      return;
    }
    if (label === 'Receive Payment') {
      router.push('/payments/receive');
      return;
    }
    if (label === 'Make Payment') {
      router.push('/payments/pay');
      return;
    }
    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    setNotice(`${label} module is ready to connect to your next workflow.`);
  };

  const businessName = overview?.context.businessName || 'Lakshmi Traders';
  const branches = overview?.context.branches ?? [];
  const alertCount =
    (overview?.alerts.lowStock.length ?? 0) +
    (overview?.alerts.expiringSoon.length ?? 0) +
    (overview?.alerts.paymentReminders.length ?? 0);

  const grossProfitKpi = overview?.kpis.find((k) => k.key === 'grossProfit');

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={(label) => {
          setActiveNav(label);
          if (label !== 'Dashboard') {
            setNotice(`Viewing ${label} — Dashboard overview remains active below.`);
          } else {
            setNotice(null);
          }
        }}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId ?? overview?.context.activeBranchId}
        onBranchChange={(nextId) => setBranchId(nextId || undefined)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopCollapsed}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={handleToggleSidebar}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchHits={searchHits}
          searchLoading={searchLoading}
          isAuthenticated={isAuthenticated}
          userEmail={userEmail}
          businessName={businessName}
          alertCount={alertCount}
          onNewBill={() => handleWorkflowTrigger('New Bill')}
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
            setNotice('Shortcut: Press Ctrl + K to search products, customers, and invoices.')
          }
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onSignOut={handleSignOut}
          onSelectSearchHit={(hit) =>
            setNotice(`Selected ${hit.entityType}: ${hit.title}`)
          }
        />

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Unauthenticated empty-state notice */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Showing empty workspace defaults (₹0). Sign in or register an owner
                  account to load live business metrics.
                </span>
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

          {/* Error + Retry Banner */}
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
                onClick={() => void loadDashboard(range, branchId)}
                className="border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626] hover:bg-red-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </div>
          )}

          {/* Dismissible Status Notice */}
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

          {/* 4 Pastel-Tinted KPI Cards */}
          <KpiRow kpis={overview?.kpis} loading={loading} />

          {/* Main Analytics Row: Sales Trend + Payment Mode Donut + Alerts Stack */}
          <section
            aria-label="Sales Analytics and Alerts"
            className="grid gap-4 lg:grid-cols-12"
          >
            <div className="lg:col-span-5">
              <SalesTrendChart
                data={overview?.salesTrend ?? []}
                range={range}
                onRangeChange={(nextRange) => setRange(nextRange)}
                loading={loading}
              />
            </div>

            <div className="lg:col-span-4">
              <PaymentModeDonut
                breakdown={overview?.paymentBreakdown}
                loading={loading}
              />
            </div>

            <div className="lg:col-span-3">
              <AlertsStack alerts={overview?.alerts} loading={loading} />
            </div>
          </section>

          {/* 8 Quick Actions Strip */}
          <QuickActionsStrip onActionClick={handleWorkflowTrigger} />

          {/* Bottom Row: Top Selling Products + Recent Transactions + Business Summary */}
          <BottomRow
            topProducts={overview?.topProducts ?? []}
            recentTransactions={overview?.recentTransactions ?? []}
            businessSummary={overview?.businessSummary}
            expenseSummary={expenseSummary}
            salesReturnSummary={salesReturnSummary}
            purchaseReturnSummary={purchaseReturnSummary}
            netProfitAmount={grossProfitKpi?.amount ?? '0'}
            loading={loading}
            onViewAllTransactions={() => handleWorkflowTrigger('All Transactions')}
          />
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
