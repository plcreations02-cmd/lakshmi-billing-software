import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  BusinessContext,
  DashboardOverview,
  DashboardOverviewQuery,
  DashboardSearchHit,
  DashboardSearchQuery,
  DashboardSearchResult,
  ExpiryAlertItem,
  KpiMetric,
  PaymentModeBreakdown,
  PaymentModeKey,
  PaymentReminderItem,
  RecentTransaction,
  SalesTrendPoint,
  StockAlertItem,
  TopSellingProduct,
} from '@pl/shared';
import { PrismaService } from '../../prisma/prisma.service';
import {
  computeChangePercent,
  computeTrend,
  getRangeWindow,
  toMoneyString,
  toNumber,
  TrendBucket,
} from './dashboard.math';

const PAYMENT_MODE_LABELS: Record<PaymentModeKey, string> = {
  UPI: 'UPI',
  CASH: 'Cash',
  CARD: 'Card',
  CREDIT: 'Credit',
  BANK_TRANSFER: 'Bank Transfer',
};

const OPEN_INVOICE_STATUSES = ['UNPAID', 'PARTIAL', 'OVERDUE'] as const;
const NON_CREDIT_MODES: PaymentModeKey[] = ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'];

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview(
    userId: string,
    businessId: string,
    query: DashboardOverviewQuery,
    now: Date = new Date(),
  ): Promise<DashboardOverview> {
    const context = await this.resolveBusinessContext(
      userId,
      businessId,
      query.branchId,
    );
    const activeBranchId = context.activeBranchId;
    const range = query.range ?? '7d';
    const window = getRangeWindow(range, now);
    const expiryCutoff = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const [
      currentInvoices,
      previousInvoices,
      currentPurchases,
      previousPurchases,
      currentInvoiceItems,
      previousInvoiceItems,
      openInvoices,
      openPurchases,
      products,
      expiringBalances,
      recentPayments,
      recentExpenses,
      activeCustomers,
      activeSuppliers,
      paymentInAgg,
      paymentOutAgg,
      expenseAgg,
      totalInvoicesCount,
      totalPurchasesCount,
    ] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { not: 'CANCELLED' },
          issuedAt: { gte: window.currentStart, lte: window.currentEnd },
        },
        select: {
          id: true,
          invoiceNumber: true,
          issuedAt: true,
          paymentMode: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          customer: { select: { name: true } },
        },
        orderBy: { issuedAt: 'desc' },
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { not: 'CANCELLED' },
          issuedAt: { gte: window.previousStart, lte: window.previousEnd },
        },
        select: { totalAmount: true },
      }),
      this.prisma.purchaseBill.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { not: 'CANCELLED' },
          billedAt: { gte: window.currentStart, lte: window.currentEnd },
        },
        select: {
          id: true,
          billNumber: true,
          billedAt: true,
          paymentMode: true,
          status: true,
          totalAmount: true,
          supplier: { select: { name: true } },
        },
        orderBy: { billedAt: 'desc' },
      }),
      this.prisma.purchaseBill.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { not: 'CANCELLED' },
          billedAt: { gte: window.previousStart, lte: window.previousEnd },
        },
        select: { totalAmount: true },
      }),
      this.prisma.salesInvoiceItem.findMany({
        where: {
          businessId,
          invoice: {
            businessId,
            branchId: activeBranchId,
            status: { not: 'CANCELLED' },
            issuedAt: { gte: window.currentStart, lte: window.currentEnd },
          },
        },
        select: {
          productId: true,
          quantity: true,
          costPriceSnapshot: true,
          lineTotal: true,
          product: {
            select: {
              sku: true,
              name: true,
              category: true,
              unit: true,
            },
          },
        },
      }),
      this.prisma.salesInvoiceItem.findMany({
        where: {
          businessId,
          invoice: {
            businessId,
            branchId: activeBranchId,
            status: { not: 'CANCELLED' },
            issuedAt: { gte: window.previousStart, lte: window.previousEnd },
          },
        },
        select: {
          quantity: true,
          costPriceSnapshot: true,
          lineTotal: true,
        },
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { in: [...OPEN_INVOICE_STATUSES] },
        },
        select: {
          id: true,
          invoiceNumber: true,
          issuedAt: true,
          dueDate: true,
          totalAmount: true,
          paidAmount: true,
          customerId: true,
          customer: { select: { name: true } },
        },
        orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }],
      }),
      this.prisma.purchaseBill.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { in: [...OPEN_INVOICE_STATUSES] },
        },
        select: {
          totalAmount: true,
          paidAmount: true,
        },
      }),
      this.prisma.product.findMany({
        where: { businessId, isActive: true },
        select: {
          id: true,
          sku: true,
          name: true,
          unit: true,
          stockQty: true,
          reorderLevel: true,
          purchasePrice: true,
        },
      }),
      this.prisma.inventoryBalance.findMany({
        where: {
          businessId,
          warehouse: { branchId: activeBranchId },
          quantity: { gt: 0 },
          expiryDate: { not: null, lte: expiryCutoff },
        },
        select: {
          id: true,
          productId: true,
          batchNumber: true,
          quantity: true,
          expiryDate: true,
          product: {
            select: {
              name: true,
              unit: true,
            },
          },
        },
        orderBy: { expiryDate: 'asc' },
      }),
      this.prisma.paymentTransaction.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
        },
        select: {
          id: true,
          referenceNumber: true,
          direction: true,
          mode: true,
          amount: true,
          paidAt: true,
          party: { select: { name: true } },
        },
        orderBy: { paidAt: 'desc' },
        take: 8,
      }),
      this.prisma.expense.findMany({
        where: {
          businessId,
          branchId: activeBranchId,
          status: 'POSTED',
        },
        select: {
          id: true,
          category: true,
          title: true,
          amount: true,
          paymentMode: true,
          incurredAt: true,
        },
        orderBy: { incurredAt: 'desc' },
        take: 8,
      }),
      this.prisma.party.count({
        where: {
          businessId,
          isActive: true,
          type: { in: ['CUSTOMER', 'BOTH'] },
        },
      }),
      this.prisma.party.count({
        where: {
          businessId,
          isActive: true,
          type: { in: ['SUPPLIER', 'BOTH'] },
        },
      }),
      this.prisma.paymentTransaction.aggregate({
        where: { businessId, branchId: activeBranchId, direction: 'IN' },
        _sum: { amount: true },
      }),
      this.prisma.paymentTransaction.aggregate({
        where: { businessId, branchId: activeBranchId, direction: 'OUT' },
        _sum: { amount: true },
      }),
      this.prisma.expense.aggregate({
        where: { businessId, branchId: activeBranchId, status: 'POSTED' },
        _sum: { amount: true },
      }),
      this.prisma.salesInvoice.count({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { not: 'CANCELLED' },
        },
      }),
      this.prisma.purchaseBill.count({
        where: {
          businessId,
          branchId: activeBranchId,
          status: { not: 'CANCELLED' },
        },
      }),
    ]);

    const currentSalesTotal = sumAmounts(currentInvoices, (i) => i.totalAmount);
    const previousSalesTotal = sumAmounts(previousInvoices, (i) => i.totalAmount);
    const currentPurchasesTotal = sumAmounts(
      currentPurchases,
      (p) => p.totalAmount,
    );
    const previousPurchasesTotal = sumAmounts(
      previousPurchases,
      (p) => p.totalAmount,
    );
    const currentGrossProfit = sumGrossProfit(currentInvoiceItems);
    const previousGrossProfit = sumGrossProfit(previousInvoiceItems);
    const totalReceivable = sumOutstanding(openInvoices);
    const totalPayable = sumOutstanding(openPurchases);

    const kpis: KpiMetric[] = [
      buildKpi('sales', 'Total Sales', currentSalesTotal, previousSalesTotal),
      buildKpi(
        'purchases',
        'Total Purchases',
        currentPurchasesTotal,
        previousPurchasesTotal,
      ),
      buildKpi(
        'grossProfit',
        'Gross Profit',
        currentGrossProfit,
        previousGrossProfit,
      ),
      {
        key: 'outstanding',
        label: 'Outstanding',
        amount: toMoneyString(totalReceivable),
        changePercent: null,
        trend: 'flat',
      },
    ];

    const salesTrend = buildSalesTrend(
      window.buckets,
      currentInvoices,
      currentPurchases,
    );

    const paymentBreakdown = buildPaymentBreakdown(currentInvoices);

    const lowStock: StockAlertItem[] = products
      .filter((p) => toNumber(p.stockQty) <= toNumber(p.reorderLevel))
      .map((p) => {
        const currentQty = toNumber(p.stockQty);
        return {
          productId: p.id,
          sku: p.sku,
          name: p.name,
          currentQty,
          reorderLevel: toNumber(p.reorderLevel),
          unit: p.unit,
          severity: (currentQty <= 0 ? 'out_of_stock' : 'low_stock') as
            | 'out_of_stock'
            | 'low_stock',
        };
      })
      .sort((a, b) => a.currentQty - b.currentQty);

    const expiringSoon: ExpiryAlertItem[] = expiringBalances
      .filter((b) => b.expiryDate !== null)
      .map((b) => {
        const expiryDate = b.expiryDate!;
        const daysRemaining = Math.ceil(
          (expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24),
        );
        return {
          batchId: b.id,
          productId: b.productId,
          productName: b.product.name,
          batchNumber: b.batchNumber,
          expiryDate: expiryDate.toISOString(),
          daysRemaining,
          quantity: toNumber(b.quantity),
          unit: b.product.unit,
        };
      });

    const paymentReminders: PaymentReminderItem[] = openInvoices
      .map((inv) => {
        const due = toNumber(inv.totalAmount) - toNumber(inv.paidAmount);
        const refDate = inv.dueDate ?? inv.issuedAt;
        const daysOverdue = Math.max(
          0,
          Math.floor(
            (now.getTime() - refDate.getTime()) / (1000 * 60 * 60 * 24),
          ),
        );
        return {
          partyId: inv.customerId,
          partyName: inv.customer.name,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          dueDate: refDate.toISOString(),
          daysOverdue,
          dueNumeric: due,
          amountDue: toMoneyString(due),
        };
      })
      .filter((item) => item.dueNumeric > 0)
      .map(({ dueNumeric: _unused, ...item }) => item);

    const topProducts = buildTopProducts(currentInvoiceItems);

    const recentTransactions = buildRecentTransactions(
      currentInvoices.slice(0, 8),
      currentPurchases.slice(0, 8),
      recentPayments,
      recentExpenses,
    );

    const nonCreditSalesTotal = await this.prisma.salesInvoice.aggregate({
      where: {
        businessId,
        branchId: activeBranchId,
        status: { not: 'CANCELLED' },
        paymentMode: { in: NON_CREDIT_MODES },
      },
      _sum: { totalAmount: true },
    });

    const cashAndBank =
      toNumber(paymentInAgg._sum.amount) -
      toNumber(paymentOutAgg._sum.amount) +
      toNumber(nonCreditSalesTotal._sum.totalAmount) -
      toNumber(expenseAgg._sum.amount);

    const inventoryValue = products.reduce(
      (sum, p) => sum + toNumber(p.stockQty) * toNumber(p.purchasePrice),
      0,
    );

    return {
      context,
      range,
      generatedAt: now.toISOString(),
      kpis,
      salesTrend,
      businessSummary: {
        totalInvoices: totalInvoicesCount,
        totalPurchases: totalPurchasesCount,
        activeCustomers,
        activeSuppliers,
        totalReceivable: toMoneyString(totalReceivable),
        totalPayable: toMoneyString(totalPayable),
        cashAndBankBalance: toMoneyString(cashAndBank),
        inventoryValue: toMoneyString(inventoryValue),
      },
      paymentBreakdown,
      alerts: {
        lowStock,
        expiringSoon,
        paymentReminders,
      },
      topProducts,
      recentTransactions,
    };
  }

  async search(
    userId: string,
    businessId: string,
    query: DashboardSearchQuery,
  ): Promise<DashboardSearchResult> {
    await this.resolveBusinessContext(userId, businessId, query.branchId);

    const q = query.q.trim();
    const limit = query.limit ?? 10;
    const branchFilter = query.branchId ? { branchId: query.branchId } : {};

    const [products, parties, invoices, purchases] = await Promise.all([
      this.prisma.product.findMany({
        where: {
          businessId,
          isActive: true,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { sku: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          sku: true,
          salePrice: true,
          category: true,
          unit: true,
        },
        take: limit,
      }),
      this.prisma.party.findMany({
        where: {
          businessId,
          isActive: true,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          type: true,
        },
        take: limit,
      }),
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          ...branchFilter,
          invoiceNumber: { contains: q, mode: 'insensitive' },
        },
        select: {
          id: true,
          invoiceNumber: true,
          totalAmount: true,
          status: true,
          customer: { select: { name: true } },
        },
        take: limit,
      }),
      this.prisma.purchaseBill.findMany({
        where: {
          businessId,
          ...branchFilter,
          billNumber: { contains: q, mode: 'insensitive' },
        },
        select: {
          id: true,
          billNumber: true,
          totalAmount: true,
          status: true,
          supplier: { select: { name: true } },
        },
        take: limit,
      }),
    ]);

    const hits: DashboardSearchHit[] = [
      ...products.map((p) => ({
        id: p.id,
        entityType: 'PRODUCT' as const,
        title: p.name,
        subtitle: p.sku,
        amount: toMoneyString(p.salePrice),
        badge: p.category ?? p.unit,
        href: `/products/${p.id}`,
      })),
      ...parties.map((party) => ({
        id: party.id,
        entityType: 'PARTY' as const,
        title: party.name,
        subtitle: party.phone ?? party.email ?? undefined,
        badge: party.type,
        href: `/parties/${party.id}`,
      })),
      ...invoices.map((inv) => ({
        id: inv.id,
        entityType: 'INVOICE' as const,
        title: inv.invoiceNumber,
        subtitle: inv.customer.name,
        amount: toMoneyString(inv.totalAmount),
        badge: inv.status,
        href: `/sales/${inv.id}`,
      })),
      ...purchases.map((bill) => ({
        id: bill.id,
        entityType: 'PURCHASE' as const,
        title: bill.billNumber,
        subtitle: bill.supplier.name,
        amount: toMoneyString(bill.totalAmount),
        badge: bill.status,
        href: `/purchases/${bill.id}`,
      })),
    ];

    return {
      query: q,
      total: hits.length,
      hits: hits.slice(0, limit),
    };
  }

  private async resolveBusinessContext(
    userId: string,
    businessId: string,
    requestedBranchId?: string,
  ): Promise<BusinessContext> {
    const business = await this.prisma.business.findFirst({
      where: {
        id: businessId,
        isActive: true,
        users: {
          some: {
            id: userId,
            isActive: true,
          },
        },
      },
      select: {
        id: true,
        name: true,
        gstin: true,
        branches: {
          where: { isActive: true },
          select: {
            id: true,
            name: true,
            code: true,
            isDefault: true,
            isActive: true,
          },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        },
      },
    });

    if (!business) {
      throw new ForbiddenException('Access denied for target business');
    }

    let activeBranchId: string | undefined;
    if (requestedBranchId) {
      const matched = business.branches.find((b) => b.id === requestedBranchId);
      if (!matched) {
        throw new ForbiddenException('Access denied for target branch');
      }
      activeBranchId = matched.id;
    } else {
      const defaultBranch =
        business.branches.find((b) => b.isDefault) ?? business.branches[0];
      activeBranchId = defaultBranch?.id;
    }

    if (!activeBranchId) {
      throw new ForbiddenException('No active branch found for target business');
    }

    return {
      businessId: business.id,
      businessName: business.name,
      gstin: business.gstin,
      activeBranchId,
      branches: business.branches.map((b) => ({
        id: b.id,
        name: b.name,
        code: b.code,
        city: null,
        isDefault: b.isDefault,
        isActive: b.isActive,
      })),
    };
  }
}

