'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  CheckCircle2,
  Edit2,
  Eye,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ApiClientError,
  clearAccessToken,
  createParty,
  deleteParty,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getParty,
  getPartyPayments,
  listParties,
  listPurchaseReturns,
  listSalesReturns,
  searchDashboard,
  updateParty,
  type AuthSessionResponse,
  type BusinessMembership,
  type PartyRecord,
  type PartyType,
  type PaymentRecord,
  type PurchaseReturnRecord,
  type SalesReturnRecord,
} from '@/lib/api-client';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';

export interface PartiesWorkspaceProps {
  mode: 'CUSTOMER' | 'SUPPLIER';
}

type TypeFilter = 'ALL' | PartyType;
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

interface PartyFormState {
  type: PartyType;
  name: string;
  phone: string;
  email: string;
  gstin: string;
  stateCode: string;
  address: string;
  branchId: string;
  openingBalance: string;
  creditLimit: string;
  isActive: boolean;
}

const DECIMAL_REGEX = /^-?\d+(\.\d{1,2})?$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createDefaultForm(mode: 'CUSTOMER' | 'SUPPLIER', branchId?: string): PartyFormState {
  return {
    type: mode,
    name: '',
    phone: '',
    email: '',
    gstin: '',
    stateCode: '',
    address: '',
    branchId: branchId ?? '',
    openingBalance: '0.00',
    creditLimit: '',
    isActive: true,
  };
}

function partyTypeBadgeClass(type: PartyType): string {
  switch (type) {
    case 'CUSTOMER':
      return 'bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]';
    case 'SUPPLIER':
      return 'bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]';
    case 'BOTH':
      return 'bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]';
  }
}

