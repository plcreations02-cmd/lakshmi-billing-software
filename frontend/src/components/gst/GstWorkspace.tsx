'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  FileCheck2,
  FileSpreadsheet,
  History,
  LayoutGrid,
  LogIn,
  Scale,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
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
  getAccessToken,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
} from '@/lib/api-client';
import {
  getCurrentMonthlyPeriodKey,
  getGstPeriodOptions,
  type GstTabKey,
} from './gst-helpers';
import { GstDashboardTab } from './GstDashboardTab';
import { GstFilingsTab } from './GstFilingsTab';
import { GstReconciliationTab } from './GstReconciliationTab';
import { GstSettingsTab } from './GstSettingsTab';
import { Gstr1Tab } from './Gstr1Tab';
import { Gstr3bTab } from './Gstr3bTab';

const TABS: Array<{
  key: GstTabKey;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { key: 'dashboard', label: 'GST Dashboard', icon: LayoutGrid },
  { key: 'gstr1', label: 'GSTR-1', icon: FileSpreadsheet },
  { key: 'gstr3b', label: 'GSTR-3B', icon: FileCheck2 },
  { key: 'reconciliation', label: 'Reconciliation', icon: Scale },
  { key: 'filings', label: 'Filing History', icon: History },
  { key: 'settings', label: 'GST Configuration', icon: Settings },
];

function parseTabParam(raw: string | null): GstTabKey {
  if (
    raw === 'dashboard' ||
    raw === 'gstr1' ||
    raw === 'gstr3b' ||
    raw === 'reconciliation' ||
    raw === 'filings' ||
    raw === 'settings'
  ) {
    return raw;
  }
  return 'dashboard';
}