function sumAmounts<T>(
  rows: T[],
  pick: (row: T) => Parameters<typeof toNumber>[0],
): number {
  return rows.reduce((sum, row) => sum + toNumber(pick(row)), 0);
}

function sumGrossProfit(
  items: Array<{
    quantity: Parameters<typeof toNumber>[0];
    costPriceSnapshot: Parameters<typeof toNumber>[0];
    lineTotal: Parameters<typeof toNumber>[0];
  }>,
): number {
  return items.reduce((sum, item) => {
    const revenue = toNumber(item.lineTotal);
    const cost = toNumber(item.costPriceSnapshot) * toNumber(item.quantity);
    return sum + (revenue - cost);
  }, 0);
}

function sumOutstanding(
  rows: Array<{
    totalAmount: Parameters<typeof toNumber>[0];
    paidAmount: Parameters<typeof toNumber>[0];
  }>,
): number {
  return rows.reduce((sum, row) => {
    const due = toNumber(row.totalAmount) - toNumber(row.paidAmount);
    return sum + (due > 0 ? due : 0);
  }, 0);
}

function buildKpi(
  key: 'sales' | 'purchases' | 'grossProfit',
  label: string,
  current: number,
  previous: number,
): KpiMetric {
  const changePercent = computeChangePercent(current, previous);
  return {
    key,
    label,
    amount: toMoneyString(current),
    previousAmount: toMoneyString(previous),
    changePercent,
    trend: computeTrend(changePercent),
  };
}

