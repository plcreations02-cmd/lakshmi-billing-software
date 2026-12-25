'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Award,
  Barcode,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  LogIn,
  Minus,
  Package,
  Percent,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  User,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  checkCustomerCredit,
  clearAccessToken,
  createSalesInvoice,
  evaluateDiscounts,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getCustomerLoyaltyDetail,
  getLoyaltySettings,
  listDiscountRules,
  listParties,
  listProducts,
  resolveEffectivePricing,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type CreditCheckResponse,
  type DiscountRuleRecord,
  type EvaluateDiscountsResponse,
  type GstType,
  type LoyaltySettings,
  type PartyRecord,
  type PaymentMode,
  type ProductRecord,
  type SalesInvoiceDetailRecord,
} from '@/lib/api-client';
import {
  computeDraftSummary,
  formatQty,
  generateIdempotencyKey,
  getPaymentModeLabel,
  INVOICE_STATUS_STYLES,
  PAYMENT_MODES,
  type DraftLineItem,
} from './sales-helpers';

export function NewSaleWorkspace() {
  const router = useRouter();
  const skuInputRef = useRef<HTMLInputElement>(null);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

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

  // Customers & Products
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [customerId, setCustomerId] = useState<string>('');
  const [gstType, setGstType] = useState<GstType>('INTRA_STATE');

  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<ProductRecord[]>([]);
  const [productSearchLoading, setProductSearchLoading] = useState(false);
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);

  // Invoice Draft
  const [items, setItems] = useState<DraftLineItem[]>([]);
  const [invoiceDiscount, setInvoiceDiscount] = useState('0.00');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('CASH');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidAmountTouched, setPaidAmountTouched] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey(),
  );

  // Submission & Feedback
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdInvoice, setCreatedInvoice] =
    useState<SalesInvoiceDetailRecord | null>(null);

  // Credit Limit Check & Override
  const [creditCheck, setCreditCheck] = useState<CreditCheckResponse | null>(null);
  const [creditCheckLoading, setCreditCheckLoading] = useState(false);
  const [overrideCreditLimit, setOverrideCreditLimit] = useState(false);
  const [creditOverrideReason, setCreditOverrideReason] = useState('');

  // M18: Pricing Tiers, Discounts & Loyalty
  const [activeTierName, setActiveTierName] = useState<string | null>(null);
  const [discountRules, setDiscountRules] = useState<DiscountRuleRecord[]>([]);
  const [selectedDiscountRuleId, setSelectedDiscountRuleId] = useState<string>('');
  const [discountReason, setDiscountReason] = useState<string>('');
  const [discountEval, setDiscountEval] = useState<EvaluateDiscountsResponse | null>(
    null,
  );
  const [loyaltySettings, setLoyaltySettings] = useState<LoyaltySettings | null>(
    null,
  );
  const [customerLoyaltyBalance, setCustomerLoyaltyBalance] = useState<number>(0);
  const [loyaltyPointsToRedeem, setLoyaltyPointsToRedeem] = useState<string>('');

  const loadWorkspaceContext = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      setCustomers([]);
      setProductResults([]);
      return;
    }

    setIsAuthenticated(true);
    try {
      const [myBiz, overview, custResp, prodResp, rulesResp, loyaltyResp] =
        await Promise.all([
          fetchMyBusinesses().catch(() => []),
          fetchDashboardOverview('7d', targetBranchId).catch(() => null),
          listParties({ type: 'CUSTOMER', limit: 100 }).catch(() => ({
            items: [],
            total: 0,
            page: 1,
            limit: 100,
            totalPages: 0,
          })),
          listProducts({ isActive: true, limit: 20 }).catch(() => ({
            items: [],
            total: 0,
            page: 1,
            limit: 20,
            totalPages: 0,
          })),
          listDiscountRules({ isActive: true }).catch(() => []),
          getLoyaltySettings().catch(() => null),
        ]);

      setBusinesses(myBiz);
      setCustomers(custResp.items);
      setProductResults(prodResp.items);
      setDiscountRules(rulesResp);
      setLoyaltySettings(loyaltyResp);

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
    void loadWorkspaceContext(branchId);
  }, [loadWorkspaceContext, branchId]);

  // TopBar global search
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

  // Product search debounce
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    setProductSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const resp = await listProducts({
          search: productQuery.trim() || undefined,
          isActive: true,
          limit: 20,
        });
        if (!cancelled) {
          setProductResults(resp.items);
        }
      } catch {
        if (!cancelled) {
          setProductResults([]);
        }
      } finally {
        if (!cancelled) {
          setProductSearchLoading(false);
        }
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [productQuery, isAuthenticated]);

  // Close product dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchDropdownRef.current &&
        !searchDropdownRef.current.contains(e.target as Node)
      ) {
        setProductDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const maxRedeemablePoints = useMemo(() => {
    if (!loyaltySettings?.isEnabled || !customerId) return 0;
    const cap = loyaltySettings.maxRedemptionPerInvoicePoints;
    if (cap != null && cap > 0) {
      return Math.min(customerLoyaltyBalance, cap);
    }
    return customerLoyaltyBalance;
  }, [loyaltySettings, customerId, customerLoyaltyBalance]);

  const parsedLoyaltyRedeemPoints = useMemo(() => {
    if (!loyaltySettings?.isEnabled || !customerId) return 0;
    const raw = Number.parseInt(loyaltyPointsToRedeem, 10);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(raw, maxRedeemablePoints);
  }, [loyaltySettings, customerId, loyaltyPointsToRedeem, maxRedeemablePoints]);

  const loyaltyDiscountCurrency = useMemo(() => {
    if (!loyaltySettings?.isEnabled || parsedLoyaltyRedeemPoints <= 0) return 0;
    const ptVal = Number.parseFloat(loyaltySettings.pointValueInCurrency) || 0;
    return Math.round((parsedLoyaltyRedeemPoints * ptVal + Number.EPSILON) * 100) / 100;
  }, [loyaltySettings, parsedLoyaltyRedeemPoints]);

  const summary = useMemo(
    () =>
      computeDraftSummary(
        items,
        invoiceDiscount,
        gstType,
        paymentMode,
        paidAmount,
        paidAmountTouched,
        loyaltyDiscountCurrency,
      ),
    [
      items,
      invoiceDiscount,
      gstType,
      paymentMode,
      paidAmount,
      paidAmountTouched,
      loyaltyDiscountCurrency,
    ],
  );

  const estimatedLoyaltyEarned = useMemo(() => {
    if (!loyaltySettings?.isEnabled || !customerId || summary.grandTotal <= 0) {
      return 0;
    }
    const perPoint = Number.parseFloat(loyaltySettings.earnAmountPerPoint) || 0;
    if (perPoint <= 0) return 0;
    const ptsPerUnit = loyaltySettings.pointsPerUnit || 1;
    return Math.floor(summary.grandTotal / perPoint) * ptsPerUnit;
  }, [loyaltySettings, customerId, summary.grandTotal]);

  // M18: Load customer loyalty balance & re-resolve effective prices when customer changes
  useEffect(() => {
    if (!isAuthenticated || !customerId) {
      setCustomerLoyaltyBalance(0);
      setLoyaltyPointsToRedeem('');
      setActiveTierName(null);
      return;
    }
    let cancelled = false;
    if (loyaltySettings?.isEnabled) {
      void getCustomerLoyaltyDetail(customerId)
        .then((detail) => {
          if (!cancelled) {
            setCustomerLoyaltyBalance(detail.customer.loyaltyPointsBalance ?? 0);
          }
        })
        .catch(() => {
          if (!cancelled) setCustomerLoyaltyBalance(0);
        });
    } else {
      setCustomerLoyaltyBalance(0);
    }

    const currentProductIds = items.map((i) => i.productId);
    if (currentProductIds.length > 0) {
      void resolveEffectivePricing({
        customerId,
        productIds: currentProductIds,
      })
        .then((res) => {
          if (cancelled) return;
          setActiveTierName(res.tierName ?? null);
          const byProduct = new Map(res.items.map((r) => [r.productId, r]));
          setItems((prev) =>
            prev.map((item) => {
              const resolved = byProduct.get(item.productId);
              if (!resolved) return item;
              return {
                ...item,
                unitPrice: resolved.effectivePrice,
                pricingSource: resolved.source,
                pricingTierName: resolved.tierName ?? res.tierName ?? null,
              };
            }),
          );
        })
        .catch(() => {});
    } else {
      void resolveEffectivePricing({
        customerId,
        productIds: [],
      })
        .then((res) => {
          if (!cancelled) setActiveTierName(res.tierName ?? null);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, customerId, loyaltySettings?.isEnabled]);

  // M18: Evaluate discounts preview
  useEffect(() => {
    if (!isAuthenticated || items.length === 0) {
      setDiscountEval(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await evaluateDiscounts({
          customerId: customerId || null,
          discountRuleId: selectedDiscountRuleId || null,
          manualInvoiceDiscount: Number.parseFloat(invoiceDiscount) || 0,
          discountReason: discountReason.trim() || null,
          subtotal: summary.subtotal,
          items: items.map((i) => ({
            productId: i.productId,
            quantity: Number.parseFloat(i.quantity) || 0,
            unitPrice: Number.parseFloat(i.unitPrice) || 0,
            discountAmount: Number.parseFloat(i.discountAmount) || 0,
          })),
        });
        if (!cancelled) setDiscountEval(res);
      } catch {
        if (!cancelled) setDiscountEval(null);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isAuthenticated,
    customerId,
    selectedDiscountRuleId,
    invoiceDiscount,
    discountReason,
    summary.subtotal,
    items,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !customerId) {
      setCreditCheck(null);
      setOverrideCreditLimit(false);
      setCreditOverrideReason('');
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCreditCheckLoading(true);
      try {
        const resp = await checkCustomerCredit(customerId, {
          proposedCreditAmount: Math.max(0, summary.balanceDue).toFixed(2),
          branchId,
        });
        if (!cancelled) {
          setCreditCheck(resp);
        }
      } catch {
        if (!cancelled) {
          setCreditCheck(null);
        }
      } finally {
        if (!cancelled) {
          setCreditCheckLoading(false);
        }
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated, customerId, summary.balanceDue, branchId]);

  const addProductToCart = useCallback(
    (product: ProductRecord) => {
      setError(null);
      setItems((prev) => {
        const existingIdx = prev.findIndex((i) => i.productId === product.id);
        if (existingIdx >= 0) {
          const next = [...prev];
          const currentQty = Number.parseFloat(next[existingIdx].quantity) || 0;
          next[existingIdx] = {
            ...next[existingIdx],
            quantity: String(currentQty + 1),
          };
          return next;
        }
        return [
          ...prev,
          {
            productId: product.id,
            sku: product.sku,
            name: product.name,
            hsnCode: product.hsnCode,
            unit: product.unit || 'PCS',
            availableStock: Number.parseFloat(product.stockQty) || 0,
            quantity: '1',
            unitPrice: product.salePrice,
            baseUnitPrice: product.salePrice,
            pricingSource: 'BASE_PRICE',
            pricingTierName: activeTierName,
            discountAmount: '0.00',
            taxRate: product.taxRate || '0.00',
          },
        ];
      });
      if (isAuthenticated) {
        void resolveEffectivePricing({
          customerId: customerId || null,
          productIds: [product.id],
        })
          .then((res) => {
            if (res.tierName) setActiveTierName(res.tierName);
            const match = res.items.find((r) => r.productId === product.id);
            if (!match) return;
            setItems((prev) =>
              prev.map((item) =>
                item.productId === product.id
                  ? {
                      ...item,
                      unitPrice: match.effectivePrice,
                      pricingSource: match.source,
                      pricingTierName: match.tierName ?? res.tierName ?? null,
                    }
                  : item,
              ),
            );
          })
          .catch(() => {});
      }
      setProductQuery('');
      setProductDropdownOpen(false);
      skuInputRef.current?.focus();
    },
    [isAuthenticated, customerId, activeTierName],
  );

  const handleProductSearchKeyDown = async (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const query = productQuery.trim();
    if (!query || !isAuthenticated) return;

    const normalized = query.toLowerCase();
    const exactLocal = productResults.find(
      (p) =>
        p.sku.toLowerCase() === normalized ||
        (p.hsnCode && p.hsnCode.toLowerCase() === normalized),
    );
    if (exactLocal) {
      addProductToCart(exactLocal);
      return;
    }

    if (productResults.length === 1) {
      addProductToCart(productResults[0]);
      return;
    }

    // Fallback live lookup for barcode/SKU scanner fast enter
    try {
      const resp = await listProducts({ search: query, isActive: true, limit: 10 });
      const exactRemote = resp.items.find(
        (p) =>
          p.sku.toLowerCase() === normalized ||
          (p.hsnCode && p.hsnCode.toLowerCase() === normalized),
      );
      if (exactRemote) {
        addProductToCart(exactRemote);
      } else if (resp.items.length === 1) {
        addProductToCart(resp.items[0]);
      } else {
        setProductResults(resp.items);
        setProductDropdownOpen(true);
      }
    } catch {
      // Ignore transient search error
    }
  };

  const updateLineField = (
    productId: string,
    field: 'quantity' | 'unitPrice' | 'discountAmount' | 'taxRate',
    value: string,
  ) => {
    setItems((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, [field]: value } : item,
      ),
    );
  };

  const stepLineQuantity = (productId: string, delta: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const current = Number.parseFloat(item.quantity) || 0;
        const next = Math.max(1, current + delta);
        return { ...item, quantity: String(next) };
      }),
    );
  };

  const removeLine = (productId: string) => {
    setItems((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handlePaymentModeChange = (mode: PaymentMode) => {
    setPaymentMode(mode);
    if (!paidAmountTouched) {
      setPaidAmount(mode === 'CREDIT' ? '0.00' : '');
    }
  };

  const resetDraft = () => {
    setItems([]);
    setCustomerId('');
    setGstType('INTRA_STATE');
    setInvoiceDiscount('0.00');
    setPaymentMode('CASH');
    setPaidAmount('');
    setPaidAmountTouched(false);
    setDueDate('');
    setNotes('');
    setError(null);
    setNotice(null);
    setCreatedInvoice(null);
    setOverrideCreditLimit(false);
    setCreditOverrideReason('');
    setSelectedDiscountRuleId('');
    setDiscountReason('');
    setDiscountEval(null);
    setLoyaltyPointsToRedeem('');
    setActiveTierName(null);
    setIdempotencyKey(generateIdempotencyKey());
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }

    if (items.length === 0) {
      setError('Add at least one product to create an invoice.');
      return;
    }

    for (const item of items) {
      const qty = Number.parseFloat(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(`Quantity for ${item.name} must be greater than 0.`);
        return;
      }
      const price = Number.parseFloat(item.unitPrice);
      if (!Number.isFinite(price) || price < 0) {
        setError(`Unit price for ${item.name} must be a valid amount.`);
        return;
      }
    }

    if (
      customerId &&
      summary.balanceDue > 0 &&
      creditCheck?.exceedsLimit &&
      creditCheck.blockEnabled
    ) {
      if (!overrideCreditLimit) {
        setError(
          'Customer credit limit exceeded. Enable Authorized Credit Override and enter a reason to proceed.',
        );
        return;
      }
      if (!creditOverrideReason.trim()) {
        setError('Please provide a reason for the credit limit override.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const normalizedDiscount = Number.parseFloat(invoiceDiscount);
      const safeInvoiceDiscount =
        Number.isFinite(normalizedDiscount) && normalizedDiscount > 0
          ? normalizedDiscount.toFixed(2)
          : '0.00';

      let payloadPaidAmount: string | null | undefined = undefined;
      if (paidAmountTouched && paidAmount.trim() !== '') {
        const parsedPaid = Number.parseFloat(paidAmount);
        if (!Number.isFinite(parsedPaid) || parsedPaid < 0) {
          setError('Paid amount must be a valid non-negative number.');
          setSubmitting(false);
          return;
        }
        payloadPaidAmount = parsedPaid.toFixed(2);
      } else if (paymentMode === 'CREDIT') {
        payloadPaidAmount = '0.00';
      }

      const invoice = await createSalesInvoice(
        {
          customerId: customerId || null,
          branchId: branchId || null,
          paymentMode,
          paidAmount: payloadPaidAmount,
          invoiceDiscount: safeInvoiceDiscount,
          discountRuleId: selectedDiscountRuleId || null,
          discountReason: discountReason.trim() || null,
          loyaltyPointsToRedeem:
            parsedLoyaltyRedeemPoints > 0 ? parsedLoyaltyRedeemPoints : undefined,
          gstType,
          dueDate: dueDate ? new Date(dueDate).toISOString() : null,
          notes: notes.trim() || null,
          creditOverrideReason:
            overrideCreditLimit && creditOverrideReason.trim()
              ? creditOverrideReason.trim()
              : undefined,
          items: items.map((item) => ({
            productId: item.productId,
            quantity: Number.parseFloat(item.quantity).toFixed(3),
            unitPrice: Number.parseFloat(item.unitPrice).toFixed(2),
            discountAmount: (
              Number.isFinite(Number.parseFloat(item.discountAmount)) &&
              Number.parseFloat(item.discountAmount) > 0
                ? Number.parseFloat(item.discountAmount)
                : 0
            ).toFixed(2),
            taxRate: (
              Number.isFinite(Number.parseFloat(item.taxRate)) &&
              Number.parseFloat(item.taxRate) >= 0
                ? Number.parseFloat(item.taxRate)
                : 0
            ).toFixed(2),
            description: item.name,
          })),
        },
        idempotencyKey,
      );

      setCreatedInvoice(invoice);
      void loadWorkspaceContext(branchId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create sales invoice.',
      );
    } finally {
      setSubmitting(false);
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
    setBranchId(undefined);
    void loadWorkspaceContext(undefined);
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setCustomers([]);
    setProductResults([]);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Sales & Billing"
        onSelectNav={(label) => {
          if (label === 'Sales & Billing') router.push('/sales');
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
          onPrint={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          onBellClick={() =>
            setNotice(
              alertCount > 0
                ? `${alertCount} active business alert${alertCount === 1 ? '' : 's'} require attention.`
                : 'No pending stock or payment alerts.',
            )
          }
          onHelpClick={() =>
            setNotice('Tip: Scan a barcode or type an exact SKU and press Enter to add items instantly.')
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
          {/* Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Link
                  href="/sales"
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-[#F97316]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Sales &amp; Billing</span>
                </Link>
                <span>/</span>
                <span className="text-slate-900">New Sale</span>
              </div>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                New Sales Invoice
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/sales/documents"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-[#F97316] hover:text-[#F97316]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Quotes &amp; Challans</span>
              </Link>
              <Link
                href="/sales/pos"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#121212] bg-[#121212] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
              >
                <Barcode className="h-3.5 w-3.5 text-[#F97316]" />
                <span>POS Quick Billing</span>
              </Link>
              <Link
                href="/sales"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>Sales History</span>
              </Link>
              {items.length > 0 && !createdInvoice && (
                <button
                  type="button"
                  onClick={resetDraft}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Clear Draft</span>
                </button>
              )}
            </div>
          </div>

          {/* Unauthenticated Banner */}
          {!isAuthenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to create live GST invoices,
                  deduct inventory stock, and print receipts.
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

          {/* Success Screen */}
          {createdInvoice ? (
            <Card className="mx-auto max-w-2xl border border-[#E5E7EB] bg-white p-6 shadow-xs">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#ECFDF5] text-[#15803D]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-lg font-bold text-slate-900">
                  Invoice Created Successfully
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Invoice{' '}
                  <span className="font-semibold text-slate-900">
                    {createdInvoice.invoiceNumber}
                  </span>{' '}
                  for{' '}
                  <span className="font-medium text-slate-800">
                    {createdInvoice.customer.name}
                  </span>
                </p>
                <span
                  className={`mt-2 inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                    INVOICE_STATUS_STYLES[createdInvoice.status].badgeClass
                  }`}
                >
                  {INVOICE_STATUS_STYLES[createdInvoice.status].label} ·{' '}
                  {getPaymentModeLabel(createdInvoice.paymentMode)}
                </span>
              </div>

              <div className="mt-6 grid grid-cols-2 gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Grand Total</p>
                  <p className="tabular-nums mt-0.5 text-base font-bold text-slate-900">
                    {formatINRDisplay(createdInvoice.totalAmount)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Paid Amount</p>
                  <p className="tabular-nums mt-0.5 text-base font-bold text-[#15803D]">
                    {formatINRDisplay(createdInvoice.paidAmount)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Balance Due</p>
                  <p className="tabular-nums mt-0.5 text-base font-bold text-[#B45309]">
                    {formatINRDisplay(createdInvoice.balanceDue)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Change</p>
                  <p className="tabular-nums mt-0.5 text-base font-bold text-slate-700">
                    {formatINRDisplay(createdInvoice.changeAmount ?? '0.00')}
                  </p>
                </div>
              </div>

              {(createdInvoice.pricingTierNameSnapshot ||
                (createdInvoice.loyaltyPointsRedeemed ?? 0) > 0 ||
                (createdInvoice.loyaltyPointsEarned ?? 0) > 0) && (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
                  {createdInvoice.pricingTierNameSnapshot && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-2.5 py-0.5 font-medium text-[#C2410C]">
                      <Tag className="h-3 w-3" />
                      Tier: {createdInvoice.pricingTierNameSnapshot}
                    </span>
                  )}
                  {(createdInvoice.loyaltyPointsRedeemed ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-0.5 font-medium text-[#B45309]">
                      <Award className="h-3 w-3" />
                      Redeemed {createdInvoice.loyaltyPointsRedeemed} pts (-
                      {formatINRDisplay(
                        createdInvoice.loyaltyDiscountAmount ?? '0',
                      )}
                      )
                    </span>
                  )}
                  {(createdInvoice.loyaltyPointsEarned ?? 0) > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#ECFDF5] px-2.5 py-0.5 font-medium text-[#15803D]">
                      <Award className="h-3 w-3" />+
                      {createdInvoice.loyaltyPointsEarned} pts earned
                    </span>
                  )}
                </div>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <Link
                  href={`/sales/${createdInvoice.id}?format=a4`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>View &amp; Print A4</span>
                </Link>
                <Link
                  href={`/sales/${createdInvoice.id}?format=thermal`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>Print Thermal Receipt</span>
                </Link>
                <button
                  type="button"
                  onClick={resetDraft}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Bill</span>
                </button>
                <Link
                  href="/sales"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <span>Sales History</span>
                </Link>
              </div>
            </Card>
          ) : (
            <form
              onSubmit={handleCreateInvoice}
              className="grid gap-5 lg:grid-cols-12"
            >
              {/* Left Column: Customer, Product Quick-Add, Line Items */}
              <div className="space-y-4 lg:col-span-8">
                {/* Customer & GST Card */}
                <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="sale-customer"
                        className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                      >
                        <User className="h-3.5 w-3.5 text-[#F97316]" />
                        <span>Customer</span>
                      </label>
                      <select
                        id="sale-customer"
                        value={customerId}
                        onChange={(e) => setCustomerId(e.target.value)}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                      >
                        <option value="">Walk-In Customer</option>
                        {customers
                          .filter((c) => c.name !== 'Walk-In Customer')
                          .map((cust) => (
                            <option key={cust.id} value={cust.id}>
                              {cust.name}
                              {cust.phone ? ` (${cust.phone})` : ''}
                            </option>
                          ))}
                      </select>
                      {(activeTierName ||
                        (customerId && loyaltySettings?.isEnabled)) && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                          {activeTierName && (
                            <span
                              data-testid="customer-tier-badge"
                              className="inline-flex items-center gap-1 rounded-full border border-[#FED7AA] bg-[#FFF7ED] px-2 py-0.5 font-semibold text-[#C2410C]"
                            >
                              <Tag className="h-3 w-3" />
                              Tier: {activeTierName}
                            </span>
                          )}
                          {customerId && loyaltySettings?.isEnabled && (
                            <span
                              data-testid="customer-loyalty-balance"
                              className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#ECFDF5] px-2 py-0.5 font-semibold text-[#15803D]"
                            >
                              <Award className="h-3 w-3" />
                              Loyalty Points Balance:{' '}
                              {customerLoyaltyBalance.toLocaleString('en-IN')} pts
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                        GST Supply Type
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setGstType('INTRA_STATE')}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                            gstType === 'INTRA_STATE'
                              ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C]'
                              : 'border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Intra-State (CGST+SGST)
                        </button>
                        <button
                          type="button"
                          onClick={() => setGstType('INTER_STATE')}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                            gstType === 'INTER_STATE'
                              ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C]'
                              : 'border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Inter-State (IGST)
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Customer Credit Availability Badge & Banners */}
                  {customerId && (creditCheckLoading || creditCheck) && (
                    <div className="mt-3 space-y-2.5 border-t border-[#E5E7EB] pt-3">
                      {creditCheckLoading && !creditCheck ? (
                        <p className="text-xs text-slate-500">
                          Checking customer credit availability...
                        </p>
                      ) : creditCheck ? (
                        <>
                          <div
                            data-testid="customer-credit-badge"
                            className="flex flex-wrap items-center gap-3 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2 text-xs"
                          >
                            <span className="text-slate-600">
                              Credit Limit:{' '}
                              <strong className="tabular-nums text-slate-900">
                                {creditCheck.isUnlimited
                                  ? 'Unlimited'
                                  : formatINRDisplay(
                                      creditCheck.creditLimit ?? '0',
                                    )}
                              </strong>
                            </span>
                            <span className="text-slate-300">|</span>
                            <span className="text-slate-600">
                              Current Exposure:{' '}
                              <strong className="tabular-nums text-slate-900">
                                {formatINRDisplay(creditCheck.currentExposure)}
                              </strong>
                            </span>
                            <span className="text-slate-300">|</span>
                            <span className="text-slate-600">
                              Available Credit:{' '}
                              <strong
                                className={`tabular-nums ${
                                  creditCheck.exceedsLimit
                                    ? 'text-[#DC2626]'
                                    : 'text-[#15803D]'
                                }`}
                              >
                                {creditCheck.isUnlimited ||
                                creditCheck.availableCredit === null
                                  ? 'Unlimited'
                                  : formatINRDisplay(creditCheck.availableCredit)}
                              </strong>
                            </span>
                          </div>

                          {creditCheck.exceedsWarningThreshold &&
                            !creditCheck.exceedsLimit && (
                              <div
                                data-testid="credit-warning-banner"
                                className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#92400E]"
                              >
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                                <span>
                                  {creditCheck.message ||
                                    `Customer is approaching credit limit (${creditCheck.utilizationPercent?.toFixed(0) ?? ''}% projected utilization).`}
                                </span>
                              </div>
                            )}

                          {creditCheck.exceedsLimit && (
                            <div
                              data-testid="credit-blocking-banner"
                              className="space-y-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]"
                            >
                              <div className="flex items-start gap-2">
                                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                                <div>
                                  <p className="font-semibold">
                                    Credit Limit Exceeded
                                  </p>
                                  <p className="mt-0.5">
                                    {creditCheck.message ||
                                      `Projected exposure (${formatINRDisplay(creditCheck.projectedExposure)}) exceeds credit limit (${formatINRDisplay(creditCheck.creditLimit ?? '0')}).`}
                                  </p>
                                </div>
                              </div>

                              <div className="rounded-md border border-[#FECACA] bg-white p-2.5 text-slate-800">
                                <div className="flex items-center gap-2">
                                  <input
                                    id="sale-credit-override-checkbox"
                                    type="checkbox"
                                    checked={overrideCreditLimit}
                                    onChange={(e) =>
                                      setOverrideCreditLimit(e.target.checked)
                                    }
                                    className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                                  />
                                  <label
                                    htmlFor="sale-credit-override-checkbox"
                                    className="text-xs font-semibold text-slate-900"
                                  >
                                    Authorized Credit Override
                                  </label>
                                </div>
                                {overrideCreditLimit && (
                                  <div className="mt-2">
                                    <label
                                      htmlFor="sale-credit-override-reason"
                                      className="mb-1 block text-[11px] font-medium text-slate-600"
                                    >
                                      Override Reason (Required)
                                    </label>
                                    <input
                                      id="sale-credit-override-reason"
                                      type="text"
                                      value={creditOverrideReason}
                                      onChange={(e) =>
                                        setCreditOverrideReason(e.target.value)
                                      }
                                      placeholder="e.g. Approved by manager for regular client"
                                      className="w-full rounded-md border border-[#E5E7EB] px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      ) : null}
                    </div>
                  )}
                </Card>

                {/* Product Search & SKU/Barcode Quick-Add */}
                <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
                  <label
                    htmlFor="sale-product-search"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                  >
                    <Barcode className="h-3.5 w-3.5 text-[#F97316]" />
                    <span>Add Product by Name, SKU, or Barcode</span>
                  </label>
                  <div ref={searchDropdownRef} className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={skuInputRef}
                      id="sale-product-search"
                      type="text"
                      value={productQuery}
                      onChange={(e) => {
                        setProductQuery(e.target.value);
                        setProductDropdownOpen(true);
                      }}
                      onFocus={() => setProductDropdownOpen(true)}
                      onKeyDown={handleProductSearchKeyDown}
                      placeholder="Scan barcode, type SKU or product name, press Enter to add..."
                      className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
                    />

                    {productDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white shadow-lg">
                        {!isAuthenticated ? (
                          <div className="px-4 py-3 text-xs text-slate-500">
                            Sign in to search live inventory products.
                          </div>
                        ) : productSearchLoading ? (
                          <div className="flex items-center gap-2 px-4 py-3 text-xs text-slate-500">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Searching products...</span>
                          </div>
                        ) : productResults.length === 0 ? (
                          <div className="px-4 py-3 text-xs text-slate-500">
                            No matching products found.
                          </div>
                        ) : (
                          <ul className="divide-y divide-[#E5E7EB]">
                            {productResults.map((prod) => (
                              <li key={prod.id}>
                                <button
                                  type="button"
                                  onClick={() => addProductToCart(prod)}
                                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#FFF7ED]"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-slate-900">
                                      {prod.name}
                                    </p>
                                    <p className="truncate text-xs text-slate-500">
                                      SKU: {prod.sku} · Stock:{' '}
                                      <span className="tabular-nums font-medium text-slate-700">
                                        {formatQty(prod.stockQty)} {prod.unit}
                                      </span>{' '}
                                      · GST {Number.parseFloat(prod.taxRate)}%
                                    </p>
                                  </div>
                                  <div className="shrink-0 text-right">
                                    <p className="tabular-nums text-sm font-bold text-slate-900">
                                      {formatINRDisplay(prod.salePrice)}
                                    </p>
                                    <span className="text-[11px] font-medium text-[#F97316]">
                                      + Add
                                    </span>
                                  </div>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </Card>

                {/* Line Items Table / Cards */}
                <Card className="overflow-hidden border border-[#E5E7EB] bg-white shadow-xs">
                  <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
                    <h2 className="text-sm font-semibold text-slate-900">
                      Bill Items ({items.length})
                    </h2>
                    <span className="text-xs text-slate-500">
                      Prices &amp; taxes in INR (₹)
                    </span>
                  </div>

                  {items.length === 0 ? (
                    <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                        <Package className="h-5 w-5" />
                      </div>
                      <p className="mt-3 text-sm font-semibold text-slate-800">
                        No items added yet
                      </p>
                      <p className="mt-1 max-w-xs text-xs text-slate-500">
                        Use the product search bar above to scan a barcode or pick
                        products from inventory.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Desktop Table */}
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                            <tr>
                              <th className="px-4 py-2.5">Product</th>
                              <th className="px-2 py-2.5 text-center">Qty</th>
                              <th className="px-2 py-2.5 text-right">Rate (₹)</th>
                              <th className="px-2 py-2.5 text-right">Disc (₹)</th>
                              <th className="px-2 py-2.5 text-right">GST %</th>
                              <th className="px-4 py-2.5 text-right">Line Total</th>
                              <th className="px-2 py-2.5 text-center">
                                <span className="sr-only">Remove</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E5E7EB]">
                            {items.map((item, idx) => {
                              const computed = summary.lines[idx];
                              return (
                                <tr key={item.productId} className="hover:bg-slate-50/70">
                                  <td className="px-4 py-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="font-semibold text-slate-900">
                                        {item.name}
                                      </p>
                                      {item.pricingSource === 'CUSTOMER_PRODUCT' && (
                                        <span className="rounded bg-[#FFF7ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                                          Custom Price
                                        </span>
                                      )}
                                      {(item.pricingSource === 'TIER_PRODUCT' ||
                                        item.pricingSource === 'TIER_DEFAULT') && (
                                        <span className="rounded bg-[#FFF7ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                                          Tier: {item.pricingTierName || activeTierName || 'Applied'}
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-slate-500">
                                      SKU: {item.sku} · Avail:{' '}
                                      <span className="tabular-nums font-medium">
                                        {formatQty(item.availableStock)} {item.unit}
                                      </span>
                                    </p>
                                  </td>
                                  <td className="px-2 py-3">
                                    <div className="mx-auto inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white">
                                      <button
                                        type="button"
                                        onClick={() => stepLineQuantity(item.productId, -1)}
                                        aria-label={`Decrease quantity for ${item.name}`}
                                        className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                                      >
                                        <Minus className="h-3 w-3" />
                                      </button>
                                      <input
                                        type="number"
                                        min="0.001"
                                        step="any"
                                        aria-label={`Quantity for ${item.name}`}
                                        value={item.quantity}
                                        onChange={(e) =>
                                          updateLineField(
                                            item.productId,
                                            'quantity',
                                            e.target.value,
                                          )
                                        }
                                        className="tabular-nums w-14 border-x border-[#E5E7EB] py-1 text-center text-xs font-semibold text-slate-900 focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => stepLineQuantity(item.productId, 1)}
                                        aria-label={`Increase quantity for ${item.name}`}
                                        className="px-2 py-1 text-slate-600 hover:bg-slate-100"
                                      >
                                        <Plus className="h-3 w-3" />
                                      </button>
                                    </div>
                                  </td>
                                  <td className="px-2 py-3 text-right">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      aria-label={`Unit price for ${item.name}`}
                                      value={item.unitPrice}
                                      onChange={(e) =>
                                        updateLineField(
                                          item.productId,
                                          'unitPrice',
                                          e.target.value,
                                        )
                                      }
                                      className="tabular-nums w-24 rounded-md border border-[#E5E7EB] px-2 py-1 text-right text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-3 text-right">
                                    <input
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      aria-label={`Discount for ${item.name}`}
                                      value={item.discountAmount}
                                      onChange={(e) =>
                                        updateLineField(
                                          item.productId,
                                          'discountAmount',
                                          e.target.value,
                                        )
                                      }
                                      className="tabular-nums w-20 rounded-md border border-[#E5E7EB] px-2 py-1 text-right text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-3 text-right">
                                    <input
                                      type="number"
                                      min="0"
                                      max="100"
                                      step="0.01"
                                      aria-label={`GST rate for ${item.name}`}
                                      value={item.taxRate}
                                      onChange={(e) =>
                                        updateLineField(
                                          item.productId,
                                          'taxRate',
                                          e.target.value,
                                        )
                                      }
                                      className="tabular-nums w-16 rounded-md border border-[#E5E7EB] px-2 py-1 text-right text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                                    />
                                  </td>
                                  <td className="tabular-nums px-4 py-3 text-right font-bold text-slate-900">
                                    {formatINRDisplay(computed?.lineTotal ?? 0)}
                                  </td>
                                  <td className="px-2 py-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => removeLine(item.productId)}
                                      aria-label={`Remove ${item.name}`}
                                      className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-[#DC2626]"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Mobile Item Cards */}
                      <div className="divide-y divide-[#E5E7EB] md:hidden">
                        {items.map((item, idx) => {
                          const computed = summary.lines[idx];
                          return (
                            <div key={item.productId} className="space-y-3 p-4">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="truncate text-sm font-semibold text-slate-900">
                                      {item.name}
                                    </p>
                                    {item.pricingSource === 'CUSTOMER_PRODUCT' && (
                                      <span className="rounded bg-[#FFF7ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                                        Custom Price
                                      </span>
                                    )}
                                    {(item.pricingSource === 'TIER_PRODUCT' ||
                                      item.pricingSource === 'TIER_DEFAULT') && (
                                      <span className="rounded bg-[#FFF7ED] px-1.5 py-0.5 text-[10px] font-semibold text-[#C2410C]">
                                        Tier: {item.pricingTierName || activeTierName || 'Applied'}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500">
                                    SKU: {item.sku} · Stock: {formatQty(item.availableStock)}{' '}
                                    {item.unit}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeLine(item.productId)}
                                  aria-label={`Remove ${item.name}`}
                                  className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5 text-xs">
                                <div>
                                  <span className="text-[11px] text-slate-500">Qty</span>
                                  <div className="mt-1 flex items-center rounded-lg border border-[#E5E7EB]">
                                    <button
                                      type="button"
                                      onClick={() => stepLineQuantity(item.productId, -1)}
                                      className="px-2.5 py-1.5 text-slate-600"
                                    >
                                      <Minus className="h-3 w-3" />
                                    </button>
                                    <input
                                      type="number"
                                      min="0.001"
                                      step="any"
                                      value={item.quantity}
                                      onChange={(e) =>
                                        updateLineField(
                                          item.productId,
                                          'quantity',
                                          e.target.value,
                                        )
                                      }
                                      className="tabular-nums w-full border-x border-[#E5E7EB] py-1 text-center font-semibold"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => stepLineQuantity(item.productId, 1)}
                                      className="px-2.5 py-1.5 text-slate-600"
                                    >
                                      <Plus className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>

                                <div>
                                  <span className="text-[11px] text-slate-500">Rate (₹)</span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={item.unitPrice}
                                    onChange={(e) =>
                                      updateLineField(
                                        item.productId,
                                        'unitPrice',
                                        e.target.value,
                                      )
                                    }
                                    className="tabular-nums mt-1 w-full rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-right"
                                  />
                                </div>

                                <div>
                                  <span className="text-[11px] text-slate-500">
                                    Discount (₹)
                                  </span>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={item.discountAmount}
                                    onChange={(e) =>
                                      updateLineField(
                                        item.productId,
                                        'discountAmount',
                                        e.target.value,
                                      )
                                    }
                                    className="tabular-nums mt-1 w-full rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-right"
                                  />
                                </div>

                                <div>
                                  <span className="text-[11px] text-slate-500">GST %</span>
                                  <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    step="0.01"
                                    value={item.taxRate}
                                    onChange={(e) =>
                                      updateLineField(
                                        item.productId,
                                        'taxRate',
                                        e.target.value,
                                      )
                                    }
                                    className="tabular-nums mt-1 w-full rounded-lg border border-[#E5E7EB] px-2.5 py-1.5 text-right"
                                  />
                                </div>
                              </div>

                              <div className="flex items-center justify-between border-t border-dashed border-[#E5E7EB] pt-2 text-xs">
                                <span className="text-slate-500">Line Total</span>
                                <span className="tabular-nums font-bold text-slate-900">
                                  {formatINRDisplay(computed?.lineTotal ?? 0)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </Card>

                {/* Optional Notes & Due Date */}
                <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="sale-due-date"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        Due Date (Optional)
                      </label>
                      <input
                        id="sale-due-date"
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="sale-notes"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        Invoice Notes (Optional)
                      </label>
                      <input
                        id="sale-notes"
                        type="text"
                        maxLength={1000}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="e.g. Counter sale, delivery instructions..."
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>
                  </div>
                </Card>
              </div>

              {/* Right Column: Billing Summary & Payment Panel */}
              <div className="space-y-4 lg:col-span-4">
                <Card className="sticky top-20 border border-[#E5E7EB] bg-white p-4 shadow-xs">
                  <h2 className="text-sm font-bold text-slate-900">
                    Billing Summary &amp; Payment
                  </h2>

                  <div className="mt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="tabular-nums font-medium text-slate-900">
                        {formatINRDisplay(summary.subtotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-slate-600">
                      <span>Item Discounts</span>
                      <span className="tabular-nums font-medium text-slate-700">
                        -{formatINRDisplay(summary.itemDiscountTotal)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-slate-600">
                      <label htmlFor="sale-invoice-discount">Invoice Discount (₹)</label>
                      <input
                        id="sale-invoice-discount"
                        type="number"
                        min="0"
                        step="0.01"
                        value={invoiceDiscount}
                        onChange={(e) => setInvoiceDiscount(e.target.value)}
                        className="tabular-nums w-24 rounded-md border border-[#E5E7EB] px-2 py-1 text-right text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>

                    {/* M18: Discount Rule Selector & Reason */}
                    {discountRules.length > 0 && (
                      <div className="space-y-1.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-2.5">
                        <label
                          htmlFor="sale-discount-rule"
                          className="flex items-center gap-1 text-[11px] font-semibold text-slate-700"
                        >
                          <Percent className="h-3 w-3 text-[#EA580C]" />
                          <span>Discount Rule</span>
                        </label>
                        <select
                          id="sale-discount-rule"
                          value={selectedDiscountRuleId}
                          onChange={async (e) => {
                            const ruleId = e.target.value;
                            setSelectedDiscountRuleId(ruleId);
                            if (ruleId && isAuthenticated && items.length > 0) {
                              try {
                                const res = await evaluateDiscounts({
                                  customerId: customerId || null,
                                  discountRuleId: ruleId,
                                  subtotal: summary.subtotal,
                                  items: items.map((i) => ({
                                    productId: i.productId,
                                    quantity: Number.parseFloat(i.quantity) || 0,
                                    unitPrice: Number.parseFloat(i.unitPrice) || 0,
                                    discountAmount:
                                      Number.parseFloat(i.discountAmount) || 0,
                                  })),
                                });
                                setDiscountEval(res);
                                if (res.recommendedInvoiceDiscount) {
                                  setInvoiceDiscount(res.recommendedInvoiceDiscount);
                                }
                              } catch {
                                // ignore transient preview error
                              }
                            }
                          }}
                          className="w-full rounded-md border border-[#E5E7EB] bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                        >
                          <option value="">No rule / Manual discount</option>
                          {discountRules.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name} (
                              {r.valueType === 'PERCENTAGE'
                                ? `${r.value}%`
                                : formatINRDisplay(r.value)}
                              )
                            </option>
                          ))}
                        </select>
                        <input
                          id="sale-discount-reason"
                          type="text"
                          value={discountReason}
                          onChange={(e) => setDiscountReason(e.target.value)}
                          placeholder="Discount reason (if required)"
                          className="w-full rounded-md border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
                        />
                        {discountEval && (
                          <p
                            className={`text-[11px] ${
                              discountEval.eligible === false ||
                              discountEval.blockedReason
                                ? 'text-[#B91C1C]'
                                : 'text-slate-500'
                            }`}
                          >
                            {discountEval.blockedReason
                              ? discountEval.blockedReason
                              : `Max allowed: ${formatINRDisplay(
                                  discountEval.maxAllowedDiscountAmount,
                                )}`}
                          </p>
                        )}
                      </div>
                    )}

                    {/* M18: Loyalty Points Redemption */}
                    {loyaltySettings?.isEnabled && customerId && (
                      <div className="space-y-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-2.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <label
                            htmlFor="sale-loyalty-redeem"
                            className="flex items-center gap-1 font-semibold text-[#15803D]"
                          >
                            <Award className="h-3.5 w-3.5" />
                            <span>Redeem Loyalty Points</span>
                          </label>
                          <span className="tabular-nums font-medium text-[#16A34A]">
                            Avail: {customerLoyaltyBalance} pts (Max:{' '}
                            {maxRedeemablePoints})
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            id="sale-loyalty-redeem"
                            type="number"
                            min="0"
                            max={maxRedeemablePoints}
                            step="1"
                            value={loyaltyPointsToRedeem}
                            onChange={(e) =>
                              setLoyaltyPointsToRedeem(e.target.value)
                            }
                            placeholder="0"
                            className="tabular-nums w-full rounded-md border border-[#BBF7D0] bg-white px-2 py-1 text-right text-xs text-slate-900 focus:border-[#16A34A] focus:outline-none"
                          />
                          {loyaltyDiscountCurrency > 0 && (
                            <span className="tabular-nums shrink-0 text-xs font-semibold text-[#15803D]">
                              -{formatINRDisplay(loyaltyDiscountCurrency)}
                            </span>
                          )}
                        </div>
                        {estimatedLoyaltyEarned > 0 && (
                          <p className="text-[11px] text-[#15803D]">
                            Estimated points earned on this bill:{' '}
                            <strong>+{estimatedLoyaltyEarned} pts</strong>
                          </p>
                        )}
                      </div>
                    )}

                    {summary.loyaltyDiscountAmount > 0 && (
                      <div className="flex items-center justify-between text-[#15803D]">
                        <span>Loyalty Points Deduction</span>
                        <span className="tabular-nums font-semibold">
                          -{formatINRDisplay(summary.loyaltyDiscountAmount)}
                        </span>
                      </div>
                    )}

                    {gstType === 'INTER_STATE' ? (
                      <div className="flex items-center justify-between text-slate-600">
                        <span>IGST</span>
                        <span className="tabular-nums font-medium text-slate-900">
                          {formatINRDisplay(summary.igstAmount)}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-slate-600">
                          <span>CGST</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(summary.cgstAmount)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-slate-600">
                          <span>SGST</span>
                          <span className="tabular-nums font-medium text-slate-900">
                            {formatINRDisplay(summary.sgstAmount)}
                          </span>
                        </div>
                      </>
                    )}

                    <div className="flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-base font-bold text-slate-900">
                      <span>Grand Total</span>
                      <span
                        data-testid="grand-total-amount"
                        className="tabular-nums text-[#F97316]"
                      >
                        {formatINRDisplay(summary.grandTotal)}
                      </span>
                    </div>
                  </div>

                  {/* Payment Mode Buttons */}
                  <div className="mt-3.5">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                      Payment Mode
                    </span>
                    <div className="grid grid-cols-6 gap-1.5">
                      {PAYMENT_MODES.map((m, idx) => {
                        const active = paymentMode === m.value;
                        const spanClass = idx < 3 ? 'col-span-2' : 'col-span-3';
                        return (
                          <button
                            key={m.value}
                            type="button"
                            onClick={() => handlePaymentModeChange(m.value)}
                            className={`${spanClass} whitespace-nowrap rounded-lg border px-2 py-2 text-xs font-semibold transition-colors ${
                              active
                                ? 'border-[#F97316] bg-[#F97316] text-white shadow-xs'
                                : 'border-[#E5E7EB] bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Paid Amount Input */}
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between">
                      <label
                        htmlFor="sale-paid-amount"
                        className="text-xs font-semibold text-slate-700"
                      >
                        Paid / Tendered Amount (₹)
                      </label>
                      {summary.grandTotal > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaidAmount(summary.grandTotal.toFixed(2));
                            setPaidAmountTouched(true);
                          }}
                          className="text-[11px] font-medium text-[#F97316] hover:underline"
                        >
                          Exact ({formatINRDisplay(summary.grandTotal)})
                        </button>
                      )}
                    </div>
                    <input
                      id="sale-paid-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => {
                        setPaidAmount(e.target.value);
                        setPaidAmountTouched(true);
                      }}
                      placeholder={
                        paymentMode === 'CREDIT'
                          ? '0.00'
                          : summary.grandTotal.toFixed(2)
                      }
                      className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-right text-sm font-semibold text-slate-900 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>

                  {/* Balance Due & Change Display */}
                  <div className="mt-4 space-y-1.5 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Effective Paid</span>
                      <span className="tabular-nums font-semibold text-[#15803D]">
                        {formatINRDisplay(summary.effectivePaid)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Balance Due</span>
                      <span className="tabular-nums font-semibold text-[#B45309]">
                        {formatINRDisplay(summary.balanceDue)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600">Change to Return</span>
                      <span className="tabular-nums font-semibold text-slate-900">
                        {formatINRDisplay(summary.changeAmount)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || items.length === 0}
                    className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#F97316] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Creating Invoice...</span>
                      </>
                    ) : (
                      <>
                        <Receipt className="h-4 w-4" />
                        <span>Create Sales Invoice</span>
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
