'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  Award,
  BarChart3,
  CheckCircle2,
  LogIn,
  Percent,
  Tag,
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
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
} from '@/lib/api-client';
import { DiscountsTab } from './DiscountsTab';
import { LoyaltyTab } from './LoyaltyTab';
import { PricingReportsTab } from './PricingReportsTab';
import { PricingTiersTab } from './PricingTiersTab';

export type PricingTabKey = 'tiers' | 'discounts' | 'loyalty' | 'reports';

const TABS: Array<{
  key: PricingTabKey;
  label: string;
  icon: typeof Tag;
}> = [
  { key: 'tiers', label: 'Pricing Tiers', icon: Tag },
  { key: 'discounts', label: 'Discounts', icon: Percent },
  { key: 'loyalty', label: 'Loyalty', icon: Award },
  { key: 'reports', label: 'Reports', icon: BarChart3 },
];

function parseTabParam(raw: string | null): PricingTabKey {
  if (
    raw === 'tiers' ||
    raw === 'discounts' ||
    raw === 'loyalty' ||
    raw === 'reports'
  ) {
    return raw;
  }
  return 'tiers';
}

export function PricingLoyaltyWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = parseTabParam(searchParams.get('tab'));

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>(
    'login',
  );

  const [businesses, setBusinesses] = useState<BusinessMembership[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [alertCount, setAlertCount] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<DashboardSearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadContext = useCallback(async (targetBranchId?: string) => {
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

  useEffect(() => {
    void loadContext(branchId);
  }, [loadContext, branchId]);

  const handleTabChange = (tab: PricingTabKey) => {
    setError(null);
    const params = new URLSearchParams(searchParams.toString());
    if (tab === 'tiers') {
      params.delete('tab');
    } else {
      params.set('tab', tab);
    }
    const qs = params.toString();
    router.replace(qs ? `/pricing?${qs}` : '/pricing');
  };

  const handleTopSearchChange = async (value: string) => {
    setSearchQuery(value);
    if (!isAuthenticated || value.trim().length < 2) {
      setSearchHits([]);
      return;
    }
    setSearchLoading(true);
    try {
      const res = await searchDashboard(value.trim());
      setSearchHits(res.hits);
    } catch {
      setSearchHits([]);
    } finally {
      setSearchLoading(false);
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
    setAuthModalOpen(false);
    setNotice('Signed in successfully.');
    void loadContext();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setNotice('Signed out.');
  };

  const activeBusinessName =
    businesses[0]?.name || 'Lakshmi Billing Suite';

  return (
    <div className="flex min-h-screen bg-[#F8FAFC] text-slate-900">
      <Sidebar
        activeNav="Pricing & Loyalty"
        onSelectNav={() => {}}
        businessName={activeBusinessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(id) => setBranchId(id)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopCollapsed}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onToggleSidebar={handleToggleSidebar}
          searchQuery={searchQuery}
          onSearchChange={(v) => void handleTopSearchChange(v)}
          searchHits={searchHits}
          searchLoading={searchLoading}
          onSelectSearchHit={(hit) => {
            router.push(hit.href);
          }}
          businessName={activeBusinessName}
          alertCount={alertCount}
          onNewBill={() => router.push('/sales/new')}
          onPrint={() => window.print()}
          onBellClick={() => router.push('/credit?tab=reminders')}
          onHelpClick={() => handleTabChange('reports')}
          isAuthenticated={isAuthenticated}
          userEmail={userEmail}
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onSignOut={handleSignOut}
        />

        <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-4 p-4 lg:p-6">
          {/* Header */}
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                Pricing Tiers, Discounts &amp; Loyalty
              </h1>
              <p className="text-xs text-slate-500">
                Manage customer pricing tiers, promotional discount rules, and
                loyalty point rewards.
              </p>
            </div>
          </div>

          {!isAuthenticated && (
            <Card className="flex flex-col items-start justify-between gap-3 border border-[#FED7AA] bg-[#FFF7ED] p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <LogIn className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Sign in or register a business account
                  </p>
                  <p className="text-xs text-slate-600">
                    Authenticate to configure pricing tiers, discount rules, and
                    customer loyalty rewards.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setAuthModalMode('login');
                    setAuthModalOpen(true);
                  }}
                >
                  Sign In
                </Button>
                <Button
                  type="button"
                  className="bg-[#EA580C] text-white hover:bg-[#C2410C]"
                  onClick={() => {
                    setAuthModalMode('register');
                    setAuthModalOpen(true);
                  }}
                >
                  Register Business
                </Button>
              </div>
            </Card>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#B91C1C]"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </span>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
                className="rounded p-0.5 hover:bg-red-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs font-medium text-[#15803D]"
            >
              <span className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {notice}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-0.5 hover:bg-green-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* 4-Tab Navigation */}
          <div
            role="tablist"
            aria-label="Pricing, discounts, and loyalty sections"
            className="flex flex-wrap gap-1.5 rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-xs"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => handleTabChange(tab.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#EA580C] text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {activeTab === 'tiers' && (
            <PricingTiersTab
              isAuthenticated={isAuthenticated}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {activeTab === 'discounts' && (
            <DiscountsTab
              isAuthenticated={isAuthenticated}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {activeTab === 'loyalty' && (
            <LoyaltyTab
              isAuthenticated={isAuthenticated}
              onError={setError}
              onNotice={setNotice}
            />
          )}

          {activeTab === 'reports' && (
            <PricingReportsTab
              isAuthenticated={isAuthenticated}
              onError={setError}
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
