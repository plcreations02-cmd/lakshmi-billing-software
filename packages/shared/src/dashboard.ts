import { z } from 'zod';

/**
 * Exact decimal monetary string (up to 4 fractional digits) so monetary values
 * preserve exact precision across JSON serialization.
 */
export const MoneyStringSchema = z
  .string()
  .regex(/^-?\d+(\.\d{1,4})?$/, 'Invalid decimal monetary string');

export type MoneyString = z.infer<typeof MoneyStringSchema>;

export const DashboardRangeSchema = z.enum(['7d', '30d', 'month', 'year']);

export type DashboardRange = z.infer<typeof DashboardRangeSchema>;

export const BranchSummarySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  code: z.string().min(1),
  city: z.string().nullable().optional(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
});

export type BranchSummary = z.infer<typeof BranchSummarySchema>;

export const BusinessContextSchema = z.object({
  businessId: z.string().min(1),
  businessName: z.string().min(1),
  gstin: z.string().nullable().optional(),
  activeBranchId: z.string().min(1),
  branches: z.array(BranchSummarySchema),
});

export type BusinessContext = z.infer<typeof BusinessContextSchema>;

export const SwitchBranchRequestSchema = z.object({
  branchId: z.string().min(1),
});

export type SwitchBranchRequest = z.infer<typeof SwitchBranchRequestSchema>;

export const DashboardOverviewQuerySchema = z.object({
  range: DashboardRangeSchema.default('7d'),
  branchId: z.string().min(1).optional(),
});

export type DashboardOverviewQuery = z.infer<typeof DashboardOverviewQuerySchema>;

export const KpiKeySchema = z.enum(['sales', 'purchases', 'grossProfit', 'outstanding']);

export type KpiKey = z.infer<typeof KpiKeySchema>;

export const KpiMetricSchema = z.object({
  key: KpiKeySchema,
  label: z.string().min(1),
  amount: MoneyStringSchema,
  previousAmount: MoneyStringSchema.optional(),
  changePercent: z.number().nullable(),
  trend: z.enum(['up', 'down', 'flat']),
  subtitle: z.string().optional(),
});

export type KpiMetric = z.infer<typeof KpiMetricSchema>;

export const SalesTrendPointSchema = z.object({
  date: z.string().min(1),
  label: z.string().min(1),
  sales: MoneyStringSchema,
  purchases: MoneyStringSchema,
  invoiceCount: z.number().int().nonnegative(),
});

export type SalesTrendPoint = z.infer<typeof SalesTrendPointSchema>;

export const BusinessSummarySchema = z.object({
  totalInvoices: z.number().int().nonnegative(),
  totalPurchases: z.number().int().nonnegative(),
  activeCustomers: z.number().int().nonnegative(),
  activeSuppliers: z.number().int().nonnegative(),
  totalReceivable: MoneyStringSchema,
  totalPayable: MoneyStringSchema,
  cashAndBankBalance: MoneyStringSchema,
  inventoryValue: MoneyStringSchema,
});

export type BusinessSummary = z.infer<typeof BusinessSummarySchema>;

export const PaymentModeKeySchema = z.enum([
  'UPI',
  'CASH',
  'CARD',
  'CREDIT',
  'BANK_TRANSFER',
]);

export type PaymentModeKey = z.infer<typeof PaymentModeKeySchema>;

export const PaymentModeSliceSchema = z.object({
  mode: PaymentModeKeySchema,
  label: z.string().min(1),
  amount: MoneyStringSchema,
  percentage: z.number().min(0).max(100),
  transactionCount: z.number().int().nonnegative(),
});

export type PaymentModeSlice = z.infer<typeof PaymentModeSliceSchema>;

export const PaymentModeBreakdownSchema = z.object({
  totalAmount: MoneyStringSchema,
  slices: z.array(PaymentModeSliceSchema),
});

export type PaymentModeBreakdown = z.infer<typeof PaymentModeBreakdownSchema>;

export const StockAlertItemSchema = z.object({
  productId: z.string().min(1),
  sku: z.string().min(1),
  name: z.string().min(1),
  currentQty: z.number(),
  reorderLevel: z.number(),
  unit: z.string().min(1),
  severity: z.enum(['out_of_stock', 'low_stock']),
});