function buildSalesTrend(
  buckets: TrendBucket[],
  invoices: Array<{ issuedAt: Date; totalAmount: Parameters<typeof toNumber>[0] }>,
  purchases: Array<{ billedAt: Date; totalAmount: Parameters<typeof toNumber>[0] }>,
): SalesTrendPoint[] {
  return buckets.map((bucket) => {
    const startMs = bucket.start.getTime();
    const endMs = bucket.end.getTime();

    let sales = 0;
    let invoiceCount = 0;
    for (const inv of invoices) {
      const t = inv.issuedAt.getTime();
      if (t >= startMs && t <= endMs) {
        sales += toNumber(inv.totalAmount);
        invoiceCount += 1;
      }
    }

    let purchaseTotal = 0;
    for (const bill of purchases) {
      const t = bill.billedAt.getTime();
      if (t >= startMs && t <= endMs) {
        purchaseTotal += toNumber(bill.totalAmount);
      }
    }

    return {
      date: bucket.key,
      label: bucket.label,
      sales: toMoneyString(sales),
      purchases: toMoneyString(purchaseTotal),
      invoiceCount,
    };
  });
}

function buildPaymentBreakdown(
  invoices: Array<{
    paymentMode: PaymentModeKey;
    totalAmount: Parameters<typeof toNumber>[0];
  }>,
): PaymentModeBreakdown {
  const grouped = new Map<
    PaymentModeKey,
    { amount: number; transactionCount: number }
  >();

  let total = 0;
  for (const inv of invoices) {
    const amt = toNumber(inv.totalAmount);
    total += amt;
    const entry = grouped.get(inv.paymentMode) ?? {
      amount: 0,
      transactionCount: 0,
    };
    entry.amount += amt;
    entry.transactionCount += 1;
    grouped.set(inv.paymentMode, entry);
  }

  const slices = Array.from(grouped.entries()).map(([mode, stats]) => ({
    mode,
    label: PAYMENT_MODE_LABELS[mode],
    amount: toMoneyString(stats.amount),
    percentage:
      total > 0
        ? Math.min(100, Math.max(0, Math.round((stats.amount / total) * 1000) / 10))
        : 0,
    transactionCount: stats.transactionCount,
  }));

  return {
    totalAmount: toMoneyString(total),
    slices,
  };
}