export function GstWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = parseTabParam(searchParams.get('tab'));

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

  const [periodKey, setPeriodKey] = useState<string>(() =>
    getCurrentMonthlyPeriodKey(),
  );
  const periodOptions = useMemo(() => getGstPeriodOptions(), []);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<DashboardSearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadContext = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      return;
    }

    try {
      const [bizList, overview] = await Promise.all([
        fetchMyBusinesses(),
        fetchDashboardOverview('month', targetBranchId),
      ]);
      setIsAuthenticated(true);
      setBusinesses(bizList);
      setBranches(overview.context.branches);
      const resolvedBranchId = overview.context.activeBranchId ?? targetBranchId;
      setBranchId(resolvedBranchId);
      setAlertCount(
        overview.alerts.lowStock.length +
          overview.alerts.expiringSoon.length +
          overview.alerts.paymentReminders.length,
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setUserEmail(null);
      } else {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Failed to load business context',
        );
      }
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !isAuthenticated) {
      setSearchHits([]);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void searchDashboard(q)
        .then((res) => {
          if (!cancelled) setSearchHits(res.hits);
        })
        .catch(() => {
          if (!cancelled) setSearchHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, isAuthenticated]);

  const navigateTab = useCallback(
    (tab: GstTabKey) => {
      const params = new URLSearchParams();
      params.set('tab', tab);
      router.replace(`/gst?${params.toString()}`, { scroll: false });
    },
    [router],
  );

  const handleAuthSuccess = (session: AuthSessionResponse) => {
    setIsAuthenticated(true);
    setUserEmail(session.user?.email ?? null);
    setAuthModalOpen(false);
    void loadContext();
  };

  const handleLogout = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
  };

  const activeBusinessName = businesses[0]?.name || 'Lakshmi Enterprises';

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setDesktopCollapsed((prev) => !prev);
    } else {
      setMobileMenuOpen((prev) => !prev);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900">
      <Sidebar
        activeNav="GST & Compliance"
        onSelectNav={() => {}}
        businessName={activeBusinessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextBranchId) => {
          setBranchId(nextBranchId);
          void loadContext(nextBranchId);
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopCollapsed}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-print">
          <TopBar
            onToggleSidebar={handleToggleSidebar}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            searchHits={searchHits}
            searchLoading={searchLoading}
            onSelectSearchHit={(hit) => router.push(hit.href)}
            businessName={activeBusinessName}
            alertCount={alertCount}
            onNewBill={() => router.push('/sales/new')}
            onPrint={() => window.print()}
            onBellClick={() => router.push('/')}
            onHelpClick={() => navigateTab('dashboard')}
            isAuthenticated={isAuthenticated}
            userEmail={userEmail}
            onOpenAuth={(mode) => {
              setAuthModalMode(mode);
              setAuthModalOpen(true);
            }}
            onSignOut={handleLogout}
          />
        </div>

        <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-4 p-4 sm:p-6">
          {/* Page Header + Shared Period & Branch Selectors */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EA580C]/10 text-[#EA580C]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
                  GST Reports &amp; Compliance
                </h1>
                <p className="text-xs text-slate-500">
                  GSTR-1, GSTR-3B, ITC Reconciliation, Return Exports &amp; Filing History
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="gst-period-select"
                  className="text-xs font-medium text-slate-600"
                >
                  Period
                </label>
                <select
                  id="gst-period-select"
                  value={periodKey}
                  onChange={(e) => setPeriodKey(e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#EA580C] focus:outline-none"
                >
                  {periodOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {branches.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor="gst-branch-select"
                    className="text-xs font-medium text-slate-600"
                  >
                    Branch
                  </label>
                  <select
                    id="gst-branch-select"
                    value={branchId ?? ''}
                    onChange={(e) => setBranchId(e.target.value || undefined)}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-[#EA580C] focus:outline-none"
                  >
                    <option value="">All Branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </div>

          {!isAuthenticated && (
            <Card className="no-print flex flex-wrap items-center justify-between gap-3 border-orange-200 bg-orange-50/60 p-4">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#EA580C]" />
                <span>
                  Sign in or register a business account to configure your GSTIN, generate GSTR-1 / GSTR-3B returns, and export compliance reports.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setAuthModalMode('login');
                    setAuthModalOpen(true);
                  }}
                  className="text-xs"
                >
                  Sign In
                </Button>
                <Button
                  onClick={() => {
                    setAuthModalMode('register');
                    setAuthModalOpen(true);
                  }}
                  className="text-xs"
                >
                  Register Business
                </Button>
              </div>
            </Card>
          )}

          {error && (
            <div
              role="alert"
              className="no-print flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              <span className="inline-flex items-center gap-1.5">
                <AlertCircle className="h-3.5 w-3.5" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Tab Bar */}
          <div className="no-print overflow-x-auto border-b border-slate-200">
            <nav
              aria-label="GST sections"
              className="flex min-w-max items-center gap-1"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => navigateTab(tab.key)}
                    aria-current={isActive ? 'page' : undefined}
                    className={
                      isActive
                        ? 'inline-flex items-center gap-1.5 border-b-2 border-[#EA580C] px-3 py-2.5 text-xs font-semibold text-[#EA580C]'
                        : 'inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2.5 text-xs font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900'
                    }
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Active Tab Content */}
          {activeTab === 'dashboard' && (
            <GstDashboardTab
              isAuthenticated={isAuthenticated}
              periodKey={periodKey}
              branchId={branchId}
              onNavigateTab={navigateTab}
            />
          )}

          {activeTab === 'gstr1' && (
            <Gstr1Tab
              isAuthenticated={isAuthenticated}
              periodKey={periodKey}
              branchId={branchId}
            />
          )}

          {activeTab === 'gstr3b' && (
            <Gstr3bTab
              isAuthenticated={isAuthenticated}
              periodKey={periodKey}
              branchId={branchId}
            />
          )}

          {activeTab === 'reconciliation' && (
            <GstReconciliationTab
              isAuthenticated={isAuthenticated}
              periodKey={periodKey}
              branchId={branchId}
            />
          )}

          {activeTab === 'filings' && (
            <GstFilingsTab
              isAuthenticated={isAuthenticated}
              periodKey={periodKey}
              branchId={branchId}
            />
          )}

          {activeTab === 'settings' && (
            <GstSettingsTab
              isAuthenticated={isAuthenticated}
              onSettingsSaved={() => void loadContext(branchId)}
            />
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
