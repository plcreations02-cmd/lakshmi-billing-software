'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Loader2,
  LogIn,
  PackageCheck,
  PackageX,
  Receipt,
  RotateCcw,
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
  createPurchaseReturn,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getProduct,
  getPurchaseBill,
  getPurchaseReturn,
  listPurchaseBills,
  listPurchaseReturns,
  listWarehouses,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type PaymentMode,
  type ProductRecord,
  type PurchaseBillDetailRecord,
  type PurchaseBillRecord,
  type PurchaseReturnDetailRecord,
  type PurchaseReturnReason,
  type PurchaseReturnSettlementType,
  type ReturnItemCondition,
  type WarehouseRecord,
} from '@/lib/api-client';
import {
  computePurchaseReturnDraftSummary,
  formatPurchaseDate,
  formatQty,
  generateDebitNoteIdempotencyKey,
  getPaymentModeLabel,
  PURCHASE_REFUND_PAYMENT_MODES,
  PURCHASE_RETURN_REASONS,
  PURCHASE_RETURN_STATUS_STYLES,
} from './purchase-returns-helpers';

interface LineDraftState {
  returnQty: string;
  condition: ReturnItemCondition;
  reason: PurchaseReturnReason;
}

export function NewPurchaseReturnWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialBillId = searchParams.get('billId') || '';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [businesses, setBusinesses] = useState<BusinessMembership[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRecord[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [alertCount, setAlertCount] = useState(0);

  const [topSearchQuery, setTopSearchQuery] = useState('');
  const [topSearchHits, setTopSearchHits] = useState<DashboardSearchHit[]>([]);
  const [topSearchLoading, setTopSearchLoading] = useState(false);

  // Bill search & selection
  const [billSearch, setBillSearch] = useState('');
  const [billOptions, setBillOptions] = useState<PurchaseBillRecord[]>([]);
  const [loadingBills, setLoadingBills] = useState(false);
  const [selectedBill, setSelectedBill] =
    useState<PurchaseBillDetailRecord | null>(null);
  const [loadingBillDetail, setLoadingBillDetail] = useState(false);
  const [alreadyReturnedByItemId, setAlreadyReturnedByItemId] = useState<
    Record<string, number>
  >({});
  const [productById, setProductById] = useState<Record<string, ProductRecord>>(
    {},
  );

  // Draft return form state
  const [lineDrafts, setLineDrafts] = useState<Record<string, LineDraftState>>({});
  const [warehouseId, setWarehouseId] = useState('');
  const [overallReason, setOverallReason] =
    useState<PurchaseReturnReason>('DEFECTIVE');
  const [settlementType, setSettlementType] =
    useState<PurchaseReturnSettlementType>('SUPPLIER_CREDIT');
  const [refundMode, setRefundMode] = useState<PaymentMode>('CASH');
  const [notes, setNotes] = useState('');
  const [approveImmediately, setApproveImmediately] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    generateDebitNoteIdempotencyKey(),
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdReturn, setCreatedReturn] =
    useState<PurchaseReturnDetailRecord | null>(null);

  const loadWorkspaceContext = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      setWarehouses([]);
      return;
    }

    setIsAuthenticated(true);
    try {
      const [myBiz, overview, whList] = await Promise.all([
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
        listWarehouses().catch(() => []),
      ]);
      setBusinesses(myBiz);
      setWarehouses(whList);
      if (overview) {
        setBranches(overview.context.branches);
        setBranchId(overview.context.activeBranchId);
        setAlertCount(
          overview.alerts.lowStock.length +
            overview.alerts.expiringSoon.length +
            overview.alerts.paymentReminders.length,
        );
      }
      const defaultWh = whList.find((w) => w.isDefault) ?? whList[0];
      if (defaultWh) {
        setWarehouseId((prev) => prev || defaultWh.id);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
      }
    }
  }, []);

  const loadBillList = useCallback(async (search: string) => {
    const token = getAccessToken();
    if (!token) {
      setBillOptions([]);
      return;
    }
    setLoadingBills(true);
    try {
      const res = await listPurchaseBills({
        search: search.trim() || undefined,
        limit: 20,
      });
      setBillOptions(res.items.filter((b) => b.status !== 'CANCELLED'));
    } catch {
      setBillOptions([]);
    } finally {
      setLoadingBills(false);
    }
  }, []);

  const selectBillById = useCallback(async (billId: string) => {
    const token = getAccessToken();
    if (!token || !billId) return;

    setLoadingBillDetail(true);
    setError(null);
    try {
      const [billDetail, existingReturnsRes] = await Promise.all([
        getPurchaseBill(billId),
        listPurchaseReturns({ originalBillId: billId, limit: 100 }).catch(
          () => null,
        ),
      ]);

      if (billDetail.status === 'CANCELLED') {
        setError('Cancelled purchase bills cannot be returned.');
        setSelectedBill(null);
        return;
      }

      const returnedMap: Record<string, number> = {};
      const activeReturns = (existingReturnsRes?.items ?? []).filter(
        (r) => r.status !== 'CANCELLED',
      );

      const detailedReturns = await Promise.all(
        activeReturns.map((r) =>
          r.items && r.items.length > 0
            ? Promise.resolve(r)
            : getPurchaseReturn(r.id).catch(() => r),
        ),
      );

      for (const ret of detailedReturns) {
        for (const item of ret.items ?? []) {
          const qty = Number.parseFloat(item.quantity);
          if (Number.isFinite(qty) && qty > 0) {
            returnedMap[item.originalBillItemId] =
              (returnedMap[item.originalBillItemId] ?? 0) + qty;
          }
        }
      }

      const uniqueProductIds = Array.from(
        new Set(billDetail.items.map((item) => item.productId)),
      );
      const products = await Promise.all(
        uniqueProductIds.map((pid) => getProduct(pid).catch(() => null)),
      );
      const nextProducts: Record<string, ProductRecord> = {};
      for (const prod of products) {
        if (prod) nextProducts[prod.id] = prod;
      }

      setSelectedBill(billDetail);
      setAlreadyReturnedByItemId(returnedMap);
      setProductById(nextProducts);

      const nextDrafts: Record<string, LineDraftState> = {};
      for (const item of billDetail.items) {
        nextDrafts[item.id] = {
          returnQty: '',
          condition: 'SALEABLE',
          reason: 'DEFECTIVE',
        };
      }
      setLineDrafts(nextDrafts);
      if (billDetail.warehouseId) {
        setWarehouseId(billDetail.warehouseId);
      }
      setIdempotencyKey(generateDebitNoteIdempotencyKey());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load original purchase bill.',
      );
      setSelectedBill(null);
    } finally {
      setLoadingBillDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = window.setTimeout(() => {
      void loadBillList(billSearch);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [billSearch, isAuthenticated, loadBillList]);

  useEffect(() => {
    if (isAuthenticated && initialBillId && !selectedBill) {
      void selectBillById(initialBillId);
    }
  }, [isAuthenticated, initialBillId, selectedBill, selectBillById]);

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

  const getReturnableQty = useCallback(
    (itemId: string, purchasedQtyStr: string): number => {
      const purchased = Number.parseFloat(purchasedQtyStr);
      const returned = alreadyReturnedByItemId[itemId] ?? 0;
      if (!Number.isFinite(purchased)) return 0;
      return Math.max(0, Math.round((purchased - returned) * 1000) / 1000);
    },
    [alreadyReturnedByItemId],
  );

  const getWarehouseStockQty = useCallback(
    (productId: string): number | null => {
      const product = productById[productId];
      if (!product) return null;
      if (warehouseId && product.inventoryBalances?.length) {
        const matching = product.inventoryBalances.filter(
          (b) => b.warehouseId === warehouseId,
        );
        if (matching.length > 0) {
          return matching.reduce((sum, b) => {
            const q = Number.parseFloat(b.quantity);
            return sum + (Number.isFinite(q) ? q : 0);
          }, 0);
        }
      }
      const total = Number.parseFloat(product.stockQty);
      return Number.isFinite(total) ? total : null;
    },
    [productById, warehouseId],
  );

  const summary = useMemo(() => {
    if (!selectedBill) {
      return computePurchaseReturnDraftSummary([], 'INTRA_STATE');
    }
    return computePurchaseReturnDraftSummary(
      selectedBill.items.map((item) => {
        const draft = lineDrafts[item.id] ?? {
          returnQty: '',
          condition: 'SALEABLE' as ReturnItemCondition,
          reason: overallReason,
        };
        return {
          billItem: item,
          returnQty: draft.returnQty,
          condition: draft.condition,
          reason: draft.reason,
        };
      }),
      selectedBill.taxType,
    );
  }, [selectedBill, lineDrafts, overallReason]);

  const handleSetLineQty = (
    itemId: string,
    purchasedQtyStr: string,
    rawVal: string,
  ) => {
    const maxQty = getReturnableQty(itemId, purchasedQtyStr);
    if (rawVal === '') {
      setLineDrafts((prev) => ({
        ...prev,
        [itemId]: {
          ...(prev[itemId] ?? { condition: 'SALEABLE', reason: overallReason }),
          returnQty: '',
        },
      }));
      return;
    }
    const parsed = Number.parseFloat(rawVal);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const clamped = Math.min(parsed, maxQty);
    setLineDrafts((prev) => ({
      ...prev,
      [itemId]: {
        ...(prev[itemId] ?? { condition: 'SALEABLE', reason: overallReason }),
        returnQty: String(clamped),
      },
    }));
  };

  const handleReturnAll = () => {
    if (!selectedBill) return;
    setLineDrafts((prev) => {
      const next = { ...prev };
      for (const item of selectedBill.items) {
        const returnable = getReturnableQty(item.id, item.quantity);
        next[item.id] = {
          ...(prev[item.id] ?? { condition: 'SALEABLE', reason: overallReason }),
          returnQty: returnable > 0 ? String(returnable) : '',
        };
      }
      return next;
    });
  };

  const handleClearQuantities = () => {
    if (!selectedBill) return;
    setLineDrafts((prev) => {
      const next = { ...prev };
      for (const item of selectedBill.items) {
        next[item.id] = {
          ...(prev[item.id] ?? { condition: 'SALEABLE', reason: overallReason }),
          returnQty: '',
        };
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    if (!selectedBill) {
      setError('Please select an original purchase bill first.');
      return;
    }

    const itemsPayload = selectedBill.items
      .map((item) => {
        const draft = lineDrafts[item.id];
        const qty = Number.parseFloat(draft?.returnQty || '0');
        if (!Number.isFinite(qty) || qty <= 0) return null;
        return {
          originalBillItemId: item.id,
          quantity: String(qty),
          condition: draft.condition,
          reason: draft.reason,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (itemsPayload.length === 0) {
      setError('Enter a return quantity greater than 0 for at least one item.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await createPurchaseReturn(
        {
          originalBillId: selectedBill.id,
          warehouseId: warehouseId || undefined,
          reason: overallReason,
          settlementType,
          refundMode: settlementType === 'SUPPLIER_REFUND' ? refundMode : null,
          notes: notes.trim() || null,
          approveImmediately,
          items: itemsPayload,
          idempotencyKey,
        },
        idempotencyKey,
      );
      setCreatedReturn(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create purchase return.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartNewReturn = () => {
    setCreatedReturn(null);
    setSelectedBill(null);
    setLineDrafts({});
    setAlreadyReturnedByItemId({});
    setProductById({});
    setNotes('');
    setApproveImmediately(false);
    setError(null);
    setIdempotencyKey(generateDebitNoteIdempotencyKey());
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
    void loadWorkspaceContext();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setSelectedBill(null);
    setBillOptions([]);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Purchases"
        onSelectNav={() => {}}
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
          onPrint={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          onBellClick={() =>
            setNotice(
              alertCount > 0
                ? `${alertCount} active alert${alertCount === 1 ? '' : 's'} require attention.`
                : 'No pending alerts.',
            )
          }
          onHelpClick={() =>
            setNotice(
              'Select an original purchase bill, specify return quantities and item conditions, then issue a GST debit note.',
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
            }
          }}
        />

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Page Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Link
                href="/purchases/returns"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Purchase Returns</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                New Purchase Return &amp; Debit Note
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Select an original supplier purchase bill, mark saleable vs damaged items, and calculate pro-rata GST debit.
              </p>
            </div>
          </div>

          {/* Unauthenticated Banner */}
          {!isAuthenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to initiate a purchase return and generate GST debit notes.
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
              className="flex items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#DC2626]"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
                className="rounded p-1 hover:bg-red-100"
              >
                <X className="h-3.5 w-3.5" />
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

          {/* Success Confirmation Screen */}
          {createdReturn ? (
            <Card
              data-testid="purchase-return-success-card"
              className="mx-auto max-w-2xl border border-[#BBF7D0] bg-white p-6 text-center shadow-xs sm:p-8"
            >
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#ECFDF5] text-[#15803D]">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h2 className="mt-4 text-lg font-bold text-slate-900">
                Purchase Return Recorded Successfully
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Debit Note{' '}
                <strong className="text-slate-900">
                  {createdReturn.debitNoteNumber}
                </strong>{' '}
                for original purchase bill{' '}
                <strong className="text-slate-900">
                  {createdReturn.originalBill.billNumber}
                </strong>
              </p>

              <div className="mt-5 grid gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-left text-xs sm:grid-cols-3">
                <div>
                  <span className="block text-[11px] text-slate-500">Status</span>
                  <span
                    className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      PURCHASE_RETURN_STATUS_STYLES[createdReturn.status].badgeClass
                    }`}
                  >
                    {PURCHASE_RETURN_STATUS_STYLES[createdReturn.status].label}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">
                    Settlement
                  </span>
                  <span className="mt-1 block font-semibold text-slate-900">
                    {createdReturn.settlementType === 'SUPPLIER_REFUND'
                      ? `Supplier Refund (${createdReturn.refundMode ? getPaymentModeLabel(createdReturn.refundMode) : 'Cash'})`
                      : 'Supplier Credit'}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">
                    Debit Note Value
                  </span>
                  <span className="tabular-nums mt-1 block text-base font-bold text-[#F97316]">
                    {formatINRDisplay(createdReturn.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href={`/purchases/returns/${createdReturn.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>View &amp; Print Debit Note</span>
                </Link>
                <button
                  type="button"
                  onClick={handleStartNewReturn}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>New Return</span>
                </button>
                <Link
                  href="/purchases/returns"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <span>All Returns</span>
                </Link>
              </div>
            </Card>
          ) : (
            <form onSubmit={handleSubmit} className="grid gap-5 lg:grid-cols-12">
              {/* Left Column: Bill Selection & Returned Items */}
              <div className="space-y-5 lg:col-span-8">
                {/* Step 1: Original Purchase Bill Selection */}
                <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        1. Select Original Purchase Bill
                      </h2>
                      <p className="text-xs text-slate-500">
                        Search by bill number, supplier invoice number, or supplier name.
                      </p>
                    </div>
                    {selectedBill && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedBill(null);
                          setLineDrafts({});
                          setAlreadyReturnedByItemId({});
                          setProductById({});
                        }}
                        className="text-xs font-semibold text-[#F97316] hover:underline"
                      >
                        Change Bill
                      </button>
                    )}
                  </div>

                  {loadingBillDetail ? (
                    <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                      <span>Loading purchase bill items and return history...</span>
                    </div>
                  ) : selectedBill ? (
                    <div
                      data-testid="selected-bill-card"
                      className="mt-4 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {selectedBill.billNumber}
                            {selectedBill.supplierInvoiceNumber
                              ? ` (Sup Inv: ${selectedBill.supplierInvoiceNumber})`
                              : ''}
                          </p>
                          <p className="text-slate-700">
                            Supplier:{' '}
                            <strong className="text-slate-900">
                              {selectedBill.supplier.name}
                            </strong>
                            {selectedBill.supplier.phone
                              ? ` · ${selectedBill.supplier.phone}`
                              : ''}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-600">
                            Billed {formatPurchaseDate(selectedBill.billedAt)} ·{' '}
                            {selectedBill.taxType === 'INTER_STATE'
                              ? 'Inter-State (IGST)'
                              : 'Intra-State (CGST + SGST)'}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="block text-[11px] text-slate-500">
                            Bill Total
                          </span>
                          <span className="tabular-nums text-base font-bold text-slate-900">
                            {formatINRDisplay(selectedBill.totalAmount)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-4 space-y-3">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          id="return-bill-search"
                          type="search"
                          value={billSearch}
                          onChange={(e) => setBillSearch(e.target.value)}
                          placeholder="Search bill # (e.g. PB-...), supplier invoice #, or supplier..."
                          aria-label="Search original purchase bill"
                          disabled={!isAuthenticated}
                          className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none disabled:opacity-60"
                        />
                      </div>

                      {isAuthenticated && (
                        <div className="max-h-60 divide-y divide-[#E5E7EB] overflow-y-auto rounded-xl border border-[#E5E7EB]">
                          {loadingBills ? (
                            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                              <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                              <span>Searching purchase bills...</span>
                            </div>
                          ) : billOptions.length === 0 ? (
                            <p className="py-6 text-center text-xs text-slate-500">
                              No eligible purchase bills found.
                            </p>
                          ) : (
                            billOptions.map((bill) => (
                              <button
                                key={bill.id}
                                type="button"
                                onClick={() => void selectBillById(bill.id)}
                                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs transition-colors hover:bg-[#FFF7ED]"
                              >
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-slate-900">
                                    {bill.billNumber}
                                    {bill.supplierInvoiceNumber
                                      ? ` · ${bill.supplierInvoiceNumber}`
                                      : ''}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500">
                                    {bill.supplier.name} ·{' '}
                                    {formatPurchaseDate(bill.billedAt)} ·{' '}
                                    {bill.itemCount} item
                                    {bill.itemCount === 1 ? '' : 's'}
                                  </p>
                                </div>
                                <div className="shrink-0 text-right">
                                  <p className="tabular-nums font-bold text-slate-900">
                                    {formatINRDisplay(bill.totalAmount)}
                                  </p>
                                  <span className="text-[11px] font-medium text-[#F97316]">
                                    Select
                                  </span>
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </Card>

                {/* Step 2: Select Items to Return */}
                {selectedBill && (
                  <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          2. Return Quantities &amp; Item Condition
                        </h2>
                        <p className="text-xs text-slate-500">
                          Saleable items deduct from warehouse stock on approval; Damaged items record quarantine without deducting saleable stock.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleReturnAll}
                          className="rounded-lg border border-[#FED7AA] bg-[#FFF7ED] px-2.5 py-1.5 text-xs font-semibold text-[#C2410C] hover:bg-orange-100"
                        >
                          Return All
                        </button>
                        <button
                          type="button"
                          onClick={handleClearQuantities}
                          className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 space-y-3">
                      {selectedBill.items.map((item, idx) => {
                        const alreadyRet = alreadyReturnedByItemId[item.id] ?? 0;
                        const returnable = getReturnableQty(item.id, item.quantity);
                        const whStock = getWarehouseStockQty(item.productId);
                        const draft = lineDrafts[item.id] ?? {
                          returnQty: '',
                          condition: 'SALEABLE' as ReturnItemCondition,
                          reason: overallReason,
                        };
                        const computedLine = summary.lines[idx];
                        const isFullyReturned = returnable <= 0;

                        return (
                          <div
                            key={item.id}
                            data-testid={`purchase-return-item-row-${idx}`}
                            className={`rounded-xl border p-4 transition-colors ${
                              computedLine && computedLine.returnQty > 0
                                ? 'border-[#F97316] bg-[#FFF7ED]/40'
                                : 'border-[#E5E7EB] bg-white'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-slate-900">
                                  {item.product.name}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  SKU: {item.product.sku} · Unit Cost:{' '}
                                  <span className="tabular-nums font-medium text-slate-700">
                                    {formatINRDisplay(item.unitCost)}
                                  </span>{' '}
                                  · Disc:{' '}
                                  <span className="tabular-nums">
                                    {formatINRDisplay(item.discountAmount)}
                                  </span>{' '}
                                  · GST {Number.parseFloat(item.taxRate)}%
                                  {item.batchNumber
                                    ? ` · Batch ${item.batchNumber}`
                                    : ''}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="tabular-nums rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">
                                  Purchased Qty: {formatQty(item.quantity)}{' '}
                                  {item.product.unit}
                                </span>
                                <span className="tabular-nums rounded-md bg-amber-50 px-2 py-1 font-medium text-amber-800">
                                  Already Returned: {formatQty(alreadyRet)}
                                </span>
                                <span className="tabular-nums rounded-md bg-emerald-50 px-2 py-1 font-semibold text-emerald-700">
                                  Returnable Qty: {formatQty(returnable)}
                                </span>
                                {whStock !== null && (
                                  <span className="tabular-nums rounded-md bg-blue-50 px-2 py-1 font-medium text-[#2563EB]">
                                    Stock: {formatQty(whStock)} {item.product.unit}
                                  </span>
                                )}
                              </div>
                            </div>

                            {isFullyReturned ? (
                              <p className="mt-3 text-xs font-medium text-slate-500">
                                All units from this line item have already been returned.
                              </p>
                            ) : (
                              <div className="mt-3 grid gap-3 sm:grid-cols-12">
                                <div className="sm:col-span-3">
                                  <label
                                    htmlFor={`return-qty-${item.id}`}
                                    className="mb-1 block text-[11px] font-semibold text-slate-600"
                                  >
                                    Return Qty (max {formatQty(returnable)})
                                  </label>
                                  <input
                                    id={`return-qty-${item.id}`}
                                    data-testid={`purchase-return-qty-input-${idx}`}
                                    type="number"
                                    min="0"
                                    max={returnable}
                                    step="any"
                                    value={draft.returnQty}
                                    onChange={(e) =>
                                      handleSetLineQty(
                                        item.id,
                                        item.quantity,
                                        e.target.value,
                                      )
                                    }
                                    placeholder="0"
                                    className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-[#F97316] focus:outline-none"
                                  />
                                </div>

                                <div className="sm:col-span-4">
                                  <label
                                    htmlFor={`return-condition-${item.id}`}
                                    className="mb-1 block text-[11px] font-semibold text-slate-600"
                                  >
                                    Condition
                                  </label>
                                  <select
                                    id={`return-condition-${item.id}`}
                                    data-testid={`purchase-return-condition-select-${idx}`}
                                    value={draft.condition}
                                    onChange={(e) =>
                                      setLineDrafts((prev) => ({
                                        ...prev,
                                        [item.id]: {
                                          ...draft,
                                          condition: e.target
                                            .value as ReturnItemCondition,
                                        },
                                      }))
                                    }
                                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-slate-800 focus:border-[#F97316] focus:outline-none"
                                  >
                                    <option value="SALEABLE">
                                      Saleable -&gt; Deduct Stock
                                    </option>
                                    <option value="DAMAGED">
                                      Damaged -&gt; Quarantine
                                    </option>
                                  </select>
                                </div>

                                <div className="sm:col-span-3">
                                  <label
                                    htmlFor={`return-reason-${item.id}`}
                                    className="mb-1 block text-[11px] font-semibold text-slate-600"
                                  >
                                    Line Reason
                                  </label>
                                  <select
                                    id={`return-reason-${item.id}`}
                                    value={draft.reason}
                                    onChange={(e) =>
                                      setLineDrafts((prev) => ({
                                        ...prev,
                                        [item.id]: {
                                          ...draft,
                                          reason: e.target
                                            .value as PurchaseReturnReason,
                                        },
                                      }))
                                    }
                                    className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-800 focus:border-[#F97316] focus:outline-none"
                                  >
                                    {PURCHASE_RETURN_REASONS.map((r) => (
                                      <option key={r.value} value={r.value}>
                                        {r.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                <div className="flex flex-col justify-end text-right sm:col-span-2">
                                  <span className="text-[11px] text-slate-500">
                                    Debit
                                  </span>
                                  <span className="tabular-nums text-sm font-bold text-slate-900">
                                    {formatINRDisplay(computedLine?.lineTotal ?? 0)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </Card>
                )}

                {/* Step 3: Return Details & Settlement */}
                <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
                  <h2 className="text-sm font-bold text-slate-900">
                    3. Warehouse, Settlement &amp; Approval
                  </h2>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="purchase-return-warehouse"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Dispatch / Source Warehouse
                      </label>
                      <select
                        id="purchase-return-warehouse"
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#F97316] focus:outline-none"
                      >
                        {warehouses.length === 0 ? (
                          <option value="">Default Warehouse</option>
                        ) : (
                          warehouses.map((wh) => (
                            <option key={wh.id} value={wh.id}>
                              {wh.name} ({wh.code})
                              {wh.isDefault ? ' · Default' : ''}
                            </option>
                          ))
                        )}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="purchase-return-overall-reason"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Primary Return Reason
                      </label>
                      <select
                        id="purchase-return-overall-reason"
                        value={overallReason}
                        onChange={(e) =>
                          setOverallReason(e.target.value as PurchaseReturnReason)
                        }
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#F97316] focus:outline-none"
                      >
                        {PURCHASE_RETURN_REASONS.map((r) => (
                          <option key={r.value} value={r.value}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Supplier Credit vs Supplier Refund Toggle */}
                  <div className="mt-4">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Settlement Method
                    </span>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setSettlementType('SUPPLIER_CREDIT')}
                        aria-pressed={settlementType === 'SUPPLIER_CREDIT'}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                          settlementType === 'SUPPLIER_CREDIT'
                            ? 'border-[#F97316] bg-[#FFF7ED]'
                            : 'border-[#E5E7EB] bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-orange-100 text-[#F97316]">
                          <Wallet className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            Supplier Credit
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Reduce supplier payable balance and apply credit to future purchase bills.
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSettlementType('SUPPLIER_REFUND')}
                        aria-pressed={settlementType === 'SUPPLIER_REFUND'}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                          settlementType === 'SUPPLIER_REFUND'
                            ? 'border-[#F97316] bg-[#FFF7ED]'
                            : 'border-[#E5E7EB] bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB]">
                          <CreditCard className="h-4 w-4" />
                        </div>
                        <div>
                          <p className="text-xs font-bold text-slate-900">
                            Supplier Refund
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            Record an incoming refund receipt from supplier via Cash, UPI, Card, or Bank.
                          </p>
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Refund Payment Mode */}
                  {settlementType === 'SUPPLIER_REFUND' && (
                    <div className="mt-4">
                      <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Refund Mode
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {PURCHASE_REFUND_PAYMENT_MODES.map((m) => {
                          const active = refundMode === m.value;
                          return (
                            <button
                              key={m.value}
                              type="button"
                              onClick={() => setRefundMode(m.value)}
                              aria-pressed={active}
                              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#121212] bg-[#121212] text-white'
                                  : 'border-[#E5E7EB] bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Notes */}
                  <div className="mt-4">
                    <label
                      htmlFor="purchase-return-notes"
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Notes / Inspection Remarks
                    </label>
                    <textarea
                      id="purchase-return-notes"
                      rows={3}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Optional inspection notes, batch details, or supplier dispatch remarks..."
                      className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                    />
                  </div>

                  {/* Approve Immediately Checkbox */}
                  <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                    <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                      <input
                        id="purchase-return-approve-immediately"
                        type="checkbox"
                        checked={approveImmediately}
                        onChange={(e) => setApproveImmediately(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#F97316] focus:ring-[#F97316]"
                      />
                      <span>
                        <strong className="block text-slate-900">
                          Approve Immediately (Managers / Owners)
                        </strong>
                        <span className="text-[11px] text-slate-500">
                          Leave unchecked to create a Pending Approval return for manager sign-off.
                        </span>
                      </span>
                    </label>
                  </div>
                </Card>
              </div>

              {/* Right Column: Live Debit Note Summary */}
              <div className="lg:col-span-4">
                <Card className="sticky top-20 border border-[#E5E7EB] bg-white p-5 shadow-xs">
                  <h2 className="text-sm font-bold text-slate-900">
                    Debit Note Summary
                  </h2>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Live pro-rata GST and inventory preview
                  </p>

                  <div className="mt-4 space-y-2.5 border-y border-[#E5E7EB] py-3.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Selected Items</span>
                      <span className="tabular-nums font-semibold text-slate-900">
                        {summary.selectedItemCount} ({formatQty(summary.totalReturnQty)} qty)
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <PackageCheck className="h-3.5 w-3.5 text-[#15803D]" />
                        Saleable (Deduct Stock)
                      </span>
                      <span className="tabular-nums font-semibold text-[#15803D]">
                        {formatQty(summary.saleableQty)} qty
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <PackageX className="h-3.5 w-3.5 text-[#B91C1C]" />
                        Damaged (Quarantine)
                      </span>
                      <span className="tabular-nums font-semibold text-[#B91C1C]">
                        {formatQty(summary.damagedQty)} qty
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="tabular-nums font-medium text-slate-900">
                        {formatINRDisplay(summary.subtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Pro-Rata Discount</span>
                      <span className="tabular-nums font-medium text-slate-700">
                        -{formatINRDisplay(summary.discountAmount)}
                      </span>
                    </div>
                    {selectedBill?.taxType === 'INTER_STATE' ? (
                      <div className="flex justify-between text-slate-600">
                        <span>IGST</span>
                        <span className="tabular-nums font-medium text-slate-900">
                          {formatINRDisplay(summary.igstAmount)}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between text-slate-600">
                          <span>CGST</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(summary.cgstAmount)}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>SGST</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(summary.sgstAmount)}
                          </span>
                        </div>
                      </>
                    )}

                    <div className="flex justify-between border-t border-[#E5E7EB] pt-3 text-sm font-bold text-slate-900">
                      <span>Total Debit Note</span>
                      <span
                        data-testid="summary-purchase-return-total"
                        className="tabular-nums text-[#F97316]"
                      >
                        {formatINRDisplay(summary.totalAmount)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      submitting ||
                      !isAuthenticated ||
                      !selectedBill ||
                      summary.selectedItemCount === 0
                    }
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Creating Debit Note...</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="h-4 w-4" />
                        <span>
                          {approveImmediately
                            ? 'Create & Approve Return'
                            : 'Submit Purchase Return'}
                        </span>
                      </>
                    )}
                  </button>
                </Card>
              </div>
            </form>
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