function buildTopProducts(
  items: Array<{
    productId: string;
    quantity: Parameters<typeof toNumber>[0];
    lineTotal: Parameters<typeof toNumber>[0];
    product: {
      sku: string;
      name: string;
      category: string | null;
      unit: string;
    };
  }>,
): TopSellingProduct[] {
  const byProduct = new Map<
    string,
    {
      productId: string;
      sku: string;
      name: string;
      category: string | null;
      unit: string;
      quantitySold: number;
      revenue: number;
    }
  >();

  for (const item of items) {
    const existing = byProduct.get(item.productId) ?? {
      productId: item.productId,
      sku: item.product.sku,
      name: item.product.name,
      category: item.product.category,
      unit: item.product.unit,
      quantitySold: 0,
      revenue: 0,
    };
    existing.quantitySold += toNumber(item.quantity);
    existing.revenue += toNumber(item.lineTotal);
    byProduct.set(item.productId, existing);
  }

  return Array.from(byProduct.values())
    .sort((a, b) => b.revenue - a.revenue || b.quantitySold - a.quantitySold)
    .slice(0, 5)
    .map((p) => ({
      productId: p.productId,
      sku: p.sku,
      name: p.name,
      category: p.category,
      quantitySold: p.quantitySold,
      unit: p.unit,
      revenue: toMoneyString(p.revenue),
    }));
}

