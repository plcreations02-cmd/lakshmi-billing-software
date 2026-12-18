'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  Barcode,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  HelpCircle,
  Keyboard,
  Loader2,
  LogIn,
  Minus,
  Package,
  PauseCircle,
  Percent,
  Play,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldAlert,
  Split,
  Tag,
  Trash2,
  User,
  UserPlus,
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
  createParty,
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
  type SplitPaymentLine,
} from '@/lib/api-client';
import {
  buildStandaloneReceiptHtml,
  computeDraftSummary,
  formatInvoiceDateTime,
  formatQty,
  generateIdempotencyKey,
  getPaymentModeLabel,
  INVOICE_STATUS_STYLES,
  PAYMENT_MODES,
  type DraftLineItem,
} from '../sales-helpers';
import {
  createSplitPaymentRow,
  extractScanCode,
  isShortcutBlockedTarget,
  loadPosDrafts,
  POS_SHORTCUTS,
  roundCurrency,
  savePosDrafts,
  validateSplitPayments,
  type PosHeldDraft,
  type PosPaymentSelection,
  type SplitPaymentRow,
} from './pos-helpers';

const QUICK_TENDER_AMOUNTS = [500, 1000, 2000] as const;
const SPLIT_MODES: Array<Exclude<PaymentMode, 'CREDIT'>> = [
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
];

