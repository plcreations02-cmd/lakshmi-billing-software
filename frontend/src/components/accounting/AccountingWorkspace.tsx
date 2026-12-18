'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  BookOpen,
  Calculator,
  FileSpreadsheet,
  FileText,
  FolderTree,
  Landmark,
  LayoutGrid,
  LogIn,
  Scale,
  TrendingUp,
  X,
} from 'lucide-react';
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
  getAccessToken,
  getAccountingSummary,
  searchDashboard,
  type AccountingSummaryResponse,
  type AuthSessionResponse,
  type BusinessMembership,
} from '@/lib/api-client';
import {
  AccountingOverviewTab,
  type AccountingTabKey,
} from './AccountingOverviewTab';
import { BalanceSheetTab } from './BalanceSheetTab';
import { ChartOfAccountsTab } from './ChartOfAccountsTab';
import { GeneralLedgerTab } from './GeneralLedgerTab';
import { JournalEntriesTab } from './JournalEntriesTab';
import { OpeningBalancesTab } from './OpeningBalancesTab';
import { ProfitAndLossTab } from './ProfitAndLossTab';
import { TrialBalanceTab } from './TrialBalanceTab';

const TABS: Array<{
  key: AccountingTabKey;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { key: 'overview', label: 'Overview', icon: LayoutGrid },
  { key: 'coa', label: 'Chart of Accounts', icon: FolderTree },
  { key: 'journals', label: 'Journal Entries', icon: FileText },
  { key: 'ledger', label: 'General Ledger', icon: BookOpen },
  { key: 'trial-balance', label: 'Trial Balance', icon: Scale },
  { key: 'pnl', label: 'Profit & Loss', icon: TrendingUp },
  { key: 'balance-sheet', label: 'Balance Sheet', icon: Landmark },
  { key: 'opening-balances', label: 'Opening Balances', icon: FileSpreadsheet },
];

function parseTabParam(raw: string | null): AccountingTabKey {
  if (
    raw === 'overview' ||
    raw === 'coa' ||
    raw === 'journals' ||
    raw === 'ledger' ||
    raw === 'trial-balance' ||
    raw === 'pnl' ||
    raw === 'balance-sheet' ||
    raw === 'opening-balances'
  ) {
    return raw;
  }
  return 'overview';
}

export function AccountingWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = parseTabParam(searchParams.get('tab'));
  const accountIdParam = searchParams.get('accountId') ?? '';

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

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<DashboardSearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const [summary, setSummary] = useState<AccountingSummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedLedgerAccountId, setSelectedLedgerAccountId] = useState(accountIdParam);
  const [createJournalTrigger, setCreateJournalTrigger] = useState(0);

  useEffect(() => {
    if (accountIdParam) {
      setSelectedLedgerAccountId(accountIdParam);
    }
  }, [accountIdParam]);

  const loadSummary = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setSummary(null);
      return;
    }
    setSummaryLoading(true);
    try {
      const data = await getAccountingSummary({ branchId: targetBranchId });
      setSummary(data);
    } catch {
      // Summary may not be populated if accounting module is disabled
    } finally {
      setSummaryLoading(false);
    }
  }, []);

  const loadContext = useCallback(
    async (targetBranchId?: string) => {
      const token = getAccessToken();
      if (!token) {
        setIsAuthenticated(false);
        setBusinesses([]);
        setBranches([]);
        setSummary(null);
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
        await loadSummary(resolvedBranchId);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          clearAccessToken();
          setIsAuthenticated(false);
          setUserEmail(null);
          setSummary(null);
        } else {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'Failed to load business context',
          );
        }
      }
    },
    [loadSummary],
  );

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
    (tab: AccountingTabKey, extra?: { accountId?: string }) => {
      const params = new URLSearchParams();
      params.set('tab', tab);
      if (extra?.accountId) {
        params.set('accountId', extra.accountId);
      }
      router.replace(`/accounting?${params.toString()}`, { scroll: false });
    },
    [router],
  );

  const handleDrillDownAccount = useCallback(
    (accountId: string) => {
      setSelectedLedgerAccountId(accountId);
      navigateTab('ledger', { accountId });
    },
    [navigateTab],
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
    setSummary(null);
  };

  const activeBusinessName =
    businesses[0]?.name || 'Lakshmi Enterprises';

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
        activeNav="Accounting"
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
            onHelpClick={() => navigateTab('overview')}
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
          {/* Page Header */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EA580C]/10 text-[#EA580C]">
                <Calculator className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
                  Accounting &amp; Financial Reports
                </h1>
                <p className="text-xs text-slate-500">
                  Chart of Accounts, Double-Entry Journals, General Ledger, Trial Balance, P&amp;L &amp; Balance Sheet
                </p>
              </div>
            </div>
          </div>

          {!isAuthenticated && (
            <Card className="no-print flex flex-wrap items-center justify-between gap-3 border-orange-200 bg-orange-50/60 p-4">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#EA580C]" />
                <span>
                  Sign in or register a business account to manage your Chart of Accounts, post journals, and generate live financial statements.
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
              aria-label="Accounting sections"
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
          {activeTab === 'overview' && (
            <AccountingOverviewTab
              summary={summary}
              loading={summaryLoading}
              isAuthenticated={isAuthenticated}
              onRefresh={() => void loadSummary(branchId)}
              onNavigateTab={(tab) => navigateTab(tab)}
              onOpenCreateJournal={() => {
                navigateTab('journals');
                setCreateJournalTrigger((n) => n + 1);
              }}
            />
          )}

          {activeTab === 'coa' && (
            <ChartOfAccountsTab
              isAuthenticated={isAuthenticated}
              onAccountsChanged={() => void loadSummary(branchId)}
              onViewLedger={handleDrillDownAccount}
            />
          )}

          {activeTab === 'journals' && (
            <JournalEntriesTab
              isAuthenticated={isAuthenticated}
              branches={branches}
              branchId={branchId}
              createModalTrigger={createJournalTrigger}
              onJournalsChanged={() => void loadSummary(branchId)}
            />
          )}

          {activeTab === 'ledger' && (
            <GeneralLedgerTab
              isAuthenticated={isAuthenticated}
              branchId={branchId}
              selectedAccountId={selectedLedgerAccountId}
              onSelectAccountId={setSelectedLedgerAccountId}
            />
          )}

          {activeTab === 'trial-balance' && (
            <TrialBalanceTab
              isAuthenticated={isAuthenticated}
              branchId={branchId}
              onDrillDownAccount={handleDrillDownAccount}
            />
          )}

          {activeTab === 'pnl' && (
            <ProfitAndLossTab
              isAuthenticated={isAuthenticated}
              branchId={branchId}
            />
          )}

          {activeTab === 'balance-sheet' && (
            <BalanceSheetTab
              isAuthenticated={isAuthenticated}
              branchId={branchId}
            />
          )}

          {activeTab === 'opening-balances' && (
            <OpeningBalancesTab
              isAuthenticated={isAuthenticated}
              branches={branches}
              branchId={branchId}
              onPosted={() => void loadSummary(branchId)}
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