export type StockAlertItem = z.infer<typeof StockAlertItemSchema>;

export const ExpiryAlertItemSchema = z.object({
  batchId: z.string().min(1),
  productId: z.string().min(1),
  productName: z.string().min(1),
  batchNumber: z.string().min(1),
  expiryDate: z.string().min(1),
  daysRemaining: z.number().int(),
  quantity: z.number(),
  unit: z.string().min(1),
});

export type ExpiryAlertItem = z.infer<typeof ExpiryAlertItemSchema>;

export const PaymentReminderItemSchema = z.object({
  partyId: z.string().min(1),
  partyName: z.string().min(1),
  invoiceId: z.string().min(1),
  invoiceNumber: z.string().min(1),
  dueDate: z.string().min(1),
  daysOverdue: z.number().int().nonnegative(),
  amountDue: MoneyStringSchema,
});

export type PaymentReminderItem = z.infer<typeof PaymentReminderItemSchema>;

export const DashboardAlertsSchema = z.object({
  lowStock: z.array(StockAlertItemSchema),
  expiringSoon: z.array(ExpiryAlertItemSchema),
  paymentReminders: z.array(PaymentReminderItemSchema),
});

export type DashboardAlerts = z.infer<typeof DashboardAlertsSchema>;

export const TopSellingProductSchema = z.object({
  productId: z.string().min(1),
  sku: z.string().min(1),
  name: z.string().min(1),
  category: z.string().nullable().optional(),
  quantitySold: z.number().nonnegative(),
  unit: z.string().min(1),
  revenue: MoneyStringSchema,
});

export type TopSellingProduct = z.infer<typeof TopSellingProductSchema>;

export const TransactionKindSchema = z.enum([
  'INVOICE',
  'PURCHASE',
  'PAYMENT_IN',
  'PAYMENT_OUT',
  'EXPENSE',
]);

export type TransactionKind = z.infer<typeof TransactionKindSchema>;

export const RecentTransactionSchema = z.object({
  id: z.string().min(1),
  kind: TransactionKindSchema,
  referenceNumber: z.string().min(1),
  partyName: z.string().min(1),
  date: z.string().min(1),
  amount: MoneyStringSchema,
  paymentMode: PaymentModeKeySchema.nullable().optional(),
  status: z.enum(['PAID', 'PARTIAL', 'UNPAID', 'OVERDUE', 'COMPLETED']),
});

export type RecentTransaction = z.infer<typeof RecentTransactionSchema>;

export const DashboardOverviewSchema = z.object({
  context: BusinessContextSchema,
  range: DashboardRangeSchema,
  generatedAt: z.string().min(1),
  kpis: z.array(KpiMetricSchema),
  salesTrend: z.array(SalesTrendPointSchema),
  businessSummary: BusinessSummarySchema,
  paymentBreakdown: PaymentModeBreakdownSchema,
  alerts: DashboardAlertsSchema,
  topProducts: z.array(TopSellingProductSchema),
  recentTransactions: z.array(RecentTransactionSchema),
});

export type DashboardOverview = z.infer<typeof DashboardOverviewSchema>;

export const DashboardSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
  branchId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(25).default(10),
});

export type DashboardSearchQuery = z.infer<typeof DashboardSearchQuerySchema>;

export const DashboardSearchHitSchema = z.object({
  id: z.string().min(1),
  entityType: z.enum(['INVOICE', 'PARTY', 'PRODUCT', 'PURCHASE', 'PAYMENT', 'EXPENSE']),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  amount: MoneyStringSchema.optional(),
  badge: z.string().optional(),
  href: z.string().min(1),
});

export type DashboardSearchHit = z.infer<typeof DashboardSearchHitSchema>;

export const DashboardSearchResultSchema = z.object({
  query: z.string(),
  total: z.number().int().nonnegative(),
  hits: z.array(DashboardSearchHitSchema),
});

export type DashboardSearchResult = z.infer<typeof DashboardSearchResultSchema>;
