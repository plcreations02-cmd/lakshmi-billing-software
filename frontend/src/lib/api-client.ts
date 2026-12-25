import {
  DashboardOverviewSchema,
  DashboardSearchResultSchema,
  type DashboardOverview,
  type DashboardRange,
  type DashboardSearchResult,
} from '@pl/shared';

export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const ACCESS_TOKEN_KEY = 'lakshmi_access_token';

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAccessToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clearAccessToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export class ApiClientError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

interface ApiEnvelope<T> {
  ok: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
  message?: string | string[];
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
  requireAuth = false,
): Promise<T> {
  const token = getAccessToken();
  if (requireAuth && !token) {
    throw new ApiClientError('Authentication required', 401, 'UNAUTHORIZED');
  }

  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    cache: 'no-store',
  });

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await res.json()) as ApiEnvelope<T>;
  } catch {
    if (!res.ok) {
      throw new ApiClientError(`Request failed (${res.status})`, res.status);
    }
    throw new ApiClientError('Invalid JSON response from server', res.status);
  }

  if (!res.ok || !payload || payload.ok === false) {
    const errMsg =
      payload?.error?.message ||
      (Array.isArray(payload?.message) ? payload.message.join(', ') : payload?.message) ||
      `Request failed (${res.status})`;
    const errCode = payload?.error?.code || (res.status === 401 ? 'UNAUTHORIZED' : 'API_ERROR');
    throw new ApiClientError(errMsg, res.status, errCode);
  }

  return (payload.data !== undefined ? payload.data : (payload as unknown as T));
}

export interface AuthSessionResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  user?: {
    id: string;
    fullName: string;
    email: string;
    businessId: string;
    roleName?: string;
  };
  business?: {
    id: string;
    name: string;
  };
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterOwnerPayload {
  name: string;
  email: string;
  password: string;
  businessName?: string;
  legalName?: string;
}

export async function loginOwner(input: LoginPayload): Promise<AuthSessionResponse> {
  const data = await requestJson<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (data.accessToken) {
    setAccessToken(data.accessToken);
  }
  return data;
}

export async function registerOwner(
  input: RegisterOwnerPayload,
): Promise<AuthSessionResponse> {
  const data = await requestJson<AuthSessionResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (data.accessToken) {
    setAccessToken(data.accessToken);
  }
  return data;
}

export interface BusinessMembership {
  id: string;
  name: string;
  legalName?: string | null;
  gstin?: string | null;
  currency?: string;
  roleName?: string;
}

export async function fetchMyBusinesses(): Promise<BusinessMembership[]> {
  return requestJson<BusinessMembership[]>('/api/businesses/me', { method: 'GET' }, true);
}

export async function fetchDashboardOverview(
  range: DashboardRange = '7d',
  branchId?: string,
): Promise<DashboardOverview> {
  const params = new URLSearchParams({ range });
  if (branchId) {
    params.set('branchId', branchId);
  }
  const raw = await requestJson<unknown>(
    `/api/dashboard/overview?${params.toString()}`,
    { method: 'GET' },
    true,
  );
  return DashboardOverviewSchema.parse(raw);
}

export async function searchDashboard(
  q: string,
  branchId?: string,
): Promise<DashboardSearchResult> {
  const trimmed = q.trim();
  if (!trimmed) {
    return { query: '', total: 0, hits: [] };
  }
  const params = new URLSearchParams({ q: trimmed, limit: '10' });
  if (branchId) {
    params.set('branchId', branchId);
  }
  const raw = await requestJson<unknown>(
    `/api/dashboard/search?${params.toString()}`,
    { method: 'GET' },
    true,
  );
  return DashboardSearchResultSchema.parse(raw);
}

export type PartyType = 'CUSTOMER' | 'SUPPLIER' | 'BOTH';

export interface PartyCounts {
  salesInvoices: number;
  purchaseBills: number;
  paymentTransactions: number;
}

export interface PartyRecord {
  id: string;
  businessId: string;
  branchId: string | null;
  type: PartyType;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  stateCode: string | null;
  address: string | null;
  openingBalance: string;
  currentBalance: string;
  creditLimit: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: PartyCounts;
}

export interface ListPartiesParams {
  type?: PartyType;
  search?: string;
  branchId?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}