function buildRecentTransactions(
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    issuedAt: Date;
    paymentMode: PaymentModeKey;
    status: string;
    totalAmount: Parameters<typeof toNumber>[0];
    customer: { name: string };
  }>,
  purchases: Array<{
    id: string;
    billNumber: string;
    billedAt: Date;
    paymentMode: PaymentModeKey;
    status: string;
    totalAmount: Parameters<typeof toNumber>[0];
    supplier: { name: string };
  }>,
  payments: Array<{
    id: string;
    referenceNumber: string;
    direction: 'IN' | 'OUT';
    mode: PaymentModeKey;
    amount: Parameters<typeof toNumber>[0];
    paidAt: Date;
    party: { name: string } | null;
  }>,
  expenses: Array<{
    id: string;
    category: string;
    title: string;
    amount: Parameters<typeof toNumber>[0];
    paymentMode: PaymentModeKey;
    incurredAt: Date;
  }>,
): RecentTransaction[] {
  const merged: Array<RecentTransaction & { sortTime: number }> = [
    ...invoices.map((inv) => ({
      id: inv.id,
      kind: 'INVOICE' as const,
      referenceNumber: inv.invoiceNumber,
      partyName: inv.customer.name,
      date: inv.issuedAt.toISOString(),
      amount: toMoneyString(inv.totalAmount),
      paymentMode: inv.paymentMode,
      status: normalizeTxStatus(inv.status),
      sortTime: inv.issuedAt.getTime(),
    })),
    ...purchases.map((bill) => ({
      id: bill.id,
      kind: 'PURCHASE' as const,
      referenceNumber: bill.billNumber,
      partyName: bill.supplier.name,
      date: bill.billedAt.toISOString(),
      amount: toMoneyString(bill.totalAmount),
      paymentMode: bill.paymentMode,
      status: normalizeTxStatus(bill.status),
      sortTime: bill.billedAt.getTime(),
    })),
    ...payments.map((pay) => ({
      id: pay.id,
      kind: (pay.direction === 'IN' ? 'PAYMENT_IN' : 'PAYMENT_OUT') as
        | 'PAYMENT_IN'
        | 'PAYMENT_OUT',
      referenceNumber: pay.referenceNumber,
      partyName: pay.party?.name ?? 'Direct Payment',
      date: pay.paidAt.toISOString(),
      amount: toMoneyString(pay.amount),
      paymentMode: pay.mode,
      status: 'COMPLETED' as const,
      sortTime: pay.paidAt.getTime(),
    })),
    ...expenses.map((exp) => ({
      id: exp.id,
      kind: 'EXPENSE' as const,
      referenceNumber: exp.title,
      partyName: exp.category,
      date: exp.incurredAt.toISOString(),
      amount: toMoneyString(exp.amount),
      paymentMode: exp.paymentMode,
      status: 'COMPLETED' as const,
      sortTime: exp.incurredAt.getTime(),
    })),
  ];

  return merged
    .sort((a, b) => b.sortTime - a.sortTime)
    .slice(0, 8)
    .map(({ sortTime: _unused, ...tx }) => tx);
}

function normalizeTxStatus(
  status: string,
): 'PAID' | 'PARTIAL' | 'UNPAID' | 'OVERDUE' | 'COMPLETED' {
  if (
    status === 'PAID' ||
    status === 'PARTIAL' ||
    status === 'UNPAID' ||
    status === 'OVERDUE'
  ) {
    return status;
  }
  return 'COMPLETED';
}