export function PartiesWorkspace({ mode }: PartiesWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const wantsNew = searchParams.get('new') === '1';
  const handledNewParamRef = useRef(false);

  const entitySingular = mode === 'CUSTOMER' ? 'Customer' : 'Supplier';
  const entityPlural = mode === 'CUSTOMER' ? 'Customers' : 'Suppliers';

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

  // Party list & filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(mode);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [parties, setParties] = useState<PartyRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<PartyRecord | null>(null);
  const [form, setForm] = useState<PartyFormState>(() => createDefaultForm(mode));
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formSubmitError, setFormSubmitError] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // View detail modal state
  const [viewOpen, setViewOpen] = useState(false);
  const [viewParty, setViewParty] = useState<PartyRecord | null>(null);
  const [viewPayments, setViewPayments] = useState<PaymentRecord[]>([]);
  const [viewReturns, setViewReturns] = useState<SalesReturnRecord[]>([]);
  const [viewPurchaseReturns, setViewPurchaseReturns] = useState<PurchaseReturnRecord[]>([]);
  const [viewLoading, setViewLoading] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);

  // Delete modal state
  const [deleteTarget, setDeleteTarget] = useState<PartyRecord | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  const loadParties = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setParties([]);
      setTotal(0);
      setTotalPages(1);
      setLoading(false);
      setError(null);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);

    try {
      const res = await listParties({
        type: typeFilter === 'ALL' ? undefined : typeFilter,
        search: debouncedSearch || undefined,
        branchId,
        isActive:
          statusFilter === 'ALL'
            ? undefined
            : statusFilter === 'ACTIVE'
              ? true
              : false,
        page,
        limit,
      });
      setParties(res.items);
      setTotal(res.total);
      setTotalPages(Math.max(1, res.totalPages || 1));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setParties([]);
        setTotal(0);
        setTotalPages(1);
        setError(null);
      } else {
        setError(
          err instanceof Error
            ? err.message
            : `Failed to load ${entityPlural.toLowerCase()}.`,
        );
      }
    } finally {
      setLoading(false);
    }
  }, [typeFilter, debouncedSearch, branchId, statusFilter, page, entityPlural]);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext]);

  useEffect(() => {
    void loadParties();
  }, [loadParties]);

  useEffect(() => {
    if (wantsNew && isAuthenticated && !handledNewParamRef.current) {
      handledNewParamRef.current = true;
      setEditingParty(null);
      setForm(createDefaultForm(mode, branchId));
      setFormErrors({});
      setFormSubmitError(null);
      setFormOpen(true);
    }
  }, [wantsNew, isAuthenticated, mode, branchId]);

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
        if (!cancelled) {
          setTopSearchHits(result.hits);
        }
      } catch {
        if (!cancelled) {
          setTopSearchHits([]);
        }
      } finally {
        if (!cancelled) {
          setTopSearchLoading(false);
        }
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
    void loadWorkspaceContext().then(() => loadParties());
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setBranchId(undefined);
    setParties([]);
    setTotal(0);
    setTotalPages(1);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const openCreateModal = () => {
    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    setEditingParty(null);
    setForm(createDefaultForm(mode, branchId));
    setFormErrors({});
    setFormSubmitError(null);
    setFormOpen(true);
  };

  const openEditModal = (party: PartyRecord) => {
    setEditingParty(party);
    setForm({
      type: party.type,
      name: party.name,
      phone: party.phone ?? '',
      email: party.email ?? '',
      gstin: party.gstin ?? '',
      stateCode: party.stateCode ?? '',
      address: party.address ?? '',
      branchId: party.branchId ?? '',
      openingBalance: party.openingBalance ?? '0.00',
      creditLimit: party.creditLimit ?? '',
      isActive: party.isActive,
    });
    setFormErrors({});
    setFormSubmitError(null);
    setFormOpen(true);
  };

  const openViewModal = async (party: PartyRecord) => {
    setViewOpen(true);
    setViewParty(party);
    setViewPayments([]);
    setViewReturns([]);
    setViewPurchaseReturns([]);
    setViewLoading(true);
    setViewError(null);
    const isCustomer = party.type === 'CUSTOMER' || party.type === 'BOTH';
    const isSupplier = party.type === 'SUPPLIER' || party.type === 'BOTH';
    try {
      const [detailed, partyPaymentsRes, returnsRes, purchaseReturnsRes] = await Promise.all([
        getParty(party.id),
        getPartyPayments(party.id, { limit: 5 }).catch(() => null),
        isCustomer
          ? listSalesReturns({ customerId: party.id, limit: 5 }).catch(() => null)
          : Promise.resolve(null),
        isSupplier
          ? listPurchaseReturns({ supplierId: party.id, limit: 5 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setViewParty(detailed);
      setViewPayments(partyPaymentsRes?.items ?? []);
      setViewReturns(returnsRes?.items ?? []);
      setViewPurchaseReturns(purchaseReturnsRes?.items ?? []);
    } catch (err) {
      setViewError(
        err instanceof Error ? err.message : 'Failed to load party details.',
      );
    } finally {
      setViewLoading(false);
    }
  };

  const validateForm = (): boolean => {
    const nextErrors: Record<string, string> = {};
    const trimmedName = form.name.trim();
    if (trimmedName.length < 2) {
      nextErrors.name = 'Name must be at least 2 characters.';
    } else if (trimmedName.length > 120) {
      nextErrors.name = 'Name must be 120 characters or fewer.';
    }

    const trimmedEmail = form.email.trim();
    if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
      nextErrors.email = 'Please enter a valid email address.';
    }

    const trimmedOpening = form.openingBalance.trim() || '0.00';
    if (!DECIMAL_REGEX.test(trimmedOpening)) {
      nextErrors.openingBalance =
        'Opening balance must be a valid decimal amount (up to 2 decimal places).';
    }

    const trimmedCredit = form.creditLimit.trim();
    if (trimmedCredit && !DECIMAL_REGEX.test(trimmedCredit)) {
      nextErrors.creditLimit =
        'Credit limit must be a valid decimal amount (up to 2 decimal places).';
    }

    if (form.gstin.trim().length > 15) {
      nextErrors.gstin = 'GSTIN must be 15 characters or fewer.';
    }

    setFormErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormSubmitError(null);
    if (!validateForm()) return;

    setFormSubmitting(true);
    try {
      const payload = {
        type: form.type,
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        gstin: form.gstin.trim() || null,
        stateCode: form.stateCode.trim() || null,
        address: form.address.trim() || null,
        branchId: form.branchId.trim() || null,
        openingBalance: form.openingBalance.trim() || '0.00',
        creditLimit: form.creditLimit.trim() ? form.creditLimit.trim() : null,
        isActive: form.isActive,
      };

      if (editingParty) {
        await updateParty(editingParty.id, payload);
        setNotice(`${entitySingular} "${payload.name}" updated successfully.`);
      } else {
        await createParty(payload);
        setNotice(`${entitySingular} "${payload.name}" created successfully.`);
      }
      setFormOpen(false);
      await loadParties();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormSubmitError(err.message);
      } else {
        setFormSubmitError('Unable to save party. Please try again.');
      }
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleteSubmitting(true);
    setDeleteError(null);
    try {
      await deleteParty(deleteTarget.id);
      setNotice(`${entitySingular} "${deleteTarget.name}" deleted.`);
      setDeleteTarget(null);
      await loadParties();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setDeleteError(err.message);
      } else {
        setDeleteError('Failed to delete party.');
      }
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const activeCount = useMemo(
    () => parties.filter((p) => p.isActive).length,
    [parties],
  );

  const totalOutstanding = useMemo(
    () =>
      parties.reduce((acc, item) => {
        const val = Number.parseFloat(item.currentBalance);
        return acc + (Number.isFinite(val) ? val : 0);
      }, 0),
    [parties],
  );

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav={entityPlural}
        onSelectNav={(label) => {
          if (label === 'Dashboard') router.push('/');
          else if (label === 'Customers') router.push('/customers');
          else if (label === 'Suppliers') router.push('/suppliers');
          else setNotice(`${label} module will be available in the next phase.`);
        }}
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
          onNewBill={() => router.push('/')}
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
          onOpenAuth={(authMode) => {
            setAuthModalMode(authMode);
            setAuthModalOpen(true);
          }}
          onSignOut={handleSignOut}
          onSelectSearchHit={(hit) =>
            setNotice(`Selected ${hit.entityType}: ${hit.title}`)
          }
        />

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Page Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-slate-900">{entityPlural}</h1>
              <p className="text-xs text-slate-500">
                Manage {entityPlural.toLowerCase()}, GSTIN details, credit limits, and
                outstanding balances
              </p>
            </div>
            <Button
              variant="primary"
              onClick={openCreateModal}
              className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              <Plus className="h-4 w-4" />
              <span>Add {entitySingular}</span>
            </Button>
          </div>

          {/* Unauthenticated empty-state notice */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to view and manage live{' '}
                  {entityPlural.toLowerCase()}.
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
                onClick={() => void loadParties()}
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

          {/* 3 Summary KPI Cards */}
          <section
            aria-label={`${entityPlural} Summary`}
            className="grid gap-4 sm:grid-cols-3"
          >
            <Card className="rounded-xl border-[#BFDBFE] bg-[#EFF6FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total {entityPlural}
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#2563EB]">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {isAuthenticated ? total : 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Matching current filters
              </p>
            </Card>

            <Card className="rounded-xl border-[#BBF7D0] bg-[#F0FDF4] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Active {entityPlural}
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#16A34A]">
                  <UserCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {isAuthenticated ? activeCount : 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Active on current page
              </p>
            </Card>

            <Card className="rounded-xl border-[#DDD6FE] bg-[#F5F3FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Outstanding Balance
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EDE9FE] text-[#7C3AED]">
                  <Wallet className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatINRDisplay(isAuthenticated ? totalOutstanding : 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Sum of listed balances
              </p>
            </Card>
          </section>

          {/* Filter & Table Card */}
          <Card className="overflow-hidden rounded-xl border-[#E5E7EB] bg-[#FFFFFF]">
            {/* Filter Bar */}
            <div className="flex flex-col gap-3 border-b border-[#E5E7EB] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 sm:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  aria-label={`Search ${entityPlural.toLowerCase()}`}
                  placeholder="Search by name, phone, email, GSTIN..."
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by party type"
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value as TypeFilter);
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="ALL">All Types</option>
                  <option value="CUSTOMER">CUSTOMER</option>
                  <option value="SUPPLIER">SUPPLIER</option>
                  <option value="BOTH">BOTH</option>
                </select>

                <select
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as StatusFilter);
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="ALL">All Status</option>
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </select>
              </div>
            </div>

            {/* Content Area */}
            {!isAuthenticated ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFF7ED] text-[#F97316]">
                  <UserPlus className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-sm font-semibold text-slate-900">
                  Sign in to manage {entityPlural.toLowerCase()}
                </h2>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Connect your Lakshmi Billing account to create, search, and track{' '}
                  {entityPlural.toLowerCase()} across branches.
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
                <span>Loading {entityPlural.toLowerCase()}...</span>
              </div>
            ) : parties.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  No {entityPlural.toLowerCase()} found
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {debouncedSearch || statusFilter !== 'ALL'
                    ? 'Try adjusting your search or filter criteria.'
                    : `Click "+ Add ${entitySingular}" to create your first record.`}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop / Tablet Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">Name &amp; Email</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Phone &amp; GSTIN</th>
                        <th className="px-4 py-3 text-right">Opening Balance</th>
                        <th className="px-4 py-3 text-right">Outstanding</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {parties.map((party) => (
                        <tr
                          key={party.id}
                          className="transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-slate-900">{party.name}</p>
                            <p className="text-[11px] text-slate-500">
                              {party.email || '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${partyTypeBadgeClass(
                                party.type,
                              )}`}
                            >
                              {party.type}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-slate-800">{party.phone || '—'}</p>
                            <p className="text-[11px] text-slate-500">
                              {party.gstin ? `GSTIN: ${party.gstin}` : 'No GSTIN'}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right font-medium tabular-nums text-slate-700">
                            {formatINRDisplay(party.openingBalance)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                            {formatINRDisplay(party.currentBalance)}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={
                                party.isActive
                                  ? 'inline-flex items-center rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-semibold text-[#16A34A]'
                                  : 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600'
                              }
                            >
                              {party.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void openViewModal(party)}
                                aria-label={`View ${party.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(party)}
                                aria-label={`Edit ${party.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Edit2 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(party);
                                }}
                                aria-label={`Delete ${party.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-red-100"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards (zero horizontal overflow at 390x844) */}
                <div className="divide-y divide-[#E5E7EB] md:hidden">
                  {parties.map((party) => (
                    <div key={party.id} className="space-y-3 p-4 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">
                            {party.name}
                          </p>
                          <p className="truncate text-[11px] text-slate-500">
                            {party.email || party.phone || 'No contact info'}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${partyTypeBadgeClass(
                              party.type,
                            )}`}
                          >
                            {party.type}
                          </span>
                          <span
                            className={
                              party.isActive
                                ? 'inline-flex items-center rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-semibold text-[#16A34A]'
                                : 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600'
                            }
                          >
                            {party.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] p-2.5">
                        <div>
                          <span className="block text-[10px] text-slate-500">
                            Opening Balance
                          </span>
                          <span className="font-medium tabular-nums text-slate-700">
                            {formatINRDisplay(party.openingBalance)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[10px] text-slate-500">
                            Outstanding
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatINRDisplay(party.currentBalance)}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void openViewModal(party)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                        >
                          <Eye className="h-3 w-3" />
                          <span>View</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(party)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                        >
                          <Edit2 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTarget(party);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#FECACA] bg-[#FEF2F2] px-2.5 py-1.5 text-[11px] font-medium text-[#DC2626]"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Pagination Bar */}
            {isAuthenticated && total > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-xs text-slate-600">
                <span>
                  Page <strong className="text-slate-900">{page}</strong> of{' '}
                  <strong className="text-slate-900">{totalPages}</strong> ({total}{' '}
                  total)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </Card>
        </main>
      </div>

      {/* Create / Edit Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => !formSubmitting && setFormOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingParty ? `Edit ${entitySingular}` : `Add ${entitySingular}`}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                {editingParty ? `Edit ${entitySingular}` : `Add ${entitySingular}`}
              </h2>
              <button
                type="button"
                onClick={() => !formSubmitting && setFormOpen(false)}
                aria-label="Close form modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} noValidate className="space-y-4 p-6 text-xs">
              {formSubmitError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
                >
                  {formSubmitError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="party-type"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Party Type
                  </label>
                  <select
                    id="party-type"
                    value={form.type}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, type: e.target.value as PartyType }))
                    }
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="CUSTOMER">CUSTOMER</option>
                    <option value="SUPPLIER">SUPPLIER</option>
                    <option value="BOTH">BOTH</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="party-name"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Name <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="party-name"
                    type="text"
                    value={form.name}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, name: e.target.value }))
                    }
                    placeholder="e.g. Sri Venkateswara Traders"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                  {formErrors.name && (
                    <p className="mt-1 text-[11px] text-[#DC2626]">{formErrors.name}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="party-phone"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Phone
                  </label>
                  <input
                    id="party-phone"
                    type="text"
                    value={form.phone}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, phone: e.target.value }))
                    }
                    placeholder="9876543210"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="party-email"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Email
                  </label>
                  <input
                    id="party-email"
                    type="email"
                    value={form.email}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, email: e.target.value }))
                    }
                    placeholder="accounts@example.in"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                  {formErrors.email && (
                    <p className="mt-1 text-[11px] text-[#DC2626]">{formErrors.email}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="party-gstin"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    GSTIN
                  </label>
                  <input
                    id="party-gstin"
                    type="text"
                    maxLength={15}
                    value={form.gstin}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        gstin: e.target.value.toUpperCase(),
                      }))
                    }
                    placeholder="29ABCDE1234F1Z5"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                  {formErrors.gstin && (
                    <p className="mt-1 text-[11px] text-[#DC2626]">{formErrors.gstin}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="party-state-code"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    State Code
                  </label>
                  <input
                    id="party-state-code"
                    type="text"
                    maxLength={10}
                    value={form.stateCode}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, stateCode: e.target.value }))
                    }
                    placeholder="29"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="party-opening-balance"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Opening Balance (INR)
                  </label>
                  <input
                    id="party-opening-balance"
                    type="text"
                    inputMode="decimal"
                    value={form.openingBalance}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, openingBalance: e.target.value }))
                    }
                    placeholder="0.00"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                  {formErrors.openingBalance && (
                    <p className="mt-1 text-[11px] text-[#DC2626]">
                      {formErrors.openingBalance}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="party-credit-limit"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Credit Limit (INR)
                  </label>
                  <input
                    id="party-credit-limit"
                    type="text"
                    inputMode="decimal"
                    value={form.creditLimit}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, creditLimit: e.target.value }))
                    }
                    placeholder="Optional"
                    className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                  {formErrors.creditLimit && (
                    <p className="mt-1 text-[11px] text-[#DC2626]">
                      {formErrors.creditLimit}
                    </p>
                  )}
                </div>
              </div>

              {branches.length > 0 && (
                <div>
                  <label
                    htmlFor="party-branch"
                    className="mb-1 block font-medium text-slate-700"
                  >
                    Branch
                  </label>
                  <select
                    id="party-branch"
                    value={form.branchId}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, branchId: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="">All / Business-wide</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="party-address"
                  className="mb-1 block font-medium text-slate-700"
                >
                  Address
                </label>
                <textarea
                  id="party-address"
                  rows={2}
                  maxLength={300}
                  value={form.address}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, address: e.target.value }))
                  }
                  placeholder="Street, city, PIN code"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                  }
                  className="h-4 w-4 rounded border-[#E5E7EB] text-[#F97316] focus:ring-[#F97316]"
                />
                <span>Active party</span>
              </label>

              <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={formSubmitting}
                  onClick={() => setFormOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={formSubmitting}
                  className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {formSubmitting ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </span>
                  ) : editingParty ? (
                    'Save Changes'
                  ) : (
                    `Create ${entitySingular}`
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal (View) */}
      {viewOpen && viewParty && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => setViewOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${entitySingular} Details`}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900">{viewParty.name}</h2>
                <p className="text-[11px] text-slate-500">
                  {viewParty.type} · {viewParty.isActive ? 'Active' : 'Inactive'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewOpen(false)}
                aria-label="Close details modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-xs">
              {viewLoading && (
                <div className="flex items-center gap-2 text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                  <span>Loading latest record...</span>
                </div>
              )}

              {viewError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[#DC2626]">
                  {viewError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4">
                <div>
                  <span className="block text-[11px] text-slate-500">Phone</span>
                  <span className="font-medium text-slate-900">
                    {viewParty.phone || '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">Email</span>
                  <span className="font-medium text-slate-900">
                    {viewParty.email || '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">GSTIN</span>
                  <span className="font-medium text-slate-900">
                    {viewParty.gstin || '—'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">State Code</span>
                  <span className="font-medium text-slate-900">
                    {viewParty.stateCode || '—'}
                  </span>
                </div>
                <div className="col-span-2">
                  <span className="block text-[11px] text-slate-500">Address</span>
                  <span className="font-medium text-slate-900">
                    {viewParty.address || '—'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#E5E7EB] p-3">
                  <span className="block text-[11px] text-slate-500">
                    Opening Balance
                  </span>
                  <span className="mt-1 block text-sm font-bold tabular-nums text-slate-900">
                    {formatINRDisplay(viewParty.openingBalance)}
                  </span>
                </div>
                <div className="rounded-xl border border-[#E5E7EB] p-3">
                  <span className="block text-[11px] text-slate-500">
                    Outstanding
                  </span>
                  <span className="mt-1 block text-sm font-bold tabular-nums text-[#F97316]">
                    {formatINRDisplay(viewParty.currentBalance)}
                  </span>
                </div>
                <div className="rounded-xl border border-[#E5E7EB] p-3">
                  <span className="block text-[11px] text-slate-500">Credit Limit</span>
                  <span className="mt-1 block text-sm font-bold tabular-nums text-slate-900">
                    {viewParty.creditLimit
                      ? formatINRDisplay(viewParty.creditLimit)
                      : '—'}
                  </span>
                </div>
              </div>

              {viewParty._count && (
                <div className="rounded-xl border border-[#E5E7EB] p-4">
                  <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Linked Financial Records
                  </h3>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-[#F8FAFC] p-2">
                      <span className="block text-base font-bold tabular-nums text-slate-900">
                        {viewParty._count.salesInvoices}
                      </span>
                      <span className="text-[11px] text-slate-500">Sales Invoices</span>
                    </div>
                    <div className="rounded-lg bg-[#F8FAFC] p-2">
                      <span className="block text-base font-bold tabular-nums text-slate-900">
                        {viewParty._count.purchaseBills}
                      </span>
                      <span className="text-[11px] text-slate-500">Purchase Bills</span>
                    </div>
                    <div className="rounded-lg bg-[#F8FAFC] p-2">
                      <span className="block text-base font-bold tabular-nums text-slate-900">
                        {viewParty._count.paymentTransactions}
                      </span>
                      <span className="text-[11px] text-slate-500">Payments</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Recent Payments Section */}
              <div className="rounded-xl border border-[#E5E7EB] p-4">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Recent Payments
                  </h3>
                  <Link
                    href={`/payments?partyId=${encodeURIComponent(viewParty.id)}`}
                    className="text-[11px] font-semibold text-[#F97316] hover:text-[#EA580C] hover:underline"
                  >
                    View All Payments
                  </Link>
                </div>

                {viewPayments.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    No payment transactions recorded for this party yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB]">
                    {viewPayments.map((payment) => (
                      <li
                        key={payment.id}
                        className="flex items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/payments/${payment.id}`}
                            className="truncate font-semibold text-slate-900 hover:text-[#F97316]"
                          >
                            {payment.referenceNumber}
                          </Link>
                          <p className="text-[11px] text-slate-500">
                            {new Date(payment.paidAt).toLocaleDateString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}{' '}
                            · {payment.mode.replace('_', ' ')}
                            {payment.status === 'CANCELLED' ? ' · Cancelled' : ''}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 font-semibold tabular-nums ${
                            payment.status === 'CANCELLED'
                              ? 'text-slate-400 line-through'
                              : payment.direction === 'IN'
                                ? 'text-[#15803D]'
                                : 'text-[#DC2626]'
                          }`}
                        >
                          {payment.direction === 'IN' ? '+' : '-'}
                          {formatINRDisplay(payment.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Recent Sales Returns Section (Customers) */}
              {(viewParty.type === 'CUSTOMER' || viewParty.type === 'BOTH') && (
                <div className="rounded-xl border border-[#E5E7EB] p-4">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Recent Sales Returns
                    </h3>
                    <Link
                      href={`/sales/returns?customerId=${encodeURIComponent(viewParty.id)}`}
                      className="text-[11px] font-semibold text-[#F97316] hover:text-[#EA580C] hover:underline"
                    >
                      View All Returns
                    </Link>
                  </div>

                  {viewReturns.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No sales returns or credit notes recorded for this customer yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB]">
                      {viewReturns.map((ret) => (
                        <li
                          key={ret.id}
                          className="flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <Link
                              href={`/sales/returns/${ret.id}`}
                              className="truncate font-semibold text-slate-900 hover:text-[#F97316]"
                            >
                              {ret.creditNoteNumber}
                            </Link>
                            <p className="text-[11px] text-slate-500">
                              {new Date(ret.returnedAt).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}{' '}
                              · Inv {ret.originalInvoice.invoiceNumber} · {ret.status}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 font-semibold tabular-nums ${
                              ret.status === 'CANCELLED'
                                ? 'text-slate-400 line-through'
                                : 'text-[#C2410C]'
                            }`}
                          >
                            {formatINRDisplay(ret.totalAmount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {/* Recent Purchase Returns Section (Suppliers) */}
              {(viewParty.type === 'SUPPLIER' || viewParty.type === 'BOTH') && (
                <div className="rounded-xl border border-[#E5E7EB] p-4">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Recent Purchase Returns
                    </h3>
                    <Link
                      href={`/purchases/returns?supplierId=${encodeURIComponent(viewParty.id)}`}
                      className="text-[11px] font-semibold text-[#F97316] hover:text-[#EA580C] hover:underline"
                    >
                      View All Purchase Returns
                    </Link>
                  </div>

                  {viewPurchaseReturns.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No purchase returns or debit notes recorded for this supplier yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#E5E7EB] rounded-lg border border-[#E5E7EB]">
                      {viewPurchaseReturns.map((ret) => (
                        <li
                          key={ret.id}
                          className="flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <Link
                              href={`/purchases/returns/${ret.id}`}
                              className="truncate font-semibold text-slate-900 hover:text-[#F97316]"
                            >
                              {ret.debitNoteNumber}
                            </Link>
                            <p className="text-[11px] text-slate-500">
                              {new Date(ret.returnedAt).toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}{' '}
                              · Bill {ret.originalBill.billNumber} · {ret.status}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 font-semibold tabular-nums ${
                              ret.status === 'CANCELLED'
                                ? 'text-slate-400 line-through'
                                : 'text-[#C2410C]'
                            }`}
                          >
                            {formatINRDisplay(ret.totalAmount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  {(viewParty.type === 'CUSTOMER' || viewParty.type === 'BOTH') && (
                    <Link
                      href={`/payments/receive?partyId=${encodeURIComponent(viewParty.id)}`}
                      className="inline-flex items-center rounded-lg bg-[#F97316] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EA580C]"
                    >
                      Receive Payment
                    </Link>
                  )}
                  {(viewParty.type === 'SUPPLIER' || viewParty.type === 'BOTH') && (
                    <Link
                      href={`/payments/pay?partyId=${encodeURIComponent(viewParty.id)}`}
                      className="inline-flex items-center rounded-lg bg-[#121212] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
                    >
                      Pay Supplier
                    </Link>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setViewOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
          onClick={() => !deleteSubmitting && setDeleteTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Delete ${entitySingular}`}
            className="w-full max-w-md overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
              <h2 className="text-sm font-bold text-slate-900">
                Delete {entitySingular}
              </h2>
              <button
                type="button"
                onClick={() => !deleteSubmitting && setDeleteTarget(null)}
                aria-label="Close delete modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-6 text-xs">
              <p className="text-slate-600">
                Are you sure you want to delete{' '}
                <strong className="text-slate-900">{deleteTarget.name}</strong>? This
                action cannot be undone.
              </p>

              {deleteError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
                >
                  {deleteError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={deleteSubmitting}
                  onClick={() => setDeleteTarget(null)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={deleteSubmitting}
                  onClick={() => void handleConfirmDelete()}
                  className="bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                >
                  {deleteSubmitting ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Deleting...</span>
                    </span>
                  ) : (
                    'Confirm Delete'
                  )}
                </Button>
              </div>
            </div>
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
