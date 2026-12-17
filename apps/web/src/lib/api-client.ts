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

export interface CreateSalesInvoicePayload {
  customerId?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  paymentMode: PaymentMode;
  paidAmount?: string | null;
  invoiceDiscount?: string;
  gstType?: GstType;
  dueDate?: string | null;
  notes?: string | null;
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