export function PosQuickBillingWorkspace() {
  const router = useRouter();
  const scannerInputRef = useRef<HTMLInputElement>(null);
  const customerSelectRef = useRef<HTMLSelectElement>(null);
  const paymentSectionRef = useRef<HTMLDivElement>(null);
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

  // Catalog & Customers
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [customerId, setCustomerId] = useState<string>('');
  const [gstType, setGstType] = useState<GstType>('INTRA_STATE');
  const [quickProducts, setQuickProducts] = useState<ProductRecord[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);

  // Scanner & Product Search
  const [productQuery, setProductQuery] = useState('');
  const [productResults, setProductResults] = useState<ProductRecord[]>([]);
  const [productSearchLoading, setProductSearchLoading] = useState(false);
  const [productDropdownOpen, setProductDropdownOpen] = useState(false);

  // Cart & Selection
  const [items, setItems] = useState<DraftLineItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  // Discounts, Loyalty & Credit
  const [invoiceDiscount, setInvoiceDiscount] = useState('0');
  const [discountRules, setDiscountRules] = useState<DiscountRuleRecord[]>([]);
  const [selectedDiscountRuleId, setSelectedDiscountRuleId] = useState('');
  const [discountEval, setDiscountEval] = useState<EvaluateDiscountsResponse | null>(null);

  const [loyaltySettings, setLoyaltySettings] = useState<LoyaltySettings | null>(null);
  const [customerLoyaltyBalance, setCustomerLoyaltyBalance] = useState<number>(0);
  const [loyaltyPointsToRedeem, setLoyaltyPointsToRedeem] = useState<string>('');
  const [activeTierName, setActiveTierName] = useState<string | null>(null);

  const [creditCheck, setCreditCheck] = useState<CreditCheckResponse | null>(null);
  const [creditCheckLoading, setCreditCheckLoading] = useState(false);
  const [overrideCreditLimit, setOverrideCreditLimit] = useState(false);
  const [creditOverrideReason, setCreditOverrideReason] = useState('');

  // Payment
  const [paymentSelection, setPaymentSelection] = useState<PosPaymentSelection>('CASH');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidAmountTouched, setPaidAmountTouched] = useState(false);
  const [splitPayments, setSplitPayments] = useState<SplitPaymentRow[]>([
    createSplitPaymentRow('UPI', ''),
    createSplitPaymentRow('CASH', ''),
  ]);
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateIdempotencyKey());

  // Modals & Drafts
  const [heldDrafts, setHeldDrafts] = useState<PosHeldDraft[]>([]);
  const [heldDraftsOpen, setHeldDraftsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickCustomerOpen, setQuickCustomerOpen] = useState(false);
  const [quickCustomerName, setQuickCustomerName] = useState('');
  const [quickCustomerPhone, setQuickCustomerPhone] = useState('');
  const [quickCustomerGstin, setQuickCustomerGstin] = useState('');
  const [quickCustomerSaving, setQuickCustomerSaving] = useState(false);
  const [quickCustomerError, setQuickCustomerError] = useState<string | null>(null);

  // Submission & Receipt
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdInvoice, setCreatedInvoice] = useState<SalesInvoiceDetailRecord | null>(null);
  const [lastCheckoutChange, setLastCheckoutChange] = useState<number>(0);

  const businessId = businesses[0]?.id;
  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  const loadWorkspaceContext = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setCustomers([]);
      setQuickProducts([]);
      return;
    }

    setIsAuthenticated(true);
    setProductsLoading(true);
    try {
      const [myBiz, overview, customerResp, productResp, rulesResp, loyaltySett] =
        await Promise.all([
          fetchMyBusinesses().catch(() => []),
          fetchDashboardOverview('7d', targetBranchId).catch(() => null),
          listParties({ type: 'CUSTOMER', limit: 100 }).catch(() => ({
            items: [],
            total: 0,
          })),
          listProducts({ isActive: true, limit: 24 }).catch(() => ({
            items: [],
            total: 0,
            page: 1,
            limit: 24,
            totalPages: 1,
          })),
          listDiscountRules({ isActive: true }).catch(
            () => [] as DiscountRuleRecord[],
          ),
          getLoyaltySettings().catch(() => null),
        ]);

      setBusinesses(myBiz);
      setCustomers(customerResp.items);
      setQuickProducts(productResp.items);
      setDiscountRules(rulesResp);
      setLoyaltySettings(loyaltySett);

      if (overview) {
        setBranches(overview.context.branches);
        setBranchId(overview.context.activeBranchId);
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
    } finally {
      setProductsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext]);

  useEffect(() => {
    setHeldDrafts(loadPosDrafts(businessId));
  }, [businessId]);

  useEffect(() => {
    if (!isAuthenticated || !topSearchQuery.trim()) {
      setTopSearchHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setTopSearchLoading(true);
      try {
        const res = await searchDashboard(topSearchQuery.trim());
        if (!cancelled) setTopSearchHits(res.hits);
      } catch {
        if (!cancelled) setTopSearchHits([]);
      } finally {
        if (!cancelled) setTopSearchLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated, topSearchQuery]);

  // Scanner / Product Search
  useEffect(() => {
    if (!isAuthenticated) {
      setProductResults([]);
      return;
    }
    const extracted = extractScanCode(productQuery);
    if (!extracted) {
      setProductResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setProductSearchLoading(true);
      try {
        const resp = await listProducts({
          search: extracted,
          isActive: true,
          limit: 15,
        });
        if (!cancelled) setProductResults(resp.items);
      } catch {
        if (!cancelled) setProductResults([]);
      } finally {
        if (!cancelled) setProductSearchLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAuthenticated, productQuery]);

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

  // Customer pricing & loyalty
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
    void resolveEffectivePricing({
      customerId,
      productIds: currentProductIds,
    })
      .then((res) => {
        if (cancelled) return;
        setActiveTierName(res.tierName ?? null);
        if (currentProductIds.length > 0) {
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
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, customerId, loyaltySettings?.isEnabled]);

  const parsedLoyaltyRedeemPoints = useMemo(() => {
    const raw = Number.parseInt(loyaltyPointsToRedeem, 10);
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return Math.min(raw, customerLoyaltyBalance);
  }, [loyaltyPointsToRedeem, customerLoyaltyBalance]);

  const loyaltyDiscountPreview = useMemo(() => {
    if (!loyaltySettings?.isEnabled || parsedLoyaltyRedeemPoints <= 0) return 0;
    const valPerPoint = Number.parseFloat(loyaltySettings.pointValueInCurrency) || 0;
    return roundCurrency(parsedLoyaltyRedeemPoints * valPerPoint);
  }, [loyaltySettings, parsedLoyaltyRedeemPoints]);

  const effectivePaymentModeForSummary: PaymentMode =
    paymentSelection === 'SPLIT' ? 'CASH' : paymentSelection;

  const effectiveInvoiceDiscountStr = useMemo(() => {
    if (discountEval) {
      return discountEval.recommendedInvoiceDiscount;
    }
    return invoiceDiscount;
  }, [discountEval, invoiceDiscount]);

  const summary = useMemo(() => {
    const base = computeDraftSummary(
      items,
      effectiveInvoiceDiscountStr,
      gstType,
      effectivePaymentModeForSummary,
      paidAmount,
      paidAmountTouched,
      loyaltyDiscountPreview,
    );

    if (paymentSelection === 'SPLIT') {
      const splitEval = validateSplitPayments(splitPayments, base.grandTotal);
      const effectivePaid = Math.min(splitEval.totalAllocated, base.grandTotal);
      return {
        ...base,
        effectivePaid,
        balanceDue: roundCurrency(Math.max(0, base.grandTotal - effectivePaid)),
        changeAmount: splitEval.change,
      };
    }

    return base;
  }, [
    items,
    effectiveInvoiceDiscountStr,
    gstType,
    effectivePaymentModeForSummary,
    paidAmount,
    paidAmountTouched,
    loyaltyDiscountPreview,
    paymentSelection,
    splitPayments,
  ]);

  const splitValidation = useMemo(
    () => validateSplitPayments(splitPayments, summary.grandTotal),
    [splitPayments, summary.grandTotal],
  );

  // Discount evaluation preview
  useEffect(() => {
    if (!isAuthenticated || items.length === 0) {
      setDiscountEval(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const prelimSubtotal = items.reduce((acc, i) => {
        const q = Number.parseFloat(i.quantity) || 0;
        const p = Number.parseFloat(i.unitPrice) || 0;
        return acc + q * p;
      }, 0);
      try {
        const res = await evaluateDiscounts({
          customerId: customerId || null,
          discountRuleId: selectedDiscountRuleId || null,
          manualInvoiceDiscount: Number.parseFloat(invoiceDiscount) || 0,
          subtotal: roundCurrency(prelimSubtotal),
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
  }, [isAuthenticated, customerId, selectedDiscountRuleId, invoiceDiscount, items]);

  // Credit check
  useEffect(() => {
    if (!isAuthenticated || !customerId || summary.balanceDue <= 0) {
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
          proposedCreditAmount: summary.balanceDue.toFixed(2),
          branchId,
        });
        if (!cancelled) setCreditCheck(resp);
      } catch {
        if (!cancelled) setCreditCheck(null);
      } finally {
        if (!cancelled) setCreditCheckLoading(false);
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
      setSelectedItemId(product.id);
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
        const availableStock = Number.parseFloat(product.stockQty) || 0;
        const newLine: DraftLineItem = {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          hsnCode: product.hsnCode,
          unit: product.unit,
          availableStock,
          quantity: '1',
          unitPrice: product.salePrice,
          baseUnitPrice: product.salePrice,
          pricingSource: 'BASE_PRICE',
          pricingTierName: activeTierName,
          discountAmount: '0',
          taxRate: product.taxRate,
        };
        return [...prev, newLine];
      });

      if (isAuthenticated && customerId) {
        void resolveEffectivePricing({
          customerId,
          productIds: [product.id],
        })
          .then((res) => {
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
      scannerInputRef.current?.focus();
    },
    [isAuthenticated, customerId, activeTierName],
  );

  const handleScannerKeyDown = async (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const extracted = extractScanCode(productQuery);
    if (!extracted || !isAuthenticated) return;

    const normalized = extracted.toLowerCase();
    const exactLocal =
      productResults.find(
        (p) =>
          p.sku.toLowerCase() === normalized ||
          (p.hsnCode && p.hsnCode.toLowerCase() === normalized),
      ) ??
      quickProducts.find(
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

    try {
      const resp = await listProducts({
        search: extracted,
        isActive: true,
        limit: 10,
      });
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
    field: 'quantity' | 'unitPrice' | 'discountAmount',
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

  const removeLine = useCallback((productId: string) => {
    setItems((prev) => {
      const filtered = prev.filter((item) => item.productId !== productId);
      setSelectedItemId((curr) => {
        if (curr !== productId) return curr;
        return filtered.length > 0 ? filtered[filtered.length - 1].productId : null;
      });
      return filtered;
    });
  }, []);

  const resetCart = useCallback(() => {
    setItems([]);
    setSelectedItemId(null);
    setCustomerId('');
    setGstType('INTRA_STATE');
    setInvoiceDiscount('0');
    setSelectedDiscountRuleId('');
    setDiscountEval(null);
    setLoyaltyPointsToRedeem('');
    setPaymentSelection('CASH');
    setPaidAmount('');
    setPaidAmountTouched(false);
    setSplitPayments([
      createSplitPaymentRow('UPI', ''),
      createSplitPaymentRow('CASH', ''),
    ]);
    setNotes('');
    setOverrideCreditLimit(false);
    setCreditOverrideReason('');
    setError(null);
    setCreatedInvoice(null);
    setLastCheckoutChange(0);
    setIdempotencyKey(generateIdempotencyKey());
    window.setTimeout(() => scannerInputRef.current?.focus(), 50);
  }, []);

  const handleHoldDraft = () => {
    if (items.length === 0) {
      setError('Add at least one item before holding a draft.');
      return;
    }
    const customerName =
      customers.find((c) => c.id === customerId)?.name || 'Walk-in Customer';
    const newDraft: PosHeldDraft = {
      id: generateIdempotencyKey(),
      createdAt: new Date().toISOString(),
      label: `${customerName} · ${items.length} item${items.length === 1 ? '' : 's'}`,
      customerId,
      customerName,
      gstType,
      items,
      invoiceDiscount,
      selectedDiscountRuleId,
      loyaltyPointsToRedeem,
      paymentSelection,
      paidAmount,
      paidAmountTouched,
      splitPayments,
      notes,
    };
    const next = [newDraft, ...heldDrafts].slice(0, 20);
    setHeldDrafts(next);
    savePosDrafts(businessId, next);
    resetCart();
    setNotice(`Held draft "${newDraft.label}".`);
  };

  const handleResumeDraft = (draft: PosHeldDraft) => {
    setCustomerId(draft.customerId);
    setGstType(draft.gstType);
    setItems(draft.items);
    setSelectedItemId(draft.items[0]?.productId ?? null);
    setInvoiceDiscount(draft.invoiceDiscount);
    setSelectedDiscountRuleId(draft.selectedDiscountRuleId);
    setLoyaltyPointsToRedeem(draft.loyaltyPointsToRedeem);
    setPaymentSelection(draft.paymentSelection);
    setPaidAmount(draft.paidAmount);
    setPaidAmountTouched(draft.paidAmountTouched);
    setSplitPayments(
      draft.splitPayments.length > 0
        ? draft.splitPayments
        : [createSplitPaymentRow('CASH', '')],
    );
    setNotes(draft.notes);
    setIdempotencyKey(generateIdempotencyKey());

    const remaining = heldDrafts.filter((d) => d.id !== draft.id);
    setHeldDrafts(remaining);
    savePosDrafts(businessId, remaining);
    setHeldDraftsOpen(false);
    setNotice(`Resumed draft "${draft.label}".`);
  };

  const handleDeleteHeldDraft = (draftId: string) => {
    const remaining = heldDrafts.filter((d) => d.id !== draftId);
    setHeldDrafts(remaining);
    savePosDrafts(businessId, remaining);
  };

  const handleCreateQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustomerName.trim()) {
      setQuickCustomerError('Customer name is required.');
      return;
    }
    setQuickCustomerSaving(true);
    setQuickCustomerError(null);
    try {
      const created = await createParty({
        type: 'CUSTOMER',
        name: quickCustomerName.trim(),
        phone: quickCustomerPhone.trim() || undefined,
        gstin: quickCustomerGstin.trim() || undefined,
      });
      setCustomers((prev) => [created, ...prev]);
      setCustomerId(created.id);
      setQuickCustomerName('');
      setQuickCustomerPhone('');
      setQuickCustomerGstin('');
      setQuickCustomerOpen(false);
      setNotice(`Added customer "${created.name}".`);
    } catch (err) {
      setQuickCustomerError(
        err instanceof Error ? err.message : 'Failed to create customer.',
      );
    } finally {
      setQuickCustomerSaving(false);
    }
  };

  const canCheckout = useMemo(() => {
    if (!isAuthenticated || items.length === 0 || submitting) return false;
    for (const item of items) {
      const q = Number.parseFloat(item.quantity);
      const p = Number.parseFloat(item.unitPrice);
      if (!Number.isFinite(q) || q <= 0 || !Number.isFinite(p) || p < 0) {
        return false;
      }
    }
    if (paymentSelection === 'SPLIT' && !splitValidation.valid) {
      return false;
    }
    return true;
  }, [isAuthenticated, items, submitting, paymentSelection, splitValidation.valid]);

  const handleCompleteSale = useCallback(async () => {
    if (submitting) return;
    setError(null);

    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }
    if (items.length === 0) {
      setError('Add at least one product to the cart.');
      return;
    }

    for (const item of items) {
      const qty = Number.parseFloat(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(`Quantity for ${item.name} must be greater than zero.`);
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

    let splitPayload: SplitPaymentLine[] | undefined;
    let payloadPaymentMode: PaymentMode =
      paymentSelection === 'SPLIT' ? 'CASH' : paymentSelection;
    let payloadPaidAmount: string | null | undefined = undefined;

    if (paymentSelection === 'SPLIT') {
      if (!splitValidation.valid) {
        setError(splitValidation.error || 'Please check split payment amounts.');
        return;
      }
      splitPayload = splitPayments.map((row) => ({
        mode: row.mode,
        amount: Number.parseFloat(row.amount).toFixed(2),
        referenceNumber: row.referenceNumber.trim() || null,
      }));
      payloadPaymentMode = splitPayload[0]?.mode ?? 'CASH';
    } else if (paidAmountTouched && paidAmount.trim() !== '') {
      const parsedPaid = Number.parseFloat(paidAmount);
      if (!Number.isFinite(parsedPaid) || parsedPaid < 0) {
        setError('Paid amount must be a valid non-negative number.');
        return;
      }
      payloadPaidAmount = parsedPaid.toFixed(2);
    } else if (paymentSelection === 'CREDIT') {
      payloadPaidAmount = '0.00';
    }

    setSubmitting(true);
    try {
      const normalizedDiscount = Number.parseFloat(invoiceDiscount);
      const safeInvoiceDiscount =
        Number.isFinite(normalizedDiscount) && normalizedDiscount > 0
          ? normalizedDiscount.toFixed(2)
          : '0.00';

      const invoice = await createSalesInvoice(
        {
          customerId: customerId || null,
          branchId: branchId || null,
          paymentMode: payloadPaymentMode,
          paidAmount: payloadPaidAmount,
          payments: splitPayload,
          invoiceDiscount: safeInvoiceDiscount,
          discountRuleId: selectedDiscountRuleId || null,
          loyaltyPointsToRedeem:
            parsedLoyaltyRedeemPoints > 0 ? parsedLoyaltyRedeemPoints : undefined,
          gstType,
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

      setLastCheckoutChange(summary.changeAmount);
      setCreatedInvoice(invoice);
      setIdempotencyKey(generateIdempotencyKey());
      void loadWorkspaceContext(branchId);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to complete POS sale.',
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    isAuthenticated,
    items,
    customerId,
    summary.balanceDue,
    summary.changeAmount,
    creditCheck,
    overrideCreditLimit,
    creditOverrideReason,
    paymentSelection,
    splitValidation,
    splitPayments,
    paidAmountTouched,
    paidAmount,
    invoiceDiscount,
    branchId,
    selectedDiscountRuleId,
    parsedLoyaltyRedeemPoints,
    gstType,
    notes,
    idempotencyKey,
    loadWorkspaceContext,
  ]);

  // Global POS Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isShortcutBlockedTarget(e.target, e)) {
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        scannerInputRef.current?.focus();
        scannerInputRef.current?.select();
        return;
      }

      if (e.key === 'F4') {
        e.preventDefault();
        customerSelectRef.current?.focus();
        return;
      }

      if (e.key === 'F6') {
        e.preventDefault();
        const targetId = selectedItemId ?? items[0]?.productId;
        if (targetId) {
          setSelectedItemId(targetId);
          const el = document.querySelector<HTMLInputElement>(
            `[data-pos-qty-input="${targetId}"]`,
          );
          if (el) {
            el.focus();
            el.select();
          }
        }
        return;
      }

      if (e.key === 'F8') {
        e.preventDefault();
        paymentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        const focusTarget =
          paymentSectionRef.current?.querySelector<HTMLElement>('input, button');
        focusTarget?.focus();
        return;
      }

      if (e.key === 'F9' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
        e.preventDefault();
        if (canCheckout && !createdInvoice) {
          void handleCompleteSale();
        }
        return;
      }

      if (e.key === 'Delete') {
        if (selectedItemId) {
          e.preventDefault();
          removeLine(selectedItemId);
        }
        return;
      }

      if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (heldDraftsOpen) {
          setHeldDraftsOpen(false);
          return;
        }
        if (quickCustomerOpen) {
          setQuickCustomerOpen(false);
          return;
        }
        if (createdInvoice) {
          resetCart();
          return;
        }
        if (productDropdownOpen) {
          setProductDropdownOpen(false);
          return;
        }
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedItemId,
    items,
    canCheckout,
    createdInvoice,
    shortcutsOpen,
    heldDraftsOpen,
    quickCustomerOpen,
    productDropdownOpen,
    handleCompleteSale,
    removeLine,
    resetCart,
  ]);

  const handlePrintReceipt = (format: 'a4' | 'thermal') => {
    if (!createdInvoice || typeof window === 'undefined') return;
    const html = buildStandaloneReceiptHtml(createdInvoice, format);
    const popup = window.open('', '_blank', 'noopener,noreferrer');
    if (popup) {
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      popup.focus();
      window.setTimeout(() => {
        try {
          popup.print();
        } catch {
          // Ignore print dialog cancellation
        }
      }, 200);
    } else {
      router.push(`/sales/${createdInvoice.id}?format=${format}`);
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
    setQuickProducts([]);
    setItems([]);
  };

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Sales & Billing"
        onSelectNav={() => {}}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextId) => {
          setBranchId(nextId || undefined);
          void loadWorkspaceContext(nextId || undefined);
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
          onPrint={() => {
            if (typeof window !== 'undefined') window.print();
          }}
          onBellClick={() =>
            setNotice(
              alertCount > 0
                ? `${alertCount} active business alerts require attention.`
                : 'No pending stock or payment alerts.',
            )
          }
          onHelpClick={() => setShortcutsOpen(true)}
          onOpenAuth={(mode) => {
            setAuthModalMode(mode);
            setAuthModalOpen(true);
          }}
          onSignOut={handleSignOut}
          onSelectSearchHit={(hit) => {
            if (hit.entityType === 'INVOICE') router.push(`/sales/${hit.id}`);
            else if (hit.entityType === 'PRODUCT') router.push(`/inventory/${hit.id}`);
          }}
        />

        <main className="flex-1 space-y-4 p-4 sm:p-5">
          {/* POS Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#121212] text-[#F97316]">
                <Barcode className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  POS Quick Billing
                </h1>
                <p className="text-xs text-slate-500">
                  Fast counter checkout with barcode scan, split payments &amp; shortcuts.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleHoldDraft}
                disabled={items.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#F97316] hover:text-[#F97316] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PauseCircle className="h-3.5 w-3.5" />
                <span>Hold Draft</span>
              </button>

              <button
                type="button"
                onClick={() => setHeldDraftsOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#F97316] hover:text-[#F97316]"
              >
                <Clock className="h-3.5 w-3.5" />
                <span>Held Drafts ({heldDrafts.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-[#F97316] hover:text-[#F97316]"
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span>Shortcuts (?)</span>
              </button>

              <Link
                href="/sales/new"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Standard Form</span>
              </Link>
            </div>
          </div>

          {/* Unauthenticated Banner */}
          {!isAuthenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to scan items, apply loyalty or
                  credit rules, and complete POS sales.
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

          {/* Error & Notice Banners */}
          {error && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-xs font-medium text-[#DC2626]"
            >
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                aria-label="Dismiss error"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {notice && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-2 text-xs font-medium text-[#C2410C]">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Two-Column Counter Layout */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_420px]">
            {/* Left / Main Pane */}
            <div className="min-w-0 space-y-4">
              {/* Scanner / Search Bar */}
              <Card className="p-4">
                <div ref={searchDropdownRef} className="relative">
                  <label
                    htmlFor="pos-scanner-input"
                    className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-700"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Search className="h-3.5 w-3.5 text-[#F97316]" />
                      Scan Barcode / QR or Search Product
                    </span>
                    <kbd className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                      F2
                    </kbd>
                  </label>
                  <div className="relative">
                    <Barcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={scannerInputRef}
                      id="pos-scanner-input"
                      type="text"
                      value={productQuery}
                      onChange={(e) => {
                        setProductQuery(e.target.value);
                        setProductDropdownOpen(true);
                      }}
                      onFocus={() => {
                        if (productQuery.trim()) setProductDropdownOpen(true);
                      }}
                      onKeyDown={handleScannerKeyDown}
                      placeholder='Scan SKU, JSON QR {"sku":"..."}, or type product name + Enter'
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none focus:ring-2 focus:ring-orange-500/20"
                    />
                    {productSearchLoading && (
                      <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#F97316]" />
                    )}
                  </div>

                  {productDropdownOpen && productQuery.trim() !== '' && (
                    <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-white py-1 shadow-lg">
                      {productResults.length === 0 ? (
                        <div className="px-4 py-3 text-xs text-slate-500">
                          {productSearchLoading
                            ? 'Searching catalog...'
                            : 'No matching active products found.'}
                        </div>
                      ) : (
                        productResults.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => addProductToCart(p)}
                            className="flex w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs transition-colors hover:bg-orange-50"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900">
                                {p.name}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                SKU: {p.sku} · Stock: {formatQty(p.stockQty)} {p.unit}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="font-semibold text-slate-900">
                                {formatINRDisplay(p.salePrice)}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                GST {Number.parseFloat(p.taxRate)}%
                              </p>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </Card>

              {/* Cart Table */}
              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#E5E7EB] bg-slate-50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-[#F97316]" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Counter Cart ({items.length})
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <span>Qty: F6</span>
                    <span>·</span>
                    <span>Remove: Del</span>
                  </div>
                </div>

                {items.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
                    <Package className="mb-2 h-8 w-8 text-slate-300" />
                    <p className="text-sm font-medium text-slate-700">
                      Cart is empty
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Scan a barcode above or tap any product below to start billing.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E5E7EB] bg-white text-[11px] font-semibold uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Item</th>
                          <th className="px-2 py-2 text-center">Qty</th>
                          <th className="px-2 py-2 text-right">Rate</th>
                          <th className="px-2 py-2 text-right">Disc</th>
                          <th className="px-3 py-2 text-right">Total</th>
                          <th className="px-2 py-2 text-right" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E7EB]">
                        {items.map((item, idx) => {
                          const line = summary.lines[idx];
                          const isSelected = selectedItemId === item.productId;
                          const qtyNum = Number.parseFloat(item.quantity) || 0;
                          const exceedsStock =
                            item.availableStock > 0 && qtyNum > item.availableStock;

                          return (
                            <tr
                              key={item.productId}
                              onClick={() => setSelectedItemId(item.productId)}
                              className={
                                isSelected
                                  ? 'bg-orange-50/70'
                                  : 'bg-white hover:bg-slate-50'
                              }
                            >
                              <td className="px-3 py-2.5">
                                <div className="font-semibold text-slate-900">
                                  {item.name}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                  <span>{item.sku}</span>
                                  <span>·</span>
                                  <span>GST {Number.parseFloat(item.taxRate)}%</span>
                                  {exceedsStock && (
                                    <span className="font-semibold text-[#DC2626]">
                                      · Stock: {formatQty(item.availableStock)}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-2 py-2.5">
                                <div className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white">
                                  <button
                                    type="button"
                                    aria-label={`Decrease quantity of ${item.name}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      stepLineQuantity(item.productId, -1);
                                    }}
                                    className="px-1.5 py-1 text-slate-500 hover:text-slate-900"
                                  >
                                    <Minus className="h-3 w-3" />
                                  </button>
                                  <input
                                    type="number"
                                    min="0.001"
                                    step="any"
                                    data-pos-qty-input={item.productId}
                                    aria-label={`Quantity for ${item.name}`}
                                    value={item.quantity}
                                    onClick={(e) => e.stopPropagation()}
                                    onFocus={() => setSelectedItemId(item.productId)}
                                    onChange={(e) =>
                                      updateLineField(
                                        item.productId,
                                        'quantity',
                                        e.target.value,
                                      )
                                    }
                                    className="w-14 border-x border-[#E5E7EB] py-1 text-center text-xs font-semibold text-slate-900 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    aria-label={`Increase quantity of ${item.name}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      stepLineQuantity(item.productId, 1);
                                    }}
                                    className="px-1.5 py-1 text-slate-500 hover:text-slate-900"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                </div>
                              </td>
                              <td className="px-2 py-2.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  aria-label={`Unit price for ${item.name}`}
                                  value={item.unitPrice}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateLineField(
                                      item.productId,
                                      'unitPrice',
                                      e.target.value,
                                    )
                                  }
                                  className="w-20 rounded border border-[#E5E7EB] px-1.5 py-1 text-right text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                              </td>
                              <td className="px-2 py-2.5 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  aria-label={`Discount for ${item.name}`}
                                  value={item.discountAmount}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) =>
                                    updateLineField(
                                      item.productId,
                                      'discountAmount',
                                      e.target.value,
                                    )
                                  }
                                  className="w-16 rounded border border-[#E5E7EB] px-1.5 py-1 text-right text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                                {formatINRDisplay(line?.lineTotal ?? 0)}
                              </td>
                              <td className="px-2 py-2.5 text-right">
                                <button
                                  type="button"
                                  aria-label={`Remove ${item.name}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeLine(item.productId);
                                  }}
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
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
                )}
              </Card>

              {/* Quick-Tap Product Grid */}
              <Card className="p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                    Quick-Tap Catalog
                  </h2>
                  {productsLoading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F97316]" />
                  )}
                </div>

                {quickProducts.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {isAuthenticated
                      ? 'No active products found. Add products in Inventory to quick-tap.'
                      : 'Sign in to load quick-tap products.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                    {quickProducts.map((p) => {
                      const stock = Number.parseFloat(p.stockQty) || 0;
                      const outOfStock = stock <= 0;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => addProductToCart(p)}
                          className={`flex flex-col justify-between rounded-xl border p-2.5 text-left transition-all ${
                            outOfStock
                              ? 'border-amber-200 bg-amber-50/40 hover:border-amber-400'
                              : 'border-[#E5E7EB] bg-white hover:border-[#F97316] hover:bg-orange-50/40'
                          }`}
                        >
                          <div>
                            <p className="line-clamp-2 text-xs font-semibold text-slate-900">
                              {p.name}
                            </p>
                            <p className="mt-0.5 text-[10px] text-slate-500">
                              {p.sku}
                            </p>
                          </div>
                          <div className="mt-2 flex items-end justify-between gap-1">
                            <span className="text-xs font-bold text-[#F97316]">
                              {formatINRDisplay(p.salePrice)}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                outOfStock
                                  ? 'bg-red-100 text-[#DC2626]'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {formatQty(stock)} {p.unit}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>

            {/* Right / Checkout Pane */}
            <div className="min-w-0 space-y-4">
              {/* Customer & Tax Type */}
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="pos-customer-select"
                    className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700"
                  >
                    <User className="h-3.5 w-3.5 text-[#F97316]" />
                    <span>Customer</span>
                    <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-600">
                      F4
                    </kbd>
                  </label>
                  <button
                    type="button"
                    onClick={() => setQuickCustomerOpen(true)}
                    disabled={!isAuthenticated}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#F97316] hover:text-[#EA580C] disabled:opacity-50"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>+ Quick Customer</span>
                  </button>
                </div>

                <select
                  ref={customerSelectRef}
                  id="pos-customer-select"
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">Walk-in Customer (Cash Counter)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.phone ? ` (${c.phone})` : ''}
                    </option>
                  ))}
                </select>

                {activeTierName && (
                  <div className="flex items-center gap-1.5 rounded-lg bg-orange-50 px-2.5 py-1.5 text-[11px] font-medium text-[#C2410C]">
                    <Tag className="h-3.5 w-3.5" />
                    <span>Pricing Tier: {activeTierName}</span>
                  </div>
                )}

                {customerId && loyaltySettings?.isEnabled && (
                  <div className="rounded-lg border border-[#E5E7EB] bg-slate-50 p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                        <Award className="h-3.5 w-3.5 text-[#F97316]" />
                        Loyalty Points: {customerLoyaltyBalance}
                      </span>
                      {loyaltyDiscountPreview > 0 && (
                        <span className="font-semibold text-[#15803D]">
                          -{formatINRDisplay(loyaltyDiscountPreview)}
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={customerLoyaltyBalance}
                      value={loyaltyPointsToRedeem}
                      onChange={(e) => setLoyaltyPointsToRedeem(e.target.value)}
                      placeholder="Redeem points (optional)"
                      className="w-full rounded border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                )}

                {customerId && summary.balanceDue > 0 && creditCheck && (
                  <div
                    className={`rounded-lg border p-2.5 text-[11px] ${
                      creditCheck.exceedsLimit
                        ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold">
                      <span className="inline-flex items-center gap-1">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Credit Available: {formatINRDisplay(creditCheck.availableCredit ?? 0)}
                      </span>
                      {creditCheckLoading && <Loader2 className="h-3 w-3 animate-spin" />}
                    </div>
                    {creditCheck.exceedsLimit && (
                      <div className="mt-2 space-y-1.5">
                        <p className="font-medium">
                          Exceeds credit limit ({formatINRDisplay(creditCheck.creditLimit ?? 0)}).
                        </p>
                        {creditCheck.blockEnabled && (
                          <>
                            <label className="flex items-center gap-1.5 font-medium">
                              <input
                                type="checkbox"
                                checked={overrideCreditLimit}
                                onChange={(e) => setOverrideCreditLimit(e.target.checked)}
                              />
                              <span>Authorized Credit Override</span>
                            </label>
                            {overrideCreditLimit && (
                              <input
                                type="text"
                                value={creditOverrideReason}
                                onChange={(e) => setCreditOverrideReason(e.target.value)}
                                placeholder="Override reason..."
                                className="w-full rounded border border-[#FECACA] bg-white px-2 py-1 text-xs text-slate-900"
                              />
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      GST Supply Type
                    </label>
                    <select
                      value={gstType}
                      onChange={(e) => setGstType(e.target.value as GstType)}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="INTRA_STATE">Intra-State (CGST+SGST)</option>
                      <option value="INTER_STATE">Inter-State (IGST)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Invoice Discount (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={invoiceDiscount}
                      onChange={(e) => setInvoiceDiscount(e.target.value)}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                </div>

                {discountRules.length > 0 && (
                  <div>
                    <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-600">
                      <Percent className="h-3 w-3 text-[#F97316]" />
                      Discount Rule
                    </label>
                    <select
                      value={selectedDiscountRuleId}
                      onChange={(e) => setSelectedDiscountRuleId(e.target.value)}
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="">None (Manual Discount Only)</option>
                      {discountRules.map((rule) => (
                        <option key={rule.id} value={rule.id}>
                          {rule.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </Card>

              {/* Totals Summary */}
              <Card className="bg-[#121212] p-4 text-white">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Subtotal</span>
                    <span>{formatINRDisplay(summary.subtotal)}</span>
                  </div>
                  {summary.totalDiscount > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Discounts</span>
                      <span>-{formatINRDisplay(summary.totalDiscount)}</span>
                    </div>
                  )}
                  {summary.loyaltyDiscountAmount > 0 && (
                    <div className="flex justify-between text-emerald-400">
                      <span>Loyalty Redemption</span>
                      <span>-{formatINRDisplay(summary.loyaltyDiscountAmount)}</span>
                    </div>
                  )}
                  {gstType === 'INTER_STATE' ? (
                    <div className="flex justify-between text-slate-300">
                      <span>IGST</span>
                      <span>{formatINRDisplay(summary.igstAmount)}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between text-slate-300">
                        <span>CGST</span>
                        <span>{formatINRDisplay(summary.cgstAmount)}</span>
                      </div>
                      <div className="flex justify-between text-slate-300">
                        <span>SGST</span>
                        <span>{formatINRDisplay(summary.sgstAmount)}</span>
                      </div>
                    </>
                  )}
                  <div className="mt-2 flex items-baseline justify-between border-t border-white/15 pt-2.5">
                    <span className="text-sm font-semibold text-slate-200">
                      Grand Total
                    </span>
                    <span className="text-2xl font-bold tracking-tight text-[#F97316]">
                      {formatINRDisplay(summary.grandTotal)}
                    </span>
                  </div>
                </div>
              </Card>

              {/* Payment Mode & Split Payments */}
              <div ref={paymentSectionRef} id="pos-payment-section">
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <CreditCard className="h-3.5 w-3.5 text-[#F97316]" />
                    <span>Payment Mode</span>
                    <kbd className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-600">
                      F8
                    </kbd>
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {PAYMENT_MODES.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setPaymentSelection(m.value)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                        paymentSelection === m.value
                          ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C]'
                          : 'border-[#E5E7EB] bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentSelection('SPLIT');
                      if (splitPayments.length === 0) {
                        setSplitPayments([
                          createSplitPaymentRow('UPI', ''),
                          createSplitPaymentRow('CASH', ''),
                        ]);
                      }
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                      paymentSelection === 'SPLIT'
                        ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C]'
                        : 'border-[#E5E7EB] bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Split className="h-3 w-3" />
                    <span>Split</span>
                  </button>
                </div>

                {paymentSelection === 'SPLIT' ? (
                  <div className="space-y-2 rounded-xl border border-[#E5E7EB] bg-slate-50 p-3">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
                      <span>Split Payment Legs ({splitPayments.length}/5)</span>
                      {splitPayments.length < 5 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSplitPayments((prev) => [
                              ...prev,
                              createSplitPaymentRow('CASH', ''),
                            ])
                          }
                          className="text-[#F97316] hover:text-[#EA580C]"
                        >
                          + Add Leg
                        </button>
                      )}
                    </div>

                    {splitPayments.map((leg, idx) => (
                      <div
                        key={leg.id}
                        className="grid grid-cols-[100px_1fr_auto] items-center gap-1.5"
                      >
                        <select
                          aria-label={`Split payment mode ${idx + 1}`}
                          value={leg.mode}
                          onChange={(e) =>
                            setSplitPayments((prev) =>
                              prev.map((r) =>
                                r.id === leg.id
                                  ? {
                                      ...r,
                                      mode: e.target.value as Exclude<PaymentMode, 'CREDIT'>,
                                    }
                                  : r,
                              ),
                            )
                          }
                          className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-1.5 text-xs text-slate-900"
                        >
                          {SPLIT_MODES.map((m) => (
                            <option key={m} value={m}>
                              {getPaymentModeLabel(m)}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          aria-label={`Split payment amount ${idx + 1}`}
                          value={leg.amount}
                          onChange={(e) =>
                            setSplitPayments((prev) =>
                              prev.map((r) =>
                                r.id === leg.id ? { ...r, amount: e.target.value } : r,
                              ),
                            )
                          }
                          placeholder="Amount (₹)"
                          className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label={`Remove split leg ${idx + 1}`}
                          disabled={splitPayments.length <= 1}
                          onClick={() =>
                            setSplitPayments((prev) =>
                              prev.filter((r) => r.id !== leg.id),
                            )
                          }
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-[#DC2626] disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="text"
                          value={leg.referenceNumber}
                          onChange={(e) =>
                            setSplitPayments((prev) =>
                              prev.map((r) =>
                                r.id === leg.id
                                  ? { ...r, referenceNumber: e.target.value }
                                  : r,
                              ),
                            )
                          }
                          placeholder="Ref / UTR / Auth # (optional)"
                          className="col-span-3 rounded border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] text-slate-700"
                        />
                      </div>
                    ))}

                    <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-xs">
                      <span className="text-slate-600">
                        Allocated:{' '}
                        <strong className="text-slate-900">
                          {formatINRDisplay(splitValidation.totalAllocated)}
                        </strong>
                      </span>
                      {splitValidation.change > 0 ? (
                        <span className="font-semibold text-[#15803D]">
                          Change: {formatINRDisplay(splitValidation.change)}
                        </span>
                      ) : (
                        <span className="font-semibold text-slate-700">
                          Remaining: {formatINRDisplay(splitValidation.remaining)}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="pos-paid-amount"
                        className="text-xs font-medium text-slate-600"
                      >
                        Tendered / Paid Amount (₹)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setPaidAmount(summary.grandTotal.toFixed(2));
                          setPaidAmountTouched(true);
                        }}
                        className="text-[11px] font-semibold text-[#F97316] hover:text-[#EA580C]"
                      >
                        Exact ({formatINRDisplay(summary.grandTotal)})
                      </button>
                    </div>
                    <input
                      id="pos-paid-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={paidAmount}
                      onChange={(e) => {
                        setPaidAmount(e.target.value);
                        setPaidAmountTouched(true);
                      }}
                      placeholder={
                        paymentSelection === 'CREDIT'
                          ? '0.00 (Credit)'
                          : `${summary.grandTotal.toFixed(2)} (Auto exact)`
                      }
                      className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#F97316] focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_TENDER_AMOUNTS.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => {
                            setPaidAmount(String(amt));
                            setPaidAmountTouched(true);
                          }}
                          className="rounded-md border border-[#E5E7EB] bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#F97316] hover:text-[#F97316]"
                        >
                          ₹{amt}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-slate-600">
                        Balance Due:{' '}
                        <strong className="text-slate-900">
                          {formatINRDisplay(summary.balanceDue)}
                        </strong>
                      </span>
                      {summary.changeAmount > 0 && (
                        <span className="font-semibold text-[#15803D]">
                          Change: {formatINRDisplay(summary.changeAmount)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <Button
                  type="button"
                  variant="primary"
                  disabled={!canCheckout}
                  onClick={() => void handleCompleteSale()}
                  className="w-full justify-center bg-[#F97316] py-3 text-sm font-bold text-white hover:bg-[#EA580C] disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Processing Sale...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      Complete Sale (F9)
                    </>
                  )}
                </Button>
              </Card>
              </div>
            </div>
          </div>
        </main>
      </div>

      {/* Post-Checkout Success Receipt Modal */}
      {createdInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Sale Completed Receipt"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 text-[#15803D]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Sale Completed
                  </h2>
                  <p className="text-xs text-slate-500">
                    {createdInvoice.invoiceNumber} ·{' '}
                    {formatInvoiceDateTime(createdInvoice.issuedAt)}
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  INVOICE_STATUS_STYLES[createdInvoice.status]?.badgeClass ??
                  'border-slate-200 bg-slate-100 text-slate-700'
                }`}
              >
                {INVOICE_STATUS_STYLES[createdInvoice.status]?.label ??
                  createdInvoice.status}
              </span>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-[#E5E7EB] bg-slate-50 p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">Grand Total</span>
                <span className="font-bold text-slate-900">
                  {formatINRDisplay(createdInvoice.totalAmount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Paid Amount</span>
                <span className="font-semibold text-[#15803D]">
                  {formatINRDisplay(createdInvoice.paidAmount)}
                </span>
              </div>
              {Number.parseFloat(createdInvoice.balanceDue) > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Balance Due</span>
                  <span className="font-semibold text-[#C2410C]">
                    {formatINRDisplay(createdInvoice.balanceDue)}
                  </span>
                </div>
              )}
              {lastCheckoutChange > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Change Due</span>
                  <span className="font-bold text-[#15803D]">
                    {formatINRDisplay(lastCheckoutChange)}
                  </span>
                </div>
              )}

              {createdInvoice.paymentTransactions &&
                createdInvoice.paymentTransactions.length > 0 && (
                <div className="border-t border-slate-200 pt-2">
                  <p className="mb-1 text-[11px] font-semibold uppercase text-slate-500">
                    Payment Legs
                  </p>
                  {createdInvoice.paymentTransactions.map((p) => (
                    <div key={p.id} className="flex justify-between text-[11px]">
                      <span>{getPaymentModeLabel(p.mode)}</span>
                      <span className="font-semibold">
                        {formatINRDisplay(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handlePrintReceipt('a4')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print A4</span>
              </button>
              <button
                type="button"
                onClick={() => handlePrintReceipt('thermal')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print 80mm Thermal</span>
              </button>
              <Link
                href={`/sales/${createdInvoice.id}`}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>View Invoice</span>
              </Link>
              <Button
                type="button"
                variant="primary"
                onClick={resetCart}
                className="justify-center bg-[#F97316] px-3 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                New Sale (Esc)
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Shortcuts Help Modal */}
      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="POS Keyboard Shortcuts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-[#F97316]" />
                <h2 className="text-sm font-bold text-slate-900">
                  POS Keyboard Shortcuts
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close shortcuts modal"
                onClick={() => setShortcutsOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="mt-4 divide-y divide-[#E5E7EB]">
              {POS_SHORTCUTS.map((sc) => (
                <li
                  key={sc.keys}
                  className="flex items-center justify-between gap-3 py-2.5 text-xs"
                >
                  <span className="text-slate-700">{sc.description}</span>
                  <kbd className="shrink-0 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                    {sc.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Quick Customer Modal */}
      {quickCustomerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick Add Customer"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <form
            onSubmit={handleCreateQuickCustomer}
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                + Quick Customer
              </h2>
              <button
                type="button"
                aria-label="Close quick customer modal"
                onClick={() => setQuickCustomerOpen(false)}
              >
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            {quickCustomerError && (
              <div className="flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs text-[#DC2626]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{quickCustomerError}</span>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Customer Name *
              </label>
              <input
                type="text"
                required
                value={quickCustomerName}
                onChange={(e) => setQuickCustomerName(e.target.value)}
                placeholder="e.g. Ramesh Kirana"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Phone
              </label>
              <input
                type="text"
                value={quickCustomerPhone}
                onChange={(e) => setQuickCustomerPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                GSTIN (optional)
              </label>
              <input
                type="text"
                value={quickCustomerGstin}
                onChange={(e) => setQuickCustomerGstin(e.target.value)}
                placeholder="29ABCDE1234F1Z5"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setQuickCustomerOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={quickCustomerSaving}
                className="bg-[#F97316] text-white hover:bg-[#EA580C]"
              >
                {quickCustomerSaving ? 'Saving...' : 'Save Customer'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Held Drafts Modal */}
      {heldDraftsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Held POS Drafts"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <h2 className="text-sm font-bold text-slate-900">
                Held Drafts ({heldDrafts.length})
              </h2>
              <button
                type="button"
                aria-label="Close held drafts modal"
                onClick={() => setHeldDraftsOpen(false)}
              >
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            {heldDrafts.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No held drafts yet. Click &ldquo;Hold Draft&rdquo; to park an active cart.
              </p>
            ) : (
              <ul className="mt-4 max-h-80 space-y-2 overflow-y-auto">
                {heldDrafts.map((draft) => (
                  <li
                    key={draft.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-slate-50 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {draft.label}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatInvoiceDateTime(draft.createdAt)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleResumeDraft(draft)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
                      >
                        <Play className="h-3 w-3" />
                        <span>Resume</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete draft ${draft.label}`}
                        onClick={() => handleDeleteHeldDraft(draft.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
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
