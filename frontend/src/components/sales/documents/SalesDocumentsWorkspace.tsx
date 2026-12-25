'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Badge, Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Loader2,
  LogIn,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Truck,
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
  cancelChallan,
  clearAccessToken,
  convertQuotationToInvoice,
  createChallan,
  createProforma,
  createQuotation,
  duplicateQuotation,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getChallan,
  getProforma,
  getQuotation,
  listChallans,
  listParties,
  listProducts,
  listProformas,
  listQuotations,
  recordChallanDelivery,
  searchDashboard,
  updateProformaStatus,
  updateQuotation,
  updateQuotationStatus,
  type AuthSessionResponse,
  type BusinessMembership,
  type DeliveryChallanDetailRecord,
  type DeliveryChallanListItemRecord,
  type DeliveryChallanReason,
  type DeliveryChallanStatus,
  type GstType,
  type PartyRecord,
  type PaymentMode,
  type ProductRecord,
  type ProformaListItemRecord,
  type ProformaStatus,
  type QuotationDetailRecord,
  type QuotationListItemRecord,
  type QuotationStatus,
} from '@/lib/api-client';
import { PAYMENT_MODES } from '../sales-helpers';
import { DocumentPrintModal } from './DocumentPrintModal';
import {
  CHALLAN_REASON_LABELS,
  CHALLAN_REASON_OPTIONS,
  CHALLAN_STATUS_STYLES,
  computeSalesDocTotals,
  formatDocDate,
  formatDocQty,
  generateChallanIdempotencyKey,
  PROFORMA_STATUS_STYLES,
  QUOTATION_STATUS_STYLES,
  toDateInputValue,
  type PrintableSalesDocument,
  type SalesDocDraftLine,
} from './sales-documents-helpers';

type ActiveTab = 'quotations' | 'proformas' | 'challans';

