'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Edit2,
  History,
  Loader2,
  LogIn,
  RefreshCw,
  SlidersHorizontal,
  Warehouse,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getProduct,
  listWarehouses,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type ProductAuditLogRecord,
  type ProductRecord,
  type WarehouseRecord,
} from '@/lib/api-client';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ProductFormModal,
  StockAdjustmentModal,
  formatQuantityDisplay,
} from './ProductModals';

export interface ProductDetailViewProps {
  productId: string;
}

function formatAuditAction(action: string): string {
  switch (action) {
    case 'PRODUCT_CREATED':
      return 'Product Created';
    case 'PRODUCT_UPDATED':
      return 'Product Updated';
    case 'STOCK_ADJUSTED':
      return 'Stock Adjusted';
    default:
      return action;
  }
}

function formatAuditSummary(log: ProductAuditLogRecord): string {
  const payload = log.payload ?? {};
  if (log.action === 'STOCK_ADJUSTED') {
    const type = typeof payload.adjustmentType === 'string' ? payload.adjustmentType : '';
    const prev = typeof payload.previousQty === 'string' ? payload.previousQty : '';
    const next = typeof payload.newQty === 'string' ? payload.newQty : '';
    const batch = typeof payload.batchNumber === 'string' ? payload.batchNumber : '';
    const reason = typeof payload.reason === 'string' ? payload.reason : '';
    const parts = [
      type ? `${type}` : '',
      prev && next ? `${prev} → ${next}` : '',
      batch ? `Batch ${batch}` : '',
      reason ? `Reason: ${reason}` : '',
    ].filter(Boolean);
    return parts.join(' · ') || 'Stock balance updated';
  }
  if (log.action === 'PRODUCT_CREATED') {
    const sku = typeof payload.sku === 'string' ? payload.sku : '';
    return sku ? `Initial SKU ${sku} created` : 'Product record created';
  }
  if (log.action === 'PRODUCT_UPDATED') {
    return 'Product details updated';
  }
  return 'Activity recorded';
}

