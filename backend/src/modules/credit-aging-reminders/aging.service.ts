import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AgingBucket,
  classifyAgingBucket,
  formatMoney,
  getIstDateKey,
  getIstDayDiff,
  getIstEndOfDay,
  HUNDRED,
  roundMoney,
  toDecimal,
  ZERO,
} from './credit-aging.math';
import {
  AgingPayablesQuery,
  AgingReceivablesQuery,
} from './credit-aging.schemas';

interface BucketTotalsDecimal {
  current: Prisma.Decimal;
  days1To30: Prisma.Decimal;
  days31To60: Prisma.Decimal;
  days61To90: Prisma.Decimal;
  daysOver90: Prisma.Decimal;
}

function createEmptyBucketTotals(): BucketTotalsDecimal {
  return {
    current: ZERO,
    days1To30: ZERO,
    days31To60: ZERO,
    days61To90: ZERO,
    daysOver90: ZERO,
  };
}

function addToBucket(
  totals: BucketTotalsDecimal,
  bucket: AgingBucket,
  amount: Prisma.Decimal,
): void {
  switch (bucket) {
    case 'CURRENT':
      totals.current = totals.current.add(amount);
      break;
    case 'DAYS_1_30':
      totals.days1To30 = totals.days1To30.add(amount);
      break;
    case 'DAYS_31_60':
      totals.days31To60 = totals.days31To60.add(amount);
      break;
    case 'DAYS_61_90':
      totals.days61To90 = totals.days61To90.add(amount);
      break;
    case 'DAYS_OVER_90':
      totals.daysOver90 = totals.daysOver90.add(amount);
      break;
  }
}

function serializeBucketTotals(totals: BucketTotalsDecimal) {
  return {
    current: formatMoney(totals.current),
    days1To30: formatMoney(totals.days1To30),
    days31To60: formatMoney(totals.days31To60),
    days61To90: formatMoney(totals.days61To90),
    daysOver90: formatMoney(totals.daysOver90),
  };
}

function computeOverdueAndPercent(totals: BucketTotalsDecimal) {
  const overdue = roundMoney(
    totals.days1To30
      .add(totals.days31To60)
      .add(totals.days61To90)
      .add(totals.daysOver90),
  );
  const total = roundMoney(totals.current.add(overdue));
  const overduePercentage = total.gt(ZERO)
    ? roundMoney(overdue.div(total).mul(HUNDRED))
    : ZERO;

  return {
    total,
    overdue,
    overduePercentage,
  };
}

@Injectable()
export class AgingService {
  constructor(private readonly prisma: PrismaService) {}