export interface ListPartiesResponse {
  items: PartyRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CreatePartyPayload {
  type: PartyType;
  name: string;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  address?: string | null;
  branchId?: string | null;
  openingBalance?: string;
  creditLimit?: string | null;
  isActive?: boolean;
}

export type UpdatePartyPayload = Partial<CreatePartyPayload>;

export async function listParties(
  params: ListPartiesParams = {},
): Promise<ListPartiesResponse> {
  const query = new URLSearchParams();
  if (params.type) query.set('type', params.type);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.isActive !== undefined) query.set('isActive', String(params.isActive));
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<ListPartiesResponse>(
    `/api/parties${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getParty(id: string): Promise<PartyRecord> {
  return requestJson<PartyRecord>(`/api/parties/${encodeURIComponent(id)}`, { method: 'GET' }, true);
}

export async function createParty(payload: CreatePartyPayload): Promise<PartyRecord> {
  return requestJson<PartyRecord>(
    '/api/parties',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateParty(
  id: string,
  payload: UpdatePartyPayload,
): Promise<PartyRecord> {
  return requestJson<PartyRecord>(
    `/api/parties/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function deleteParty(
  id: string,
): Promise<{ id: string; deleted: boolean }> {
  return requestJson<{ id: string; deleted: boolean }>(
    `/api/parties/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    true,
  );
}

export interface WarehouseRecord {
  id: string;
  businessId: string;
  branchId: string;
  code: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  branch?: {
    id: string;
    code: string;
    name: string;
  };
}

export interface InventoryBalanceRecord {
  id: string;
  businessId: string;
  warehouseId: string;
  productId: string;
  batchNumber: string;
  quantity: string;
  expiryDate: string | null;
  updatedAt: string;
  warehouse?: {
    id: string;
    code: string;
    name: string;
    branchId: string;
    isDefault: boolean;
  };
}

export interface ProductAuditLogRecord {
  id: string;
  businessId: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  payload: Record<string, unknown> | null;
  createdAt: string;
  actorUser?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export interface ProductRecord {
  id: string;
  businessId: string;
  sku: string;
  name: string;
  category: string | null;
  hsnCode: string | null;
  unit: string;
  salePrice: string;
  purchasePrice: string;
  taxRate: string;
  stockQty: string;
  reorderLevel: string;
  expiryDate: string | null;
  isActive: boolean;
  isLowStock: boolean;
  isExpiringSoon: boolean;
  createdAt: string;
  updatedAt: string;
  inventoryBalances?: InventoryBalanceRecord[];
  auditLogs?: ProductAuditLogRecord[];
  _count?: {
    salesInvoiceItems: number;
    purchaseBillItems: number;
  };
}

export interface ListProductsParams {
  search?: string;
  category?: string;
  warehouseId?: string;
  branchId?: string;
  lowStock?: boolean;
  expiringSoon?: boolean;
  isActive?: boolean;
  page?: number;
  limit?: number;
}

export interface ListProductsResponse {
  items: ProductRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  categories?: string[];
}

export interface CreateProductPayload {
  sku: string;
  name: string;
  category?: string | null;
  hsnCode?: string | null;
  unit?: string;
  salePrice: string;
  purchasePrice?: string;
  taxRate?: string;
  stockQty?: string;
  reorderLevel?: string;
  expiryDate?: string | null;
  warehouseId?: string | null;
  batchNumber?: string;
  isActive?: boolean;
}

export type UpdateProductPayload = Partial<CreateProductPayload>;

export type StockAdjustmentType = 'INCREASE' | 'DECREASE' | 'SET';

export interface AdjustStockPayload {
  warehouseId?: string | null;
  batchNumber?: string;
  adjustmentType: StockAdjustmentType;
  quantity: string;
  reason: string;
  expiryDate?: string | null;
}

export interface InventoryAlertsResponse {
  lowStock: Array<{
    productId: string;
    sku: string;
    name: string;
    category: string | null;
    unit: string;
    stockQty: string;
    reorderLevel: string;
    severity: 'out_of_stock' | 'low_stock';
  }>;
  expiringSoon: Array<{
    balanceId: string;
    productId: string;
    sku: string;
    name: string;
    category: string | null;
    unit: string;
    warehouseId: string;
    warehouse?: {
      id: string;
      code: string;
      name: string;
      branchId: string;
      isDefault: boolean;
    };
    batchNumber: string;
    quantity: string;
    expiryDate: string;
    daysRemaining: number;
  }>;
}

export async function listWarehouses(branchId?: string): Promise<WarehouseRecord[]> {
  const query = new URLSearchParams();
  if (branchId) query.set('branchId', branchId);
  const qs = query.toString();
  return requestJson<WarehouseRecord[]>(
    `/api/inventory/warehouses${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function listProducts(
  params: ListProductsParams = {},
): Promise<ListProductsResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.category?.trim()) query.set('category', params.category.trim());
  if (params.warehouseId) query.set('warehouseId', params.warehouseId);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.lowStock !== undefined) query.set('lowStock', String(params.lowStock));
  if (params.expiringSoon !== undefined) query.set('expiringSoon', String(params.expiringSoon));
  if (params.isActive !== undefined) query.set('isActive', String(params.isActive));
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<ListProductsResponse>(
    `/api/inventory/products${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getProduct(id: string): Promise<ProductRecord> {
  return requestJson<ProductRecord>(
    `/api/inventory/products/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createProduct(
  payload: CreateProductPayload,
): Promise<ProductRecord> {
  return requestJson<ProductRecord>(
    '/api/inventory/products',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateProduct(
  id: string,
  payload: UpdateProductPayload,
): Promise<ProductRecord> {
  return requestJson<ProductRecord>(
    `/api/inventory/products/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function deleteProduct(
  id: string,
): Promise<{ id: string; deleted: boolean }> {
  return requestJson<{ id: string; deleted: boolean }>(
    `/api/inventory/products/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    true,
  );
}

export async function adjustStock(
  id: string,
  payload: AdjustStockPayload,
): Promise<ProductRecord> {
  return requestJson<ProductRecord>(
    `/api/inventory/products/${encodeURIComponent(id)}/adjust-stock`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function getInventoryAlerts(): Promise<InventoryAlertsResponse> {
  return requestJson<InventoryAlertsResponse>(
    '/api/inventory/alerts',
    { method: 'GET' },
    true,
  );
}

export type PaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT';

export type InvoiceStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERDUE' | 'CANCELLED';

export type GstType = 'INTRA_STATE' | 'INTER_STATE';

export interface SalesInvoiceItemRecord {
  id: string;
  businessId: string;
  invoiceId: string;
  productId: string;
  description: string | null;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  product: {
    id: string;
    sku: string;
    name: string;
    hsnCode: string | null;
    unit: string;
  };
}

export interface SalesPaymentTransactionRecord {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  salesInvoiceId: string | null;
  referenceNumber: string;
  direction: 'IN' | 'OUT';
  mode: PaymentMode;
  amount: string;
  paidAt: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
}

export interface SalesInvoiceRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  invoiceNumber: string;
  issuedAt: string;
  dueDate: string | null;
  paymentMode: PaymentMode;
  status: InvoiceStatus;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount: number;
  customer: {
    id: string;
    name: string;
    phone: string | null;
    gstin: string | null;
    stateCode: string | null;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  warehouse: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export interface SalesInvoiceDetailRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  invoiceNumber: string;
  issuedAt: string;
  dueDate: string | null;
  paymentMode: PaymentMode;
  status: InvoiceStatus;
  taxType: GstType;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  changeAmount?: string;
  pricingTierId?: string | null;
  pricingTierNameSnapshot?: string | null;
  appliedDiscountRuleId?: string | null;
  loyaltyPointsRedeemed?: number;
  loyaltyDiscountAmount?: string;
  loyaltyPointsEarned?: number;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  business: {
    id: string;
    name: string;
    legalName: string;
    gstin: string | null;
    stateCode: string | null;
    currency: string;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  warehouse: {
    id: string;
    code: string;
    name: string;
  } | null;
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance?: string;
  };
  items: SalesInvoiceItemRecord[];
  paymentTransactions: SalesPaymentTransactionRecord[];
}

export interface ListSalesInvoicesParams {
  search?: string;
  status?: InvoiceStatus;
  paymentMode?: PaymentMode;
  branchId?: string;
  customerId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListSalesInvoicesResponse {
  items: SalesInvoiceRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CreateSalesInvoiceItemPayload {
  productId: string;
  quantity: string;
  unitPrice?: string;
  discountAmount?: string;
  taxRate?: string;
  description?: string | null;
}

export interface SplitPaymentLine {
  mode: Exclude<PaymentMode, 'CREDIT'>;
  amount: string;
  referenceNumber?: string | null;
}

export interface CreateSalesInvoicePayload {
  customerId?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  paymentMode: PaymentMode;
  paidAmount?: string | null;
  payments?: SplitPaymentLine[];
  invoiceDiscount?: string;
  discountRuleId?: string | null;
  discountReason?: string | null;
  loyaltyPointsToRedeem?: number | null;
  gstType?: GstType;
  dueDate?: string | null;
  notes?: string | null;
  creditOverrideReason?: string | null;
  items: CreateSalesInvoiceItemPayload[];
  idempotencyKey?: string | null;
}

export interface UpdateSalesInvoicePayload {
  dueDate?: string | null;
  notes?: string | null;
}

export async function listSalesInvoices(
  params: ListSalesInvoicesParams = {},
): Promise<ListSalesInvoicesResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.paymentMode) query.set('paymentMode', params.paymentMode);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.customerId) query.set('customerId', params.customerId);
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<ListSalesInvoicesResponse>(
    `/api/sales/invoices${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getSalesInvoice(id: string): Promise<SalesInvoiceDetailRecord> {
  return requestJson<SalesInvoiceDetailRecord>(
    `/api/sales/invoices/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createSalesInvoice(
  payload: CreateSalesInvoicePayload,
  idempotencyKey?: string,
): Promise<SalesInvoiceDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<SalesInvoiceDetailRecord>(
    '/api/sales/invoices',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateSalesInvoice(
  id: string,
  payload: UpdateSalesInvoicePayload,
): Promise<SalesInvoiceDetailRecord> {
  return requestJson<SalesInvoiceDetailRecord>(
    `/api/sales/invoices/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function cancelSalesInvoice(
  id: string,
  reason: string,
): Promise<SalesInvoiceDetailRecord> {
  return requestJson<SalesInvoiceDetailRecord>(
    `/api/sales/invoices/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    true,
  );
}

export interface PurchaseBillItemRecord {
  id: string;
  businessId: string;
  billId: string;
  productId: string;
  quantity: string;
  unitCost: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  batchNumber: string | null;
  expiryDate: string | null;
  product: {
    id: string;
    sku: string;
    name: string;
    hsnCode: string | null;
    unit: string;
  };
}

export interface PurchasePaymentTransactionRecord {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  purchaseBillId: string | null;
  referenceNumber: string;
  direction: 'IN' | 'OUT';
  mode: PaymentMode;
  amount: string;
  paidAt: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
}

export interface PurchaseBillRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  supplierId: string;
  billNumber: string;
  supplierInvoiceNumber: string | null;
  billedAt: string;
  dueDate: string | null;
  paymentMode: PaymentMode;
  status: InvoiceStatus;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount: number;
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    gstin: string | null;
    stateCode: string | null;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  warehouse: {
    id: string;
    code: string;
    name: string;
  } | null;
}

export interface PurchaseBillDetailRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  supplierId: string;
  billNumber: string;
  supplierInvoiceNumber: string | null;
  billedAt: string;
  dueDate: string | null;
  paymentMode: PaymentMode;
  status: InvoiceStatus;
  taxType: GstType;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  business: {
    id: string;
    name: string;
    legalName: string;
    gstin: string | null;
    stateCode: string | null;
    currency: string;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  warehouse: {
    id: string;
    code: string;
    name: string;
  } | null;
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance?: string;
  };
  items: PurchaseBillItemRecord[];
  paymentTransactions: PurchasePaymentTransactionRecord[];
}

export interface ListPurchaseBillsParams {
  search?: string;
  status?: InvoiceStatus;
  paymentMode?: PaymentMode;
  supplierId?: string;
  branchId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListPurchaseBillsResponse {
  items: PurchaseBillRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface CreatePurchaseBillItemPayload {
  productId: string;
  quantity: string;
  unitCost?: string;
  discountAmount?: string;
  taxRate?: string;
  batchNumber?: string | null;
  expiryDate?: string | null;
}

export interface CreatePurchaseBillPayload {
  supplierId: string;
  branchId?: string | null;
  warehouseId?: string | null;
  supplierInvoiceNumber?: string | null;
  billedAt?: string | null;
  dueDate?: string | null;
  paymentMode: PaymentMode;
  paidAmount?: string | null;
  billDiscount?: string;
  gstType?: GstType;
  notes?: string | null;
  items: CreatePurchaseBillItemPayload[];
  idempotencyKey?: string | null;
}

export interface UpdatePurchaseBillPayload {
  dueDate?: string | null;
  notes?: string | null;
}

export async function listPurchaseBills(
  params: ListPurchaseBillsParams = {},
): Promise<ListPurchaseBillsResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.paymentMode) query.set('paymentMode', params.paymentMode);
  if (params.supplierId) query.set('supplierId', params.supplierId);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<ListPurchaseBillsResponse>(
    `/api/purchases/bills${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getPurchaseBill(id: string): Promise<PurchaseBillDetailRecord> {
  return requestJson<PurchaseBillDetailRecord>(
    `/api/purchases/bills/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createPurchaseBill(
  payload: CreatePurchaseBillPayload,
  idempotencyKey?: string,
): Promise<PurchaseBillDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<PurchaseBillDetailRecord>(
    '/api/purchases/bills',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updatePurchaseBill(
  id: string,
  payload: UpdatePurchaseBillPayload,
): Promise<PurchaseBillDetailRecord> {
  return requestJson<PurchaseBillDetailRecord>(
    `/api/purchases/bills/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function cancelPurchaseBill(
  id: string,
  reason: string,
): Promise<PurchaseBillDetailRecord> {
  return requestJson<PurchaseBillDetailRecord>(
    `/api/purchases/bills/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    true,
  );
}

export type PaymentDirection = 'IN' | 'OUT';

export type PaymentStatus = 'POSTED' | 'CANCELLED';

export type SettlementPaymentMode = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER';

export interface PaymentAllocationRecord {
  id: string;
  paymentId: string;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  allocatedAmount: string;
  createdAt: string;
  salesInvoice: {
    id: string;
    invoiceNumber: string;
    issuedAt: string;
    totalAmount: string;
    paidAmount: string;
    balanceDue: string;
    status: InvoiceStatus;
  } | null;
  purchaseBill: {
    id: string;
    billNumber: string;
    billedAt: string;
    totalAmount: string;
    paidAmount: string;
    balanceDue: string;
    status: InvoiceStatus;
  } | null;
}

export interface PaymentRecord {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  referenceNumber: string;
  direction: PaymentDirection;
  mode: PaymentMode;
  status: PaymentStatus;
  amount: string;
  allocatedAmount: string;
  unallocatedAmount: string;
  paidAt: string;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  branch: {
    id: string;
    code: string;
    name: string;
  };
  party: {
    id: string;
    type: PartyType;
    name: string;
    phone: string | null;
  } | null;
  allocations: PaymentAllocationRecord[];
}

export interface PaymentDetailRecord {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  referenceNumber: string;
  direction: PaymentDirection;
  mode: PaymentMode;
  status: PaymentStatus;
  amount: string;
  allocatedAmount: string;
  unallocatedAmount: string;
  paidAt: string;
  notes: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  business: {
    id: string;
    name: string;
    legalName: string;
    gstin: string | null;
    stateCode: string | null;
    currency: string;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  party: {
    id: string;
    type: PartyType;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance?: string;
  } | null;
  allocations: PaymentAllocationRecord[];
}

export interface ListPaymentsParams {
  direction?: PaymentDirection;
  mode?: PaymentMode;
  status?: PaymentStatus;
  partyId?: string;
  branchId?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListPaymentsResponse {
  items: PaymentRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalReceipts: string;
    totalPayouts: string;
  };
}

export interface PartyPaymentsResponse extends ListPaymentsResponse {
  party: {
    id: string;
    type: PartyType;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance: string;
  };
}

export interface CreateReceiptPayload {
  partyId: string;
  branchId?: string | null;
  mode: SettlementPaymentMode;
  amount: string;
  paidAt?: string | null;
  notes?: string | null;
  allocations?: Array<{
    salesInvoiceId: string;
    amount: string;
  }>;
  idempotencyKey?: string | null;
}

export interface CreatePayoutPayload {
  partyId: string;
  branchId?: string | null;
  mode: SettlementPaymentMode;
  amount: string;
  paidAt?: string | null;
  notes?: string | null;
  allocations?: Array<{
    purchaseBillId: string;
    amount: string;
  }>;
  idempotencyKey?: string | null;
}

function buildPaymentsQueryString(params: ListPaymentsParams = {}): string {
  const query = new URLSearchParams();
  if (params.direction) query.set('direction', params.direction);
  if (params.mode) query.set('mode', params.mode);
  if (params.status) query.set('status', params.status);
  if (params.partyId) query.set('partyId', params.partyId);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  return query.toString();
}

export async function listPayments(
  params: ListPaymentsParams = {},
): Promise<ListPaymentsResponse> {
  const qs = buildPaymentsQueryString(params);
  return requestJson<ListPaymentsResponse>(
    `/api/payments${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getPayment(id: string): Promise<PaymentDetailRecord> {
  return requestJson<PaymentDetailRecord>(
    `/api/payments/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function getPartyPayments(
  partyId: string,
  params: Omit<ListPaymentsParams, 'partyId'> = {},
): Promise<PartyPaymentsResponse> {
  const qs = buildPaymentsQueryString(params);
  return requestJson<PartyPaymentsResponse>(
    `/api/payments/party/${encodeURIComponent(partyId)}${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function createReceipt(
  payload: CreateReceiptPayload,
  idempotencyKey?: string,
): Promise<PaymentDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<PaymentDetailRecord>(
    '/api/payments/receipts',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function createPayout(
  payload: CreatePayoutPayload,
  idempotencyKey?: string,
): Promise<PaymentDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<PaymentDetailRecord>(
    '/api/payments/payouts',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function cancelPayment(
  id: string,
  reason: string,
): Promise<PaymentDetailRecord> {
  return requestJson<PaymentDetailRecord>(
    `/api/payments/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    true,
  );
}

export type ExpenseStatus = 'POSTED' | 'CANCELLED';

export type ExpensePaymentMode = SettlementPaymentMode;

export interface ReceiptAttachment {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageKey?: string;
}

export interface ExpensePaymentTransactionRecord {
  id: string;
  referenceNumber: string;
  direction: PaymentDirection;
  mode: PaymentMode;
  status: PaymentStatus;
  amount: string;
  paidAt: string;
  notes: string | null;
  createdAt: string;
}

export interface ExpenseAuditLogRecord {
  id: string;
  action: string;
  actorUserId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export interface ExpenseRecord {
  id: string;
  businessId: string;
  branchId: string;
  referenceNumber: string | null;
  category: string;
  title: string;
  payeeName: string | null;
  amount: string;
  paymentMode: PaymentMode;
  status: ExpenseStatus;
  isPettyCash: boolean;
  incurredAt: string;
  notes: string | null;
  receiptAttachment: ReceiptAttachment | null;
  paymentTransactionId: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  branch: {
    id: string;
    code: string;
    name: string;
  };
}

export interface ExpenseDetailRecord extends ExpenseRecord {
  paymentTransaction: ExpensePaymentTransactionRecord | null;
  auditLogs: ExpenseAuditLogRecord[];
}

export interface ListExpensesParams {
  search?: string;
  category?: string;
  paymentMode?: ExpensePaymentMode;
  status?: ExpenseStatus;
  isPettyCash?: boolean;
  branchId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListExpensesResponse {
  items: ExpenseRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalAmount: string;
    pettyCashAmount: string;
  };
}

export interface ExpenseCategoriesResponse {
  defaults: string[];
  custom: string[];
  all: string[];
}

export interface ExpenseCategoryBreakdownItem {
  category: string;
  amount: string;
  count: number;
  percentage: number;
}

export interface ExpenseMonthlyBreakdownItem {
  month: string;
  amount: string;
  pettyCashAmount: string;
  regularAmount: string;
  count: number;
}

export interface ExpenseSummaryParams {
  branchId?: string;
  fromDate?: string;
  toDate?: string;
  category?: string;
  isPettyCash?: boolean;
}

export interface ExpenseSummaryResponse {
  totalExpenses: string;
  pettyCashTotal: string;
  regularExpensesTotal: string;
  currentMonthTotal: string;
  currentYearTotal: string;
  expenseCount: number;
  categoryBreakdown: ExpenseCategoryBreakdownItem[];
  monthlyBreakdown: ExpenseMonthlyBreakdownItem[];
}

export interface CreateExpensePayload {
  category: string;
  title: string;
  amount: string;
  paymentMode: ExpensePaymentMode;
  branchId?: string | null;
  payeeName?: string | null;
  isPettyCash?: boolean;
  incurredAt?: string | null;
  notes?: string | null;
  receiptAttachment?: ReceiptAttachment | null;
  idempotencyKey?: string | null;
}

export interface UpdateExpensePayload {
  category?: string;
  title?: string;
  payeeName?: string | null;
  incurredAt?: string | null;
  notes?: string | null;
  receiptAttachment?: ReceiptAttachment | null;
}

export async function getExpenseCategories(): Promise<ExpenseCategoriesResponse> {
  return requestJson<ExpenseCategoriesResponse>(
    '/api/expenses/categories',
    { method: 'GET' },
    true,
  );
}

export async function getExpenseSummary(
  params: ExpenseSummaryParams = {},
): Promise<ExpenseSummaryResponse> {
  const query = new URLSearchParams();
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.category?.trim()) query.set('category', params.category.trim());
  if (params.isPettyCash !== undefined) {
    query.set('isPettyCash', String(params.isPettyCash));
  }
  const qs = query.toString();
  return requestJson<ExpenseSummaryResponse>(
    `/api/expenses/summary${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function listExpenses(
  params: ListExpensesParams = {},
): Promise<ListExpensesResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.category?.trim()) query.set('category', params.category.trim());
  if (params.paymentMode) query.set('paymentMode', params.paymentMode);
  if (params.status) query.set('status', params.status);
  if (params.isPettyCash !== undefined) {
    query.set('isPettyCash', String(params.isPettyCash));
  }
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<ListExpensesResponse>(
    `/api/expenses${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getExpense(id: string): Promise<ExpenseDetailRecord> {
  return requestJson<ExpenseDetailRecord>(
    `/api/expenses/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createExpense(
  payload: CreateExpensePayload,
  idempotencyKey?: string,
): Promise<ExpenseDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<ExpenseDetailRecord>(
    '/api/expenses',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateExpense(
  id: string,
  payload: UpdateExpensePayload,
): Promise<ExpenseDetailRecord> {
  return requestJson<ExpenseDetailRecord>(
    `/api/expenses/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function cancelExpense(
  id: string,
  reason: string,
): Promise<ExpenseDetailRecord> {
  return requestJson<ExpenseDetailRecord>(
    `/api/expenses/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    true,
  );
}

// ============================================================================
// Sales Returns & Credit Notes (M11)
// ============================================================================

export type SalesReturnStatus = 'PENDING' | 'APPROVED' | 'CANCELLED';

export type ReturnReason =
  | 'DAMAGED'
  | 'DEFECTIVE'
  | 'EXPIRED'
  | 'UNOPENED'
  | 'OTHER';

export type ReturnItemCondition = 'SALEABLE' | 'DAMAGED';

export type RefundSettlementType = 'REFUND' | 'CUSTOMER_CREDIT';

export interface SalesReturnItemRecord {
  id: string;
  businessId: string;
  salesReturnId: string;
  originalInvoiceItemId: string;
  productId: string;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  condition: ReturnItemCondition;
  reason: ReturnReason | null;
  restockedToWarehouse: boolean;
  product: {
    id: string;
    sku: string;
    name: string;
    hsnCode: string | null;
    unit: string;
  };
  originalInvoiceItem?: {
    id: string;
    quantity: string;
    unitPrice: string;
    discountAmount: string;
    taxRate: string;
    description?: string | null;
  };
}

export interface SalesReturnInventoryMovementRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  productId: string;
  batchNumber: string;
  movementType: string;
  quantityDelta: string;
  isSaleable: boolean;
  costPriceSnapshot: string;
  referenceType: string;
  referenceId: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  product?: {
    id: string;
    sku: string;
    name: string;
    unit: string;
  };
  warehouse?: {
    id: string;
    code: string;
    name: string;
  };
}

export interface SalesReturnAuditLogRecord {
  id: string;
  action: string;
  actorUserId: string | null;
  payload: Record<string, unknown> | null;
  createdAt: string;
  actorUser?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export interface SalesReturnRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  originalInvoiceId: string;
  customerId: string;
  creditNoteNumber: string;
  status: SalesReturnStatus;
  reason: ReturnReason;
  notes: string | null;
  settlementType: RefundSettlementType;
  refundMode: PaymentMode | null;
  gstType: GstType;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  totalAmount: string;
  refundAmount: string;
  creditAmount: string;
  paymentTransactionId: string | null;
  returnedAt: string;
  approvedAt: string | null;
  approvedByUserId: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount?: number;
  originalInvoice: {
    id: string;
    invoiceNumber: string;
    issuedAt: string;
    totalAmount: string;
    status?: InvoiceStatus;
  };
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email?: string | null;
    gstin: string | null;
    stateCode: string | null;
    address?: string | null;
    currentBalance?: string;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  warehouse: {
    id: string;
    code: string;
    name: string;
  };
  items?: SalesReturnItemRecord[];
}

export interface SalesReturnDetailRecord extends SalesReturnRecord {
  business: {
    id: string;
    name: string;
    legalName: string;
    gstin: string | null;
    stateCode: string | null;
    currency: string;
  };
  items: SalesReturnItemRecord[];
  paymentTransaction?: SalesPaymentTransactionRecord | null;
  inventoryMovements?: SalesReturnInventoryMovementRecord[];
  auditLogs?: SalesReturnAuditLogRecord[];
}

export interface ListSalesReturnsParams {
  search?: string;
  status?: SalesReturnStatus;
  reason?: ReturnReason;
  settlementType?: RefundSettlementType;
  branchId?: string;
  customerId?: string;
  originalInvoiceId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListSalesReturnsResponse {
  items: SalesReturnRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SalesReturnSummaryParams {
  branchId?: string;
  fromDate?: string;
  toDate?: string;
}

export interface SalesReturnSummaryResponse {
  totalReturnsCount: number;
  approvedCount: number;
  pendingCount: number;
  cancelledCount: number;
  totalApprovedAmount: string;
  totalPendingAmount: string;
  thisMonthCount: number;
  thisMonthAmount: string;
  totalRefundedAmount?: string;
  totalCreditedAmount?: string;
}

export interface CreateSalesReturnItemPayload {
  originalInvoiceItemId: string;
  quantity: string;
  condition: ReturnItemCondition;
  reason?: ReturnReason | null;
}

export interface CreateSalesReturnPayload {
  originalInvoiceId: string;
  warehouseId?: string | null;
  reason: ReturnReason;
  settlementType: RefundSettlementType;
  refundMode?: PaymentMode | null;
  notes?: string | null;
  approveImmediately?: boolean;
  returnedAt?: string | null;
  items: CreateSalesReturnItemPayload[];
  idempotencyKey?: string | null;
}

export interface UpdateSalesReturnPayload {
  reason?: ReturnReason;
  notes?: string | null;
  settlementType?: RefundSettlementType;
  refundMode?: PaymentMode | null;
}

export async function getSalesReturnSummary(
  params: SalesReturnSummaryParams | string = {},
): Promise<SalesReturnSummaryResponse> {
  const normalized: SalesReturnSummaryParams =
    typeof params === 'string' ? { branchId: params } : params;
  const query = new URLSearchParams();
  if (normalized.branchId) query.set('branchId', normalized.branchId);
  if (normalized.fromDate?.trim()) query.set('fromDate', normalized.fromDate.trim());
  if (normalized.toDate?.trim()) query.set('toDate', normalized.toDate.trim());
  const qs = query.toString();
  return requestJson<SalesReturnSummaryResponse>(
    `/api/sales/returns/summary${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function listSalesReturns(
  params: ListSalesReturnsParams = {},
): Promise<ListSalesReturnsResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.reason) query.set('reason', params.reason);
  if (params.settlementType) query.set('settlementType', params.settlementType);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.customerId) query.set('customerId', params.customerId);
  if (params.originalInvoiceId) query.set('originalInvoiceId', params.originalInvoiceId);
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListSalesReturnsResponse>(
    `/api/sales/returns${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getSalesReturn(id: string): Promise<SalesReturnDetailRecord> {
  return requestJson<SalesReturnDetailRecord>(
    `/api/sales/returns/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createSalesReturn(
  payload: CreateSalesReturnPayload,
  idempotencyKey?: string,
): Promise<SalesReturnDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<SalesReturnDetailRecord>(
    '/api/sales/returns',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateSalesReturn(
  id: string,
  payload: UpdateSalesReturnPayload,
): Promise<SalesReturnDetailRecord> {
  return requestJson<SalesReturnDetailRecord>(
    `/api/sales/returns/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function approveSalesReturn(id: string): Promise<SalesReturnDetailRecord> {
  return requestJson<SalesReturnDetailRecord>(
    `/api/sales/returns/${encodeURIComponent(id)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    true,
  );
}

export async function cancelSalesReturn(
  id: string,
  reason: string,
): Promise<SalesReturnDetailRecord> {
  return requestJson<SalesReturnDetailRecord>(
    `/api/sales/returns/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    true,
  );
}

// ============================================================================
// Purchase Returns & Debit Notes (M14)
// ============================================================================

export type PurchaseReturnStatus = 'PENDING' | 'APPROVED' | 'CANCELLED';

export type PurchaseReturnReason =
  | 'DAMAGED'
  | 'DEFECTIVE'
  | 'EXPIRED'
  | 'EXCESS_STOCK'
  | 'WRONG_ITEM'
  | 'OTHER';

export type PurchaseReturnSettlementType = 'SUPPLIER_REFUND' | 'SUPPLIER_CREDIT';

export interface PurchaseReturnItemRecord {
  id: string;
  businessId: string;
  purchaseReturnId: string;
  originalBillItemId: string;
  productId: string;
  quantity: string;
  unitCost: string;
  costPriceSnapshot: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  batchNumber: string | null;
  condition: ReturnItemCondition;
  reason: PurchaseReturnReason | null;
  deductedFromWarehouse: boolean;
  product: {
    id: string;
    sku: string;
    name: string;
    hsnCode: string | null;
    unit: string;
  };
  originalBillItem?: {
    id: string;
    quantity: string;
    unitCost: string;
    discountAmount: string;
    taxRate: string;
    batchNumber?: string | null;
  };
}

export interface PurchaseReturnCreditApplicationRecord {
  id: string;
  businessId: string;
  purchaseReturnId: string;
  purchaseBillId: string;
  appliedAmount: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: string;
  purchaseBill?: {
    id: string;
    billNumber: string;
    billedAt: string;
    totalAmount: string;
    paidAmount?: string;
    balanceDue?: string;
    status?: InvoiceStatus;
  };
  createdByUser?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
}

export interface PurchaseReturnRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  originalBillId: string;
  supplierId: string;
  debitNoteNumber: string;
  status: PurchaseReturnStatus;
  reason: PurchaseReturnReason;
  notes: string | null;
  settlementType: PurchaseReturnSettlementType;
  refundMode: PaymentMode | null;
  gstType: GstType;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  totalAmount: string;
  refundAmount: string;
  creditAmount: string;
  remainingCreditAmount: string;
  paymentTransactionId: string | null;
  returnedAt: string;
  approvedAt: string | null;
  approvedByUserId: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  itemCount?: number;
  originalBill: {
    id: string;
    billNumber: string;
    supplierInvoiceNumber?: string | null;
    billedAt: string;
    totalAmount: string;
    status?: InvoiceStatus;
  };
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    email?: string | null;
    gstin: string | null;
    stateCode: string | null;
    address?: string | null;
    currentBalance?: string;
  };
  branch: {
    id: string;
    code: string;
    name: string;
  };
  warehouse: {
    id: string;
    code: string;
    name: string;
  };
  items?: PurchaseReturnItemRecord[];
}

export interface PurchaseReturnDetailRecord extends PurchaseReturnRecord {
  business: {
    id: string;
    name: string;
    legalName: string;
    gstin: string | null;
    stateCode: string | null;
    currency: string;
  };
  items: PurchaseReturnItemRecord[];
  creditApplications?: PurchaseReturnCreditApplicationRecord[];
  paymentTransaction?: SalesPaymentTransactionRecord | null;
  inventoryMovements?: SalesReturnInventoryMovementRecord[];
  auditLogs?: SalesReturnAuditLogRecord[];
}

export interface ListPurchaseReturnsParams {
  search?: string;
  status?: PurchaseReturnStatus;
  reason?: PurchaseReturnReason;
  settlementType?: PurchaseReturnSettlementType;
  branchId?: string;
  supplierId?: string;
  originalBillId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListPurchaseReturnsResponse {
  items: PurchaseReturnRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PurchaseReturnSummaryParams {
  branchId?: string;
  fromDate?: string;
  toDate?: string;
}

export interface PurchaseReturnSummaryResponse {
  totalReturnsCount: number;
  approvedCount: number;
  pendingCount: number;
  cancelledCount: number;
  totalApprovedAmount: string;
  totalPendingAmount: string;
  thisMonthCount: number;
  thisMonthAmount: string;
  totalRefundedAmount?: string;
  totalCreditedAmount?: string;
  totalRemainingCreditAmount?: string;
}

export interface CreatePurchaseReturnItemPayload {
  originalBillItemId: string;
  quantity: string;
  condition: ReturnItemCondition;
  reason?: PurchaseReturnReason | null;
}

export interface CreatePurchaseReturnPayload {
  originalBillId: string;
  warehouseId?: string | null;
  reason: PurchaseReturnReason;
  settlementType: PurchaseReturnSettlementType;
  refundMode?: PaymentMode | null;
  notes?: string | null;
  approveImmediately?: boolean;
  returnedAt?: string | null;
  items: CreatePurchaseReturnItemPayload[];
  idempotencyKey?: string | null;
}

export interface UpdatePurchaseReturnPayload {
  reason?: PurchaseReturnReason;
  notes?: string | null;
  settlementType?: PurchaseReturnSettlementType;
  refundMode?: PaymentMode | null;
}

export interface ApplySupplierCreditPayload {
  purchaseBillId: string;
  amount: string;
  notes?: string | null;
}

export async function getPurchaseReturnSummary(
  params: PurchaseReturnSummaryParams | string = {},
): Promise<PurchaseReturnSummaryResponse> {
  const normalized: PurchaseReturnSummaryParams =
    typeof params === 'string' ? { branchId: params } : params;
  const query = new URLSearchParams();
  if (normalized.branchId) query.set('branchId', normalized.branchId);
  if (normalized.fromDate?.trim()) query.set('fromDate', normalized.fromDate.trim());
  if (normalized.toDate?.trim()) query.set('toDate', normalized.toDate.trim());
  const qs = query.toString();
  return requestJson<PurchaseReturnSummaryResponse>(
    `/api/purchases/returns/summary${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function listPurchaseReturns(
  params: ListPurchaseReturnsParams = {},
): Promise<ListPurchaseReturnsResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.reason) query.set('reason', params.reason);
  if (params.settlementType) query.set('settlementType', params.settlementType);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.supplierId) query.set('supplierId', params.supplierId);
  if (params.originalBillId) query.set('originalBillId', params.originalBillId);
  if (params.fromDate?.trim()) query.set('fromDate', params.fromDate.trim());
  if (params.toDate?.trim()) query.set('toDate', params.toDate.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListPurchaseReturnsResponse>(
    `/api/purchases/returns${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getPurchaseReturn(id: string): Promise<PurchaseReturnDetailRecord> {
  return requestJson<PurchaseReturnDetailRecord>(
    `/api/purchases/returns/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createPurchaseReturn(
  payload: CreatePurchaseReturnPayload,
  idempotencyKey?: string,
): Promise<PurchaseReturnDetailRecord> {
  const headers: Record<string, string> = {};
  if (idempotencyKey?.trim()) {
    headers['Idempotency-Key'] = idempotencyKey.trim();
  }
  return requestJson<PurchaseReturnDetailRecord>(
    '/api/purchases/returns',
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updatePurchaseReturn(
  id: string,
  payload: UpdatePurchaseReturnPayload,
): Promise<PurchaseReturnDetailRecord> {
  return requestJson<PurchaseReturnDetailRecord>(
    `/api/purchases/returns/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function approvePurchaseReturn(id: string): Promise<PurchaseReturnDetailRecord> {
  return requestJson<PurchaseReturnDetailRecord>(
    `/api/purchases/returns/${encodeURIComponent(id)}/approve`,
    {
      method: 'POST',
      body: JSON.stringify({}),
    },
    true,
  );
}

export async function cancelPurchaseReturn(
  id: string,
  reason: string,
): Promise<PurchaseReturnDetailRecord> {
  return requestJson<PurchaseReturnDetailRecord>(
    `/api/purchases/returns/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
    true,
  );
}

export async function applySupplierCredit(
  id: string,
  payload: ApplySupplierCreditPayload,
): Promise<PurchaseReturnDetailRecord> {
  return requestJson<PurchaseReturnDetailRecord>(
    `/api/purchases/returns/${encodeURIComponent(id)}/apply-credit`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

const wholeInrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const fractionalInrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINRDisplay(value: string | number): string {
  const numeric = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(numeric)) {
    return '₹0';
  }
  const rounded = Math.round(numeric * 100) / 100;
  const isWhole = Math.abs(rounded - Math.trunc(rounded)) < 0.001;
  return isWhole
    ? wholeInrFormatter.format(Math.trunc(rounded))
    : fractionalInrFormatter.format(rounded);
}

export function formatINRCompact(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '₹0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 10000000) {
    const cr = abs / 10000000;
    return `${sign}₹${Number.isInteger(cr) ? cr : cr.toFixed(1)}Cr`;
  }
  if (abs >= 100000) {
    const lakhs = abs / 100000;
    return `${sign}₹${Number.isInteger(lakhs) ? lakhs : lakhs.toFixed(1)}L`;
  }
  if (abs >= 1000) {
    const k = abs / 1000;
    return `${sign}₹${Number.isInteger(k) ? k : k.toFixed(0)}K`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

// ---------------------------------------------------------------------------
// M17: Credit Limits, Aging & Payment Reminders
// ---------------------------------------------------------------------------

export type CreditHealthStatus =
  | 'UNLIMITED'
  | 'OK'
  | 'NEAR_LIMIT'
  | 'OVER_LIMIT'
  | 'BLOCKED';

export interface BusinessCreditSettings {
  id: string;
  businessId: string;
  defaultCreditLimit: string | null;
  defaultUnlimited: boolean;
  warningThresholdPercent: string;
  blockOnLimitExceeded: boolean;
  updatedAt?: string;
}

export interface UpdateBusinessCreditSettingsPayload {
  defaultCreditLimit?: string | null;
  defaultUnlimited?: boolean;
  warningThresholdPercent?: string | number;
  blockOnLimitExceeded?: boolean;
}

export interface CustomerCreditSummary {
  partyId: string;
  name: string;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  creditLimit: string | null;
  effectiveCreditLimit: string | null;
  isCreditUnlimited: boolean;
  effectiveUnlimited: boolean;
  creditWarningThresholdPercent: string | null;
  effectiveWarningThresholdPercent: string;
  creditBlockEnabled: boolean | null;
  effectiveBlockEnabled: boolean;
  currentExposure: string;
  overdueAmount: string;
  availableCredit: string | null;
  utilizationPercent: number | null;
  status: CreditHealthStatus;
  openInvoicesCount: number;
}

export interface ListCustomerCreditParams {
  search?: string;
  status?: CreditHealthStatus | '';
  branchId?: string;
  page?: number;
  limit?: number;
}

export interface ListCustomerCreditResponse {
  items: CustomerCreditSummary[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalExposure: string;
    totalOverdue?: string;
    nearLimitCount?: number;
    overLimitCount?: number;
    warningCount?: number;
    exceededCount?: number;
    totalCustomers: number;
  };
}

export interface CustomerCreditInvoiceItem {
  id: string;
  invoiceNumber: string;
  invoiceDate: string;
  dueDate: string | null;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  status: string;
  daysOverdue: number;
  creditOverrideReason?: string | null;
}

export interface CustomerCreditDetailResponse {
  customer: CustomerCreditSummary;
  openInvoices: CustomerCreditInvoiceItem[];
  recentReminders: PaymentReminderRecord[];
}

export interface UpdateCustomerCreditPayload {
  creditLimit?: string | null;
  isCreditUnlimited?: boolean;
  creditWarningThresholdPercent?: string | number | null;
  creditBlockEnabled?: boolean | null;
}

export interface CreditCheckPayload {
  proposedCreditAmount: string;
  branchId?: string;
}

export interface CreditCheckResponse {
  partyId: string;
  partyName: string;
  isUnlimited: boolean;
  creditLimit: string | null;
  currentExposure: string;
  proposedCreditAmount: string;
  projectedExposure: string;
  availableCredit: string | null;
  utilizationPercent: number | null;
  warningThresholdPercent: string;
  blockEnabled: boolean;
  exceedsWarningThreshold: boolean;
  exceedsLimit: boolean;
  requiresOverride: boolean;
  canOverride: boolean;
  message: string | null;
}

export type AgingBucketKey =
  | 'CURRENT'
  | 'DAYS_1_30'
  | 'DAYS_31_60'
  | 'DAYS_61_90'
  | 'DAYS_90_PLUS';

export interface AgingBucketSummary {
  bucket: AgingBucketKey;
  label: string;
  amount: string;
  count: number;
}

export interface AgingBucketsBreakdown {
  current: string;
  days1To30: string;
  days31To60: string;
  days61To90: string;
  days90Plus: string;
  total: string;
}

export interface AgingPartyRow extends AgingBucketsBreakdown {
  partyId: string;
  partyName: string;
  phone: string | null;
  documentCount: number;
}

export interface AgingDocumentRow {
  documentId: string;
  documentNumber: string;
  partyId: string;
  partyName: string;
  branchId: string | null;
  branchName: string | null;
  documentDate: string;
  dueDate: string | null;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  daysPastDue: number;
  bucket: AgingBucketKey;
}

export interface AgingReportParams {
  asOfDate?: string;
  branchId?: string;
  search?: string;
  bucket?: AgingBucketKey | '';
}

export interface AgingReportResponse {
  asOfDate: string;
  totalOutstanding: string;
  buckets: AgingBucketSummary[];
  byParty: AgingPartyRow[];
  byDocument: AgingDocumentRow[];
}

export type ReminderChannel = 'IN_APP' | 'EMAIL' | 'SMS' | 'WHATSAPP';
export type ReminderStatus = 'RECORDED' | 'SENT' | 'FAILED';

export interface ReminderSettings {
  id: string;
  businessId: string;
  upcomingDaysBefore: number;
  overdueIntervalsDays: number[];
  defaultChannel: ReminderChannel;
  autoRemindersEnabled: boolean;
  updatedAt?: string;
}

export interface UpdateReminderSettingsPayload {
  upcomingDaysBefore?: number;
  overdueIntervalsDays?: number[];
  defaultChannel?: ReminderChannel;
  autoRemindersEnabled?: boolean;
}

export interface ReminderCandidate {
  invoiceId: string;
  invoiceNumber: string;
  partyId: string;
  partyName: string;
  partyPhone: string | null;
  partyEmail: string | null;
  branchId: string | null;
  branchName: string | null;
  dueDate: string | null;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  daysUntilDue: number | null;
  daysOverdue: number;
  urgency: 'UPCOMING' | 'OVERDUE';
  periodKey: string;
  alreadySentForPeriod: boolean;
  lastReminderAt: string | null;
  suggestedChannel: ReminderChannel;
  defaultMessage: string;
}

export interface ReminderCandidatesParams {
  branchId?: string;
  search?: string;
  urgency?: 'UPCOMING' | 'OVERDUE' | '';
}

export interface SendPaymentReminderPayload {
  invoiceId: string;
  channel: ReminderChannel;
  message?: string;
  recipient?: string;
}

export interface PaymentReminderRecord {
  id: string;
  partyId: string;
  partyName: string;
  invoiceId: string | null;
  invoiceNumber: string | null;
  branchId: string | null;
  branchName: string | null;
  channel: ReminderChannel;
  status: ReminderStatus;
  recipient: string | null;
  periodKey: string;
  dueDateSnapshot: string | null;
  outstandingSnapshot: string;
  message: string;
  sentAt: string | null;
  createdAt: string;
}

export interface ReminderHistoryParams {
  search?: string;
  status?: ReminderStatus | '';
  channel?: ReminderChannel | '';
  branchId?: string;
  page?: number;
  limit?: number;
}

export interface ReminderHistoryResponse {
  items: PaymentReminderRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export async function getCreditSettings(): Promise<BusinessCreditSettings> {
  return requestJson<BusinessCreditSettings>(
    '/api/credit/settings',
    { method: 'GET' },
    true,
  );
}

export async function updateCreditSettings(
  payload: UpdateBusinessCreditSettingsPayload,
): Promise<BusinessCreditSettings> {
  return requestJson<BusinessCreditSettings>(
    '/api/credit/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listCustomerCredit(
  params: ListCustomerCreditParams = {},
): Promise<ListCustomerCreditResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  const raw = await requestJson<
    Omit<ListCustomerCreditResponse, 'items'> & {
      items: Array<
        CustomerCreditSummary & {
          id?: string;
          effectiveLimit?: string | null;
        }
      >;
      pagination?: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
      };
    }
  >(
    `/api/credit/customers${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return {
    ...raw,
    total: raw.total ?? raw.pagination?.total ?? raw.items.length,
    page: raw.page ?? raw.pagination?.page ?? 1,
    limit: raw.limit ?? raw.pagination?.limit ?? 20,
    totalPages: raw.totalPages ?? raw.pagination?.totalPages ?? 1,
    items: (raw.items ?? []).map((item) => ({
      ...item,
      partyId: item.partyId ?? item.id ?? '',
      effectiveCreditLimit:
        item.effectiveCreditLimit ?? item.effectiveLimit ?? null,
      overdueAmount: item.overdueAmount ?? '0.00',
      openInvoicesCount: item.openInvoicesCount ?? 0,
    })),
  };
}

export async function getCustomerCreditDetail(
  partyId: string,
): Promise<CustomerCreditDetailResponse> {
  return requestJson<CustomerCreditDetailResponse>(
    `/api/credit/customers/${encodeURIComponent(partyId)}`,
    { method: 'GET' },
    true,
  );
}

export async function updateCustomerCredit(
  partyId: string,
  payload: UpdateCustomerCreditPayload,
): Promise<CustomerCreditSummary> {
  return requestJson<CustomerCreditSummary>(
    `/api/credit/customers/${encodeURIComponent(partyId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function checkCustomerCredit(
  partyId: string,
  payload: CreditCheckPayload,
): Promise<CreditCheckResponse> {
  const raw = await requestJson<
    Partial<CreditCheckResponse> & {
      allowed?: boolean;
      willExceed?: boolean;
      isWarning?: boolean;
      effectiveLimit?: string | null;
      effectiveUnlimited?: boolean;
      utilizationPercent?: number | string | null;
    }
  >(
    `/api/credit/customers/${encodeURIComponent(partyId)}/check`,
    {
      method: 'POST',
      body: JSON.stringify({
        additionalAmount: payload.proposedCreditAmount,
        branchId: payload.branchId || undefined,
      }),
    },
    true,
  );

  const isUnlimited = Boolean(raw.isUnlimited ?? raw.effectiveUnlimited);
  const exceedsLimit = Boolean(raw.exceedsLimit ?? raw.willExceed);
  const exceedsWarningThreshold = Boolean(
    raw.exceedsWarningThreshold ?? raw.isWarning,
  );
  const blockEnabled =
    raw.blockEnabled ?? (exceedsLimit && raw.allowed === false);

  return {
    partyId: raw.partyId ?? partyId,
    partyName: raw.partyName ?? '',
    isUnlimited,
    creditLimit: raw.creditLimit ?? raw.effectiveLimit ?? null,
    currentExposure: raw.currentExposure ?? '0.00',
    proposedCreditAmount:
      raw.proposedCreditAmount ?? payload.proposedCreditAmount,
    projectedExposure:
      raw.projectedExposure ?? payload.proposedCreditAmount,
    availableCredit: raw.availableCredit ?? null,
    utilizationPercent:
      raw.utilizationPercent !== undefined && raw.utilizationPercent !== null
        ? Number(raw.utilizationPercent)
        : null,
    warningThresholdPercent: raw.warningThresholdPercent ?? '80.00',
    blockEnabled,
    exceedsWarningThreshold,
    exceedsLimit,
    requiresOverride: raw.requiresOverride ?? (exceedsLimit && blockEnabled),
    canOverride: Boolean(raw.canOverride),
    message: raw.message ?? null,
  };
}

function normalizeAgingBucketKey(bucket: string): AgingBucketKey {
  return bucket === 'DAYS_OVER_90'
    ? 'DAYS_90_PLUS'
    : (bucket as AgingBucketKey);
}

interface RawAgingPayload {
  asOfDate: string;
  summary?: {
    totalReceivables?: string;
    totalPayables?: string;
    buckets?: {
      current?: string;
      days1To30?: string;
      days31To60?: string;
      days61To90?: string;
      daysOver90?: string;
    };
  };
  customers?: Array<{
    customerId: string;
    customerName: string;
    phone?: string | null;
    invoiceCount?: number;
    totalOutstanding: string;
    buckets?: {
      current?: string;
      days1To30?: string;
      days31To60?: string;
      days61To90?: string;
      daysOver90?: string;
    };
  }>;
  suppliers?: Array<{
    supplierId: string;
    supplierName: string;
    phone?: string | null;
    billCount?: number;
    totalOutstanding: string;
    buckets?: {
      current?: string;
      days1To30?: string;
      days31To60?: string;
      days61To90?: string;
      daysOver90?: string;
    };
  }>;
  invoices?: Array<{
    id: string;
    invoiceNumber: string;
    customerId: string;
    customerName: string;
    branchId: string | null;
    branchName: string | null;
    issuedAt: string;
    dueDate: string | null;
    totalAmount: string;
    paidAmount: string;
    outstandingAmount: string;
    daysPastDue: number;
    bucket: string;
  }>;
  bills?: Array<{
    id: string;
    billNumber: string;
    supplierId: string;
    supplierName: string;
    branchId: string | null;
    branchName: string | null;
    billedAt: string;
    dueDate: string | null;
    totalAmount: string;
    paidAmount: string;
    outstandingAmount: string;
    daysPastDue: number;
    bucket: string;
  }>;
}

function normalizeAgingResponse(
  raw: RawAgingPayload,
): AgingReportResponse {
  const byDocument: AgingDocumentRow[] = [
    ...(raw.invoices ?? []).map((inv) => ({
      documentId: inv.id,
      documentNumber: inv.invoiceNumber,
      partyId: inv.customerId,
      partyName: inv.customerName,
      branchId: inv.branchId,
      branchName: inv.branchName,
      documentDate: inv.issuedAt,
      dueDate: inv.dueDate,
      totalAmount: inv.totalAmount,
      paidAmount: inv.paidAmount,
      outstandingAmount: inv.outstandingAmount,
      daysPastDue: inv.daysPastDue,
      bucket: normalizeAgingBucketKey(inv.bucket),
    })),
    ...(raw.bills ?? []).map((bill) => ({
      documentId: bill.id,
      documentNumber: bill.billNumber,
      partyId: bill.supplierId,
      partyName: bill.supplierName,
      branchId: bill.branchId,
      branchName: bill.branchName,
      documentDate: bill.billedAt,
      dueDate: bill.dueDate,
      totalAmount: bill.totalAmount,
      paidAmount: bill.paidAmount,
      outstandingAmount: bill.outstandingAmount,
      daysPastDue: bill.daysPastDue,
      bucket: normalizeAgingBucketKey(bill.bucket),
    })),
  ];

  const countByBucket = (key: AgingBucketKey) =>
    byDocument.filter((d) => d.bucket === key).length;
  const sumBuckets = raw.summary?.buckets;

  const buckets: AgingBucketSummary[] = [
    {
      bucket: 'CURRENT',
      label: 'Current / Not Due',
      amount: sumBuckets?.current ?? '0.00',
      count: countByBucket('CURRENT'),
    },
    {
      bucket: 'DAYS_1_30',
      label: '1–30 Days Overdue',
      amount: sumBuckets?.days1To30 ?? '0.00',
      count: countByBucket('DAYS_1_30'),
    },
    {
      bucket: 'DAYS_31_60',
      label: '31–60 Days Overdue',
      amount: sumBuckets?.days31To60 ?? '0.00',
      count: countByBucket('DAYS_31_60'),
    },
    {
      bucket: 'DAYS_61_90',
      label: '61–90 Days Overdue',
      amount: sumBuckets?.days61To90 ?? '0.00',
      count: countByBucket('DAYS_61_90'),
    },
    {
      bucket: 'DAYS_90_PLUS',
      label: '> 90 Days Overdue',
      amount: sumBuckets?.daysOver90 ?? '0.00',
      count: countByBucket('DAYS_90_PLUS'),
    },
  ];

  const byParty: AgingPartyRow[] = [
    ...(raw.customers ?? []).map((c) => ({
      partyId: c.customerId,
      partyName: c.customerName,
      phone: c.phone ?? null,
      documentCount: c.invoiceCount ?? 0,
      current: c.buckets?.current ?? '0.00',
      days1To30: c.buckets?.days1To30 ?? '0.00',
      days31To60: c.buckets?.days31To60 ?? '0.00',
      days61To90: c.buckets?.days61To90 ?? '0.00',
      days90Plus: c.buckets?.daysOver90 ?? '0.00',
      total: c.totalOutstanding ?? '0.00',
    })),
    ...(raw.suppliers ?? []).map((s) => ({
      partyId: s.supplierId,
      partyName: s.supplierName,
      phone: s.phone ?? null,
      documentCount: s.billCount ?? 0,
      current: s.buckets?.current ?? '0.00',
      days1To30: s.buckets?.days1To30 ?? '0.00',
      days31To60: s.buckets?.days31To60 ?? '0.00',
      days61To90: s.buckets?.days61To90 ?? '0.00',
      days90Plus: s.buckets?.daysOver90 ?? '0.00',
      total: s.totalOutstanding ?? '0.00',
    })),
  ];

  return {
    asOfDate: raw.asOfDate,
    totalOutstanding:
      raw.summary?.totalReceivables ?? raw.summary?.totalPayables ?? '0.00',
    buckets,
    byParty,
    byDocument,
  };
}

export async function getReceivablesAging(
  params: AgingReportParams = {},
): Promise<AgingReportResponse> {
  const query = new URLSearchParams();
  if (params.asOfDate?.trim()) query.set('asOfDate', params.asOfDate.trim());
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.bucket) {
    query.set(
      'bucket',
      params.bucket === 'DAYS_90_PLUS' ? 'DAYS_OVER_90' : params.bucket,
    );
  }
  const qs = query.toString();
  const raw = await requestJson<RawAgingPayload>(
    `/api/aging/receivables${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return normalizeAgingResponse(raw);
}

export async function getPayablesAging(
  params: AgingReportParams = {},
): Promise<AgingReportResponse> {
  const query = new URLSearchParams();
  if (params.asOfDate?.trim()) query.set('asOfDate', params.asOfDate.trim());
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.bucket) {
    query.set(
      'bucket',
      params.bucket === 'DAYS_90_PLUS' ? 'DAYS_OVER_90' : params.bucket,
    );
  }
  const qs = query.toString();
  const raw = await requestJson<RawAgingPayload>(
    `/api/aging/payables${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return normalizeAgingResponse(raw);
}

export async function getReminderSettings(): Promise<ReminderSettings> {
  return requestJson<ReminderSettings>(
    '/api/reminders/settings',
    { method: 'GET' },
    true,
  );
}

export async function updateReminderSettings(
  payload: UpdateReminderSettingsPayload,
): Promise<ReminderSettings> {
  return requestJson<ReminderSettings>(
    '/api/reminders/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function getReminderCandidates(
  params: ReminderCandidatesParams = {},
): Promise<ReminderCandidate[]> {
  const query = new URLSearchParams();
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.urgency) query.set('type', params.urgency);
  const qs = query.toString();
  const res = await requestJson<
    | ReminderCandidate[]
    | {
        candidates?: Array<
          ReminderCandidate & {
            reminderType?: 'UPCOMING' | 'OVERDUE';
            suggestedMessage?: string;
          }
        >;
      }
  >(
    `/api/reminders/candidates${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  const rawList = Array.isArray(res) ? res : (res?.candidates ?? []);
  return rawList.map((c) => ({
    ...c,
    urgency:
      (c as ReminderCandidate).urgency ??
      (c as { reminderType?: 'UPCOMING' | 'OVERDUE' }).reminderType ??
      'OVERDUE',
    defaultMessage:
      (c as ReminderCandidate).defaultMessage ??
      (c as { suggestedMessage?: string }).suggestedMessage ??
      '',
    totalAmount: (c as ReminderCandidate).totalAmount ?? c.outstandingAmount,
    paidAmount: (c as ReminderCandidate).paidAmount ?? '0.00',
    lastReminderAt: (c as ReminderCandidate).lastReminderAt ?? null,
  }));
}

export async function sendPaymentReminder(
  payload: SendPaymentReminderPayload,
): Promise<PaymentReminderRecord> {
  return requestJson<PaymentReminderRecord>(
    '/api/reminders/send',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function getReminderHistory(
  params: ReminderHistoryParams = {},
): Promise<ReminderHistoryResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.channel) query.set('channel', params.channel);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ReminderHistoryResponse>(
    `/api/reminders/history${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}


// ============================================================================
// M18: Pricing Tiers, Discounts & Loyalty
// ============================================================================

export type PricingAdjustmentType =
  | 'FIXED_PRICE'
  | 'PERCENTAGE_DISCOUNT'
  | 'FIXED_DISCOUNT';

export interface TierProductPriceRecord {
  id: string;
  businessId: string;
  tierId: string;
  productId: string;
  adjustmentType: PricingAdjustmentType;
  customPrice: string | null;
  adjustmentValue: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  product?: {
    id: string;
    sku: string;
    name: string;
    salePrice: string;
    unit?: string;
  };
}

export interface PricingTierRecord {
  id: string;
  businessId: string;
  name: string;
  description: string | null;
  adjustmentType: PricingAdjustmentType;
  adjustmentValue: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  isActive: boolean;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  productPrices?: TierProductPriceRecord[];
  _count?: {
    parties?: number;
    productPrices?: number;
  };
}

export interface CreatePricingTierPayload {
  name: string;
  description?: string | null;
  adjustmentType: PricingAdjustmentType;
  adjustmentValue: string | number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
  isDefault?: boolean;
}

export interface UpdatePricingTierPayload {
  name?: string;
  description?: string | null;
  adjustmentType?: PricingAdjustmentType;
  adjustmentValue?: string | number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
  isDefault?: boolean;
}

export interface UpsertTierProductPricePayload {
  adjustmentType: PricingAdjustmentType;
  customPrice?: string | number | null;
  adjustmentValue?: string | number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
}

export interface CustomerProductPriceRecord {
  id: string;
  businessId: string;
  partyId: string;
  productId: string;
  customPrice: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertCustomerProductPricePayload {
  customPrice: string | number;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
}

export interface ResolveEffectivePricingPayload {
  customerId?: string | null;
  productIds: string[];
  asOfDate?: string;
}

export interface ResolvedProductPriceItem {
  productId: string;
  basePrice: string;
  effectivePrice: string;
  source: 'CUSTOMER_PRODUCT' | 'TIER_PRODUCT' | 'TIER_DEFAULT' | 'BASE_PRICE';
  tierId?: string | null;
  tierName?: string | null;
  discountAmount?: string;
}

export interface ResolveEffectivePricingResponse {
  customerId?: string | null;
  tierId?: string | null;
  tierName?: string | null;
  items: ResolvedProductPriceItem[];
}

export async function listPricingTiers(params?: {
  isActive?: boolean;
  search?: string;
}): Promise<PricingTierRecord[]> {
  const query = new URLSearchParams();
  if (params?.isActive !== undefined) {
    query.set('isActive', String(params.isActive));
  }
  if (params?.search?.trim()) {
    query.set('search', params.search.trim());
  }
  const qs = query.toString();
  const res = await requestJson<
    PricingTierRecord[] | { items?: PricingTierRecord[] }
  >(`/api/pricing/tiers${qs ? `?${qs}` : ''}`, { method: 'GET' }, true);
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createPricingTier(
  payload: CreatePricingTierPayload,
): Promise<PricingTierRecord> {
  return requestJson<PricingTierRecord>(
    '/api/pricing/tiers',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function getPricingTier(id: string): Promise<PricingTierRecord> {
  return requestJson<PricingTierRecord>(
    `/api/pricing/tiers/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function updatePricingTier(
  id: string,
  payload: UpdatePricingTierPayload,
): Promise<PricingTierRecord> {
  return requestJson<PricingTierRecord>(
    `/api/pricing/tiers/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function activatePricingTier(id: string): Promise<PricingTierRecord> {
  return requestJson<PricingTierRecord>(
    `/api/pricing/tiers/${encodeURIComponent(id)}/activate`,
    { method: 'POST' },
    true,
  );
}

export async function deactivatePricingTier(id: string): Promise<PricingTierRecord> {
  return requestJson<PricingTierRecord>(
    `/api/pricing/tiers/${encodeURIComponent(id)}/deactivate`,
    { method: 'POST' },
    true,
  );
}

export async function upsertTierProductPrice(
  tierId: string,
  productId: string,
  payload: UpsertTierProductPricePayload,
): Promise<TierProductPriceRecord> {
  return requestJson<TierProductPriceRecord>(
    `/api/pricing/tiers/${encodeURIComponent(tierId)}/products/${encodeURIComponent(productId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function assignCustomerTier(
  partyId: string,
  tierId: string | null,
): Promise<{ partyId: string; pricingTierId: string | null }> {
  return requestJson<{ partyId: string; pricingTierId: string | null }>(
    `/api/pricing/customers/${encodeURIComponent(partyId)}/tier`,
    {
      method: 'POST',
      body: JSON.stringify({ pricingTierId: tierId }),
    },
    true,
  );
}

export async function upsertCustomerProductPrice(
  partyId: string,
  productId: string,
  payload: UpsertCustomerProductPricePayload,
): Promise<CustomerProductPriceRecord> {
  return requestJson<CustomerProductPriceRecord>(
    `/api/pricing/customers/${encodeURIComponent(partyId)}/products/${encodeURIComponent(productId)}`,
    {
      method: 'PUT',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function resolveEffectivePricing(
  payload: ResolveEffectivePricingPayload,
): Promise<ResolveEffectivePricingResponse> {
  const raw = await requestJson<
    ResolveEffectivePricingResponse & {
      tier?: { id: string; name: string } | null;
      items: Array<{
        productId: string;
        basePrice?: string;
        effectivePrice: string;
        source: string;
        tierName?: string | null;
      }>;
    }
  >(
    '/api/pricing/resolve',
    {
      method: 'POST',
      body: JSON.stringify({
        partyId: (payload as { partyId?: string | null }).partyId ?? payload.customerId ?? null,
        productIds: payload.productIds,
      }),
    },
    true,
  );
  return {
    ...raw,
    tierName: raw.tierName ?? raw.tier?.name ?? null,
  };
}

// Discounts

export type DiscountScope =
  | 'PRODUCT'
  | 'INVOICE'
  | 'CUSTOMER'
  | 'TIER'
  | 'BUSINESS_DEFAULT';

export type DiscountValueType = 'PERCENTAGE' | 'FIXED';

export interface DiscountSettings {
  id?: string;
  businessId?: string;
  defaultDiscountType: DiscountValueType;
  defaultDiscountValue?: string;
  minDiscountPercent: string;
  maxDiscountPercent: string;
  maxInvoiceDiscountAmount?: string | null;
  allowManualOverride: boolean;
  allowStaffDiscounts: boolean;
  staffMaxDiscountPercent: string;
  updatedAt?: string;
}

export interface UpdateDiscountSettingsPayload {
  defaultDiscountType?: DiscountValueType;
  defaultDiscountValue?: string | number;
  minDiscountPercent?: string | number;
  maxDiscountPercent?: string | number;
  maxInvoiceDiscountAmount?: string | number | null;
  allowManualOverride?: boolean;
  allowStaffDiscounts?: boolean;
  staffMaxDiscountPercent?: string | number;
}

export interface DiscountRuleRecord {
  id: string;
  businessId: string;
  name: string;
  code: string | null;
  scope: DiscountScope;
  valueType: DiscountValueType;
  value: string;
  minDiscountPercent: string | null;
  maxDiscountPercent: string | null;
  maxDiscountAmount: string | null;
  minOrderAmount: string | null;
  productId: string | null;
  partyId: string | null;
  tierId: string | null;
  priority: number;
  stackable: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  isActive: boolean;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDiscountRulePayload {
  name: string;
  code?: string | null;
  scope: DiscountScope;
  valueType: DiscountValueType;
  value: string | number;
  minDiscountPercent?: string | number | null;
  maxDiscountPercent?: string | number | null;
  maxDiscountAmount?: string | number | null;
  minOrderAmount?: string | number | null;
  productId?: string | null;
  partyId?: string | null;
  tierId?: string | null;
  priority?: number;
  stackable?: boolean;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
  isActive?: boolean;
  reason?: string | null;
}

export type UpdateDiscountRulePayload = Partial<CreateDiscountRulePayload>;

export interface EvaluateDiscountsPayload {
  customerId?: string | null;
  discountRuleId?: string | null;
  manualInvoiceDiscount?: string | number;
  discountReason?: string | null;
  subtotal: string | number;
  items?: Array<{
    productId: string;
    quantity: string | number;
    unitPrice: string | number;
    discountAmount?: string | number;
  }>;
}

export interface EvaluateDiscountsResponse {
  eligible: boolean;
  appliedRule?: DiscountRuleRecord | null;
  applicableRules?: DiscountRuleRecord[];
  recommendedInvoiceDiscount: string;
  maxAllowedDiscountAmount: string;
  maxAllowedDiscountPercent?: string;
  effectiveDiscountPercent?: string;
  reasonRequired?: boolean;
  warnings?: string[];
  blockedReason?: string | null;
}

export async function getDiscountSettings(): Promise<DiscountSettings> {
  return requestJson<DiscountSettings>(
    '/api/discounts/settings',
    { method: 'GET' },
    true,
  );
}

export async function updateDiscountSettings(
  payload: UpdateDiscountSettingsPayload,
): Promise<DiscountSettings> {
  return requestJson<DiscountSettings>(
    '/api/discounts/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listDiscountRules(params?: {
  scope?: DiscountScope;
  isActive?: boolean;
  search?: string;
}): Promise<DiscountRuleRecord[]> {
  const query = new URLSearchParams();
  if (params?.scope) query.set('scope', params.scope);
  if (params?.isActive !== undefined) query.set('isActive', String(params.isActive));
  if (params?.search?.trim()) query.set('search', params.search.trim());
  const qs = query.toString();
  const res = await requestJson<
    DiscountRuleRecord[] | { items?: DiscountRuleRecord[] }
  >(`/api/discounts/rules${qs ? `?${qs}` : ''}`, { method: 'GET' }, true);
  return Array.isArray(res) ? res : (res?.items ?? []);
}

export async function createDiscountRule(
  payload: CreateDiscountRulePayload,
): Promise<DiscountRuleRecord> {
  return requestJson<DiscountRuleRecord>(
    '/api/discounts/rules',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateDiscountRule(
  id: string,
  payload: UpdateDiscountRulePayload,
): Promise<DiscountRuleRecord> {
  return requestJson<DiscountRuleRecord>(
    `/api/discounts/rules/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function activateDiscountRule(
  id: string,
): Promise<DiscountRuleRecord> {
  return requestJson<DiscountRuleRecord>(
    `/api/discounts/rules/${encodeURIComponent(id)}/activate`,
    { method: 'POST' },
    true,
  );
}

export async function deactivateDiscountRule(
  id: string,
): Promise<DiscountRuleRecord> {
  return requestJson<DiscountRuleRecord>(
    `/api/discounts/rules/${encodeURIComponent(id)}/deactivate`,
    { method: 'POST' },
    true,
  );
}

export async function evaluateDiscounts(
  payload: EvaluateDiscountsPayload,
): Promise<EvaluateDiscountsResponse> {
  const manualAmt =
    payload.manualInvoiceDiscount !== undefined &&
    payload.manualInvoiceDiscount !== null &&
    Number(payload.manualInvoiceDiscount) > 0
      ? Number(payload.manualInvoiceDiscount).toFixed(2)
      : null;

  return requestJson<EvaluateDiscountsResponse>(
    '/api/discounts/evaluate',
    {
      method: 'POST',
      body: JSON.stringify({
        partyId: (payload as { partyId?: string | null }).partyId ?? payload.customerId ?? null,
        discountRuleId: payload.discountRuleId ?? null,
        manualDiscountAmount: manualAmt,
        discountReason: payload.discountReason ?? null,
        items: (payload.items ?? []).map((i) => ({
          productId: i.productId,
          quantity: Number(i.quantity || 0).toFixed(3),
          unitPrice: Number(i.unitPrice || 0).toFixed(2),
        })),
      }),
    },
    true,
  );
}

// Loyalty

export type LoyaltyEarnTrigger = 'PAID_ONLY' | 'PARTIAL_OR_PAID' | 'ANY_POSTED';

export type LoyaltyTransactionType =
  | 'EARN'
  | 'REDEEM'
  | 'REVERSAL_RETURN'
  | 'REVERSAL_CANCEL'
  | 'MANUAL_ADJUST'
  | 'EXPIRE';

export interface LoyaltySettings {
  id?: string;
  businessId?: string;
  isEnabled: boolean;
  earnAmountPerPoint: string;
  pointsPerUnit: number;
  pointValueInCurrency: string;
  minRedemptionPoints: number;
  maxRedemptionPerInvoicePoints: number | null;
  maxRedemptionPercentOfInvoice?: string | null;
  pointsExpiryDays: number | null;
  earnTrigger: LoyaltyEarnTrigger;
  updatedAt?: string;
}

export interface UpdateLoyaltySettingsPayload {
  isEnabled?: boolean;
  earnAmountPerPoint?: string | number;
  pointsPerUnit?: number;
  pointValueInCurrency?: string | number;
  minRedemptionPoints?: number;
  maxRedemptionPerInvoicePoints?: number | null;
  maxRedemptionPercentOfInvoice?: string | number | null;
  pointsExpiryDays?: number | null;
  earnTrigger?: LoyaltyEarnTrigger;
}

export interface LoyaltyCustomerSummary {
  partyId: string;
  name: string;
  phone: string | null;
  email: string | null;
  loyaltyPointsBalance: number;
  pricingTierId: string | null;
  pricingTierName: string | null;
  totalEarned?: number;
  totalRedeemed?: number;
  lastActivityAt?: string | null;
}

export interface LoyaltyTransactionRecord {
  id: string;
  businessId: string;
  branchId: string | null;
  partyId: string;
  partyName?: string;
  salesInvoiceId: string | null;
  invoiceNumber?: string | null;
  salesReturnId: string | null;
  type: LoyaltyTransactionType;
  points: number;
  balanceAfter: number;
  monetaryValue: string;
  reason: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface LoyaltyCustomerDetail {
  customer: LoyaltyCustomerSummary;
  settings?: LoyaltySettings;
  transactions: LoyaltyTransactionRecord[];
}

export interface AdjustCustomerLoyaltyPayload {
  pointsDelta: number;
  reason: string;
}

export interface LoyaltyReportsSummary {
  activePricingTiersCount?: number;
  activeDiscountRulesCount?: number;
  customersWithTierCount?: number;
  totalDiscountGivenThisMonth?: string;
  loyaltyEnabled?: boolean;
  enrolledCustomersCount?: number;
  totalOutstandingPoints?: number;
  totalPointsEarned?: number;
  totalPointsRedeemed?: number;
  totalLoyaltyDiscountValue?: string;
  recentTransactionsCount?: number;
}

export async function getLoyaltySettings(): Promise<LoyaltySettings> {
  return requestJson<LoyaltySettings>(
    '/api/loyalty/settings',
    { method: 'GET' },
    true,
  );
}

export async function updateLoyaltySettings(
  payload: UpdateLoyaltySettingsPayload,
): Promise<LoyaltySettings> {
  return requestJson<LoyaltySettings>(
    '/api/loyalty/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listLoyaltyCustomers(params?: {
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: LoyaltyCustomerSummary[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.search?.trim()) query.set('search', params.search.trim());
  if (params?.page !== undefined) query.set('page', String(params.page));
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  const res = await requestJson<
    | Array<LoyaltyCustomerSummary & { id?: string }>
    | { items?: Array<LoyaltyCustomerSummary & { id?: string }>; total?: number }
  >(`/api/loyalty/customers${qs ? `?${qs}` : ''}`, { method: 'GET' }, true);
  const normalize = (
    list: Array<LoyaltyCustomerSummary & { id?: string }>,
  ): LoyaltyCustomerSummary[] =>
    list.map((item) => ({
      ...item,
      partyId: item.partyId ?? item.id ?? '',
    }));
  if (Array.isArray(res)) {
    const items = normalize(res);
    return { items, total: items.length };
  }
  const items = normalize(res?.items ?? []);
  return { items, total: res?.total ?? items.length };
}

export async function getCustomerLoyaltyDetail(
  partyId: string,
): Promise<LoyaltyCustomerDetail> {
  return requestJson<LoyaltyCustomerDetail>(
    `/api/loyalty/customers/${encodeURIComponent(partyId)}`,
    { method: 'GET' },
    true,
  );
}

export async function listLoyaltyTransactions(params?: {
  partyId?: string;
  type?: LoyaltyTransactionType;
  page?: number;
  limit?: number;
}): Promise<{ items: LoyaltyTransactionRecord[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.partyId) query.set('partyId', params.partyId);
  if (params?.type) query.set('type', params.type);
  if (params?.page !== undefined) query.set('page', String(params.page));
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  const res = await requestJson<
    | LoyaltyTransactionRecord[]
    | { items?: LoyaltyTransactionRecord[]; total?: number }
  >(`/api/loyalty/transactions${qs ? `?${qs}` : ''}`, { method: 'GET' }, true);
  if (Array.isArray(res)) {
    return { items: res, total: res.length };
  }
  const items = res?.items ?? [];
  return { items, total: res?.total ?? items.length };
}

export async function adjustCustomerLoyalty(
  partyId: string,
  payload: AdjustCustomerLoyaltyPayload,
): Promise<LoyaltyTransactionRecord> {
  return requestJson<LoyaltyTransactionRecord>(
    `/api/loyalty/customers/${encodeURIComponent(partyId)}/adjust`,
    {
      method: 'POST',
      body: JSON.stringify({
        points: payload.pointsDelta,
        reason: payload.reason,
      }),
    },
    true,
  );
}

export async function getLoyaltyReportsSummary(): Promise<LoyaltyReportsSummary> {
  return requestJson<LoyaltyReportsSummary>(
    '/api/loyalty/reports/summary',
    { method: 'GET' },
    true,
  );
}

// ---------------------------------------------------------------------------
// M19: Accounting Ledger, Trial Balance, Profit & Loss & Balance Sheet
// ---------------------------------------------------------------------------

export type AccountCategory =
  | 'ASSET'
  | 'LIABILITY'
  | 'EQUITY'
  | 'INCOME'
  | 'EXPENSE';

export type NormalBalance = 'DEBIT' | 'CREDIT';

export type JournalStatus = 'DRAFT' | 'POSTED' | 'REVERSED';

export type JournalSourceType =
  | 'MANUAL'
  | 'OPENING_BALANCE'
  | 'SALES_INVOICE'
  | 'SALES_INVOICE_CANCEL'
  | 'PURCHASE_BILL'
  | 'PURCHASE_BILL_CANCEL'
  | 'PAYMENT_RECEIPT'
  | 'PAYMENT_PAYOUT'
  | 'PAYMENT_CANCEL'
  | 'EXPENSE'
  | 'EXPENSE_CANCEL'
  | 'SALES_RETURN'
  | 'SALES_RETURN_CANCEL'
  | 'PURCHASE_RETURN'
  | 'PURCHASE_RETURN_CANCEL'
  | 'JOURNAL_REVERSAL';

export interface AccountingAccount {
  id: string;
  businessId?: string;
  code: string;
  name: string;
  category: AccountCategory;
  subType?: string | null;
  systemCode?: string | null;
  normalBalance: NormalBalance;
  parentId?: string | null;
  parentName?: string | null;
  parentCode?: string | null;
  isSystem: boolean;
  isActive: boolean;
  openingBalance?: string;
  openingBalanceType?: NormalBalance | null;
  currentBalance?: string;
  description?: string | null;
  children?: AccountingAccount[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateAccountingAccountPayload {
  code: string;
  name: string;
  category: AccountCategory;
  subType?: string;
  normalBalance?: NormalBalance;
  parentId?: string | null;
  description?: string;
  isActive?: boolean;
}

export interface UpdateAccountingAccountPayload {
  code?: string;
  name?: string;
  category?: AccountCategory;
  subType?: string | null;
  normalBalance?: NormalBalance;
  parentId?: string | null;
  description?: string | null;
  isActive?: boolean;
}

export interface JournalEntryLineRecord {
  id: string;
  journalEntryId?: string;
  accountId: string;
  accountCode?: string;
  accountName?: string;
  accountCategory?: AccountCategory;
  account?: {
    id: string;
    code: string;
    name: string;
    category: AccountCategory;
  };
  lineNumber: number;
  description?: string | null;
  debit: string;
  credit: string;
}

export interface JournalEntryRecord {
  id: string;
  businessId?: string;
  branchId?: string | null;
  branchName?: string | null;
  branch?: { id: string; name: string; code?: string } | null;
  journalNumber: string;
  entryDate: string;
  postedAt?: string | null;
  status: JournalStatus;
  sourceType: JournalSourceType;
  sourceId?: string | null;
  sourceReference?: string | null;
  description: string;
  totalDebit: string;
  totalCredit: string;
  reversedEntryId?: string | null;
  reversalReason?: string | null;
  lines?: JournalEntryLineRecord[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateJournalLinePayload {
  accountId: string;
  description?: string;
  debit: number | string;
  credit: number | string;
}

export interface CreateJournalEntryPayload {
  entryDate: string;
  branchId?: string;
  description: string;
  sourceReference?: string;
  autoPost?: boolean;
  lines: CreateJournalLinePayload[];
}

export interface ReverseJournalEntryPayload {
  reason?: string;
  entryDate?: string;
}

export interface PostOpeningBalancesPayload {
  entryDate: string;
  branchId?: string;
  description?: string;
  lines: Array<{
    accountId: string;
    debit: number | string;
    credit: number | string;
    description?: string;
  }>;
}

export interface AccountingSummaryResponse {
  totalAssets: string;
  totalLiabilities: string;
  totalEquity: string;
  netRevenue: string;
  totalExpenses: string;
  netProfit: string;
  trialBalanceBalanced: boolean;
  trialBalanceDifference?: string;
  totalAccounts?: number;
  postedJournalsCount?: number;
  draftJournalsCount?: number;
}

export interface GeneralLedgerRow {
  lineId?: string;
  journalEntryId: string;
  journalNumber: string;
  entryDate: string;
  sourceType: JournalSourceType;
  sourceReference?: string | null;
  description: string;
  lineDescription?: string | null;
  debit: string;
  credit: string;
  runningBalance: string;
  runningBalanceType?: NormalBalance;
}

export interface GeneralLedgerResponse {
  account: AccountingAccount;
  fromDate?: string | null;
  toDate?: string | null;
  openingBalance: string;
  openingBalanceType?: NormalBalance;
  closingBalance: string;
  closingBalanceType?: NormalBalance;
  totalDebit: string;
  totalCredit: string;
  entries: GeneralLedgerRow[];
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  category: AccountCategory;
  normalBalance: NormalBalance;
  openingDebit: string;
  openingCredit: string;
  periodDebit: string;
  periodCredit: string;
  closingDebit: string;
  closingCredit: string;
}

export interface TrialBalanceResponse {
  asOfDate: string;
  fromDate?: string | null;
  rows: TrialBalanceRow[];
  totals: {
    openingDebit: string;
    openingCredit: string;
    periodDebit: string;
    periodCredit: string;
    closingDebit: string;
    closingCredit: string;
  };
  isBalanced: boolean;
  difference: string;
}

export interface StatementLineItem {
  accountId?: string;
  code?: string;
  name: string;
  amount: string;
}

export interface ProfitAndLossResponse {
  fromDate: string;
  toDate: string;
  salesRevenue: string;
  salesReturns: string;
  netRevenue: string;
  cogs: string;
  grossProfit: string;
  operatingExpenses: string;
  otherExpenses?: string;
  totalExpenses: string;
  netProfit: string;
  incomeItems?: StatementLineItem[];
  cogsItems?: StatementLineItem[];
  expenseItems?: StatementLineItem[];
}

export interface BalanceSheetResponse {
  asOfDate: string;
  assets: StatementLineItem[];
  totalAssets: string;
  liabilities: StatementLineItem[];
  totalLiabilities: string;
  equity: StatementLineItem[];
  currentPeriodProfitLoss: string;
  totalEquity: string;
  totalLiabilitiesAndEquity: string;
  isBalanced: boolean;
  difference: string;
}

export async function getAccountingSummary(params?: {
  branchId?: string;
  fromDate?: string;
  toDate?: string;
}): Promise<AccountingSummaryResponse> {
  const query = new URLSearchParams();
  if (params?.branchId) query.set('branchId', params.branchId);
  if (params?.fromDate) query.set('fromDate', params.fromDate);
  if (params?.toDate) query.set('toDate', params.toDate);
  const qs = query.toString();
  const raw = await requestJson<
    Partial<AccountingSummaryResponse> & {
      isTrialBalanceBalanced?: boolean;
      cashAndBankBalance?: string;
    }
  >(
    `/api/accounting/summary${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return {
    totalAssets: raw.totalAssets ?? raw.cashAndBankBalance ?? '0.00',
    totalLiabilities: raw.totalLiabilities ?? '0.00',
    totalEquity: raw.totalEquity ?? '0.00',
    netRevenue: raw.netRevenue ?? '0.00',
    totalExpenses: raw.totalExpenses ?? '0.00',
    netProfit: raw.netProfit ?? '0.00',
    trialBalanceBalanced:
      raw.trialBalanceBalanced ?? raw.isTrialBalanceBalanced ?? true,
    trialBalanceDifference: raw.trialBalanceDifference ?? '0.00',
    totalAccounts: raw.totalAccounts ?? 0,
    postedJournalsCount: raw.postedJournalsCount ?? 0,
    draftJournalsCount: raw.draftJournalsCount ?? 0,
  };
}

export async function listAccountingAccounts(params?: {
  search?: string;
  category?: AccountCategory;
  isActive?: boolean;
  includeHierarchy?: boolean;
}): Promise<{ items: AccountingAccount[]; total: number }> {
  const query = new URLSearchParams();
  if (params?.search?.trim()) query.set('search', params.search.trim());
  if (params?.category) query.set('category', params.category);
  if (params?.isActive !== undefined) query.set('isActive', String(params.isActive));
  if (params?.includeHierarchy !== undefined) {
    query.set('includeHierarchy', String(params.includeHierarchy));
  }
  const qs = query.toString();
  const res = await requestJson<
    AccountingAccount[] | { items?: AccountingAccount[]; total?: number }
  >(`/api/accounting/accounts${qs ? `?${qs}` : ''}`, { method: 'GET' }, true);
  if (Array.isArray(res)) {
    return { items: res, total: res.length };
  }
  const items = res?.items ?? [];
  return { items, total: res?.total ?? items.length };
}

export async function createAccountingAccount(
  payload: CreateAccountingAccountPayload,
): Promise<AccountingAccount> {
  return requestJson<AccountingAccount>(
    '/api/accounting/accounts',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateAccountingAccount(
  id: string,
  payload: UpdateAccountingAccountPayload,
): Promise<AccountingAccount> {
  return requestJson<AccountingAccount>(
    `/api/accounting/accounts/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function deleteAccountingAccount(id: string): Promise<{ deleted: boolean }> {
  return requestJson<{ deleted: boolean }>(
    `/api/accounting/accounts/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
    true,
  );
}

export async function listJournalEntries(params?: {
  status?: JournalStatus;
  sourceType?: JournalSourceType;
  fromDate?: string;
  toDate?: string;
  branchId?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: JournalEntryRecord[]; total: number; totalPages: number }> {
  const query = new URLSearchParams();
  if (params?.status) query.set('status', params.status);
  if (params?.sourceType) query.set('sourceType', params.sourceType);
  if (params?.fromDate) query.set('fromDate', params.fromDate);
  if (params?.toDate) query.set('toDate', params.toDate);
  if (params?.branchId) query.set('branchId', params.branchId);
  if (params?.search?.trim()) query.set('search', params.search.trim());
  if (params?.page !== undefined) query.set('page', String(params.page));
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  const res = await requestJson<
    | JournalEntryRecord[]
    | { items?: JournalEntryRecord[]; total?: number; totalPages?: number }
  >(`/api/accounting/journals${qs ? `?${qs}` : ''}`, { method: 'GET' }, true);
  if (Array.isArray(res)) {
    return { items: res, total: res.length, totalPages: 1 };
  }
  const items = res?.items ?? [];
  const total = res?.total ?? items.length;
  const totalPages = res?.totalPages ?? Math.max(1, Math.ceil(total / (params?.limit || 20)));
  return { items, total, totalPages };
}

export async function getJournalEntry(id: string): Promise<JournalEntryRecord> {
  return requestJson<JournalEntryRecord>(
    `/api/accounting/journals/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function createJournalEntry(
  payload: CreateJournalEntryPayload,
): Promise<JournalEntryRecord> {
  return requestJson<JournalEntryRecord>(
    '/api/accounting/journals',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function postJournalEntry(id: string): Promise<JournalEntryRecord> {
  return requestJson<JournalEntryRecord>(
    `/api/accounting/journals/${encodeURIComponent(id)}/post`,
    { method: 'POST' },
    true,
  );
}

export async function reverseJournalEntry(
  id: string,
  payload?: ReverseJournalEntryPayload,
): Promise<JournalEntryRecord> {
  return requestJson<JournalEntryRecord>(
    `/api/accounting/journals/${encodeURIComponent(id)}/reverse`,
    {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    },
    true,
  );
}

export async function postOpeningBalances(
  payload: PostOpeningBalancesPayload,
): Promise<JournalEntryRecord> {
  return requestJson<JournalEntryRecord>(
    '/api/accounting/opening-balances',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function getGeneralLedger(params: {
  accountId: string;
  fromDate?: string;
  toDate?: string;
  branchId?: string;
}): Promise<GeneralLedgerResponse> {
  const query = new URLSearchParams();
  query.set('accountId', params.accountId);
  if (params.fromDate) query.set('fromDate', params.fromDate);
  if (params.toDate) query.set('toDate', params.toDate);
  if (params.branchId) query.set('branchId', params.branchId);
  return requestJson<GeneralLedgerResponse>(
    `/api/accounting/ledger?${query.toString()}`,
    { method: 'GET' },
    true,
  );
}

export async function getTrialBalance(params?: {
  asOfDate?: string;
  fromDate?: string;
  toDate?: string;
  branchId?: string;
}): Promise<TrialBalanceResponse> {
  const query = new URLSearchParams();
  if (params?.asOfDate) query.set('asOfDate', params.asOfDate);
  if (params?.fromDate) query.set('fromDate', params.fromDate);
  if (params?.toDate) query.set('toDate', params.toDate);
  if (params?.branchId) query.set('branchId', params.branchId);
  const qs = query.toString();
  return requestJson<TrialBalanceResponse>(
    `/api/accounting/trial-balance${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getProfitAndLoss(params?: {
  fromDate?: string;
  toDate?: string;
  branchId?: string;
}): Promise<ProfitAndLossResponse> {
  const query = new URLSearchParams();
  if (params?.fromDate) query.set('fromDate', params.fromDate);
  if (params?.toDate) query.set('toDate', params.toDate);
  if (params?.branchId) query.set('branchId', params.branchId);
  const qs = query.toString();
  const raw = await requestJson<{
    period?: { fromDate?: string; toDate?: string };
    income?: {
      grossSales?: string;
      salesReturns?: string;
      netRevenue?: string;
      otherIncome?: string;
      accounts?: StatementLineItem[];
    };
    costOfGoodsSold?: { total?: string; accounts?: StatementLineItem[] };
    grossProfit?: string;
    expenses?: {
      operatingExpenses?: string;
      otherExpenses?: string;
      totalExpenses?: string;
      operatingAccounts?: StatementLineItem[];
      otherAccounts?: StatementLineItem[];
    };
    totalExpenses?: string;
    netProfit?: string;
  }>(
    `/api/accounting/profit-loss${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return {
    fromDate: raw.period?.fromDate ?? params?.fromDate ?? '',
    toDate: raw.period?.toDate ?? params?.toDate ?? '',
    salesRevenue: raw.income?.grossSales ?? '0.00',
    salesReturns: raw.income?.salesReturns ?? '0.00',
    netRevenue: raw.income?.netRevenue ?? '0.00',
    cogs: raw.costOfGoodsSold?.total ?? '0.00',
    grossProfit: raw.grossProfit ?? '0.00',
    operatingExpenses: raw.expenses?.operatingExpenses ?? '0.00',
    otherExpenses: raw.expenses?.otherExpenses ?? '0.00',
    totalExpenses: raw.totalExpenses ?? '0.00',
    netProfit: raw.netProfit ?? '0.00',
    incomeItems: raw.income?.accounts ?? [],
    cogsItems: raw.costOfGoodsSold?.accounts ?? [],
    expenseItems: [
      ...(raw.expenses?.operatingAccounts ?? []),
      ...(raw.expenses?.otherAccounts ?? []),
    ],
  };
}

export async function getBalanceSheet(params?: {
  asOfDate?: string;
  branchId?: string;
}): Promise<BalanceSheetResponse> {
  const query = new URLSearchParams();
  if (params?.asOfDate) query.set('asOfDate', params.asOfDate);
  if (params?.branchId) query.set('branchId', params.branchId);
  const qs = query.toString();
  const raw = await requestJson<{
    asOfDate: string;
    assets?: { total?: string; accounts?: StatementLineItem[] };
    liabilities?: { total?: string; accounts?: StatementLineItem[] };
    equity?: {
      currentPeriodNetProfit?: string;
      total?: string;
      accounts?: StatementLineItem[];
    };
    totalLiabilitiesAndEquity?: string;
    isBalanced?: boolean;
    difference?: string;
  }>(
    `/api/accounting/balance-sheet${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return {
    asOfDate: raw.asOfDate,
    assets: raw.assets?.accounts ?? [],
    totalAssets: raw.assets?.total ?? '0.00',
    liabilities: raw.liabilities?.accounts ?? [],
    totalLiabilities: raw.liabilities?.total ?? '0.00',
    equity: raw.equity?.accounts ?? [],
    currentPeriodProfitLoss: raw.equity?.currentPeriodNetProfit ?? '0.00',
    totalEquity: raw.equity?.total ?? '0.00',
    totalLiabilitiesAndEquity: raw.totalLiabilitiesAndEquity ?? '0.00',
    isBalanced: raw.isBalanced ?? true,
    difference: raw.difference ?? '0.00',
  };
}

// ── M20 GST Reports (GSTR-1 & GSTR-3B) ─────────────────────────────────────

export type GstRegistrationType = 'REGULAR' | 'COMPOSITION' | 'UNREGISTERED';
export type GstFilingFrequency = 'MONTHLY' | 'QUARTERLY';
export type GstReturnType = 'GSTR1' | 'GSTR3B';
export type GstFilingStatus = 'DRAFT' | 'REVIEWED' | 'FILED' | 'REOPENED';
export type GstExportFormat = 'xlsx' | 'csv';

export interface GstSettings {
  id?: string;
  businessId?: string;
  gstin: string | null;
  legalName: string | null;
  tradeName: string | null;
  stateCode: string | null;
  registrationType: GstRegistrationType;
  filingFrequency: GstFilingFrequency;
  defaultPlaceOfSupply: string | null;
  reverseChargeDefault: boolean;
  compositionRate: string | number | null;
  updatedAt?: string;
}

export interface UpdateGstSettingsPayload {
  gstin?: string | null;
  legalName?: string | null;
  tradeName?: string | null;
  stateCode?: string | null;
  registrationType?: GstRegistrationType;
  filingFrequency?: GstFilingFrequency;
  defaultPlaceOfSupply?: string | null;
  reverseChargeDefault?: boolean;
  compositionRate?: string | number | null;
}

export interface GstTaxBreakup {
  igst: string;
  cgst: string;
  sgst: string;
  cess?: string;
  total?: string;
}

export interface GstTaxAmounts extends GstTaxBreakup {
  taxableValue: string;
}

export interface Gstr1B2bRow {
  invoiceId?: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerId?: string;
  customerName: string;
  customerGstin: string;
  placeOfSupply?: string;
  reverseCharge?: boolean;
  invoiceType?: string;
  taxRate?: string | number;
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess?: string;
  totalValue: string;
}

export interface Gstr1B2cLargeRow {
  invoiceId?: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName?: string;
  placeOfSupply: string;
  taxRate?: string | number;
  taxableValue: string;
  igst: string;
  cgst?: string;
  sgst?: string;
  cess?: string;
  totalValue: string;
}

export interface Gstr1B2cOthersRow {
  placeOfSupply: string;
  supplyType?: string;
  taxRate: string | number;
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess?: string;
  totalValue?: string;
  invoiceCount?: number;
}

export interface Gstr1CdnrRow {
  returnId?: string;
  returnNumber: string;
  returnDate: string;
  originalInvoiceId?: string;
  originalInvoiceNumber?: string;
  originalInvoiceDate?: string;
  customerName: string;
  customerGstin?: string | null;
  noteType?: string;
  placeOfSupply?: string;
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess?: string;
  totalValue: string;
}

export interface Gstr1ExportRow {
  invoiceId?: string;
  invoiceNumber: string;
  invoiceDate: string;
  exportType?: string;
  portCode?: string;
  shippingBillNumber?: string;
  shippingBillDate?: string;
  taxableValue: string;
  igst: string;
  cess?: string;
  totalValue: string;
}

export interface Gstr1NilExemptBucket {
  intraState?: string;
  interState?: string;
  total: string;
}

export interface Gstr1NilExemptSummary {
  nilRated: Gstr1NilExemptBucket;
  exempt: Gstr1NilExemptBucket;
  nonGst: Gstr1NilExemptBucket;
}

export interface Gstr1HsnRow {
  hsnCode: string;
  description?: string;
  uqc?: string;
  totalQuantity: string | number;
  totalValue: string;
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess?: string;
  taxRate?: string | number;
}

export interface Gstr1DocumentSummaryRow {
  documentType: string;
  srNoFrom?: string;
  srNoTo?: string;
  totalIssued: number;
  cancelled: number;
  netIssued: number;
}

export interface GstFilingRecord {
  id: string;
  businessId?: string;
  branchId?: string | null;
  returnType: GstReturnType;
  periodKey: string;
  financialYear: string;
  fromDate: string;
  toDate: string;
  status: GstFilingStatus;
  acknowledgementNumber?: string | null;
  reviewedAt?: string | null;
  reviewedByUserId?: string | null;
  filedAt?: string | null;
  filedByUserId?: string | null;
  reopenedAt?: string | null;
  reopenReason?: string | null;
  notes?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Gstr1Report {
  periodKey: string;
  fromDate: string;
  toDate: string;
  branchId?: string | null;
  gstin?: string | null;
  legalName?: string | null;
  summary: {
    totalTaxableValue: string;
    totalIgst: string;
    totalCgst: string;
    totalSgst: string;
    totalCess: string;
    totalTax: string;
    totalInvoiceValue: string;
    invoiceCount: number;
    creditNoteCount: number;
  };
  b2b: Gstr1B2bRow[];
  b2cLarge: Gstr1B2cLargeRow[];
  b2cOthers: Gstr1B2cOthersRow[];
  cdnr: Gstr1CdnrRow[];
  exports: Gstr1ExportRow[];
  nilExemptNonGst: Gstr1NilExemptSummary;
  hsnSummary: Gstr1HsnRow[];
  documentSummary: Gstr1DocumentSummaryRow[];
  filingStatus?: GstFilingRecord | null;
}

export interface Gstr3bTable32Row {
  placeOfSupply: string;
  unregisteredTaxable: string;
  unregisteredIgst: string;
  compositionTaxable: string;
  compositionIgst: string;
  uinTaxable: string;
  uinIgst: string;
}

export interface Gstr3bReport {
  periodKey: string;
  fromDate: string;
  toDate: string;
  branchId?: string | null;
  gstin?: string | null;
  legalName?: string | null;
  table3_1: {
    outwardTaxable: GstTaxAmounts;
    outwardZeroRated: GstTaxAmounts;
    outwardNilExempt: GstTaxAmounts;
    inwardRcm: GstTaxAmounts;
    nonGstOutward: GstTaxAmounts;
  };
  table3_1_1?: {
    ecoSection9_5?: GstTaxAmounts;
    registeredThroughEco?: GstTaxAmounts;
  };
  table3_2: Gstr3bTable32Row[];
  table4: {
    itcAvailable: {
      importGoods: GstTaxBreakup;
      importServices: GstTaxBreakup;
      inwardRcm: GstTaxBreakup;
      inwardIsd: GstTaxBreakup;
      allOtherItc: GstTaxBreakup;
      total: GstTaxBreakup;
    };
    itcReversed: {
      rule42_43: GstTaxBreakup;
      others: GstTaxBreakup;
      total: GstTaxBreakup;
    };
    netItcAvailable: GstTaxBreakup;
    ineligibleItc: {
      section17_5: GstTaxBreakup;
      others: GstTaxBreakup;
      total: GstTaxBreakup;
    };
  };
  table5: {
    compositionExemptNil: { interState: string; intraState: string };
    nonGstInward: { interState: string; intraState: string };
  };
  table6: {
    outputTaxLiability: GstTaxBreakup;
    itcUtilised: GstTaxBreakup;
    reverseChargePayable: GstTaxBreakup;
    netCashPayable: GstTaxBreakup;
    totalCashPayable: string;
  };
  filingStatus?: GstFilingRecord | null;
}

export interface GstReconciliationCheck {
  key: string;
  title: string;
  sourceLabel: string;
  targetLabel: string;
  sourceAmount: string;
  targetAmount: string;
  difference: string;
  matched: boolean;
  details?: string;
}

export interface GstReconciliationReport {
  periodKey: string;
  fromDate: string;
  toDate: string;
  branchId?: string | null;
  isReconciled: boolean;
  status: 'MATCHED' | 'MISMATCH' | 'WARNING' | string;
  checks?: GstReconciliationCheck[];
  gstr1VsGstr3b?: {
    gstr1Taxable: string;
    gstr3bTaxable: string;
    taxableDiff: string;
    gstr1Tax: string;
    gstr3bTax: string;
    taxDiff: string;
    matched: boolean;
  };
  gstr1VsSales?: {
    gstr1Total: string;
    salesNetTotal: string;
    difference: string;
    matched: boolean;
  };
  gstr3bItcVsPurchases?: {
    gstr3bItc: string;
    purchaseNetItc: string;
    difference: string;
    matched: boolean;
  };
  gstVsLedger?: {
    outputGstReport: string;
    outputGstLedger: string;
    outputDiff: string;
    inputItcReport: string;
    inputItcLedger: string;
    inputDiff: string;
    matched: boolean;
  };
}

export interface GstReportQueryParams {
  periodKey: string;
  branchId?: string;
}

function buildGstQueryString(params: GstReportQueryParams): string {
  const query = new URLSearchParams();
  query.set('periodKey', params.periodKey);
  if (params.branchId) {
    query.set('branchId', params.branchId);
  }
  return query.toString();
}

async function downloadBinaryWithAuth(
  path: string,
  fallbackFilename: string,
): Promise<void> {
  const token = getAccessToken();
  if (!token) {
    throw new ApiClientError('Authentication required', 401, 'UNAUTHORIZED');
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
  });

  if (!res.ok) {
    let errMsg = `Export failed (${res.status})`;
    try {
      const payload = (await res.json()) as ApiEnvelope<unknown>;
      errMsg =
        payload?.error?.message ||
        (Array.isArray(payload?.message) ? payload.message.join(', ') : payload?.message) ||
        errMsg;
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiClientError(errMsg, res.status, res.status === 401 ? 'UNAUTHORIZED' : 'API_ERROR');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') ?? '';
  const filenameMatch = /filename\*?=(?:UTF-8''|")?([^";\n]+)"?/i.exec(disposition);
  const filename = filenameMatch?.[1] ? decodeURIComponent(filenameMatch[1]) : fallbackFilename;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const objectUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
  }
}

export async function getGstSettings(): Promise<GstSettings> {
  return requestJson<GstSettings>('/api/gst/settings', { method: 'GET' }, true);
}

export async function updateGstSettings(
  payload: UpdateGstSettingsPayload,
): Promise<GstSettings> {
  return requestJson<GstSettings>(
    '/api/gst/settings',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

function toStrMoney(val: unknown): string {
  if (typeof val === 'string' && val.trim() !== '') return val;
  if (typeof val === 'number' && Number.isFinite(val)) return val.toFixed(2);
  return '0.00';
}

function normalizeBreakup(raw: any): GstTaxBreakup {
  return {
    igst: toStrMoney(raw?.igst ?? raw?.igstAmount),
    cgst: toStrMoney(raw?.cgst ?? raw?.cgstAmount),
    sgst: toStrMoney(raw?.sgst ?? raw?.sgstAmount),
    cess: toStrMoney(raw?.cess ?? raw?.cessAmount),
    total: toStrMoney(raw?.total ?? raw?.totalTax),
  };
}

function normalizeTaxAmounts(raw: any): GstTaxAmounts {
  return {
    taxableValue: toStrMoney(raw?.taxableValue),
    ...normalizeBreakup(raw),
  };
}

function normalizeGstr1Report(raw: any): Gstr1Report {
  if (raw && Array.isArray(raw.b2b) && raw.summary?.totalTaxableValue !== undefined) {
    return raw as Gstr1Report;
  }
  const sections = raw?.sections ?? {};
  const net = raw?.summary?.netOutward ?? raw?.summary?.grossOutward ?? raw?.summary ?? {};

  const mapInvoiceRow = (row: any) => ({
    invoiceId: row?.invoiceId,
    invoiceNumber: String(row?.invoiceNumber ?? ''),
    invoiceDate: String(row?.invoiceDate ?? row?.issuedAt ?? ''),
    customerName: String(row?.customerName ?? ''),
    customerGstin: row?.customerGstin ?? null,
    placeOfSupply: String(row?.placeOfSupply ?? row?.placeOfSupplyStateCode ?? '—'),
    taxRate: row?.taxRate !== undefined ? Number(row.taxRate) : undefined,
    taxableValue: toStrMoney(row?.taxableValue),
    igst: toStrMoney(row?.igst ?? row?.igstAmount),
    cgst: toStrMoney(row?.cgst ?? row?.cgstAmount),
    sgst: toStrMoney(row?.sgst ?? row?.sgstAmount),
    cess: toStrMoney(row?.cess ?? row?.cessAmount),
    totalValue: toStrMoney(row?.totalValue ?? row?.totalAmount),
  });

  const b2cOthersRaw = Array.isArray(sections.b2cOthers)
    ? sections.b2cOthers
    : Array.isArray(sections.b2cOthers?.summary)
      ? sections.b2cOthers.summary
      : [];

  const nilRaw = sections.nilExemptNonGst;
  const findNilRow = (cat: string) =>
    Array.isArray(nilRaw)
      ? nilRaw.find((r: any) => r?.supplyCategory === cat)
      : undefined;
  const makeNilBucket = (cat: string, fallback: any) => {
    if (fallback && !Array.isArray(nilRaw)) {
      return {
        intraState: toStrMoney(fallback.intraState),
        interState: toStrMoney(fallback.interState),
        total: toStrMoney(fallback.total),
      };
    }
    const row = findNilRow(cat);
    const total = toStrMoney(row?.taxableValue ?? row?.totalAmount);
    return { intraState: total, interState: '0.00', total };
  };

  return {
    periodKey: String(raw?.period?.periodKey ?? raw?.periodKey ?? ''),
    fromDate: String(raw?.period?.fromDate ?? raw?.fromDate ?? ''),
    toDate: String(raw?.period?.toDate ?? raw?.toDate ?? ''),
    branchId: raw?.period?.branchId ?? raw?.branchId ?? null,
    summary: {
      totalTaxableValue: toStrMoney(net.taxableValue ?? net.totalTaxableValue),
      totalIgst: toStrMoney(net.igstAmount ?? net.totalIgst),
      totalCgst: toStrMoney(net.cgstAmount ?? net.totalCgst),
      totalSgst: toStrMoney(net.sgstAmount ?? net.totalSgst),
      totalCess: toStrMoney(net.cessAmount ?? net.totalCess),
      totalTax: toStrMoney(net.totalTax),
      totalInvoiceValue: toStrMoney(net.totalAmount ?? net.totalInvoiceValue),
      invoiceCount: Number(raw?.summary?.invoiceCount ?? 0),
      creditNoteCount: Number(raw?.summary?.creditNoteCount ?? 0),
    },
    b2b: (Array.isArray(sections.b2b) ? sections.b2b : []).map(mapInvoiceRow),
    b2cLarge: (Array.isArray(sections.b2cLarge) ? sections.b2cLarge : []).map(mapInvoiceRow),
    b2cOthers: b2cOthersRaw.map((row: any) => ({
      placeOfSupply: String(row?.placeOfSupply ?? row?.placeOfSupplyStateCode ?? '—'),
      taxRate: Number(row?.taxRate ?? 0),
      taxableValue: toStrMoney(row?.taxableValue),
      igst: toStrMoney(row?.igst ?? row?.igstAmount),
      cgst: toStrMoney(row?.cgst ?? row?.cgstAmount),
      sgst: toStrMoney(row?.sgst ?? row?.sgstAmount),
      cess: toStrMoney(row?.cess ?? row?.cessAmount),
    })),
    cdnr: [...(Array.isArray(sections.cdnr) ? sections.cdnr : []), ...(Array.isArray(sections.cdnur) ? sections.cdnur : [])].map((row: any) => ({
      returnId: row?.returnId ?? row?.salesReturnId,
      returnNumber: String(row?.returnNumber ?? row?.creditNoteNumber ?? ''),
      returnDate: String(row?.returnDate ?? row?.returnedAt ?? ''),
      customerName: String(row?.customerName ?? ''),
      customerGstin: row?.customerGstin ?? null,
      noteType: String(row?.noteType ?? 'CREDIT'),
      originalInvoiceNumber: row?.originalInvoiceNumber ?? null,
      taxableValue: toStrMoney(row?.taxableValue),
      igst: toStrMoney(row?.igst ?? row?.igstAmount),
      cgst: toStrMoney(row?.cgst ?? row?.cgstAmount),
      sgst: toStrMoney(row?.sgst ?? row?.sgstAmount),
      totalValue: toStrMoney(row?.totalValue ?? row?.totalAmount),
    })),
    exports: (Array.isArray(sections.exports) ? sections.exports : []).map((row: any) => ({
      ...mapInvoiceRow(row),
      exportType: row?.exportType ?? 'WPAY',
    })),
    nilExemptNonGst: {
      nilRated: makeNilBucket('NIL_RATED', nilRaw?.nilRated),
      exempt: makeNilBucket('EXEMPT', nilRaw?.exempt),
      nonGst: makeNilBucket('NON_GST', nilRaw?.nonGst),
    },
    hsnSummary: (Array.isArray(sections.hsnSummary) ? sections.hsnSummary : []).map((row: any) => ({
      hsnCode: String(row?.hsnCode ?? ''),
      description: String(row?.description ?? ''),
      uqc: String(row?.uqc ?? 'PCS'),
      totalQuantity: String(row?.totalQuantity ?? '0'),
      taxableValue: toStrMoney(row?.taxableValue),
      igst: toStrMoney(row?.igst ?? row?.igstAmount),
      cgst: toStrMoney(row?.cgst ?? row?.cgstAmount),
      sgst: toStrMoney(row?.sgst ?? row?.sgstAmount),
      cess: toStrMoney(row?.cess ?? row?.cessAmount),
      totalValue: toStrMoney(row?.totalValue),
    })),
    documentSummary: (Array.isArray(sections.documentSummary) ? sections.documentSummary : []).map((row: any) => ({
      documentType: String(row?.documentType ?? ''),
      srNoFrom: row?.srNoFrom ?? row?.fromNumber ?? null,
      srNoTo: row?.srNoTo ?? row?.toNumber ?? null,
      totalIssued: Number(row?.totalIssued ?? 0),
      cancelled: Number(row?.cancelled ?? 0),
      netIssued: Number(row?.netIssued ?? 0),
    })),
    filingStatus: raw?.filing ?? raw?.filingStatus ?? null,
  };
}

export async function getGstr1Report(
  params: GstReportQueryParams,
): Promise<Gstr1Report> {
  const qs = buildGstQueryString(params);
  const raw = await requestJson<any>(`/api/gst/gstr1?${qs}`, { method: 'GET' }, true);
  return normalizeGstr1Report(raw);
}

export async function downloadGstr1Export(
  params: GstReportQueryParams & { format: GstExportFormat },
): Promise<void> {
  const query = new URLSearchParams();
  query.set('periodKey', params.periodKey);
  query.set('format', params.format);
  if (params.branchId) {
    query.set('branchId', params.branchId);
  }
  await downloadBinaryWithAuth(
    `/api/gst/gstr1/export?${query.toString()}`,
    `GSTR-1_${params.periodKey}.${params.format}`,
  );
}

function normalizeGstr3bReport(raw: any): Gstr3bReport {
  if (raw && Array.isArray(raw.table3_2) && raw.table3_1?.inwardRcm) {
    return raw as Gstr3bReport;
  }
  const t31 = raw?.table3_1 ?? {};
  const t311 = raw?.table3_1_1 ?? {};
  const t32Raw = Array.isArray(raw?.table3_2)
    ? raw.table3_2
    : Array.isArray(raw?.table3_2?.unregisteredInterState)
      ? raw.table3_2.unregisteredInterState
      : [];
  const t4 = raw?.table4 ?? {};
  const t4a = t4.itcAvailable ?? {};
  const t4b = t4.itcReversed ?? {};
  const t4d = t4.ineligibleItc ?? {};
  const t4dSummary = t4d.summary ?? t4d;
  const t5 = raw?.table5 ?? {};
  const t6 = raw?.table6 ?? {};

  const zeroBreakup = (): GstTaxBreakup => normalizeBreakup({});
  const netItc = normalizeBreakup(t4.netItcAvailable);
  const outputLiability = normalizeBreakup(t6.outputTaxLiability ?? t6.liability);
  const itcUtilised = normalizeBreakup(t6.itcUtilised ?? t6.paidThroughItc);
  const rcmPayable = normalizeBreakup(t6.reverseChargePayable);
  const netCash = normalizeBreakup(t6.netCashPayable ?? t6.cashPayable);

  return {
    periodKey: String(raw?.period?.periodKey ?? raw?.periodKey ?? ''),
    fromDate: String(raw?.period?.fromDate ?? raw?.fromDate ?? ''),
    toDate: String(raw?.period?.toDate ?? raw?.toDate ?? ''),
    branchId: raw?.period?.branchId ?? raw?.branchId ?? null,
    table3_1: {
      outwardTaxable: normalizeTaxAmounts(t31.outwardTaxable),
      outwardZeroRated: normalizeTaxAmounts(t31.outwardZeroRated),
      outwardNilExempt: normalizeTaxAmounts(t31.outwardNilExempt),
      inwardRcm: normalizeTaxAmounts(t31.inwardRcm ?? t31.inwardReverseCharge),
      nonGstOutward: normalizeTaxAmounts(t31.nonGstOutward),
    },
    table3_1_1: {
      ecoSection9_5: normalizeTaxAmounts(t311.ecoSection9_5),
      registeredThroughEco: normalizeTaxAmounts(t311.registeredThroughEco),
    },
    table3_2: t32Raw.map((row: any) => ({
      placeOfSupply: String(row?.placeOfSupply ?? row?.placeOfSupplyStateCode ?? '—'),
      unregisteredTaxable: toStrMoney(row?.unregisteredTaxable ?? row?.taxableValue),
      unregisteredIgst: toStrMoney(row?.unregisteredIgst ?? row?.igstAmount),
      compositionTaxable: toStrMoney(row?.compositionTaxable),
      compositionIgst: toStrMoney(row?.compositionIgst),
      uinTaxable: toStrMoney(row?.uinTaxable),
      uinIgst: toStrMoney(row?.uinIgst),
    })),
    table4: {
      itcAvailable: {
        importGoods: normalizeBreakup(t4a.importGoods),
        importServices: normalizeBreakup(t4a.importServices),
        inwardRcm: normalizeBreakup(t4a.inwardRcm ?? t4a.inwardReverseCharge),
        inwardIsd: normalizeBreakup(t4a.inwardIsd),
        allOtherItc: normalizeBreakup(t4a.allOtherItc),
        total: normalizeBreakup(t4a.total ?? t4.netItcAvailable),
      },
      itcReversed: {
        rule42_43: normalizeBreakup(t4b.rule42_43),
        others: normalizeBreakup(t4b.others ?? (t4b.igstAmount !== undefined ? t4b : undefined)),
        total: normalizeBreakup(t4b.total ?? (t4b.igstAmount !== undefined ? t4b : undefined)),
      },
      netItcAvailable: netItc,
      ineligibleItc: {
        section17_5: t4d.section17_5 ? normalizeBreakup(t4d.section17_5) : zeroBreakup(),
        others: normalizeBreakup(t4d.others ?? t4dSummary),
        total: normalizeBreakup(t4d.total ?? t4dSummary),
      },
    },
    table5: {
      compositionExemptNil: {
        interState: toStrMoney(t5.compositionExemptNil?.interState ?? t5.exemptNil?.interState),
        intraState: toStrMoney(t5.compositionExemptNil?.intraState ?? t5.exemptNil?.intraState),
      },
      nonGstInward: {
        interState: toStrMoney(t5.nonGstInward?.interState ?? t5.nonGst?.interState),
        intraState: toStrMoney(t5.nonGstInward?.intraState ?? t5.nonGst?.intraState),
      },
    },
    table6: {
      outputTaxLiability: outputLiability,
      itcUtilised,
      reverseChargePayable: rcmPayable,
      netCashPayable: netCash,
      totalCashPayable: toStrMoney(t6.totalCashPayable ?? t6.cashPayable?.totalTax),
    },
    filingStatus: raw?.filing ?? raw?.filingStatus ?? null,
  };
}

export async function getGstr3bReport(
  params: GstReportQueryParams,
): Promise<Gstr3bReport> {
  const qs = buildGstQueryString(params);
  const raw = await requestJson<any>(`/api/gst/gstr3b?${qs}`, { method: 'GET' }, true);
  return normalizeGstr3bReport(raw);
}

export async function downloadGstr3bExport(
  params: GstReportQueryParams & { format: GstExportFormat },
): Promise<void> {
  const query = new URLSearchParams();
  query.set('periodKey', params.periodKey);
  query.set('format', params.format);
  if (params.branchId) {
    query.set('branchId', params.branchId);
  }
  await downloadBinaryWithAuth(
    `/api/gst/gstr3b/export?${query.toString()}`,
    `GSTR-3B_${params.periodKey}.${params.format}`,
  );
}

function resolveMatched(obj: any, diff: string): boolean {
  if (typeof obj?.matched === 'boolean') return obj.matched;
  if (typeof obj?.isMatched === 'boolean') return obj.isMatched;
  if (typeof obj?.status === 'string') return obj.status === 'MATCHED';
  return Math.abs(Number(diff)) < 0.01;
}

function normalizeGstReconciliationReport(raw: any): GstReconciliationReport {
  if (raw && Array.isArray(raw.checks)) {
    return raw as GstReconciliationReport;
  }
  const checks: GstReconciliationCheck[] = [];

  const g13b = raw?.gstr1VsGstr3bOutward ?? raw?.gstr1VsGstr3b;
  if (g13b) {
    const taxableDiff = toStrMoney(g13b.taxableDifference ?? g13b.taxableDiff);
    const taxDiff = toStrMoney(g13b.taxDifference ?? g13b.taxDiff);
    checks.push({
      key: 'gstr1-vs-gstr3b-taxable',
      title: 'GSTR-1 vs GSTR-3B (Outward Taxable Value)',
      sourceLabel: 'GSTR-1 Net Taxable',
      targetLabel: 'GSTR-3B Table 3.1(a+b+c+e)',
      sourceAmount: toStrMoney(g13b.gstr1TaxableValue ?? g13b.gstr1Taxable),
      targetAmount: toStrMoney(g13b.gstr3bTaxableValue ?? g13b.gstr3bTaxable),
      difference: taxableDiff,
      matched: resolveMatched(g13b, taxableDiff),
    });
    checks.push({
      key: 'gstr1-vs-gstr3b-tax',
      title: 'GSTR-1 vs GSTR-3B (Output Tax)',
      sourceLabel: 'GSTR-1 Net Tax',
      targetLabel: 'GSTR-3B Outward Tax',
      sourceAmount: toStrMoney(g13b.gstr1Tax ?? g13b.gstr1TotalTax),
      targetAmount: toStrMoney(g13b.gstr3bTax ?? g13b.gstr3bTotalTax),
      difference: taxDiff,
      matched: resolveMatched(g13b, taxDiff),
    });
  }

  const g1Src = raw?.gstr1VsSourceDocuments ?? raw?.gstr1VsSales;
  if (g1Src) {
    const diff = toStrMoney(g1Src.difference ?? g1Src.taxableDifference);
    checks.push({
      key: 'gstr1-vs-source-docs',
      title: 'GSTR-1 vs Source Sales Invoices & Credit Notes',
      sourceLabel: 'GSTR-1 Net Outward',
      targetLabel: 'Posted Sales − Sales Returns',
      sourceAmount: toStrMoney(g1Src.gstr1Total ?? g1Src.gstr1NetOutward ?? g1Src.gstr1TaxableValue),
      targetAmount: toStrMoney(g1Src.sourceTotal ?? g1Src.salesNetTotal ?? g1Src.sourceTaxableValue),
      difference: diff,
      matched: resolveMatched(g1Src, diff),
    });
  }

  const itcSrc = raw?.gstr3bItcVsSourceDocuments ?? raw?.gstr3bItcVsPurchases;
  if (itcSrc) {
    const diff = toStrMoney(itcSrc.difference);
    checks.push({
      key: 'gstr3b-itc-vs-purchases',
      title: 'GSTR-3B Eligible ITC vs Purchase Bills & Debit Notes',
      sourceLabel: 'GSTR-3B Table 4(C) Net ITC',
      targetLabel: 'Eligible Purchase ITC − Reversals',
      sourceAmount: toStrMoney(itcSrc.gstr3bItc ?? itcSrc.gstr3bNetItc),
      targetAmount: toStrMoney(itcSrc.sourceItc ?? itcSrc.purchaseNetItc),
      difference: diff,
      matched: resolveMatched(itcSrc, diff),
    });
  }

  const ledger = raw?.gstVsAccountingLedger;
  if (ledger && Array.isArray(ledger.heads)) {
    for (const head of ledger.heads) {
      const diff = toStrMoney(head?.difference);
      checks.push({
        key: `ledger-${String(head?.accountCode ?? head?.label ?? checks.length)}`,
        title: `GST Return vs M19 Ledger (${String(head?.label ?? head?.accountCode ?? 'Account')})`,
        sourceLabel: 'GST Report',
        targetLabel: `Ledger ${String(head?.accountCode ?? '')}`.trim(),
        sourceAmount: toStrMoney(head?.reportAmount),
        targetAmount: toStrMoney(head?.ledgerAmount),
        difference: diff,
        matched: resolveMatched(head, diff),
      });
    }
  }

  const allMatched =
    typeof raw?.isReconciled === 'boolean'
      ? raw.isReconciled
      : checks.length > 0 && checks.every((c) => c.matched);

  return {
    periodKey: String(raw?.period?.periodKey ?? raw?.periodKey ?? ''),
    fromDate: String(raw?.period?.fromDate ?? raw?.fromDate ?? ''),
    toDate: String(raw?.period?.toDate ?? raw?.toDate ?? ''),
    branchId: raw?.period?.branchId ?? raw?.branchId ?? null,
    isReconciled: allMatched,
    status: raw?.status ?? (allMatched ? 'MATCHED' : 'MISMATCH'),
    checks,
  };
}

export async function getGstReconciliation(
  params: GstReportQueryParams,
): Promise<GstReconciliationReport> {
  const qs = buildGstQueryString(params);
  const raw = await requestJson<any>(
    `/api/gst/reconciliation?${qs}`,
    { method: 'GET' },
    true,
  );
  return normalizeGstReconciliationReport(raw);
}

export async function listGstFilings(params?: {
  financialYear?: string;
  returnType?: GstReturnType;
  branchId?: string;
}): Promise<GstFilingRecord[]> {
  const query = new URLSearchParams();
  if (params?.financialYear) query.set('financialYear', params.financialYear);
  if (params?.returnType) query.set('returnType', params.returnType);
  if (params?.branchId) query.set('branchId', params.branchId);
  const qs = query.toString();
  const res = await requestJson<GstFilingRecord[] | { items: GstFilingRecord[] }>(
    `/api/gst/filings${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
  return Array.isArray(res) ? res : (res.items ?? []);
}

export async function reviewGstFiling(payload: {
  returnType: GstReturnType;
  periodKey: string;
  branchId?: string;
  notes?: string;
}): Promise<GstFilingRecord> {
  return requestJson<GstFilingRecord>(
    '/api/gst/filings/review',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function confirmGstFiling(payload: {
  returnType: GstReturnType;
  periodKey: string;
  branchId?: string;
  acknowledgementNumber: string;
  notes?: string;
}): Promise<GstFilingRecord> {
  return requestJson<GstFilingRecord>(
    '/api/gst/filings/file',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function reopenGstFiling(payload: {
  id?: string;
  returnType?: GstReturnType;
  periodKey?: string;
  branchId?: string;
  reason: string;
}): Promise<GstFilingRecord> {
  let filingId = payload.id;
  if (!filingId && payload.returnType && payload.periodKey) {
    const filings = await listGstFilings({
      returnType: payload.returnType,
      branchId: payload.branchId,
    });
    filingId = filings.find(
      (f) =>
        f.returnType === payload.returnType && f.periodKey === payload.periodKey,
    )?.id;
  }
  if (!filingId) {
    throw new ApiClientError('Filing record not found', 404, 'NOT_FOUND');
  }
  return requestJson<GstFilingRecord>(
    `/api/gst/filings/${filingId}/reopen`,
    {
      method: 'POST',
      body: JSON.stringify({ reason: payload.reason }),
    },
    true,
  );
}

// ===========================================================================
// M12: QUOTATIONS, PROFORMA INVOICES & DELIVERY CHALLANS
// ===========================================================================

export type QuotationStatus =
  | 'DRAFT'
  | 'SENT'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'CONVERTED'
  | 'CANCELLED';

export type ProformaStatus = 'DRAFT' | 'ISSUED' | 'CANCELLED';

export type DeliveryChallanStatus =
  | 'PENDING'
  | 'PARTIALLY_DELIVERED'
  | 'DELIVERED'
  | 'CANCELLED';

export type DeliveryChallanReason =
  | 'SALES_DELIVERY'
  | 'SUPPLY_ON_APPROVAL'
  | 'JOB_WORK'
  | 'STOCK_TRANSFER'
  | 'DEMO_SAMPLE'
  | 'OTHER';

export interface SalesDocumentsPaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface SalesDocumentBusinessSummary {
  id: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  stateCode: string | null;
  currency: string;
}

export interface SalesDocumentBranchSummary {
  id: string;
  code: string;
  name: string;
}

export interface SalesDocumentWarehouseSummary {
  id: string;
  code: string;
  name: string;
}

export interface SalesDocumentCustomerSummary {
  id: string;
  name: string;
  phone: string | null;
  email?: string | null;
  gstin: string | null;
  stateCode: string | null;
  address?: string | null;
}

export interface SalesDocumentProductSummary {
  id: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  unit: string;
}

export interface SalesDocumentItemPayload {
  productId: string;
  quantity: string;
  unitPrice?: string;
  discountAmount?: string;
  taxRate?: string;
  description?: string | null;
}

// ---------------------------------------------------------------------------
// Quotations
// ---------------------------------------------------------------------------

export interface QuotationStatusHistoryEntry {
  status: string;
  at: string;
  byUserId: string | null;
  reason?: string | null;
  invoiceId?: string;
}

export interface QuotationItemRecord {
  id: string;
  businessId: string;
  quotationId: string;
  productId: string;
  description: string | null;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  product: SalesDocumentProductSummary;
}

export interface QuotationListItemRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  quotationNumber: string;
  status: QuotationStatus;
  issuedAt: string;
  validUntil: string | null;
  gstType: GstType;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  roundOff: string;
  totalAmount: string;
  convertedInvoiceId: string | null;
  convertedInvoice: {
    id: string;
    invoiceNumber: string;
    status: InvoiceStatus;
  } | null;
  notes: string | null;
  itemCount: number;
  customer: SalesDocumentCustomerSummary;
  branch: SalesDocumentBranchSummary;
  warehouse: SalesDocumentWarehouseSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface QuotationDetailRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  quotationNumber: string;
  status: QuotationStatus;
  issuedAt: string;
  validUntil: string | null;
  gstType: GstType;
  subtotal: string;
  itemDiscountTotal: string;
  invoiceDiscount: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  roundOff: string;
  totalAmount: string;
  notes: string | null;
  termsAndConditions: string | null;
  statusHistory: QuotationStatusHistoryEntry[];
  convertedInvoiceId: string | null;
  convertedInvoice: {
    id: string;
    invoiceNumber: string;
    status: InvoiceStatus;
    totalAmount: string;
    issuedAt: string;
  } | null;
  convertedAt: string | null;
  convertedByUserId: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  business: SalesDocumentBusinessSummary;
  branch: SalesDocumentBranchSummary;
  warehouse: SalesDocumentWarehouseSummary | null;
  customer: SalesDocumentCustomerSummary;
  items: QuotationItemRecord[];
}

export interface ListQuotationsParams {
  search?: string;
  status?: QuotationStatus;
  customerId?: string;
  branchId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListQuotationsResponse {
  items: QuotationListItemRecord[];
  meta: SalesDocumentsPaginationMeta;
}

export interface CreateQuotationPayload {
  customerId?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  status?: 'DRAFT' | 'SENT';
  issuedAt?: string | null;
  validUntil?: string | null;
  gstType?: GstType;
  invoiceDiscount?: string;
  applyRoundOff?: boolean;
  notes?: string | null;
  termsAndConditions?: string | null;
  items: SalesDocumentItemPayload[];
}

export interface UpdateQuotationPayload {
  customerId?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  validUntil?: string | null;
  gstType?: GstType;
  invoiceDiscount?: string;
  applyRoundOff?: boolean;
  notes?: string | null;
  termsAndConditions?: string | null;
  items?: SalesDocumentItemPayload[];
}

export interface UpdateQuotationStatusPayload {
  status: QuotationStatus;
  reason?: string | null;
}

export interface ConvertQuotationPayload {
  paymentMode: PaymentMode;
  paidAmount?: string | null;
  payments?: SplitPaymentLine[];
  dueDate?: string | null;
  notes?: string | null;
  creditOverrideReason?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  gstType?: GstType;
}

export interface ConvertQuotationResponse {
  quotation: QuotationDetailRecord;
  invoice: SalesInvoiceDetailRecord;
}

export async function createQuotation(
  payload: CreateQuotationPayload,
): Promise<QuotationDetailRecord> {
  return requestJson<QuotationDetailRecord>(
    '/api/sales/quotations',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listQuotations(
  params: ListQuotationsParams = {},
): Promise<ListQuotationsResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.customerId) query.set('customerId', params.customerId);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.fromDate) query.set('fromDate', params.fromDate);
  if (params.toDate) query.set('toDate', params.toDate);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListQuotationsResponse>(
    `/api/sales/quotations${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getQuotation(id: string): Promise<QuotationDetailRecord> {
  return requestJson<QuotationDetailRecord>(
    `/api/sales/quotations/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function updateQuotation(
  id: string,
  payload: UpdateQuotationPayload,
): Promise<QuotationDetailRecord> {
  return requestJson<QuotationDetailRecord>(
    `/api/sales/quotations/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function duplicateQuotation(
  id: string,
): Promise<QuotationDetailRecord> {
  return requestJson<QuotationDetailRecord>(
    `/api/sales/quotations/${encodeURIComponent(id)}/duplicate`,
    { method: 'POST' },
    true,
  );
}

export async function updateQuotationStatus(
  id: string,
  payload: UpdateQuotationStatusPayload,
): Promise<QuotationDetailRecord> {
  return requestJson<QuotationDetailRecord>(
    `/api/sales/quotations/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function convertQuotationToInvoice(
  id: string,
  payload: ConvertQuotationPayload,
): Promise<ConvertQuotationResponse> {
  return requestJson<ConvertQuotationResponse>(
    `/api/sales/quotations/${encodeURIComponent(id)}/convert`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

// ---------------------------------------------------------------------------
// Proforma Invoices
// ---------------------------------------------------------------------------

export interface ProformaItemRecord {
  id: string;
  businessId: string;
  proformaId: string;
  productId: string;
  description: string | null;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  product: SalesDocumentProductSummary;
}

export interface ProformaListItemRecord {
  id: string;
  businessId: string;
  branchId: string;
  customerId: string;
  quotationId: string | null;
  quotation: {
    id: string;
    quotationNumber: string;
    status: QuotationStatus;
  } | null;
  proformaNumber: string;
  status: ProformaStatus;
  issuedAt: string;
  validUntil: string | null;
  gstType: GstType;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  roundOff: string;
  totalAmount: string;
  notes: string | null;
  itemCount: number;
  customer: SalesDocumentCustomerSummary;
  branch: SalesDocumentBranchSummary;
  createdAt: string;
  updatedAt: string;
}

export interface ProformaDetailRecord {
  id: string;
  businessId: string;
  branchId: string;
  customerId: string;
  quotationId: string | null;
  quotation: {
    id: string;
    quotationNumber: string;
    status: QuotationStatus;
  } | null;
  proformaNumber: string;
  status: ProformaStatus;
  issuedAt: string;
  validUntil: string | null;
  gstType: GstType;
  subtotal: string;
  itemDiscountTotal: string;
  invoiceDiscount: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  roundOff: string;
  totalAmount: string;
  notes: string | null;
  termsAndConditions: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  business: SalesDocumentBusinessSummary;
  branch: SalesDocumentBranchSummary;
  customer: SalesDocumentCustomerSummary;
  items: ProformaItemRecord[];
}

export interface ListProformasParams {
  search?: string;
  status?: ProformaStatus;
  customerId?: string;
  branchId?: string;
  quotationId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListProformasResponse {
  items: ProformaListItemRecord[];
  meta: SalesDocumentsPaginationMeta;
}

export interface CreateProformaPayload {
  quotationId?: string | null;
  customerId?: string | null;
  branchId?: string | null;
  status?: 'DRAFT' | 'ISSUED';
  issuedAt?: string | null;
  validUntil?: string | null;
  gstType?: GstType;
  invoiceDiscount?: string;
  applyRoundOff?: boolean;
  notes?: string | null;
  termsAndConditions?: string | null;
  items?: SalesDocumentItemPayload[];
}

export interface UpdateProformaPayload {
  customerId?: string | null;
  branchId?: string | null;
  validUntil?: string | null;
  gstType?: GstType;
  invoiceDiscount?: string;
  applyRoundOff?: boolean;
  notes?: string | null;
  termsAndConditions?: string | null;
  items?: SalesDocumentItemPayload[];
}

export interface UpdateProformaStatusPayload {
  status: ProformaStatus;
}

export async function createProforma(
  payload: CreateProformaPayload,
): Promise<ProformaDetailRecord> {
  return requestJson<ProformaDetailRecord>(
    '/api/sales/proformas',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listProformas(
  params: ListProformasParams = {},
): Promise<ListProformasResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.customerId) query.set('customerId', params.customerId);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.quotationId) query.set('quotationId', params.quotationId);
  if (params.fromDate) query.set('fromDate', params.fromDate);
  if (params.toDate) query.set('toDate', params.toDate);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListProformasResponse>(
    `/api/sales/proformas${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getProforma(id: string): Promise<ProformaDetailRecord> {
  return requestJson<ProformaDetailRecord>(
    `/api/sales/proformas/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function updateProforma(
  id: string,
  payload: UpdateProformaPayload,
): Promise<ProformaDetailRecord> {
  return requestJson<ProformaDetailRecord>(
    `/api/sales/proformas/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateProformaStatus(
  id: string,
  payload: UpdateProformaStatusPayload,
): Promise<ProformaDetailRecord> {
  return requestJson<ProformaDetailRecord>(
    `/api/sales/proformas/${encodeURIComponent(id)}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

// ---------------------------------------------------------------------------
// Delivery Challans
// ---------------------------------------------------------------------------

export interface DeliveryChallanItemRecord {
  id: string;
  businessId: string;
  challanId: string;
  productId: string;
  description: string | null;
  orderedQuantity: string;
  deliveredQuantity: string;
  remainingQuantity: string;
  unitPrice: string;
  taxRate: string;
  lineTotal: string;
  product: SalesDocumentProductSummary;
}

export interface DeliveryChallanDispatchItemSnapshot {
  challanItemId: string;
  productId: string;
  productName: string;
  quantity: string;
}

export interface DeliveryChallanDispatchRecord {
  id: string;
  businessId: string;
  challanId: string;
  idempotencyKey: string | null;
  dispatchedAt: string;
  itemsSnapshot: DeliveryChallanDispatchItemSnapshot[];
  notes: string | null;
  dispatchedByUserId: string | null;
  createdAt: string;
}

export interface DeliveryChallanListItemRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  quotationId: string | null;
  quotation: {
    id: string;
    quotationNumber: string;
    status: QuotationStatus;
  } | null;
  salesInvoiceId: string | null;
  salesInvoice: {
    id: string;
    invoiceNumber: string;
    status: InvoiceStatus;
  } | null;
  challanNumber: string;
  status: DeliveryChallanStatus;
  reason: DeliveryChallanReason;
  challanDate: string;
  vehicleNumber: string | null;
  transporterName: string | null;
  lrNumber: string | null;
  affectInventory: boolean;
  itemCount: number;
  dispatchCount: number;
  customer: SalesDocumentCustomerSummary;
  branch: SalesDocumentBranchSummary;
  warehouse: SalesDocumentWarehouseSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryChallanDetailRecord {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  quotationId: string | null;
  quotation: {
    id: string;
    quotationNumber: string;
    status: QuotationStatus;
  } | null;
  salesInvoiceId: string | null;
  salesInvoice: {
    id: string;
    invoiceNumber: string;
    status: InvoiceStatus;
  } | null;
  challanNumber: string;
  status: DeliveryChallanStatus;
  reason: DeliveryChallanReason;
  challanDate: string;
  deliveryAddress: string | null;
  transportMode: string | null;
  vehicleNumber: string | null;
  transporterName: string | null;
  lrNumber: string | null;
  affectInventory: boolean;
  notes: string | null;
  termsAndConditions: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  business: SalesDocumentBusinessSummary;
  branch: SalesDocumentBranchSummary;
  warehouse: SalesDocumentWarehouseSummary | null;
  customer: SalesDocumentCustomerSummary;
  items: DeliveryChallanItemRecord[];
  dispatches: DeliveryChallanDispatchRecord[];
}

export interface ListChallansParams {
  search?: string;
  status?: DeliveryChallanStatus;
  reason?: DeliveryChallanReason;
  customerId?: string;
  branchId?: string;
  quotationId?: string;
  salesInvoiceId?: string;
  fromDate?: string;
  toDate?: string;
  page?: number;
  limit?: number;
}

export interface ListChallansResponse {
  items: DeliveryChallanListItemRecord[];
  meta: SalesDocumentsPaginationMeta;
}

export interface CreateChallanItemPayload {
  productId: string;
  orderedQuantity: string;
  unitPrice?: string;
  taxRate?: string;
  description?: string | null;
}

export interface CreateChallanPayload {
  quotationId?: string | null;
  salesInvoiceId?: string | null;
  customerId?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  reason?: DeliveryChallanReason;
  challanDate?: string | null;
  deliveryAddress?: string | null;
  transportMode?: string | null;
  vehicleNumber?: string | null;
  transporterName?: string | null;
  lrNumber?: string | null;
  affectInventory?: boolean;
  notes?: string | null;
  termsAndConditions?: string | null;
  items?: CreateChallanItemPayload[];
}

export interface RecordChallanDeliveryItemPayload {
  challanItemId: string;
  quantity: string;
}

export interface RecordChallanDeliveryPayload {
  items: RecordChallanDeliveryItemPayload[];
  notes?: string | null;
  dispatchedAt?: string | null;
  idempotencyKey?: string | null;
}

export interface CancelChallanPayload {
  reason: string;
}

export async function createChallan(
  payload: CreateChallanPayload,
): Promise<DeliveryChallanDetailRecord> {
  return requestJson<DeliveryChallanDetailRecord>(
    '/api/sales/challans',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listChallans(
  params: ListChallansParams = {},
): Promise<ListChallansResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.status) query.set('status', params.status);
  if (params.reason) query.set('reason', params.reason);
  if (params.customerId) query.set('customerId', params.customerId);
  if (params.branchId) query.set('branchId', params.branchId);
  if (params.quotationId) query.set('quotationId', params.quotationId);
  if (params.salesInvoiceId) query.set('salesInvoiceId', params.salesInvoiceId);
  if (params.fromDate) query.set('fromDate', params.fromDate);
  if (params.toDate) query.set('toDate', params.toDate);
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListChallansResponse>(
    `/api/sales/challans${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getChallan(
  id: string,
): Promise<DeliveryChallanDetailRecord> {
  return requestJson<DeliveryChallanDetailRecord>(
    `/api/sales/challans/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function recordChallanDelivery(
  id: string,
  payload: RecordChallanDeliveryPayload,
  idempotencyKey?: string,
): Promise<DeliveryChallanDetailRecord> {
  const resolvedKey = idempotencyKey || payload.idempotencyKey || undefined;
  const headers: Record<string, string> = {};
  if (resolvedKey) {
    headers['Idempotency-Key'] = resolvedKey;
  }
  return requestJson<DeliveryChallanDetailRecord>(
    `/api/sales/challans/${encodeURIComponent(id)}/deliver`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...payload,
        idempotencyKey: resolvedKey ?? null,
      }),
    },
    true,
  );
}

export async function cancelChallan(
  id: string,
  payload: CancelChallanPayload,
): Promise<DeliveryChallanDetailRecord> {
  return requestJson<DeliveryChallanDetailRecord>(
    `/api/sales/challans/${encodeURIComponent(id)}/cancel`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

// -----------------------------------------------------------------------------
// M23: Notifications, Transactional Outbox & Free Email Integration
// -----------------------------------------------------------------------------

export type NotificationType =
  | 'INFO'
  | 'SUCCESS'
  | 'WARNING'
  | 'ERROR'
  | 'TRANSACTIONAL';

export type NotificationChannel = 'IN_APP' | 'EMAIL' | 'BOTH';

export type OutboxStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SENT'
  | 'FAILED'
  | 'DEAD_LETTER';

export type EmailProviderType =
  | 'DISABLED'
  | 'SAFE_TEST'
  | 'BREVO_FREE'
  | 'RESEND_FREE';

export type EmailHealthStatus =
  | 'READY_SAFE_TEST'
  | 'READY_PROVIDER'
  | 'MISSING_CREDENTIALS'
  | 'DISABLED';

export interface NotificationRecord {
  id: string;
  businessId: string;
  branchId: string | null;
  recipientUserId: string;
  type: NotificationType;
  category: string;
  title: string;
  body: string;
  actionUrl: string | null;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ListNotificationsParams {
  unreadOnly?: boolean;
  archived?: boolean;
  type?: NotificationType;
  category?: string;
  page?: number;
  limit?: number;
}

export interface ListNotificationsResponse {
  items: NotificationRecord[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  unreadCount: number;
}

export interface NotificationCategoryPreference {
  inApp?: boolean;
  email?: boolean;
}

export interface NotificationPreferenceRecord {
  id: string | null;
  businessId: string;
  userId: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  categorySettings: Record<string, NotificationCategoryPreference>;
  updatedAt: string | null;
}

export interface UpdateNotificationPreferencesPayload {
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
  categorySettings?: Record<string, NotificationCategoryPreference>;
}

export interface NotificationTemplateRecord {
  id: string;
  businessId: string;
  code: string;
  name: string;
  channel: NotificationChannel;
  category: string;
  subjectTemplate: string;
  bodyTemplate: string;
  allowedVariables: string[];
  isSystem: boolean;
  isActive: boolean;
  updatedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateNotificationTemplatePayload {
  code: string;
  name: string;
  channel?: NotificationChannel;
  category?: string;
  subjectTemplate: string;
  bodyTemplate: string;
  allowedVariables?: string[];
  isActive?: boolean;
}

export interface UpdateNotificationTemplatePayload {
  name?: string;
  channel?: NotificationChannel;
  category?: string;
  subjectTemplate?: string;
  bodyTemplate?: string;
  allowedVariables?: string[];
  isActive?: boolean;
}

export interface NotificationAttemptRecord {
  id: string;
  businessId: string;
  outboxId: string;
  attemptNumber: number;
  provider: string;
  status: string;
  httpStatus: number | null;
  providerMessageId: string | null;
  responseSummary: Record<string, unknown> | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string;
}

export interface NotificationOutboxRecord {
  id: string;
  businessId: string;
  branchId: string | null;
  recipientUserId: string | null;
  recipientEmail: string | null;
  channel: NotificationChannel;
  eventType: string;
  templateCode: string | null;
  notificationType: NotificationType;
  category: string;
  subject: string;
  body: string;
  actionUrl: string | null;
  entityType: string | null;
  entityId: string | null;
  payload: Record<string, unknown> | null;
  idempotencyKey: string;
  status: OutboxStatus;
  provider: string;
  deliveryState: string;
  providerMessageId: string | null;
  providerResponse: Record<string, unknown> | null;
  attempts: number;
  maxAttempts: number;
  nextRetryAt: string | null;
  lockedAt: string | null;
  lockedBy: string | null;
  lastError: string | null;
  sentAt: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  attemptLogs?: NotificationAttemptRecord[];
}

export interface ListNotificationOutboxParams {
  status?: OutboxStatus;
  channel?: NotificationChannel;
  eventType?: string;
  page?: number;
  limit?: number;
}

export interface ListNotificationOutboxResponse {
  items: NotificationOutboxRecord[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: Record<OutboxStatus, number>;
}

export interface ProcessNotificationOutboxResult {
  recoveredStale: number;
  processed: number;
  sent: number;
  failed: number;
  deadLettered: number;
}

export interface FreeEmailProviderMetadataRecord {
  provider: EmailProviderType;
  displayName: string;
  requiresApiKey: boolean;
  envVarName: string | null;
  freeTierSummary: string;
  dailyFreeLimit: number | null;
  monthlyFreeLimit: number | null;
  creditCardRequired: boolean;
  isExternal: boolean;
  hasCredential?: boolean;
}

export interface BusinessEmailConfigRecord {
  id: string | null;
  businessId: string;
  enabled: boolean;
  provider: EmailProviderType;
  fromName: string;
  fromEmail: string;
  replyToEmail: string | null;
  dailyLimit: number;
  updatedAt: string | null;
  hasProviderCredential: boolean;
  providerMeta: FreeEmailProviderMetadataRecord;
  availableProviders: FreeEmailProviderMetadataRecord[];
  sentToday: number;
  healthStatus: EmailHealthStatus;
}

export interface UpdateBusinessEmailConfigPayload {
  enabled?: boolean;
  provider?: EmailProviderType;
  fromName?: string;
  fromEmail?: string;
  replyToEmail?: string | null;
  dailyLimit?: number;
}

export interface SendTestNotificationPayload {
  channel?: NotificationChannel;
  recipientEmail?: string;
  templateCode?: string;
  variables?: Record<string, string | number | boolean>;
  title?: string;
  body?: string;
}

export interface SendTestNotificationResponse {
  outboxEntries: NotificationOutboxRecord[];
}

export async function listMyNotifications(
  params: ListNotificationsParams = {},
): Promise<ListNotificationsResponse> {
  const query = new URLSearchParams();
  if (params.unreadOnly !== undefined) {
    query.set('unreadOnly', String(params.unreadOnly));
  }
  if (params.archived !== undefined) {
    query.set('archived', String(params.archived));
  }
  if (params.type) query.set('type', params.type);
  if (params.category?.trim()) query.set('category', params.category.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListNotificationsResponse>(
    `/api/notifications${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getUnreadNotificationCount(): Promise<{
  unreadCount: number;
}> {
  return requestJson<{ unreadCount: number }>(
    '/api/notifications/unread-count',
    { method: 'GET' },
    true,
  );
}

export async function markNotificationRead(
  id: string,
  isRead = true,
): Promise<NotificationRecord> {
  return requestJson<NotificationRecord>(
    `/api/notifications/${encodeURIComponent(id)}/read`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isRead }),
    },
    true,
  );
}

export async function markAllNotificationsRead(): Promise<{
  updatedCount: number;
}> {
  return requestJson<{ updatedCount: number }>(
    '/api/notifications/read-all',
    { method: 'POST' },
    true,
  );
}

export async function archiveNotification(
  id: string,
  isArchived = true,
): Promise<NotificationRecord> {
  return requestJson<NotificationRecord>(
    `/api/notifications/${encodeURIComponent(id)}/archive`,
    {
      method: 'PATCH',
      body: JSON.stringify({ isArchived }),
    },
    true,
  );
}

export async function getNotificationPreferences(): Promise<NotificationPreferenceRecord> {
  return requestJson<NotificationPreferenceRecord>(
    '/api/notifications/preferences',
    { method: 'GET' },
    true,
  );
}

export async function updateNotificationPreferences(
  payload: UpdateNotificationPreferencesPayload,
): Promise<NotificationPreferenceRecord> {
  return requestJson<NotificationPreferenceRecord>(
    '/api/notifications/preferences',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listNotificationTemplates(): Promise<
  NotificationTemplateRecord[]
> {
  return requestJson<NotificationTemplateRecord[]>(
    '/api/notifications/templates',
    { method: 'GET' },
    true,
  );
}

export async function createNotificationTemplate(
  payload: CreateNotificationTemplatePayload,
): Promise<NotificationTemplateRecord> {
  return requestJson<NotificationTemplateRecord>(
    '/api/notifications/templates',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function updateNotificationTemplate(
  id: string,
  payload: UpdateNotificationTemplatePayload,
): Promise<NotificationTemplateRecord> {
  return requestJson<NotificationTemplateRecord>(
    `/api/notifications/templates/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function listNotificationOutbox(
  params: ListNotificationOutboxParams = {},
): Promise<ListNotificationOutboxResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.channel) query.set('channel', params.channel);
  if (params.eventType?.trim()) query.set('eventType', params.eventType.trim());
  if (params.page !== undefined) query.set('page', String(params.page));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  const qs = query.toString();
  return requestJson<ListNotificationOutboxResponse>(
    `/api/notifications/outbox${qs ? `?${qs}` : ''}`,
    { method: 'GET' },
    true,
  );
}

export async function getNotificationOutboxDetail(
  id: string,
): Promise<NotificationOutboxRecord> {
  return requestJson<NotificationOutboxRecord>(
    `/api/notifications/outbox/${encodeURIComponent(id)}`,
    { method: 'GET' },
    true,
  );
}

export async function retryNotificationOutbox(
  id: string,
): Promise<NotificationOutboxRecord> {
  return requestJson<NotificationOutboxRecord>(
    `/api/notifications/outbox/${encodeURIComponent(id)}/retry`,
    { method: 'POST' },
    true,
  );
}

export async function processNotificationOutbox(
  payload: { limit?: number; recoverStaleMinutes?: number } = {},
): Promise<ProcessNotificationOutboxResult> {
  return requestJson<ProcessNotificationOutboxResult>(
    '/api/notifications/outbox/process',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function getBusinessEmailConfig(): Promise<BusinessEmailConfigRecord> {
  return requestJson<BusinessEmailConfigRecord>(
    '/api/notifications/email-config',
    { method: 'GET' },
    true,
  );
}

export async function updateBusinessEmailConfig(
  payload: UpdateBusinessEmailConfigPayload,
): Promise<BusinessEmailConfigRecord> {
  return requestJson<BusinessEmailConfigRecord>(
    '/api/notifications/email-config',
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
    true,
  );
}

export async function sendTestNotification(
  payload: SendTestNotificationPayload,
): Promise<SendTestNotificationResponse> {
  return requestJson<SendTestNotificationResponse>(
    '/api/notifications/test',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    true,
  );
}
