import { ForbiddenException } from '@nestjs/common';
import {
  DashboardOverviewSchema,
  DashboardSearchResultSchema,
} from '@pl/shared';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DashboardService } from './dashboard.service';

function createEmptyPrismaMock() {
  return {
    business: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'biz-1',
        name: 'Lakshmi Traders',
        gstin: '29ABCDE1234F1Z5',
        branches: [
          {
            id: 'branch-1',
            name: 'Main Branch',
            code: 'MAIN',
            isDefault: true,
            isActive: true,
          },
        ],
      }),
    },
    salesInvoice: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
      aggregate: jest.fn().mockResolvedValue({ _sum: { totalAmount: null } }),
    },
    purchaseBill: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    salesInvoiceItem: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    product: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    inventoryBalance: {
      findMany: jest.fn().mockResolvedValue([]),
    },
    paymentTransaction: {
      findMany: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
    },
    expense: {
      findMany: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null } }),
    },
    party: {
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
}

describe('DashboardService', () => {
  it('throws ForbiddenException when user does not belong to target business', async () => {
    const prisma = createEmptyPrismaMock();
    prisma.business.findFirst.mockResolvedValue(null);
    const service = new DashboardService(prisma as unknown as PrismaService);

    await expect(
      service.getOverview('user-1', 'biz-other', { range: '7d' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws ForbiddenException when requested branchId does not belong to business', async () => {
    const prisma = createEmptyPrismaMock();
    const service = new DashboardService(prisma as unknown as PrismaService);

    await expect(
      service.getOverview('user-1', 'biz-1', {
        range: '7d',
        branchId: 'branch-foreign',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns valid zeroed DashboardOverview for an empty business', async () => {
    const prisma = createEmptyPrismaMock();
    const service = new DashboardService(prisma as unknown as PrismaService);

    const overview = await service.getOverview(
      'user-1',
      'biz-1',
      { range: '7d' },
      new Date('2026-06-15T10:00:00.000Z'),
    );

    const parsed = DashboardOverviewSchema.parse(overview);
    expect(parsed.context.activeBranchId).toBe('branch-1');
    expect(parsed.kpis).toHaveLength(4);
    for (const kpi of parsed.kpis) {
      expect(kpi.amount).toBe('0.00');
    }
    expect(parsed.salesTrend).toHaveLength(7);
    expect(parsed.paymentBreakdown.totalAmount).toBe('0.00');
    expect(parsed.paymentBreakdown.slices).toEqual([]);
    expect(parsed.alerts.lowStock).toEqual([]);
    expect(parsed.alerts.expiringSoon).toEqual([]);
    expect(parsed.alerts.paymentReminders).toEqual([]);
    expect(parsed.topProducts).toEqual([]);
    expect(parsed.recentTransactions).toEqual([]);
  });

  it('computes gross profit using costPriceSnapshot and formats decimals accurately', async () => {
    const prisma = createEmptyPrismaMock();
    const now = new Date('2026-06-15T10:00:00.000Z');

    prisma.salesInvoice.findMany
      // currentInvoices
      .mockResolvedValueOnce([
        {
          id: 'inv-1',
          invoiceNumber: 'INV-001',
          issuedAt: now,
          paymentMode: 'UPI',
          status: 'PAID',
          totalAmount: new Prisma.Decimal('1500.00'),
          paidAmount: new Prisma.Decimal('1500.00'),
          customer: { name: 'Ramesh' },
        },
      ])
      // previousInvoices
      .mockResolvedValueOnce([
        { totalAmount: new Prisma.Decimal('1000.00') },
      ])
      // openInvoices
      .mockResolvedValueOnce([]);

    prisma.salesInvoiceItem.findMany
      // currentInvoiceItems: (1500 - 400*2) = 700
      .mockResolvedValueOnce([
        {
          productId: 'prod-1',
          quantity: new Prisma.Decimal('2.000'),
          costPriceSnapshot: new Prisma.Decimal('400.00'),
          lineTotal: new Prisma.Decimal('1500.00'),
          product: {
            sku: 'SKU-1',
            name: 'Rice Bag',
            category: 'Grocery',
            unit: 'BAG',
          },
        },
      ])
      // previousInvoiceItems: (1000 - 300*2) = 400
      .mockResolvedValueOnce([
        {
          quantity: new Prisma.Decimal('2.000'),
          costPriceSnapshot: new Prisma.Decimal('300.00'),
          lineTotal: new Prisma.Decimal('1000.00'),
        },
      ]);

    const service = new DashboardService(prisma as unknown as PrismaService);
    const overview = await service.getOverview(
      'user-1',
      'biz-1',
      { range: '7d' },
      now,
    );

    const parsed = DashboardOverviewSchema.parse(overview);
    const salesKpi = parsed.kpis.find((k) => k.key === 'sales');
    const gpKpi = parsed.kpis.find((k) => k.key === 'grossProfit');

    expect(salesKpi?.amount).toBe('1500.00');
    expect(salesKpi?.changePercent).toBe(50);
    expect(salesKpi?.trend).toBe('up');

    expect(gpKpi?.amount).toBe('700.00');
    expect(gpKpi?.previousAmount).toBe('400.00');
    expect(gpKpi?.changePercent).toBe(75);
    expect(gpKpi?.trend).toBe('up');

    expect(parsed.topProducts[0]).toEqual({
      productId: 'prod-1',
      sku: 'SKU-1',
      name: 'Rice Bag',
      category: 'Grocery',
      quantitySold: 2,
      unit: 'BAG',
      revenue: '1500.00',
    });
  });

  it('validates search output with DashboardSearchResultSchema', async () => {
    const prisma = createEmptyPrismaMock();
    prisma.product.findMany.mockResolvedValue([
      {
        id: 'prod-1',
        name: 'Basmati Rice',
        sku: 'RICE-01',
        salePrice: new Prisma.Decimal('120.00'),
        category: 'Grains',
        unit: 'KG',
      },
    ]);

    const service = new DashboardService(prisma as unknown as PrismaService);
    const result = await service.search('user-1', 'biz-1', {
      q: 'Rice',
      limit: 10,
    });

    const parsed = DashboardSearchResultSchema.parse(result);
    expect(parsed.total).toBe(1);
    expect(parsed.hits[0].entityType).toBe('PRODUCT');
    expect(parsed.hits[0].amount).toBe('120.00');
  });
});