const QUOTATION_STATUS_FILTER_OPTIONS: Array<{
  value: '' | QuotationStatus;
  label: string;
}> = [
  { value: '', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SENT', label: 'Sent' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'CONVERTED', label: 'Converted' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const PROFORMA_STATUS_FILTER_OPTIONS: Array<{
  value: '' | ProformaStatus;
  label: string;
}> = [
  { value: '', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'ISSUED', label: 'Issued' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

const CHALLAN_STATUS_FILTER_OPTIONS: Array<{
  value: '' | DeliveryChallanStatus;
  label: string;
}> = [
  { value: '', label: 'All Statuses' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'PARTIALLY_DELIVERED', label: 'Partially Delivered' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

function parseTabParam(raw: string | null): ActiveTab {
  if (raw === 'proformas' || raw === 'challans' || raw === 'quotations') {
    return raw;
  }
  return 'quotations';
}

export function SalesDocumentsWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    parseTabParam(searchParams.get('tab')),
  );

  // Sync tab when URL search params change
  useEffect(() => {
    const paramTab = parseTabParam(searchParams.get('tab'));
    setActiveTab(paramTab);
  }, [searchParams]);

  const handleSelectTab = (nextTab: ActiveTab) => {
    setActiveTab(nextTab);
    setError(null);
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', nextTab);
    router.replace(`/sales/documents?${params.toString()}`, { scroll: false });
  };

  // Layout & Auth state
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

  // Reference datasets
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);

  // Feedback banners
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Quotations list state
  const [qSearch, setQSearch] = useState('');
  const [qDebouncedSearch, setQDebouncedSearch] = useState('');
  const [qStatus, setQStatus] = useState<'' | QuotationStatus>('');
  const [qPage, setQPage] = useState(1);
  const [quotations, setQuotations] = useState<QuotationListItemRecord[]>([]);
  const [qTotal, setQTotal] = useState(0);
  const [qTotalPages, setQTotalPages] = useState(1);
  const [qLoading, setQLoading] = useState(false);

  // Proformas list state
  const [pSearch, setPSearch] = useState('');
  const [pDebouncedSearch, setPDebouncedSearch] = useState('');
  const [pStatus, setPStatus] = useState<'' | ProformaStatus>('');
  const [pPage, setPPage] = useState(1);
  const [proformas, setProformas] = useState<ProformaListItemRecord[]>([]);
  const [pTotal, setPTotal] = useState(0);
  const [pTotalPages, setPTotalPages] = useState(1);
  const [pLoading, setPLoading] = useState(false);

  // Challans list state
  const [cSearch, setCSearch] = useState('');
  const [cDebouncedSearch, setCDebouncedSearch] = useState('');
  const [cStatus, setCStatus] = useState<'' | DeliveryChallanStatus>('');
  const [cPage, setCPage] = useState(1);
  const [challans, setChallans] = useState<DeliveryChallanListItemRecord[]>([]);
  const [cTotal, setCTotal] = useState(0);
  const [cTotalPages, setCTotalPages] = useState(1);
  const [cLoading, setCLoading] = useState(false);

  // Print/Preview modal state
  const [previewDoc, setPreviewDoc] = useState<PrintableSalesDocument | null>(null);

  // -------------------------------------------------------------------------
  // Quotation Create / Edit Modal state
  // -------------------------------------------------------------------------
  const [qModalOpen, setQModalOpen] = useState(false);
  const [editingQuotationId, setEditingQuotationId] = useState<string | null>(null);
  const [qFormCustomerId, setQFormCustomerId] = useState('');
  const [qFormGstType, setQFormGstType] = useState<GstType>('INTRA_STATE');
  const [qFormValidUntil, setQFormValidUntil] = useState('');
  const [qFormInvoiceDiscount, setQFormInvoiceDiscount] = useState('0.00');
  const [qFormApplyRoundOff, setQFormApplyRoundOff] = useState(false);
  const [qFormNotes, setQFormNotes] = useState('');
  const [qFormTerms, setQFormTerms] = useState('');
  const [qFormItems, setQFormItems] = useState<SalesDocDraftLine[]>([]);
  const [qFormSelectedProductId, setQFormSelectedProductId] = useState('');
  const [qFormSubmitting, setQFormSubmitting] = useState(false);
  const [qFormError, setQFormError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // Convert Quotation to Invoice Modal state
  // -------------------------------------------------------------------------
  const [convertTarget, setConvertTarget] = useState<QuotationListItemRecord | null>(
    null,
  );
  const [convertPaymentMode, setConvertPaymentMode] = useState<PaymentMode>('CASH');
  const [convertPaidAmount, setConvertPaidAmount] = useState('');
  const [convertNotes, setConvertNotes] = useState('');
  const [convertCreditOverride, setConvertCreditOverride] = useState('');
  const [convertSubmitting, setConvertSubmitting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [convertedResult, setConvertedResult] = useState<{
    invoiceId: string;
    invoiceNumber: string;
    totalAmount: string;
  } | null>(null);

  // -------------------------------------------------------------------------
  // Proforma Create Modal state
  // -------------------------------------------------------------------------
  const [pModalOpen, setPModalOpen] = useState(false);
  const [pFormMode, setPFormMode] = useState<'quotation' | 'standalone'>('standalone');
  const [pFormQuotationId, setPFormQuotationId] = useState('');
  const [pFormCustomerId, setPFormCustomerId] = useState('');
  const [pFormGstType, setPFormGstType] = useState<GstType>('INTRA_STATE');
  const [pFormValidUntil, setPFormValidUntil] = useState('');
  const [pFormInvoiceDiscount, setPFormInvoiceDiscount] = useState('0.00');
  const [pFormApplyRoundOff, setPFormApplyRoundOff] = useState(false);
  const [pFormNotes, setPFormNotes] = useState('');
  const [pFormTerms, setPFormTerms] = useState('');
  const [pFormItems, setPFormItems] = useState<SalesDocDraftLine[]>([]);
  const [pFormSelectedProductId, setPFormSelectedProductId] = useState('');
  const [pFormSubmitting, setPFormSubmitting] = useState(false);
  const [pFormError, setPFormError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // Delivery Challan Create Modal state
  // -------------------------------------------------------------------------
  const [cModalOpen, setCModalOpen] = useState(false);
  const [cFormMode, setCFormMode] = useState<'quotation' | 'standalone'>('standalone');
  const [cFormQuotationId, setCFormQuotationId] = useState('');
  const [cFormCustomerId, setCFormCustomerId] = useState('');
  const [cFormReason, setCFormReason] =
    useState<DeliveryChallanReason>('SALES_DELIVERY');
  const [cFormDeliveryAddress, setCFormDeliveryAddress] = useState('');
  const [cFormTransportMode, setCFormTransportMode] = useState('');
  const [cFormVehicleNumber, setCFormVehicleNumber] = useState('');
  const [cFormTransporterName, setCFormTransporterName] = useState('');
  const [cFormLrNumber, setCFormLrNumber] = useState('');
  const [cFormAffectInventory, setCFormAffectInventory] = useState(false);
  const [cFormNotes, setCFormNotes] = useState('');
  const [cFormTerms, setCFormTerms] = useState('');
  const [cFormItems, setCFormItems] = useState<SalesDocDraftLine[]>([]);
  const [cFormSelectedProductId, setCFormSelectedProductId] = useState('');
  const [cFormSubmitting, setCFormSubmitting] = useState(false);
  const [cFormError, setCFormError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // Record Delivery Modal state
  // -------------------------------------------------------------------------
  const [deliverChallan, setDeliverChallan] =
    useState<DeliveryChallanDetailRecord | null>(null);
  const [deliverQuantities, setDeliverQuantities] = useState<Record<string, string>>(
    {},
  );
  const [deliverNotes, setDeliverNotes] = useState('');
  const [deliverIdempotencyKey, setDeliverIdempotencyKey] = useState('');
  const [deliverSubmitting, setDeliverSubmitting] = useState(false);
  const [deliverError, setDeliverError] = useState<string | null>(null);

  // -------------------------------------------------------------------------
  // Cancel Challan Modal state
  // -------------------------------------------------------------------------
  const [cancelChallanTarget, setCancelChallanTarget] =
    useState<DeliveryChallanListItemRecord | null>(null);
  const [cancelChallanReason, setCancelChallanReason] = useState('');
  const [cancelChallanSubmitting, setCancelChallanSubmitting] = useState(false);
  const [cancelChallanError, setCancelChallanError] = useState<string | null>(null);

  // Debounce searches
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQDebouncedSearch(qSearch.trim());
      setQPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [qSearch]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPDebouncedSearch(pSearch.trim());
      setPPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [pSearch]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setCDebouncedSearch(cSearch.trim());
      setCPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [cSearch]);

  // Load workspace context (businesses, branches, customers, products)
  const loadWorkspaceContext = useCallback(async (targetBranchId?: string) => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      setCustomers([]);
      setProducts([]);
      return;
    }

    setIsAuthenticated(true);
    try {
      const [myBiz, overview, custResp, prodResp] = await Promise.all([
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d', targetBranchId).catch(() => null),
        listParties({ type: 'CUSTOMER', limit: 100 }).catch(() => ({
          items: [],
          total: 0,
          page: 1,
          limit: 100,
          totalPages: 0,
        })),
        listProducts({ isActive: true, limit: 100 }).catch(() => ({
          items: [],
          total: 0,
          page: 1,
          limit: 100,
          totalPages: 0,
        })),
      ]);

      setBusinesses(myBiz);
      setCustomers(custResp.items);
      setProducts(prodResp.items);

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

  const loadQuotations = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setQuotations([]);
      setQTotal(0);
      setQTotalPages(1);
      setQLoading(false);
      return;
    }
    setIsAuthenticated(true);
    setQLoading(true);
    try {
      const resp = await listQuotations({
        search: qDebouncedSearch || undefined,
        status: qStatus || undefined,
        branchId: branchId || undefined,
        page: qPage,
        limit: 20,
      });
      setQuotations(resp.items);
      setQTotal(resp.meta.total);
      setQTotalPages(Math.max(1, resp.meta.totalPages));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setQuotations([]);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load quotations.');
      }
    } finally {
      setQLoading(false);
    }
  }, [qDebouncedSearch, qStatus, branchId, qPage]);

  const loadProformas = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setProformas([]);
      setPTotal(0);
      setPTotalPages(1);
      setPLoading(false);
      return;
    }
    setIsAuthenticated(true);
    setPLoading(true);
    try {
      const resp = await listProformas({
        search: pDebouncedSearch || undefined,
        status: pStatus || undefined,
        branchId: branchId || undefined,
        page: pPage,
        limit: 20,
      });
      setProformas(resp.items);
      setPTotal(resp.meta.total);
      setPTotalPages(Math.max(1, resp.meta.totalPages));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setProformas([]);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load proforma invoices.',
        );
      }
    } finally {
      setPLoading(false);
    }
  }, [pDebouncedSearch, pStatus, branchId, pPage]);

  const loadChallans = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setChallans([]);
      setCTotal(0);
      setCTotalPages(1);
      setCLoading(false);
      return;
    }
    setIsAuthenticated(true);
    setCLoading(true);
    try {
      const resp = await listChallans({
        search: cDebouncedSearch || undefined,
        status: cStatus || undefined,
        branchId: branchId || undefined,
        page: cPage,
        limit: 20,
      });
      setChallans(resp.items);
      setCTotal(resp.meta.total);
      setCTotalPages(Math.max(1, resp.meta.totalPages));
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setChallans([]);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load delivery challans.',
        );
      }
    } finally {
      setCLoading(false);
    }
  }, [cDebouncedSearch, cStatus, branchId, cPage]);

  useEffect(() => {
    void loadWorkspaceContext(branchId);
  }, [loadWorkspaceContext, branchId]);

  useEffect(() => {
    void loadQuotations();
  }, [loadQuotations]);

  useEffect(() => {
    void loadProformas();
  }, [loadProformas]);

  useEffect(() => {
    void loadChallans();
  }, [loadChallans]);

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

  const refreshAll = useCallback(() => {
    void loadQuotations();
    void loadProformas();
    void loadChallans();
  }, [loadQuotations, loadProformas, loadChallans]);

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
    void loadQuotations();
    void loadProformas();
    void loadChallans();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setQuotations([]);
    setProformas([]);
    setChallans([]);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  // Live totals for Quotation modal & Proforma modal
  const qFormTotals = useMemo(
    () =>
      computeSalesDocTotals(
        qFormItems,
        qFormInvoiceDiscount,
        qFormGstType,
        qFormApplyRoundOff,
      ),
    [qFormItems, qFormInvoiceDiscount, qFormGstType, qFormApplyRoundOff],
  );

  const pFormTotals = useMemo(
    () =>
      computeSalesDocTotals(
        pFormItems,
        pFormInvoiceDiscount,
        pFormGstType,
        pFormApplyRoundOff,
      ),
    [pFormItems, pFormInvoiceDiscount, pFormGstType, pFormApplyRoundOff],
  );

  const eligibleChallansQuotations = useMemo(
    () =>
      quotations.filter(
        (q) => q.status === 'ACCEPTED' || q.status === 'CONVERTED',
      ),
    [quotations],
  );

  // -------------------------------------------------------------------------
  // Draft Line Item helpers
  // -------------------------------------------------------------------------
  const addProductToDraft = (
    productId: string,
    setter: React.Dispatch<React.SetStateAction<SalesDocDraftLine[]>>,
    resetSelect: () => void,
  ) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    setter((prev) => {
      const existing = prev.find((i) => i.productId === prod.id);
      if (existing) {
        const nextQty = (Number.parseFloat(existing.quantity) || 0) + 1;
        return prev.map((i) =>
          i.productId === prod.id ? { ...i, quantity: String(nextQty) } : i,
        );
      }
      return [
        ...prev,
        {
          productId: prod.id,
          sku: prod.sku,
          name: prod.name,
          unit: prod.unit,
          quantity: '1',
          unitPrice: prod.salePrice,
          discountAmount: '0.00',
          taxRate: prod.taxRate,
        },
      ];
    });
    resetSelect();
  };

  // -------------------------------------------------------------------------
  // Quotation Handlers
  // -------------------------------------------------------------------------
  const openNewQuotationModal = () => {
    setEditingQuotationId(null);
    setQFormCustomerId('');
    setQFormGstType('INTRA_STATE');
    setQFormValidUntil('');
    setQFormInvoiceDiscount('0.00');
    setQFormApplyRoundOff(false);
    setQFormNotes('');
    setQFormTerms('');
    setQFormItems([]);
    setQFormSelectedProductId('');
    setQFormError(null);
    setQModalOpen(true);
  };

  const openEditQuotationModal = async (qId: string) => {
    setBusyActionId(qId);
    setError(null);
    try {
      const detail: QuotationDetailRecord = await getQuotation(qId);
      setEditingQuotationId(detail.id);
      setQFormCustomerId(detail.customerId || '');
      setQFormGstType(detail.gstType);
      setQFormValidUntil(toDateInputValue(detail.validUntil));
      setQFormInvoiceDiscount(detail.invoiceDiscount || '0.00');
      setQFormApplyRoundOff(Number.parseFloat(detail.roundOff || '0') !== 0);
      setQFormNotes(detail.notes || '');
      setQFormTerms(detail.termsAndConditions || '');
      setQFormItems(
        detail.items.map((item) => ({
          productId: item.productId,
          sku: item.product.sku,
          name: item.product.name,
          unit: item.product.unit,
          quantity: formatDocQty(item.quantity),
          unitPrice: item.unitPrice,
          discountAmount: item.discountAmount,
          taxRate: item.taxRate,
          description: item.description || undefined,
        })),
      );
      setQFormSelectedProductId('');
      setQFormError(null);
      setQModalOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quotation.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSubmitQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qFormItems.length === 0) {
      setQFormError('Add at least one product line item.');
      return;
    }
    setQFormSubmitting(true);
    setQFormError(null);
    try {
      const itemsPayload = qFormItems.map((line) => ({
        productId: line.productId,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountAmount: line.discountAmount || '0.00',
        taxRate: line.taxRate,
      }));

      if (editingQuotationId) {
        const updated = await updateQuotation(editingQuotationId, {
          customerId: qFormCustomerId || null,
          branchId: branchId || null,
          gstType: qFormGstType,
          validUntil: qFormValidUntil || null,
          invoiceDiscount: qFormInvoiceDiscount || '0.00',
          applyRoundOff: qFormApplyRoundOff,
          notes: qFormNotes.trim() || null,
          termsAndConditions: qFormTerms.trim() || null,
          items: itemsPayload,
        });
        setNotice(`Updated quotation ${updated.quotationNumber}.`);
      } else {
        const created = await createQuotation({
          customerId: qFormCustomerId || null,
          branchId: branchId || null,
          status: 'DRAFT',
          gstType: qFormGstType,
          validUntil: qFormValidUntil || null,
          invoiceDiscount: qFormInvoiceDiscount || '0.00',
          applyRoundOff: qFormApplyRoundOff,
          notes: qFormNotes.trim() || null,
          termsAndConditions: qFormTerms.trim() || null,
          items: itemsPayload,
        });
        setNotice(`Created quotation ${created.quotationNumber}.`);
      }
      setQModalOpen(false);
      await loadQuotations();
    } catch (err) {
      setQFormError(
        err instanceof Error ? err.message : 'Failed to save quotation.',
      );
    } finally {
      setQFormSubmitting(false);
    }
  };

  const handleQuotationStatusChange = async (
    q: QuotationListItemRecord,
    nextStatus: QuotationStatus,
  ) => {
    setBusyActionId(q.id);
    setError(null);
    try {
      const updated = await updateQuotationStatus(q.id, { status: nextStatus });
      setNotice(
        `Quotation ${updated.quotationNumber} marked as ${QUOTATION_STATUS_STYLES[updated.status].label}.`,
      );
      await loadQuotations();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update quotation status.',
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleDuplicateQuotation = async (q: QuotationListItemRecord) => {
    setBusyActionId(q.id);
    setError(null);
    try {
      const copy = await duplicateQuotation(q.id);
      setNotice(`Duplicated ${q.quotationNumber} into draft ${copy.quotationNumber}.`);
      await loadQuotations();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to duplicate quotation.',
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleQuickGenerateProforma = async (q: QuotationListItemRecord) => {
    setBusyActionId(q.id);
    setError(null);
    try {
      const proforma = await createProforma({
        quotationId: q.id,
        branchId: branchId || null,
        status: 'ISSUED',
      });
      setNotice(
        `Generated Proforma ${proforma.proformaNumber} from ${q.quotationNumber} (non-accounting).`,
      );
      await loadProformas();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to generate proforma invoice.',
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const openConvertModal = (q: QuotationListItemRecord) => {
    setConvertTarget(q);
    setConvertPaymentMode('CASH');
    setConvertPaidAmount('');
    setConvertNotes('');
    setConvertCreditOverride('');
    setConvertError(null);
    setConvertedResult(null);
  };

  const handleConvertQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget) return;
    setConvertSubmitting(true);
    setConvertError(null);
    try {
      const res = await convertQuotationToInvoice(convertTarget.id, {
        paymentMode: convertPaymentMode,
        paidAmount: convertPaidAmount.trim() || null,
        notes: convertNotes.trim() || null,
        creditOverrideReason: convertCreditOverride.trim() || null,
        branchId: branchId || null,
      });
      setConvertedResult({
        invoiceId: res.invoice.id,
        invoiceNumber: res.invoice.invoiceNumber,
        totalAmount: res.invoice.totalAmount,
      });
      setNotice(
        `Converted ${convertTarget.quotationNumber} to Sales Invoice ${res.invoice.invoiceNumber}.`,
      );
      await loadQuotations();
    } catch (err) {
      setConvertError(
        err instanceof Error ? err.message : 'Failed to convert quotation.',
      );
    } finally {
      setConvertSubmitting(false);
    }
  };

  const handlePreviewQuotation = async (id: string) => {
    setBusyActionId(id);
    setError(null);
    try {
      const detail = await getQuotation(id);
      setPreviewDoc({ kind: 'quotation', data: detail });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load quotation.');
    } finally {
      setBusyActionId(null);
    }
  };

  // -------------------------------------------------------------------------
  // Proforma Handlers
  // -------------------------------------------------------------------------
  const openNewProformaModal = () => {
    setPFormMode('standalone');
    setPFormQuotationId('');
    setPFormCustomerId('');
    setPFormGstType('INTRA_STATE');
    setPFormValidUntil('');
    setPFormInvoiceDiscount('0.00');
    setPFormApplyRoundOff(false);
    setPFormNotes('');
    setPFormTerms('');
    setPFormItems([]);
    setPFormSelectedProductId('');
    setPFormError(null);
    setPModalOpen(true);
  };

  const handleSubmitProforma = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pFormMode === 'quotation' && !pFormQuotationId) {
      setPFormError('Select a source quotation.');
      return;
    }
    if (pFormMode === 'standalone' && pFormItems.length === 0) {
      setPFormError('Add at least one product line item.');
      return;
    }

    setPFormSubmitting(true);
    setPFormError(null);
    try {
      const created = await createProforma(
        pFormMode === 'quotation'
          ? {
              quotationId: pFormQuotationId,
              branchId: branchId || null,
              status: 'ISSUED',
              validUntil: pFormValidUntil || null,
              notes: pFormNotes.trim() || null,
              termsAndConditions: pFormTerms.trim() || null,
            }
          : {
              customerId: pFormCustomerId || null,
              branchId: branchId || null,
              status: 'ISSUED',
              gstType: pFormGstType,
              validUntil: pFormValidUntil || null,
              invoiceDiscount: pFormInvoiceDiscount || '0.00',
              applyRoundOff: pFormApplyRoundOff,
              notes: pFormNotes.trim() || null,
              termsAndConditions: pFormTerms.trim() || null,
              items: pFormItems.map((line) => ({
                productId: line.productId,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                discountAmount: line.discountAmount || '0.00',
                taxRate: line.taxRate,
              })),
            },
      );
      setNotice(`Created Proforma Invoice ${created.proformaNumber}.`);
      setPModalOpen(false);
      await loadProformas();
    } catch (err) {
      setPFormError(
        err instanceof Error ? err.message : 'Failed to create proforma invoice.',
      );
    } finally {
      setPFormSubmitting(false);
    }
  };

  const handleProformaStatusChange = async (
    p: ProformaListItemRecord,
    nextStatus: ProformaStatus,
  ) => {
    setBusyActionId(p.id);
    setError(null);
    try {
      const updated = await updateProformaStatus(p.id, { status: nextStatus });
      setNotice(
        `Proforma ${updated.proformaNumber} marked as ${PROFORMA_STATUS_STYLES[updated.status].label}.`,
      );
      await loadProformas();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update proforma status.',
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handlePreviewProforma = async (id: string) => {
    setBusyActionId(id);
    setError(null);
    try {
      const detail = await getProforma(id);
      setPreviewDoc({ kind: 'proforma', data: detail });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load proforma.');
    } finally {
      setBusyActionId(null);
    }
  };

  // -------------------------------------------------------------------------
  // Delivery Challan Handlers
  // -------------------------------------------------------------------------
  const openNewChallanModal = (prelinkedQuotation?: QuotationListItemRecord) => {
    if (prelinkedQuotation) {
      setCFormMode('quotation');
      setCFormQuotationId(prelinkedQuotation.id);
      setCFormCustomerId(prelinkedQuotation.customerId || '');
    } else {
      setCFormMode('standalone');
      setCFormQuotationId('');
      setCFormCustomerId('');
    }
    setCFormReason('SALES_DELIVERY');
    setCFormDeliveryAddress('');
    setCFormTransportMode('');
    setCFormVehicleNumber('');
    setCFormTransporterName('');
    setCFormLrNumber('');
    setCFormAffectInventory(false);
    setCFormNotes('');
    setCFormTerms('');
    setCFormItems([]);
    setCFormSelectedProductId('');
    setCFormError(null);
    setCModalOpen(true);
  };

  const handleSubmitChallan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cFormMode === 'quotation' && !cFormQuotationId) {
      setCFormError('Select an accepted or converted quotation.');
      return;
    }
    if (cFormMode === 'standalone' && cFormItems.length === 0) {
      setCFormError('Add at least one product line item.');
      return;
    }

    setCFormSubmitting(true);
    setCFormError(null);
    try {
      const created = await createChallan(
        cFormMode === 'quotation'
          ? {
              quotationId: cFormQuotationId,
              branchId: branchId || null,
              reason: cFormReason,
              deliveryAddress: cFormDeliveryAddress.trim() || null,
              transportMode: cFormTransportMode.trim() || null,
              vehicleNumber: cFormVehicleNumber.trim() || null,
              transporterName: cFormTransporterName.trim() || null,
              lrNumber: cFormLrNumber.trim() || null,
              affectInventory: cFormAffectInventory,
              notes: cFormNotes.trim() || null,
              termsAndConditions: cFormTerms.trim() || null,
            }
          : {
              customerId: cFormCustomerId || null,
              branchId: branchId || null,
              reason: cFormReason,
              deliveryAddress: cFormDeliveryAddress.trim() || null,
              transportMode: cFormTransportMode.trim() || null,
              vehicleNumber: cFormVehicleNumber.trim() || null,
              transporterName: cFormTransporterName.trim() || null,
              lrNumber: cFormLrNumber.trim() || null,
              affectInventory: cFormAffectInventory,
              notes: cFormNotes.trim() || null,
              termsAndConditions: cFormTerms.trim() || null,
              items: cFormItems.map((line) => ({
                productId: line.productId,
                orderedQuantity: line.quantity,
                unitPrice: line.unitPrice,
                taxRate: line.taxRate,
              })),
            },
      );
      setNotice(`Created Delivery Challan ${created.challanNumber}.`);
      setCModalOpen(false);
      await loadChallans();
    } catch (err) {
      setCFormError(
        err instanceof Error ? err.message : 'Failed to create delivery challan.',
      );
    } finally {
      setCFormSubmitting(false);
    }
  };

  const openRecordDeliveryModal = async (challanId: string) => {
    setBusyActionId(challanId);
    setError(null);
    try {
      const detail = await getChallan(challanId);
      const initialQtys: Record<string, string> = {};
      for (const item of detail.items) {
        const rem = Number.parseFloat(item.remainingQuantity);
        initialQtys[item.id] = rem > 0 ? formatDocQty(rem) : '0';
      }
      setDeliverChallan(detail);
      setDeliverQuantities(initialQtys);
      setDeliverNotes('');
      setDeliverIdempotencyKey(generateChallanIdempotencyKey());
      setDeliverError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load challan details.',
      );
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSubmitDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliverChallan) return;

    const linesToDeliver = deliverChallan.items
      .map((item) => ({
        challanItemId: item.id,
        qtyNum: Number.parseFloat(deliverQuantities[item.id] || '0'),
        rawQty: (deliverQuantities[item.id] || '').trim(),
      }))
      .filter((entry) => Number.isFinite(entry.qtyNum) && entry.qtyNum > 0);

    if (linesToDeliver.length === 0) {
      setDeliverError('Enter a delivery quantity greater than 0 for at least one item.');
      return;
    }

    setDeliverSubmitting(true);
    setDeliverError(null);
    try {
      const updated = await recordChallanDelivery(
        deliverChallan.id,
        {
          items: linesToDeliver.map((l) => ({
            challanItemId: l.challanItemId,
            quantity: l.rawQty,
          })),
          notes: deliverNotes.trim() || null,
          idempotencyKey: deliverIdempotencyKey,
        },
        deliverIdempotencyKey,
      );
      setNotice(
        `Recorded delivery for ${updated.challanNumber} (${CHALLAN_STATUS_STYLES[updated.status].label}).`,
      );
      setDeliverChallan(null);
      await loadChallans();
    } catch (err) {
      setDeliverError(
        err instanceof Error ? err.message : 'Failed to record delivery.',
      );
    } finally {
      setDeliverSubmitting(false);
    }
  };

  const handleSubmitCancelChallan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelChallanTarget) return;
    if (cancelChallanReason.trim().length < 3) {
      setCancelChallanError('Please enter a cancellation reason (at least 3 characters).');
      return;
    }

    setCancelChallanSubmitting(true);
    setCancelChallanError(null);
    try {
      const updated = await cancelChallan(cancelChallanTarget.id, {
        reason: cancelChallanReason.trim(),
      });
      setNotice(`Cancelled Delivery Challan ${updated.challanNumber}.`);
      setCancelChallanTarget(null);
      setCancelChallanReason('');
      await loadChallans();
    } catch (err) {
      setCancelChallanError(
        err instanceof Error ? err.message : 'Failed to cancel delivery challan.',
      );
    } finally {
      setCancelChallanSubmitting(false);
    }
  };

  const handlePreviewChallan = async (id: string) => {
    setBusyActionId(id);
    setError(null);
    try {
      const detail = await getChallan(id);
      setPreviewDoc({ kind: 'challan', data: detail });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load challan.');
    } finally {
      setBusyActionId(null);
    }
  };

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
            setNotice(
              'Create Quotations, Proforma Invoices (non-accounting), and Delivery Challans with partial dispatch tracking.',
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
            } else {
              setNotice(`Selected ${hit.entityType}: ${hit.title}`);
            }
          }}
        />

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Link
                  href="/sales"
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-[#F97316]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Sales &amp; Billing</span>
                </Link>
                <span>/</span>
                <span className="text-slate-900">Quotations, Proforma &amp; Challans</span>
              </div>
              <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Quotations, Proforma &amp; Delivery Challans
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Manage pre-sales estimates, non-tax proforma invoices, and goods dispatch challans.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={refreshAll}
                className="px-3 py-2 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh</span>
              </Button>
              {activeTab === 'quotations' && (
                <Button
                  variant="primary"
                  data-testid="new-quotation-btn"
                  disabled={!isAuthenticated}
                  onClick={openNewQuotationModal}
                  className="bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Quotation</span>
                </Button>
              )}
              {activeTab === 'proformas' && (
                <Button
                  variant="primary"
                  data-testid="new-proforma-btn"
                  disabled={!isAuthenticated}
                  onClick={openNewProformaModal}
                  className="bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Proforma</span>
                </Button>
              )}
              {activeTab === 'challans' && (
                <Button
                  variant="primary"
                  data-testid="new-challan-btn"
                  disabled={!isAuthenticated}
                  onClick={() => openNewChallanModal()}
                  className="bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Challan</span>
                </Button>
              )}
            </div>
          </div>

          {/* Unauthenticated Banner */}
          {!isAuthenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to create and manage quotations,
                  proforma invoices, and delivery challans.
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

          {/* Error / Notice Banners */}
          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
            >
              <div className="flex items-center gap-2 font-medium">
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

          {notice && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>{notice}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-1 hover:bg-emerald-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Summary KPI Cards */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Quotations
                </span>
                <FileSpreadsheet className="h-4 w-4 text-[#F97316]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {qTotal}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Estimates &amp; convertible quotes
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Proforma Invoices
                </span>
                <FileText className="h-4 w-4 text-[#F97316]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {pTotal}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Non-tax advance payment documents
              </p>
            </Card>
            <Card className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500">
                  Delivery Challans
                </span>
                <Truck className="h-4 w-4 text-[#F97316]" />
              </div>
              <p className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
                {cTotal}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Goods movement &amp; partial dispatches
              </p>
            </Card>
          </div>

          {/* 3-Tab Switcher */}
          <div
            role="tablist"
            aria-label="Sales Documents Tabs"
            className="flex flex-wrap gap-2 border-b border-slate-200 pb-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'quotations'}
              data-testid="tab-quotations"
              onClick={() => handleSelectTab('quotations')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'quotations'
                  ? 'bg-[#121212] text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Quotations</span>
              <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px]">
                {qTotal}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'proformas'}
              data-testid="tab-proformas"
              onClick={() => handleSelectTab('proformas')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'proformas'
                  ? 'bg-[#121212] text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Proforma Invoices</span>
              <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px]">
                {pTotal}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'challans'}
              data-testid="tab-challans"
              onClick={() => handleSelectTab('challans')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                activeTab === 'challans'
                  ? 'bg-[#121212] text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Truck className="h-3.5 w-3.5" />
              <span>Delivery Challans</span>
              <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px]">
                {cTotal}
              </span>
            </button>
          </div>

          {/* =============================================================== */}
          {/* TAB 1: QUOTATIONS                                               */}
          {/* =============================================================== */}
          {activeTab === 'quotations' && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={qSearch}
                    onChange={(e) => setQSearch(e.target.value)}
                    placeholder="Search quotation # or customer..."
                    aria-label="Search quotations"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter quotations by status"
                    value={qStatus}
                    onChange={(e) => {
                      setQStatus(e.target.value as '' | QuotationStatus);
                      setQPage(1);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                  >
                    {QUOTATION_STATUS_FILTER_OPTIONS.map((opt) => (
                      <option key={opt.value || 'ALL'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Quotation #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Issued / Valid Until</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {qLoading ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#F97316]" />
                        </td>
                      </tr>
                    ) : quotations.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          No quotations found. Create your first quotation to get started.
                        </td>
                      </tr>
                    ) : (
                      quotations.map((q) => {
                        const statusMeta = QUOTATION_STATUS_STYLES[q.status];
                        const isBusy = busyActionId === q.id;
                        const canEdit = q.status === 'DRAFT' || q.status === 'SENT';
                        const canSend = q.status === 'DRAFT';
                        const canAccept = q.status === 'DRAFT' || q.status === 'SENT';
                        const canReject = q.status === 'DRAFT' || q.status === 'SENT';
                        const canCancel =
                          q.status === 'DRAFT' ||
                          q.status === 'SENT' ||
                          q.status === 'ACCEPTED';
                        const canCreateChallan =
                          q.status === 'ACCEPTED' || q.status === 'CONVERTED';
                        const canConvert = q.status === 'ACCEPTED';

                        return (
                          <tr
                            key={q.id}
                            data-testid={`quotation-row-${q.id}`}
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">
                                {q.quotationNumber}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {q.itemCount} item{q.itemCount === 1 ? '' : 's'}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800">
                                {q.customer.name}
                              </p>
                              {q.customer.phone && (
                                <p className="text-[11px] text-slate-500">
                                  {q.customer.phone}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              <p>{formatDocDate(q.issuedAt)}</p>
                              <p className="text-[11px] text-slate-500">
                                Valid: {formatDocDate(q.validUntil)}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-slate-900">
                              {formatINRDisplay(q.totalAmount)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-col items-start gap-1">
                                <Badge tone={statusMeta.tone}>
                                  {statusMeta.label}
                                </Badge>
                                {q.convertedInvoice && (
                                  <Link
                                    href={`/sales/${q.convertedInvoice.id}`}
                                    data-testid={`converted-invoice-link-${q.id}`}
                                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700 hover:underline"
                                  >
                                    <span>{q.convertedInvoice.invoiceNumber}</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </Link>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handlePreviewQuotation(q.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Preview</span>
                                </button>
                                {canEdit && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void openEditQuotationModal(q.id)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    <span>Edit</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDuplicateQuotation(q)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Copy className="h-3 w-3" />
                                  <span>Duplicate</span>
                                </button>
                                {canSend && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleQuotationStatusChange(q, 'SENT')
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                                  >
                                    <Send className="h-3 w-3" />
                                    <span>Send</span>
                                  </button>
                                )}
                                {canAccept && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleQuotationStatusChange(q, 'ACCEPTED')
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                                  >
                                    <FileCheck2 className="h-3 w-3" />
                                    <span>Accept</span>
                                  </button>
                                )}
                                {canReject && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleQuotationStatusChange(q, 'REJECTED')
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                  >
                                    <span>Reject</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleQuickGenerateProforma(q)}
                                  className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-100"
                                >
                                  <FileText className="h-3 w-3" />
                                  <span>Generate Proforma</span>
                                </button>
                                {canCreateChallan && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openNewChallanModal(q)}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-200"
                                  >
                                    <Truck className="h-3 w-3" />
                                    <span>Create Challan</span>
                                  </button>
                                )}
                                {canConvert && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => openConvertModal(q)}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#F97316] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#EA580C]"
                                  >
                                    <ArrowRightLeft className="h-3 w-3" />
                                    <span>Convert to Invoice</span>
                                  </button>
                                )}
                                {canCancel && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleQuotationStatusChange(q, 'CANCELLED')
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Ban className="h-3 w-3" />
                                    <span>Cancel</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {qPage} of {qTotalPages} ({qTotal} total)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    disabled={qPage <= 1}
                    onClick={() => setQPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 text-xs"
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={qPage >= qTotalPages}
                    onClick={() => setQPage((p) => Math.min(qTotalPages, p + 1))}
                    className="px-2.5 py-1 text-xs"
                  >
                    Next
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {/* =============================================================== */}
          {/* TAB 2: PROFORMA INVOICES                                        */}
          {/* =============================================================== */}
          {activeTab === 'proformas' && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={pSearch}
                    onChange={(e) => setPSearch(e.target.value)}
                    placeholder="Search proforma # or customer..."
                    aria-label="Search proforma invoices"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-800">
                    Non-Accounting · Not a Tax Invoice
                  </span>
                  <select
                    aria-label="Filter proformas by status"
                    value={pStatus}
                    onChange={(e) => {
                      setPStatus(e.target.value as '' | ProformaStatus);
                      setPPage(1);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                  >
                    {PROFORMA_STATUS_FILTER_OPTIONS.map((opt) => (
                      <option key={opt.value || 'ALL'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Proforma #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Ref Quotation</th>
                      <th className="px-4 py-3">Issued / Valid</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pLoading ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#F97316]" />
                        </td>
                      </tr>
                    ) : proformas.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          No proforma invoices found. Generate one from a quotation or create standalone.
                        </td>
                      </tr>
                    ) : (
                      proformas.map((p) => {
                        const statusMeta = PROFORMA_STATUS_STYLES[p.status];
                        const isBusy = busyActionId === p.id;
                        return (
                          <tr
                            key={p.id}
                            data-testid={`proforma-row-${p.id}`}
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">
                                {p.proformaNumber}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {p.itemCount} item{p.itemCount === 1 ? '' : 's'}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800">
                                {p.customer.name}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {p.quotation ? p.quotation.quotationNumber : 'Standalone'}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              <p>{formatDocDate(p.issuedAt)}</p>
                              <p className="text-[11px] text-slate-500">
                                Valid: {formatDocDate(p.validUntil)}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-slate-900">
                              {formatINRDisplay(p.totalAmount)}
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handlePreviewProforma(p.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Preview</span>
                                </button>
                                {p.status === 'DRAFT' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleProformaStatusChange(p, 'ISSUED')
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-1 text-[11px] font-semibold text-orange-700 hover:bg-orange-100"
                                  >
                                    <Send className="h-3 w-3" />
                                    <span>Issue</span>
                                  </button>
                                )}
                                {p.status !== 'CANCELLED' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleProformaStatusChange(p, 'CANCELLED')
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Ban className="h-3 w-3" />
                                    <span>Cancel</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {pPage} of {pTotalPages} ({pTotal} total)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    disabled={pPage <= 1}
                    onClick={() => setPPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 text-xs"
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={pPage >= pTotalPages}
                    onClick={() => setPPage((p) => Math.min(pTotalPages, p + 1))}
                    className="px-2.5 py-1 text-xs"
                  >
                    Next
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {/* =============================================================== */}
          {/* TAB 3: DELIVERY CHALLANS                                        */}
          {/* =============================================================== */}
          {activeTab === 'challans' && (
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={cSearch}
                    onChange={(e) => setCSearch(e.target.value)}
                    placeholder="Search challan #, vehicle, customer..."
                    aria-label="Search delivery challans"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <select
                  aria-label="Filter challans by status"
                  value={cStatus}
                  onChange={(e) => {
                    setCStatus(e.target.value as '' | DeliveryChallanStatus);
                    setCPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-[#F97316] focus:outline-none"
                >
                  {CHALLAN_STATUS_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value || 'ALL'} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Challan #</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Reason / Ref</th>
                      <th className="px-4 py-3">Date / Dispatches</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cLoading ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#F97316]" />
                        </td>
                      </tr>
                    ) : challans.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-4 py-10 text-center text-slate-500"
                        >
                          No delivery challans found. Create one from an accepted quotation or standalone.
                        </td>
                      </tr>
                    ) : (
                      challans.map((c) => {
                        const statusMeta = CHALLAN_STATUS_STYLES[c.status];
                        const isBusy = busyActionId === c.id;
                        const canDeliver =
                          c.status === 'PENDING' ||
                          c.status === 'PARTIALLY_DELIVERED';
                        const canCancel = c.status !== 'CANCELLED';

                        return (
                          <tr
                            key={c.id}
                            data-testid={`challan-row-${c.id}`}
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-900">
                                {c.challanNumber}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {c.itemCount} item{c.itemCount === 1 ? '' : 's'}
                                {c.affectInventory ? ' · Deducts Stock' : ''}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-slate-800">
                                {c.customer.name}
                              </p>
                              {c.vehicleNumber && (
                                <p className="text-[11px] text-slate-500">
                                  Vehicle: {c.vehicleNumber}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              <p>{CHALLAN_REASON_LABELS[c.reason]}</p>
                              <p className="text-[11px] text-slate-500">
                                {c.quotation
                                  ? `Ref: ${c.quotation.quotationNumber}`
                                  : c.salesInvoice
                                    ? `Ref: ${c.salesInvoice.invoiceNumber}`
                                    : 'Standalone'}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              <p>{formatDocDate(c.challanDate)}</p>
                              <p className="text-[11px] text-slate-500">
                                {c.dispatchCount} dispatch
                                {c.dispatchCount === 1 ? '' : 'es'}
                              </p>
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handlePreviewChallan(c.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Preview</span>
                                </button>
                                {canDeliver && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void openRecordDeliveryModal(c.id)}
                                    className="inline-flex items-center gap-1 rounded-md bg-[#F97316] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#EA580C]"
                                  >
                                    <PackageCheck className="h-3 w-3" />
                                    <span>Record Delivery</span>
                                  </button>
                                )}
                                {canCancel && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setCancelChallanTarget(c);
                                      setCancelChallanReason('');
                                      setCancelChallanError(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Ban className="h-3 w-3" />
                                    <span>Cancel</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
                <span>
                  Page {cPage} of {cTotalPages} ({cTotal} total)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    disabled={cPage <= 1}
                    onClick={() => setCPage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1 text-xs"
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={cPage >= cTotalPages}
                    onClick={() => setCPage((p) => Math.min(cTotalPages, p + 1))}
                    className="px-2.5 py-1 text-xs"
                  >
                    Next
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </main>
      </div>

      {/* =================================================================== */}
      {/* MODAL: CREATE / EDIT QUOTATION                                      */}
      {/* =================================================================== */}
      {qModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingQuotationId ? 'Edit Quotation' : 'New Quotation'}
          data-testid="quotation-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#121212] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">
                {editingQuotationId ? 'Edit Quotation' : 'New Quotation'}
              </h2>
              <button
                type="button"
                onClick={() => setQModalOpen(false)}
                aria-label="Close quotation modal"
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitQuotation}
              className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
            >
              {qFormError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                  {qFormError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="q-customer"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Customer
                  </label>
                  <select
                    id="q-customer"
                    value={qFormCustomerId}
                    onChange={(e) => setQFormCustomerId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="">Walk-In Customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="q-gst-type"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    GST Type
                  </label>
                  <select
                    id="q-gst-type"
                    value={qFormGstType}
                    onChange={(e) => setQFormGstType(e.target.value as GstType)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
                    <option value="INTER_STATE">Inter-State (IGST)</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="q-valid-until"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Valid Until
                  </label>
                  <input
                    id="q-valid-until"
                    type="date"
                    value={qFormValidUntil}
                    onChange={(e) => setQFormValidUntil(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              {/* Add Product Line */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <label
                  htmlFor="q-add-product"
                  className="mb-1.5 block font-semibold text-slate-700"
                >
                  Add Product Line Item
                </label>
                <div className="flex gap-2">
                  <select
                    id="q-add-product"
                    value={qFormSelectedProductId}
                    onChange={(e) => setQFormSelectedProductId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="">Select a product...</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sku}) — {formatINRDisplay(p.salePrice)}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="secondary"
                    data-testid="q-add-item-btn"
                    onClick={() =>
                      addProductToDraft(qFormSelectedProductId, setQFormItems, () =>
                        setQFormSelectedProductId(''),
                      )
                    }
                    className="px-3 py-2 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </Button>
                </div>

                {qFormItems.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                        <tr>
                          <th className="px-2.5 py-2">Product</th>
                          <th className="px-2.5 py-2 text-right">Qty</th>
                          <th className="px-2.5 py-2 text-right">Price</th>
                          <th className="px-2.5 py-2 text-right">Disc</th>
                          <th className="px-2.5 py-2 text-right">GST %</th>
                          <th className="px-2.5 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {qFormItems.map((line, idx) => (
                          <tr key={line.productId}>
                            <td className="px-2.5 py-2 font-medium text-slate-800">
                              {line.name}
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="any"
                                min="0.001"
                                aria-label={`Quantity for ${line.name}`}
                                data-testid={`q-item-qty-${idx}`}
                                value={line.quantity}
                                onChange={(e) =>
                                  setQFormItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, quantity: e.target.value }
                                        : it,
                                    ),
                                  )
                                }
                                className="w-20 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                aria-label={`Unit price for ${line.name}`}
                                value={line.unitPrice}
                                onChange={(e) =>
                                  setQFormItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, unitPrice: e.target.value }
                                        : it,
                                    ),
                                  )
                                }
                                className="w-24 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                aria-label={`Discount for ${line.name}`}
                                value={line.discountAmount}
                                onChange={(e) =>
                                  setQFormItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, discountAmount: e.target.value }
                                        : it,
                                    ),
                                  )
                                }
                                className="w-20 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                max="100"
                                aria-label={`GST rate for ${line.name}`}
                                value={line.taxRate}
                                onChange={(e) =>
                                  setQFormItems((prev) =>
                                    prev.map((it, i) =>
                                      i === idx
                                        ? { ...it, taxRate: e.target.value }
                                        : it,
                                    ),
                                  )
                                }
                                className="w-16 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right">
                              <button
                                type="button"
                                aria-label={`Remove ${line.name}`}
                                onClick={() =>
                                  setQFormItems((prev) =>
                                    prev.filter((_, i) => i !== idx),
                                  )
                                }
                                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Discount, Round-off & Live Totals */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="q-invoice-discount"
                      className="mb-1 block font-semibold text-slate-700"
                    >
                      Document Discount (INR)
                    </label>
                    <input
                      id="q-invoice-discount"
                      type="number"
                      step="0.01"
                      min="0"
                      value={qFormInvoiceDiscount}
                      onChange={(e) => setQFormInvoiceDiscount(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={qFormApplyRoundOff}
                      onChange={(e) => setQFormApplyRoundOff(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#F97316]"
                    />
                    <span>Apply nearest-rupee round-off</span>
                  </label>
                </div>

                <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span>{formatINRDisplay(qFormTotals.subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Discount</span>
                    <span>-{formatINRDisplay(qFormTotals.totalDiscount)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax ({qFormGstType === 'INTER_STATE' ? 'IGST' : 'CGST+SGST'})</span>
                    <span>{formatINRDisplay(qFormTotals.taxAmount)}</span>
                  </div>
                  {qFormApplyRoundOff && (
                    <div className="flex justify-between text-slate-600">
                      <span>Round Off</span>
                      <span>{formatINRDisplay(qFormTotals.roundOff)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold text-slate-900">
                    <span>Grand Total</span>
                    <span>{formatINRDisplay(qFormTotals.grandTotal)}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="q-notes"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Notes
                  </label>
                  <textarea
                    id="q-notes"
                    rows={2}
                    value={qFormNotes}
                    onChange={(e) => setQFormNotes(e.target.value)}
                    placeholder="Optional notes for customer..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="q-terms"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Terms &amp; Conditions
                  </label>
                  <textarea
                    id="q-terms"
                    rows={2}
                    value={qFormTerms}
                    onChange={(e) => setQFormTerms(e.target.value)}
                    placeholder="Validity, delivery timeline, payment terms..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setQModalOpen(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  data-testid="q-submit-btn"
                  disabled={qFormSubmitting}
                  className="bg-[#F97316] text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {qFormSubmitting
                    ? 'Saving...'
                    : editingQuotationId
                      ? 'Save Changes'
                      : 'Create Quotation'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: CONVERT QUOTATION TO SALES INVOICE                           */}
      {/* =================================================================== */}
      {convertTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Convert Quotation to Sales Invoice"
          data-testid="convert-quotation-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#121212] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">
                Convert {convertTarget.quotationNumber} to Invoice
              </h2>
              <button
                type="button"
                onClick={() => setConvertTarget(null)}
                aria-label="Close convert modal"
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {convertedResult ? (
              <div className="space-y-4 p-5 text-xs">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">
                  <p className="font-bold">Sales Invoice Created Successfully!</p>
                  <p className="mt-1">
                    Invoice Number:{' '}
                    <strong data-testid="converted-invoice-number">
                      {convertedResult.invoiceNumber}
                    </strong>
                  </p>
                  <p className="mt-0.5">
                    Total Amount: {formatINRDisplay(convertedResult.totalAmount)}
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setConvertTarget(null)}
                    className="text-xs"
                  >
                    Close
                  </Button>
                  <Link
                    href={`/sales/${convertedResult.invoiceId}`}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    <span>Open Invoice</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConvertQuotation} className="space-y-4 p-5 text-xs">
                {convertError && (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                    {convertError}
                  </div>
                )}

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="font-semibold text-slate-800">
                    {convertTarget.customer.name}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    Quotation Total:{' '}
                    <strong>{formatINRDisplay(convertTarget.totalAmount)}</strong>
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="convert-payment-mode"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Payment Mode
                  </label>
                  <select
                    id="convert-payment-mode"
                    value={convertPaymentMode}
                    onChange={(e) =>
                      setConvertPaymentMode(e.target.value as PaymentMode)
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="convert-paid-amount"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Paid Amount (optional — leave blank for full/default)
                  </label>
                  <input
                    id="convert-paid-amount"
                    type="number"
                    step="0.01"
                    min="0"
                    value={convertPaidAmount}
                    onChange={(e) => setConvertPaidAmount(e.target.value)}
                    placeholder={convertTarget.totalAmount}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="convert-notes"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Invoice Notes (optional)
                  </label>
                  <input
                    id="convert-notes"
                    type="text"
                    value={convertNotes}
                    onChange={(e) => setConvertNotes(e.target.value)}
                    placeholder="Converted from quotation..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>

                {convertPaymentMode === 'CREDIT' && (
                  <div>
                    <label
                      htmlFor="convert-credit-override"
                      className="mb-1 block font-semibold text-slate-700"
                    >
                      Credit Limit Override Reason (if exceeding limit)
                    </label>
                    <input
                      id="convert-credit-override"
                      type="text"
                      value={convertCreditOverride}
                      onChange={(e) => setConvertCreditOverride(e.target.value)}
                      placeholder="Optional override justification"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                  <Button
                    variant="secondary"
                    onClick={() => setConvertTarget(null)}
                    className="text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    data-testid="confirm-convert-btn"
                    disabled={convertSubmitting}
                    className="bg-[#F97316] text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    {convertSubmitting ? 'Converting...' : 'Confirm Conversion'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: CREATE PROFORMA INVOICE                                      */}
      {/* =================================================================== */}
      {pModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Proforma Invoice"
          data-testid="proforma-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#121212] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">New Proforma Invoice</h2>
              <button
                type="button"
                onClick={() => setPModalOpen(false)}
                aria-label="Close proforma modal"
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitProforma}
              className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
            >
              <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-orange-900">
                <strong>PROFORMA INVOICE — NOT A TAX INVOICE:</strong> Creating a
                proforma does not post accounting entries, GST liability, or stock
                deductions.
              </div>

              {pFormError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                  {pFormError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPFormMode('standalone')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    pFormMode === 'standalone'
                      ? 'bg-[#121212] text-white'
                      : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Standalone Proforma
                </button>
                <button
                  type="button"
                  onClick={() => setPFormMode('quotation')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    pFormMode === 'quotation'
                      ? 'bg-[#121212] text-white'
                      : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  From Existing Quotation
                </button>
              </div>

              {pFormMode === 'quotation' ? (
                <div>
                  <label
                    htmlFor="p-quotation"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Source Quotation
                  </label>
                  <select
                    id="p-quotation"
                    value={pFormQuotationId}
                    onChange={(e) => setPFormQuotationId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  >
                    <option value="">Select quotation...</option>
                    {quotations.map((q) => (
                      <option key={q.id} value={q.id}>
                        {q.quotationNumber} — {q.customer.name} (
                        {formatINRDisplay(q.totalAmount)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="p-customer"
                        className="mb-1 block font-semibold text-slate-700"
                      >
                        Customer
                      </label>
                      <select
                        id="p-customer"
                        value={pFormCustomerId}
                        onChange={(e) => setPFormCustomerId(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                      >
                        <option value="">Walk-In Customer</option>
                        {customers.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="p-gst-type"
                        className="mb-1 block font-semibold text-slate-700"
                      >
                        GST Type
                      </label>
                      <select
                        id="p-gst-type"
                        value={pFormGstType}
                        onChange={(e) => setPFormGstType(e.target.value as GstType)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                      >
                        <option value="INTRA_STATE">Intra-State (CGST + SGST)</option>
                        <option value="INTER_STATE">Inter-State (IGST)</option>
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="p-valid-until"
                        className="mb-1 block font-semibold text-slate-700"
                      >
                        Valid Until
                      </label>
                      <input
                        id="p-valid-until"
                        type="date"
                        value={pFormValidUntil}
                        onChange={(e) => setPFormValidUntil(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <label
                      htmlFor="p-add-product"
                      className="mb-1.5 block font-semibold text-slate-700"
                    >
                      Add Product Line Item
                    </label>
                    <div className="flex gap-2">
                      <select
                        id="p-add-product"
                        value={pFormSelectedProductId}
                        onChange={(e) => setPFormSelectedProductId(e.target.value)}
                        className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                      >
                        <option value="">Select a product...</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku}) — {formatINRDisplay(p.salePrice)}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          addProductToDraft(pFormSelectedProductId, setPFormItems, () =>
                            setPFormSelectedProductId(''),
                          )
                        }
                        className="px-3 py-2 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </Button>
                    </div>

                    {pFormItems.length > 0 && (
                      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                            <tr>
                              <th className="px-2.5 py-2">Product</th>
                              <th className="px-2.5 py-2 text-right">Qty</th>
                              <th className="px-2.5 py-2 text-right">Price</th>
                              <th className="px-2.5 py-2 text-right">GST %</th>
                              <th className="px-2.5 py-2" />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {pFormItems.map((line, idx) => (
                              <tr key={line.productId}>
                                <td className="px-2.5 py-2 font-medium text-slate-800">
                                  {line.name}
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  <input
                                    type="number"
                                    step="any"
                                    min="0.001"
                                    value={line.quantity}
                                    onChange={(e) =>
                                      setPFormItems((prev) =>
                                        prev.map((it, i) =>
                                          i === idx
                                            ? { ...it, quantity: e.target.value }
                                            : it,
                                        ),
                                      )
                                    }
                                    className="w-20 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                                  />
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={line.unitPrice}
                                    onChange={(e) =>
                                      setPFormItems((prev) =>
                                        prev.map((it, i) =>
                                          i === idx
                                            ? { ...it, unitPrice: e.target.value }
                                            : it,
                                        ),
                                      )
                                    }
                                    className="w-24 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                                  />
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100"
                                    value={line.taxRate}
                                    onChange={(e) =>
                                      setPFormItems((prev) =>
                                        prev.map((it, i) =>
                                          i === idx
                                            ? { ...it, taxRate: e.target.value }
                                            : it,
                                        ),
                                      )
                                    }
                                    className="w-16 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                                  />
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPFormItems((prev) =>
                                        prev.filter((_, i) => i !== idx),
                                      )
                                    }
                                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-xs">
                        <span>Discount:</span>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={pFormInvoiceDiscount}
                          onChange={(e) => setPFormInvoiceDiscount(e.target.value)}
                          className="w-24 rounded border border-slate-200 bg-white px-2 py-1 text-right text-xs"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-xs">
                        <input
                          type="checkbox"
                          checked={pFormApplyRoundOff}
                          onChange={(e) => setPFormApplyRoundOff(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span>Round Off</span>
                      </label>
                    </div>
                    <div className="text-sm font-bold text-slate-900 tabular-nums">
                      Total: {formatINRDisplay(pFormTotals.grandTotal)}
                    </div>
                  </div>
                </>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="p-notes"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Notes
                  </label>
                  <textarea
                    id="p-notes"
                    rows={2}
                    value={pFormNotes}
                    onChange={(e) => setPFormNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="p-terms"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Terms &amp; Conditions
                  </label>
                  <textarea
                    id="p-terms"
                    rows={2}
                    value={pFormTerms}
                    onChange={(e) => setPFormTerms(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setPModalOpen(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  data-testid="p-submit-btn"
                  disabled={pFormSubmitting}
                  className="bg-[#F97316] text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {pFormSubmitting ? 'Creating...' : 'Create Proforma'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: CREATE DELIVERY CHALLAN                                      */}
      {/* =================================================================== */}
      {cModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="New Delivery Challan"
          data-testid="challan-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#121212] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">New Delivery Challan</h2>
              <button
                type="button"
                onClick={() => setCModalOpen(false)}
                aria-label="Close challan modal"
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitChallan}
              className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
            >
              {cFormError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                  {cFormError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCFormMode('standalone')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    cFormMode === 'standalone'
                      ? 'bg-[#121212] text-white'
                      : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Standalone Challan
                </button>
                <button
                  type="button"
                  onClick={() => setCFormMode('quotation')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    cFormMode === 'quotation'
                      ? 'bg-[#121212] text-white'
                      : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  From Accepted / Converted Quotation
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {cFormMode === 'quotation' ? (
                  <div>
                    <label
                      htmlFor="c-quotation"
                      className="mb-1 block font-semibold text-slate-700"
                    >
                      Source Quotation
                    </label>
                    <select
                      id="c-quotation"
                      value={cFormQuotationId}
                      onChange={(e) => setCFormQuotationId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="">Select quotation...</option>
                      {eligibleChallansQuotations.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.quotationNumber} — {q.customer.name} ({q.status})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="c-customer"
                      className="mb-1 block font-semibold text-slate-700"
                    >
                      Customer
                    </label>
                    <select
                      id="c-customer"
                      value={cFormCustomerId}
                      onChange={(e) => setCFormCustomerId(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="">Walk-In Customer</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="c-reason"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Reason for Movement
                  </label>
                  <select
                    id="c-reason"
                    value={cFormReason}
                    onChange={(e) =>
                      setCFormReason(e.target.value as DeliveryChallanReason)
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  >
                    {CHALLAN_REASON_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="c-delivery-address"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Delivery Address
                </label>
                <input
                  id="c-delivery-address"
                  type="text"
                  value={cFormDeliveryAddress}
                  onChange={(e) => setCFormDeliveryAddress(e.target.value)}
                  placeholder="Destination warehouse or customer site address"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label
                    htmlFor="c-transport-mode"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Transport Mode
                  </label>
                  <input
                    id="c-transport-mode"
                    type="text"
                    value={cFormTransportMode}
                    onChange={(e) => setCFormTransportMode(e.target.value)}
                    placeholder="Road / Courier"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-vehicle-number"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Vehicle Number
                  </label>
                  <input
                    id="c-vehicle-number"
                    type="text"
                    value={cFormVehicleNumber}
                    onChange={(e) => setCFormVehicleNumber(e.target.value)}
                    placeholder="KA-01-AB-1234"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-transporter"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Transporter
                  </label>
                  <input
                    id="c-transporter"
                    type="text"
                    value={cFormTransporterName}
                    onChange={(e) => setCFormTransporterName(e.target.value)}
                    placeholder="Logistics partner"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-lr-number"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    LR / GR Number
                  </label>
                  <input
                    id="c-lr-number"
                    type="text"
                    value={cFormLrNumber}
                    onChange={(e) => setCFormLrNumber(e.target.value)}
                    placeholder="LR-998877"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={cFormAffectInventory}
                  onChange={(e) => setCFormAffectInventory(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#F97316]"
                />
                <span>Deduct warehouse inventory on delivery</span>
              </label>

              {cFormMode === 'standalone' && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <label
                    htmlFor="c-add-product"
                    className="mb-1.5 block font-semibold text-slate-700"
                  >
                    Add Goods Line Item
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="c-add-product"
                      value={cFormSelectedProductId}
                      onChange={(e) => setCFormSelectedProductId(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                    >
                      <option value="">Select a product...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.sku}) — {formatINRDisplay(p.salePrice)}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="secondary"
                      onClick={() =>
                        addProductToDraft(cFormSelectedProductId, setCFormItems, () =>
                          setCFormSelectedProductId(''),
                        )
                      }
                      className="px-3 py-2 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add</span>
                    </Button>
                  </div>

                  {cFormItems.length > 0 && (
                    <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full text-left text-xs tabular-nums">
                        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                          <tr>
                            <th className="px-2.5 py-2">Product</th>
                            <th className="px-2.5 py-2 text-right">Ordered Qty</th>
                            <th className="px-2.5 py-2 text-right">Rate</th>
                            <th className="px-2.5 py-2" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {cFormItems.map((line, idx) => (
                            <tr key={line.productId}>
                              <td className="px-2.5 py-2 font-medium text-slate-800">
                                {line.name}
                              </td>
                              <td className="px-2.5 py-2 text-right">
                                <input
                                  type="number"
                                  step="any"
                                  min="0.001"
                                  value={line.quantity}
                                  onChange={(e) =>
                                    setCFormItems((prev) =>
                                      prev.map((it, i) =>
                                        i === idx
                                          ? { ...it, quantity: e.target.value }
                                          : it,
                                      ),
                                    )
                                  }
                                  className="w-20 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                                />
                              </td>
                              <td className="px-2.5 py-2 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={line.unitPrice}
                                  onChange={(e) =>
                                    setCFormItems((prev) =>
                                      prev.map((it, i) =>
                                        i === idx
                                          ? { ...it, unitPrice: e.target.value }
                                          : it,
                                      ),
                                    )
                                  }
                                  className="w-24 rounded border border-slate-200 px-2 py-1 text-right text-xs"
                                />
                              </td>
                              <td className="px-2.5 py-2 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCFormItems((prev) =>
                                      prev.filter((_, i) => i !== idx),
                                    )
                                  }
                                  className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="c-notes"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Notes
                  </label>
                  <textarea
                    id="c-notes"
                    rows={2}
                    value={cFormNotes}
                    onChange={(e) => setCFormNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="c-terms"
                    className="mb-1 block font-semibold text-slate-700"
                  >
                    Terms &amp; Conditions
                  </label>
                  <textarea
                    id="c-terms"
                    rows={2}
                    value={cFormTerms}
                    onChange={(e) => setCFormTerms(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setCModalOpen(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  data-testid="c-submit-btn"
                  disabled={cFormSubmitting}
                  className="bg-[#F97316] text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {cFormSubmitting ? 'Creating...' : 'Create Challan'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: RECORD DELIVERY (PARTIAL OR FULL)                            */}
      {/* =================================================================== */}
      {deliverChallan && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Record Delivery"
          data-testid="record-delivery-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#121212] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">
                Record Delivery — {deliverChallan.challanNumber}
              </h2>
              <button
                type="button"
                onClick={() => setDeliverChallan(null)}
                aria-label="Close record delivery modal"
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitDelivery}
              className="flex-1 space-y-4 overflow-y-auto p-5 text-xs"
            >
              {deliverError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                  {deliverError}
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Product</th>
                      <th className="px-3 py-2 text-right">Ordered</th>
                      <th className="px-3 py-2 text-right">Delivered</th>
                      <th className="px-3 py-2 text-right">Remaining</th>
                      <th className="px-3 py-2 text-right">Deliver Now</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {deliverChallan.items.map((item, idx) => {
                      const rem = Number.parseFloat(item.remainingQuantity);
                      return (
                        <tr key={item.id}>
                          <td className="px-3 py-2 font-medium text-slate-800">
                            {item.description || item.product.name}
                          </td>
                          <td className="px-3 py-2 text-right">
                            {formatDocQty(item.orderedQuantity)}
                          </td>
                          <td className="px-3 py-2 text-right text-emerald-700">
                            {formatDocQty(item.deliveredQuantity)}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-amber-700">
                            {formatDocQty(item.remainingQuantity)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <input
                              type="number"
                              step="any"
                              min="0"
                              max={rem}
                              disabled={rem <= 0}
                              data-testid={`deliver-qty-input-${idx}`}
                              aria-label={`Deliver quantity for ${item.product.name}`}
                              value={deliverQuantities[item.id] ?? '0'}
                              onChange={(e) =>
                                setDeliverQuantities((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              className="w-24 rounded border border-slate-200 px-2 py-1 text-right text-xs disabled:bg-slate-100"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div>
                <label
                  htmlFor="deliver-notes"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Dispatch Notes (optional)
                </label>
                <input
                  id="deliver-notes"
                  type="text"
                  value={deliverNotes}
                  onChange={(e) => setDeliverNotes(e.target.value)}
                  placeholder="Vehicle / receiver / gate pass remarks..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setDeliverChallan(null)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  data-testid="confirm-deliver-btn"
                  disabled={deliverSubmitting}
                  className="bg-[#F97316] text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {deliverSubmitting ? 'Recording...' : 'Confirm Delivery'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL: CANCEL CHALLAN                                               */}
      {/* =================================================================== */}
      {cancelChallanTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancel Delivery Challan"
          data-testid="cancel-challan-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#121212] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">
                Cancel {cancelChallanTarget.challanNumber}
              </h2>
              <button
                type="button"
                onClick={() => setCancelChallanTarget(null)}
                aria-label="Close cancel challan modal"
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitCancelChallan} className="space-y-4 p-5 text-xs">
              {cancelChallanError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
                  {cancelChallanError}
                </div>
              )}

              <p className="text-slate-600">
                Cancelling this delivery challan marks it permanently cancelled.
                {cancelChallanTarget.affectInventory
                  ? ' Any previously deducted warehouse stock will be reversed automatically.'
                  : ''}
              </p>

              <div>
                <label
                  htmlFor="cancel-challan-reason"
                  className="mb-1 block font-semibold text-slate-700"
                >
                  Cancellation Reason *
                </label>
                <textarea
                  id="cancel-challan-reason"
                  rows={3}
                  required
                  minLength={3}
                  value={cancelChallanReason}
                  onChange={(e) => setCancelChallanReason(e.target.value)}
                  placeholder="Enter reason for cancelling delivery challan..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setCancelChallanTarget(null)}
                  className="text-xs"
                >
                  Keep Challan
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  disabled={cancelChallanSubmitting}
                  className="text-xs font-semibold"
                >
                  {cancelChallanSubmitting ? 'Cancelling...' : 'Confirm Cancel'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* A4 Document Preview / Print Modal */}
      <DocumentPrintModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}