export function ProductDetailView({ productId }: ProductDetailViewProps) {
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
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [alertCount, setAlertCount] = useState(0);

  const [topSearchQuery, setTopSearchQuery] = useState('');
  const [topSearchHits, setTopSearchHits] = useState<DashboardSearchHit[]>([]);
  const [topSearchLoading, setTopSearchLoading] = useState(false);

  const [product, setProduct] = useState<ProductRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);

  const loadData = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setProduct(null);
      setLoading(false);
      setError(null);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);

    try {
      const [detail, myBusinesses, overview, whList] = await Promise.all([
        getProduct(productId),
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
        listWarehouses().catch(() => []),
      ]);
      setProduct(detail);
      setBusinesses(myBusinesses);
      setWarehouses(whList);
      if (overview) {
        setBranches(overview.context.branches ?? []);
        setBranchId((prev) => prev ?? overview.context.activeBranchId);
        setAlertCount(
          (overview.alerts.lowStock.length ?? 0) +
            (overview.alerts.expiringSoon.length ?? 0) +
            (overview.alerts.paymentReminders.length ?? 0),
        );
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setProduct(null);
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load product details.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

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
    void loadData();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setProduct(null);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  const stockValue = product
    ? (() => {
        const qty = Number.parseFloat(product.stockQty);
        const purchase = Number.parseFloat(product.purchasePrice);
        const sale = Number.parseFloat(product.salePrice);
        const price =
          Number.isFinite(purchase) && purchase > 0
            ? purchase
            : Number.isFinite(sale)
              ? sale
              : 0;
        return Number.isFinite(qty) ? qty * price : 0;
      })()
    : 0;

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
        onBranchChange={(nextId) => setBranchId(nextId || undefined)}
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link
                href="/inventory"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Inventory</span>
              </Link>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  {product ? product.name : 'Product Details'}
                </h1>
                {product && (
                  <p className="font-mono text-xs text-slate-500">
                    SKU: {product.sku}
                    {product.hsnCode ? ` · HSN: ${product.hsnCode}` : ''}
                  </p>
                )}
              </div>
            </div>

            {product && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditOpen(true)}
                  className="border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Edit Product</span>
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => setAdjustOpen(true)}
                  className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>Adjust Stock</span>
                </Button>
              </div>
            )}
          </div>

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

          {!isAuthenticated && !loading ? (
            <Card className="flex flex-col items-center justify-center rounded-xl border-[#E5E7EB] bg-white px-6 py-12 text-center">
              <LogIn className="h-8 w-8 text-[#F97316]" />
              <h2 className="mt-3 text-sm font-semibold text-slate-900">
                Sign in to view product details
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Authenticate with your business account to view warehouse balances and
                stock audit history.
              </p>
              <Button
                variant="primary"
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
                className="mt-4 bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Sign In
              </Button>
            </Card>
          ) : loading ? (
            <Card className="flex items-center justify-center gap-2 rounded-xl border-[#E5E7EB] bg-white px-6 py-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
              <span>Loading product details...</span>
            </Card>
          ) : error || !product ? (
            <Card className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#DC2626]">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error || 'Product not found.'}</span>
              </div>
              <Button
                variant="secondary"
                onClick={() => void loadData()}
                className="border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </Card>
          ) : (
            <>
              {/* Pricing & Stock Summary */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <span className="text-xs font-medium text-slate-500">Sale Price</span>
                  <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900">
                    {formatINRDisplay(product.salePrice)}
                  </p>
                  <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                    GST / Tax: {Number.parseFloat(product.taxRate)}%
                  </p>
                </Card>

                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <span className="text-xs font-medium text-slate-500">
                    Purchase Price
                  </span>
                  <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900">
                    {formatINRDisplay(product.purchasePrice)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Per {product.unit}
                  </p>
                </Card>

                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <span className="text-xs font-medium text-slate-500">
                    Current Stock
                  </span>
                  <div className="mt-1.5 flex items-center gap-2">
                    <p className="text-xl font-bold tabular-nums text-slate-900">
                      {formatQuantityDisplay(product.stockQty)} {product.unit}
                    </p>
                    {product.isLowStock && (
                      <span className="rounded-full border border-[#FECACA] bg-[#FEF2F2] px-2 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                        Low Stock
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                    Reorder Level: {formatQuantityDisplay(product.reorderLevel)}{' '}
                    {product.unit}
                  </p>
                </Card>

                <Card className="rounded-xl border-[#E5E7EB] bg-white p-4">
                  <span className="text-xs font-medium text-slate-500">
                    Stock Valuation
                  </span>
                  <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900">
                    {formatINRDisplay(stockValue)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {product.isActive ? 'Active SKU' : 'Inactive SKU'}
                  </p>
                </Card>
              </div>

              {/* Specifications & Warehouse Balances */}
              <div className="grid gap-5 lg:grid-cols-3">
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                  <h2 className="text-sm font-bold text-slate-900">
                    Product Specifications
                  </h2>
                  <dl className="mt-4 space-y-3 text-xs">
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-2">
                      <dt className="text-slate-500">Category</dt>
                      <dd className="font-medium text-slate-900">
                        {product.category || 'Uncategorized'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-2">
                      <dt className="text-slate-500">HSN / Barcode</dt>
                      <dd className="font-mono font-medium text-slate-900">
                        {product.hsnCode || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-2">
                      <dt className="text-slate-500">Unit</dt>
                      <dd className="font-medium text-slate-900">{product.unit}</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-slate-100 pb-2">
                      <dt className="text-slate-500">Expiry Date</dt>
                      <dd className="flex items-center gap-1.5 font-medium text-slate-900">
                        {product.expiryDate
                          ? new Date(product.expiryDate).toLocaleDateString('en-IN')
                          : 'No expiry'}
                        {product.isExpiringSoon && (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 text-[10px] font-semibold text-[#D97706]">
                            <Clock className="h-2.5 w-2.5" />
                            Soon
                          </span>
                        )}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Linked Transactions</dt>
                      <dd className="font-medium tabular-nums text-slate-900">
                        {(product._count?.salesInvoiceItems ?? 0) +
                          (product._count?.purchaseBillItems ?? 0)}{' '}
                        items
                      </dd>
                    </div>
                  </dl>
                </Card>

                <Card className="overflow-hidden rounded-xl border-[#E5E7EB] bg-white lg:col-span-2">
                  <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
                    <div className="flex items-center gap-2">
                      <Warehouse className="h-4 w-4 text-[#F97316]" />
                      <h2 className="text-sm font-bold text-slate-900">
                        Warehouse Stock Balances
                      </h2>
                    </div>
                    <span className="text-xs text-slate-500">
                      {product.inventoryBalances?.length ?? 0} batch records
                    </span>
                  </div>

                  {!product.inventoryBalances ||
                  product.inventoryBalances.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-500">
                      No warehouse stock balances recorded yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            <th className="px-4 py-2.5">Warehouse</th>
                            <th className="px-4 py-2.5">Batch</th>
                            <th className="px-4 py-2.5 text-right">Quantity</th>
                            <th className="px-4 py-2.5">Expiry</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {product.inventoryBalances.map((bal) => (
                            <tr key={bal.id}>
                              <td className="px-4 py-3 font-medium text-slate-900">
                                {bal.warehouse?.name || 'Warehouse'}{' '}
                                <span className="text-[11px] text-slate-500">
                                  ({bal.warehouse?.code || '—'})
                                </span>
                              </td>
                              <td className="px-4 py-3 font-mono text-[11px] text-slate-700">
                                {bal.batchNumber}
                              </td>
                              <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900">
                                {formatQuantityDisplay(bal.quantity)} {product.unit}
                              </td>
                              <td className="px-4 py-3 text-slate-600">
                                {bal.expiryDate
                                  ? new Date(bal.expiryDate).toLocaleDateString('en-IN')
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              {/* Audit Log Timeline */}
              <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                <div className="flex items-center gap-2 border-b border-[#E5E7EB] pb-3">
                  <History className="h-4 w-4 text-[#F97316]" />
                  <h2 className="text-sm font-bold text-slate-900">
                    Stock &amp; Product Audit Log
                  </h2>
                </div>

                {!product.auditLogs || product.auditLogs.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No audit log entries recorded yet.
                  </p>
                ) : (
                  <ol className="mt-4 space-y-3">
                    {product.auditLogs.map((log) => (
                      <li
                        key={log.id}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-4 py-3 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">
                            {formatAuditAction(log.action)}
                          </p>
                          <p className="mt-0.5 text-slate-600">
                            {formatAuditSummary(log)}
                          </p>
                          {log.actorUser && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              By {log.actorUser.fullName} ({log.actorUser.email})
                            </p>
                          )}
                        </div>
                        <span className="text-[11px] tabular-nums text-slate-500">
                          {new Date(log.createdAt).toLocaleString('en-IN')}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            </>
          )}
        </main>
      </div>

      <ProductFormModal
        open={editOpen}
        editingProduct={product}
        warehouses={warehouses}
        onClose={() => setEditOpen(false)}
        onSuccess={(saved) => {
          setEditOpen(false);
          setNotice(`Product "${saved.name}" updated successfully.`);
          void loadData();
        }}
      />

      <StockAdjustmentModal
        product={adjustOpen ? product : null}
        warehouses={warehouses}
        onClose={() => setAdjustOpen(false)}
        onSuccess={(updated) => {
          setAdjustOpen(false);
          setNotice(
            `Stock adjusted for "${updated.name}" (Total: ${formatQuantityDisplay(updated.stockQty)} ${updated.unit}).`,
          );
          void loadData();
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
