'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Clock,
  Edit2,
  Eye,
  IndianRupee,
  Loader2,
  LogIn,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiClientError,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getInventoryAlerts,
  listProducts,
  listWarehouses,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type InventoryAlertsResponse,
  type ProductRecord,
  type WarehouseRecord,
} from '@/lib/api-client';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  DeleteProductModal,
  ProductFormModal,
  StockAdjustmentModal,
  formatQuantityDisplay,
} from './ProductModals';

type AlertFilter = 'ALL' | 'LOW_STOCK' | 'EXPIRING_SOON';
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export function InventoryWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const wantsNew = searchParams.get('new') === '1';
  const handledNewParamRef = useRef(false);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [businesses, setBusinesses] = useState<BusinessMembership[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [alertCount, setAlertCount] = useState(0);
  const [inventoryAlerts, setInventoryAlerts] =
    useState<InventoryAlertsResponse | null>(null);

  const [topSearchQuery, setTopSearchQuery] = useState('');
  const [topSearchHits, setTopSearchHits] = useState<DashboardSearchHit[]>([]);
  const [topSearchLoading, setTopSearchLoading] = useState(false);

  // Filters & pagination
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<ProductRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductRecord | null>(null);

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
      setWarehouses([]);
      setInventoryAlerts(null);
      setAlertCount(0);
      return false;
    }

    setIsAuthenticated(true);
    try {
      const [myBusinesses, overview, whList, alerts] = await Promise.all([
        fetchMyBusinesses(),
        fetchDashboardOverview('7d').catch(() => null),
        listWarehouses(targetBranchId).catch(() => []),
        getInventoryAlerts().catch(() => null),
      ]);
      setBusinesses(myBusinesses);
      setWarehouses(whList);
      setInventoryAlerts(alerts);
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
        setWarehouses([]);
        setInventoryAlerts(null);
        return false;
      }
      return true;
    }
  }, []);

  const loadProducts = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setProducts([]);
      setCategories([]);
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
      const res = await listProducts({
        search: debouncedSearch || undefined,
        category: categoryFilter || undefined,
        warehouseId: warehouseFilter || undefined,
        branchId,
        lowStock: alertFilter === 'LOW_STOCK' ? true : undefined,
        expiringSoon: alertFilter === 'EXPIRING_SOON' ? true : undefined,
        isActive:
          statusFilter === 'ALL'
            ? undefined
            : statusFilter === 'ACTIVE'
              ? true
              : false,
        page,
        limit,
      });
      setProducts(res.items);
      setTotal(res.total);
      setTotalPages(Math.max(1, res.totalPages || 1));
      if (res.categories) {
        setCategories(res.categories);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setProducts([]);
        setTotal(0);
        setTotalPages(1);
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load inventory products.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [
    debouncedSearch,
    categoryFilter,
    warehouseFilter,
    branchId,
    alertFilter,
    statusFilter,
    page,
  ]);

  useEffect(() => {
    void loadWorkspaceContext(branchId);
  }, [loadWorkspaceContext, branchId]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    if (wantsNew && isAuthenticated && !handledNewParamRef.current) {
      handledNewParamRef.current = true;
      setEditingProduct(null);
      setFormOpen(true);
    }
  }, [wantsNew, isAuthenticated]);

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
    void loadWorkspaceContext(undefined).then(() => loadProducts());
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setWarehouses([]);
    setBranchId(undefined);
    setProducts([]);
    setInventoryAlerts(null);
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
    setEditingProduct(null);
    setFormOpen(true);
  };

  const refreshAll = async () => {
    await Promise.all([loadProducts(), loadWorkspaceContext(branchId)]);
  };

  const lowStockCount = useMemo(() => {
    if (inventoryAlerts) return inventoryAlerts.lowStock.length;
    return products.filter((p) => p.isLowStock).length;
  }, [inventoryAlerts, products]);

  const expiringSoonCount = useMemo(() => {
    if (inventoryAlerts) return inventoryAlerts.expiringSoon.length;
    return products.filter((p) => p.isExpiringSoon).length;
  }, [inventoryAlerts, products]);

  const totalStockValue = useMemo(() => {
    return products.reduce((sum, p) => {
      const qty = Number.parseFloat(p.stockQty);
      const purchase = Number.parseFloat(p.purchasePrice);
      const sale = Number.parseFloat(p.salePrice);
      const unitPrice =
        Number.isFinite(purchase) && purchase > 0
          ? purchase
          : Number.isFinite(sale)
            ? sale
            : 0;
      return sum + (Number.isFinite(qty) ? qty * unitPrice : 0);
    }, 0);
  }, [products]);

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Inventory"
        onSelectNav={(label) => {
          if (label === 'Dashboard') router.push('/');
          else if (label === 'Inventory') router.push('/inventory');
          else if (label === 'Customers') router.push('/customers');
          else if (label === 'Suppliers') router.push('/suppliers');
          else setNotice(`${label} module will be available in the next phase.`);
        }}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextId) => {
          setBranchId(nextId || undefined);
          setWarehouseFilter('');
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
              <h1 className="text-xl font-bold text-slate-900">
                Product &amp; Inventory
              </h1>
              <p className="text-xs text-slate-500">
                Manage SKUs, HSN codes, GST rates, warehouse stock balances, and reorder
                alerts
              </p>
            </div>
            <Button
              variant="primary"
              onClick={openCreateModal}
              className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              <Plus className="h-4 w-4" />
              <span>Add Product</span>
            </Button>
          </div>

          {/* Unauthenticated notice */}
          {!isAuthenticated && !loading && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to manage live products and
                  warehouse stock.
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
                onClick={() => void loadProducts()}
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
            aria-label="Inventory Summary"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <Card className="rounded-xl border-[#BFDBFE] bg-[#EFF6FF] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Products
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DBEAFE] text-[#2563EB]">
                  <Boxes className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {isAuthenticated ? total : 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Matching current filters
              </p>
            </Card>

            <Card className="rounded-xl border-[#FECACA] bg-[#FEF2F2] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Low Stock Items
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#DC2626]">
                  <AlertTriangle className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <p className="text-2xl font-bold tabular-nums text-slate-900">
                  {isAuthenticated ? lowStockCount : 0}
                </p>
                {isAuthenticated && lowStockCount > 0 && (
                  <span className="rounded-full border border-[#FECACA] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                    Reorder
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                At or below reorder level
              </p>
            </Card>

            <Card className="rounded-xl border-[#FDE68A] bg-[#FFFBEB] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Expiring Soon
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEF3C7] text-[#D97706]">
                  <Clock className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-2 flex items-center gap-2">
                <p className="text-2xl font-bold tabular-nums text-slate-900">
                  {isAuthenticated ? expiringSoonCount : 0}
                </p>
                {isAuthenticated && expiringSoonCount > 0 && (
                  <span className="rounded-full border border-[#FDE68A] bg-white px-2 py-0.5 text-[10px] font-semibold text-[#D97706]">
                    30 days
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Batches expiring within 30 days
              </p>
            </Card>

            <Card className="rounded-xl border-[#BBF7D0] bg-[#F0FDF4] p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">
                  Total Stock Value
                </span>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#DCFCE7] text-[#16A34A]">
                  <IndianRupee className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatINRDisplay(isAuthenticated ? totalStockValue : 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Listed inventory valuation
              </p>
            </Card>
          </section>

          {/* Filter & Table Card */}
          <Card className="overflow-hidden rounded-xl border-[#E5E7EB] bg-[#FFFFFF]">
            {/* Filter Bar */}
            <div className="flex flex-col gap-3 border-b border-[#E5E7EB] p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 lg:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  aria-label="Search inventory products"
                  placeholder="Search by name, SKU, HSN/barcode, category..."
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by warehouse"
                  value={warehouseFilter}
                  onChange={(e) => {
                    setWarehouseFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">All Warehouses</option>
                  {warehouses.map((wh) => (
                    <option key={wh.id} value={wh.id}>
                      {wh.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by category"
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by stock alert"
                  value={alertFilter}
                  onChange={(e) => {
                    setAlertFilter(e.target.value as AlertFilter);
                    setPage(1);
                  }}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="ALL">All Alerts</option>
                  <option value="LOW_STOCK">Low Stock Only</option>
                  <option value="EXPIRING_SOON">Expiring Soon</option>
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
                  <PackagePlus className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-sm font-semibold text-slate-900">
                  Sign in to manage inventory
                </h2>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Connect your Lakshmi Billing account to add products, adjust stock
                  across warehouses, and monitor reorder levels.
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
                <span>Loading products...</span>
              </div>
            ) : products.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="text-sm font-semibold text-slate-900">
                  No products found
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {debouncedSearch ||
                  categoryFilter ||
                  warehouseFilter ||
                  alertFilter !== 'ALL' ||
                  statusFilter !== 'ALL'
                    ? 'Try adjusting your search or filter criteria.'
                    : 'Click "+ Add Product" to create your first SKU.'}
                </p>
              </div>
            ) : (
              <>
                {/* Desktop / Tablet Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <th className="px-4 py-3">SKU / HSN</th>
                        <th className="px-4 py-3">Product Name</th>
                        <th className="px-4 py-3">Category &amp; Unit</th>
                        <th className="px-4 py-3 text-right">Purchase / Sale</th>
                        <th className="px-4 py-3 text-right">Stock vs Reorder</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      {products.map((product) => (
                        <tr
                          key={product.id}
                          className="transition-colors hover:bg-slate-50/70"
                        >
                          <td className="px-4 py-3">
                            <p className="font-mono text-[11px] font-semibold text-slate-800">
                              {product.sku}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {product.hsnCode ? `HSN: ${product.hsnCode}` : 'No HSN'}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/inventory/${product.id}`}
                              className="font-semibold text-slate-900 hover:text-[#F97316]"
                            >
                              {product.name}
                            </Link>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={
                                  product.isActive
                                    ? 'inline-flex items-center rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-semibold text-[#16A34A]'
                                    : 'inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600'
                                }
                              >
                                {product.isActive ? 'Active' : 'Inactive'}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <p className="text-slate-800">
                              {product.category || 'Uncategorized'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Unit: {product.unit}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <p className="font-semibold tabular-nums text-slate-900">
                              {formatINRDisplay(product.salePrice)}
                            </p>
                            <p className="text-[11px] tabular-nums text-slate-500">
                              Buy: {formatINRDisplay(product.purchasePrice)} · GST{' '}
                              {Number.parseFloat(product.taxRate)}%
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <p className="font-semibold tabular-nums text-slate-900">
                              {formatQuantityDisplay(product.stockQty)} {product.unit}
                            </p>
                            <p className="text-[11px] tabular-nums text-slate-500">
                              Reorder: {formatQuantityDisplay(product.reorderLevel)}
                            </p>
                            <div className="mt-1 flex flex-wrap justify-end gap-1">
                              {product.isLowStock && (
                                <span className="inline-flex items-center rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                                  Low Stock
                                </span>
                              )}
                              {product.isExpiringSoon && (
                                <span className="inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-semibold text-[#D97706]">
                                  Expiring Soon
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1">
                              <Link
                                href={`/inventory/${product.id}`}
                                aria-label={`View ${product.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Eye className="h-3 w-3" />
                                <span>View</span>
                              </Link>
                              <button
                                type="button"
                                onClick={() => setAdjustTarget(product)}
                                aria-label={`Adjust stock for ${product.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#FED7AA] bg-[#FFF7ED] px-2 py-1 text-[11px] font-medium text-[#EA580C] hover:bg-orange-100"
                              >
                                <SlidersHorizontal className="h-3 w-3" />
                                <span>Adjust Stock</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingProduct(product);
                                  setFormOpen(true);
                                }}
                                aria-label={`Edit ${product.name}`}
                                className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Edit2 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(product)}
                                aria-label={`Delete ${product.name}`}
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
                  {products.map((product) => (
                    <div key={product.id} className="space-y-3 p-4 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            href={`/inventory/${product.id}`}
                            className="block truncate font-semibold text-slate-900 hover:text-[#F97316]"
                          >
                            {product.name}
                          </Link>
                          <p className="truncate font-mono text-[11px] text-slate-500">
                            {product.sku}
                            {product.hsnCode ? ` · HSN ${product.hsnCode}` : ''}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {product.isLowStock && (
                            <span className="inline-flex items-center rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                              Low Stock
                            </span>
                          )}
                          {product.isExpiringSoon && (
                            <span className="inline-flex items-center rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2 py-0.5 text-[10px] font-semibold text-[#D97706]">
                              Expiring Soon
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] p-2.5">
                        <div>
                          <span className="block text-[10px] text-slate-500">
                            Sale / Tax
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatINRDisplay(product.salePrice)} (
                            {Number.parseFloat(product.taxRate)}%)
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block text-[10px] text-slate-500">
                            Stock Qty
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {formatQuantityDisplay(product.stockQty)} {product.unit}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <Link
                          href={`/inventory/${product.id}`}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                        >
                          <Eye className="h-3 w-3" />
                          <span>View</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => setAdjustTarget(product)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#FED7AA] bg-[#FFF7ED] px-2.5 py-1.5 text-[11px] font-medium text-[#EA580C]"
                        >
                          <SlidersHorizontal className="h-3 w-3" />
                          <span>Adjust</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(product);
                            setFormOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                        >
                          <Edit2 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(product)}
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

      <ProductFormModal
        open={formOpen}
        editingProduct={editingProduct}
        warehouses={warehouses}
        defaultWarehouseId={warehouseFilter || undefined}
        onClose={() => setFormOpen(false)}
        onSuccess={(saved, isEdit) => {
          setFormOpen(false);
          setNotice(
            `Product "${saved.name}" ${isEdit ? 'updated' : 'created'} successfully.`,
          );
          void refreshAll();
        }}
      />

      <StockAdjustmentModal
        product={adjustTarget}
        warehouses={warehouses}
        defaultWarehouseId={warehouseFilter || undefined}
        onClose={() => setAdjustTarget(null)}
        onSuccess={(updated) => {
          setAdjustTarget(null);
          setNotice(
            `Stock updated for "${updated.name}" (Total: ${formatQuantityDisplay(updated.stockQty)} ${updated.unit}).`,
          );
          void refreshAll();
        }}
      />

      <DeleteProductModal
        product={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={(deleted) => {
          setDeleteTarget(null);
          setNotice(`Product "${deleted.name}" deleted.`);
          void refreshAll();
        }}
      />

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