  private async verifyBranchOwnership(
    businessId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!branch) {
      throw new ForbiddenException('Access denied for target branch');
    }
  }

  async getReceivablesAging(businessId: string, query: AgingReceivablesQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const asOfEnd = getIstEndOfDay(query.asOfDate ?? new Date());
    const asOfDateKey = getIstDateKey(asOfEnd);

    const where: Prisma.SalesInvoiceWhereInput = {
      businessId,
      status: { not: 'CANCELLED' },
      issuedAt: { lte: asOfEnd },
    };

    if (query.customerId) {
      where.customerId = query.customerId;
    }
    if (query.branchId) {
      where.branchId = query.branchId;
    }
    if (query.search) {
      where.OR = [
        { invoiceNumber: { contains: query.search, mode: 'insensitive' } },
        {
          customer: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const invoices = await this.prisma.salesInvoice.findMany({
      where,
      select: {
        id: true,
        invoiceNumber: true,
        customerId: true,
        branchId: true,
        issuedAt: true,
        dueDate: true,
        totalAmount: true,
        status: true,
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        paymentAllocations: {
          where: {
            payment: {
              status: 'POSTED',
              paidAt: { lte: asOfEnd },
            },
          },
          select: {
            allocatedAmount: true,
          },
        },
        paymentTransactions: {
          where: {
            direction: 'IN',
            status: 'POSTED',
            paidAt: { lte: asOfEnd },
            allocations: { none: {} },
          },
          select: {
            amount: true,
          },
        },
        salesReturns: {
          where: {
            status: 'APPROVED',
            settlementType: 'CUSTOMER_CREDIT',
            returnedAt: { lte: asOfEnd },
          },
          select: {
            creditAmount: true,
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { issuedAt: 'asc' }],
    });

    const summaryBuckets = createEmptyBucketTotals();
    const customerMap = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        phone: string | null;
        email: string | null;
        totalOutstanding: Prisma.Decimal;
        invoiceCount: number;
        buckets: BucketTotalsDecimal;
      }
    >();

    const openInvoices: Array<{
      id: string;
      invoiceNumber: string;
      customerId: string;
      customerName: string;
      branchId: string;
      branchName: string;
      issuedAt: Date;
      dueDate: Date | null;
      effectiveDueDate: Date;
      totalAmount: string;
      paidAmount: string;
      returnedCreditAmount: string;
      outstandingAmount: string;
      daysPastDue: number;
      bucket: AgingBucket;
      status: string;
    }> = [];

    for (const inv of invoices) {
      const totalAmount = roundMoney(inv.totalAmount);
      const paidAlloc = inv.paymentAllocations.reduce(
        (sum, a) => sum.add(toDecimal(a.allocatedAmount)),
        ZERO,
      );
      const paidDirect = inv.paymentTransactions.reduce(
        (sum, t) => sum.add(toDecimal(t.amount)),
        ZERO,
      );
      const paidAmount = roundMoney(paidAlloc.add(paidDirect));
      const returnedCreditAmount = roundMoney(
        inv.salesReturns.reduce(
          (sum, r) => sum.add(toDecimal(r.creditAmount)),
          ZERO,
        ),
      );
      const outstandingAmount = roundMoney(
        Prisma.Decimal.max(
          ZERO,
          totalAmount.sub(paidAmount).sub(returnedCreditAmount),
        ),
      );

      if (outstandingAmount.lte(ZERO)) {
        continue;
      }

      const effectiveDueDate = inv.dueDate ?? inv.issuedAt;
      const bucket = classifyAgingBucket(effectiveDueDate, asOfEnd);
      if (query.bucket && bucket !== query.bucket) {
        continue;
      }

      const daysPastDue = Math.max(0, getIstDayDiff(effectiveDueDate, asOfEnd));

      addToBucket(summaryBuckets, bucket, outstandingAmount);

      let customerEntry = customerMap.get(inv.customerId);
      if (!customerEntry) {
        customerEntry = {
          customerId: inv.customer.id,
          customerName: inv.customer.name,
          phone: inv.customer.phone,
          email: inv.customer.email,
          totalOutstanding: ZERO,
          invoiceCount: 0,
          buckets: createEmptyBucketTotals(),
        };
        customerMap.set(inv.customerId, customerEntry);
      }
      customerEntry.totalOutstanding =
        customerEntry.totalOutstanding.add(outstandingAmount);
      customerEntry.invoiceCount += 1;
      addToBucket(customerEntry.buckets, bucket, outstandingAmount);

      openInvoices.push({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerId: inv.customer.id,
        customerName: inv.customer.name,
        branchId: inv.branch.id,
        branchName: inv.branch.name,
        issuedAt: inv.issuedAt,
        dueDate: inv.dueDate,
        effectiveDueDate,
        totalAmount: formatMoney(totalAmount),
        paidAmount: formatMoney(paidAmount),
        returnedCreditAmount: formatMoney(returnedCreditAmount),
        outstandingAmount: formatMoney(outstandingAmount),
        daysPastDue,
        bucket,
        status: inv.status,
      });
    }

    const { total, overdue, overduePercentage } =
      computeOverdueAndPercent(summaryBuckets);

    const customers = Array.from(customerMap.values())
      .sort((a, b) => b.totalOutstanding.cmp(a.totalOutstanding))
      .map((entry) => {
        const cTotals = computeOverdueAndPercent(entry.buckets);
        return {
          customerId: entry.customerId,
          customerName: entry.customerName,
          phone: entry.phone,
          email: entry.email,
          invoiceCount: entry.invoiceCount,
          totalOutstanding: formatMoney(entry.totalOutstanding),
          overdueOutstanding: formatMoney(cTotals.overdue),
          buckets: serializeBucketTotals(entry.buckets),
        };
      });

    const totalCount = openInvoices.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / query.limit));
    const offset = (query.page - 1) * query.limit;
    const paginatedInvoices = openInvoices.slice(offset, offset + query.limit);

    return {
      asOfDate: asOfDateKey,
      summary: {
        totalReceivables: formatMoney(total),
        overdueReceivables: formatMoney(overdue),
        overduePercentage: formatMoney(overduePercentage),
        buckets: serializeBucketTotals(summaryBuckets),
      },
      customers,
      invoices: paginatedInvoices,
      pagination: {
        page: query.page,
        limit: query.limit,
        total: totalCount,
        totalPages,
      },
    };
  }

  async getPayablesAging(businessId: string, query: AgingPayablesQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const asOfEnd = getIstEndOfDay(query.asOfDate ?? new Date());
    const asOfDateKey = getIstDateKey(asOfEnd);

    const where: Prisma.PurchaseBillWhereInput = {
      businessId,
      status: { not: 'CANCELLED' },
      billedAt: { lte: asOfEnd },
    };

    if (query.supplierId) {
      where.supplierId = query.supplierId;
    }
    if (query.branchId) {
      where.branchId = query.branchId;
    }
    if (query.search) {
      where.OR = [
        { billNumber: { contains: query.search, mode: 'insensitive' } },
        {
          supplier: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const bills = await this.prisma.purchaseBill.findMany({
      where,
      select: {
        id: true,
        billNumber: true,
        supplierId: true,
        branchId: true,
        billedAt: true,
        dueDate: true,
        totalAmount: true,
        status: true,
        supplier: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
          },
        },
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        paymentAllocations: {
          where: {
            payment: {
              status: 'POSTED',
              paidAt: { lte: asOfEnd },
            },
          },
          select: {
            allocatedAmount: true,
          },
        },
        paymentTransactions: {
          where: {
            direction: 'OUT',
            status: 'POSTED',
            paidAt: { lte: asOfEnd },
            allocations: { none: {} },
          },
          select: {
            amount: true,
          },
        },
        creditApplications: {
          where: {
            createdAt: { lte: asOfEnd },
            purchaseReturn: {
              status: 'APPROVED',
            },
          },
          select: {
            appliedAmount: true,
          },
        },
      },
      orderBy: [{ dueDate: 'asc' }, { billedAt: 'asc' }],
    });

    const summaryBuckets = createEmptyBucketTotals();
    const supplierMap = new Map<
      string,
      {
        supplierId: string;
        supplierName: string;
        phone: string | null;
        email: string | null;
        totalOutstanding: Prisma.Decimal;
        billCount: number;
        buckets: BucketTotalsDecimal;
      }
    >();

    const openBills: Array<{
      id: string;
      billNumber: string;
      supplierId: string;
      supplierName: string;
      branchId: string;
      branchName: string;
      billedAt: Date;
      dueDate: Date | null;
      effectiveDueDate: Date;
      totalAmount: string;
      paidAmount: string;
      appliedCreditAmount: string;
      outstandingAmount: string;
      daysPastDue: number;
      bucket: AgingBucket;
      status: string;
    }> = [];

    for (const bill of bills) {
      const totalAmount = roundMoney(bill.totalAmount);
      const paidAlloc = bill.paymentAllocations.reduce(
        (sum, a) => sum.add(toDecimal(a.allocatedAmount)),
        ZERO,
      );
      const paidDirect = bill.paymentTransactions.reduce(
        (sum, t) => sum.add(toDecimal(t.amount)),
        ZERO,
      );
      const paidAmount = roundMoney(paidAlloc.add(paidDirect));
      const appliedCreditAmount = roundMoney(
        bill.creditApplications.reduce(
          (sum, c) => sum.add(toDecimal(c.appliedAmount)),
          ZERO,
        ),
      );
      const outstandingAmount = roundMoney(
        Prisma.Decimal.max(
          ZERO,
          totalAmount.sub(paidAmount).sub(appliedCreditAmount),
        ),
      );

      if (outstandingAmount.lte(ZERO)) {
        continue;
      }

      const effectiveDueDate = bill.dueDate ?? bill.billedAt;
      const bucket = classifyAgingBucket(effectiveDueDate, asOfEnd);
      if (query.bucket && bucket !== query.bucket) {
        continue;
      }

      const daysPastDue = Math.max(0, getIstDayDiff(effectiveDueDate, asOfEnd));

      addToBucket(summaryBuckets, bucket, outstandingAmount);

      let supplierEntry = supplierMap.get(bill.supplierId);
      if (!supplierEntry) {
        supplierEntry = {
          supplierId: bill.supplier.id,
          supplierName: bill.supplier.name,
          phone: bill.supplier.phone,
          email: bill.supplier.email,
          totalOutstanding: ZERO,
          billCount: 0,
          buckets: createEmptyBucketTotals(),
        };
        supplierMap.set(bill.supplierId, supplierEntry);
      }
      supplierEntry.totalOutstanding =
        supplierEntry.totalOutstanding.add(outstandingAmount);
      supplierEntry.billCount += 1;
      addToBucket(supplierEntry.buckets, bucket, outstandingAmount);

      openBills.push({
        id: bill.id,
        billNumber: bill.billNumber,
        supplierId: bill.supplier.id,
        supplierName: bill.supplier.name,
        branchId: bill.branch.id,
        branchName: bill.branch.name,
        billedAt: bill.billedAt,
        dueDate: bill.dueDate,
        effectiveDueDate,
        totalAmount: formatMoney(totalAmount),
        paidAmount: formatMoney(paidAmount),
        appliedCreditAmount: formatMoney(appliedCreditAmount),
        outstandingAmount: formatMoney(outstandingAmount),
        daysPastDue,
        bucket,
        status: bill.status,
      });
    }

    const { total, overdue, overduePercentage } =
      computeOverdueAndPercent(summaryBuckets);

    const suppliers = Array.from(supplierMap.values())
      .sort((a, b) => b.totalOutstanding.cmp(a.totalOutstanding))
      .map((entry) => {
        const sTotals = computeOverdueAndPercent(entry.buckets);
        return {
          supplierId: entry.supplierId,
          supplierName: entry.supplierName,
          phone: entry.phone,
          email: entry.email,
          billCount: entry.billCount,
          totalOutstanding: formatMoney(entry.totalOutstanding),
          overdueOutstanding: formatMoney(sTotals.overdue),
          buckets: serializeBucketTotals(entry.buckets),
        };
      });

    const totalCount = openBills.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / query.limit));
    const offset = (query.page - 1) * query.limit;
    const paginatedBills = openBills.slice(offset, offset + query.limit);

    return {
      asOfDate: asOfDateKey,
      summary: {
        totalPayables: formatMoney(total),
        overduePayables: formatMoney(overdue),
        overduePercentage: formatMoney(overduePercentage),
        buckets: serializeBucketTotals(summaryBuckets),
      },
      suppliers,
      bills: paginatedBills,
      pagination: {
        page: query.page,
        limit: query.limit,
        total: totalCount,
        totalPages,
      },
    };
  }
}
