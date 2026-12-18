import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from './inventory.service';

function makeProductRecord(overrides: Partial<Record<string, unknown>> = {}) {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    id: 'prod-1',
    businessId: 'biz-1',
    sku: 'SKU-001',
    name: 'Sona Masoori Rice',
    category: 'Groceries',
    hsnCode: '100630',
    unit: 'BAG',
    salePrice: new Prisma.Decimal('1450.00'),
    purchasePrice: new Prisma.Decimal('1280.00'),
    taxRate: new Prisma.Decimal('5.00'),
    stockQty: new Prisma.Decimal('25.000'),
    reorderLevel: new Prisma.Decimal('5.000'),
    expiryDate: null,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    inventoryBalances: [
      {
        id: 'bal-1',
        businessId: 'biz-1',
        warehouseId: 'wh-1',
        productId: 'prod-1',
        batchNumber: 'DEFAULT',
        quantity: new Prisma.Decimal('25.000'),
        expiryDate: null,
        updatedAt: now,
        warehouse: {
          id: 'wh-1',
          code: 'MAIN',
          name: 'Main Warehouse',
          branchId: 'branch-1',
          isDefault: true,
        },
      },
    ],
    ...overrides,
  };
}

describe('InventoryService', () => {
  it('lists warehouses for business and verifies branch ownership when branchId is provided', async () => {
    const branchFindFirst = jest.fn().mockResolvedValue({ id: 'branch-1' });
    const warehouseFindMany = jest.fn().mockResolvedValue([
      {
        id: 'wh-1',
        code: 'MAIN',
        name: 'Main Warehouse',
        branchId: 'branch-1',
        isDefault: true,
        isActive: true,
      },
    ]);

    const prisma = {
      branch: { findFirst: branchFindFirst },
      warehouse: { findMany: warehouseFindMany },
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    const result = await service.listWarehouses('biz-1', 'branch-1');

    expect(branchFindFirst).toHaveBeenCalledWith({
      where: { id: 'branch-1', businessId: 'biz-1' },
      select: { id: true },
    });
    expect(warehouseFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { businessId: 'biz-1', isActive: true, branchId: 'branch-1' },
      }),
    );
    expect(result).toHaveLength(1);
  });

  it('throws ForbiddenException when listing warehouses for a foreign branch', async () => {
    const prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    await expect(
      service.listWarehouses('biz-1', 'foreign-branch'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lists products with decimal serialization, categories, and lowStock/expiringSoon flags', async () => {
    const soonDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    const findMany = jest.fn().mockImplementation((args?: { distinct?: string[] }) => {
      if (args?.distinct) {
        return Promise.resolve([{ category: 'Groceries' }, { category: 'Beverages' }]);
      }
      return Promise.resolve([
        makeProductRecord({
          stockQty: new Prisma.Decimal('3.000'),
          reorderLevel: new Prisma.Decimal('5.000'),
          expiryDate: soonDate,
        }),
      ]);
    });
    const count = jest.fn().mockResolvedValue(1);

    const prisma = {
      product: { findMany, count },
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    const result = await service.listProducts('biz-1', {
      search: 'Rice',
      page: 1,
      limit: 20,
    });

    expect(result.total).toBe(1);
    expect(result.categories).toEqual(['Groceries', 'Beverages']);
    expect(result.items[0].salePrice).toBe('1450.00');
    expect(result.items[0].stockQty).toBe('3.000');
    expect(result.items[0].isLowStock).toBe(true);
    expect(result.items[0].isExpiringSoon).toBe(true);
    expect(result.items[0].inventoryBalances?.[0].quantity).toBe('25.000');
  });

  it('gets product details with auditLogs and throws NotFoundException when missing', async () => {
    const productFindFirst = jest
      .fn()
      .mockResolvedValueOnce(
        makeProductRecord({
          _count: { salesInvoiceItems: 2, purchaseBillItems: 1 },
        }),
      )
      .mockResolvedValueOnce(null);
    const auditFindMany = jest.fn().mockResolvedValue([
      {
        id: 'log-1',
        action: 'PRODUCT_CREATED',
        entityType: 'Product',
        entityId: 'prod-1',
      },
    ]);

    const prisma = {
      product: { findFirst: productFindFirst },
      auditLog: { findMany: auditFindMany },
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    const product = await service.getProduct('biz-1', 'prod-1');

    expect(product._count).toEqual({
      salesInvoiceItems: 2,
      purchaseBillItems: 1,
    });
    expect(product.auditLogs).toHaveLength(1);

    await expect(service.getProduct('biz-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects duplicate SKU on createProduct with ConflictException', async () => {
    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue({ id: 'existing' }) },
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    await expect(
      service.createProduct('biz-1', 'user-1', {
        sku: 'SKU-001',
        name: 'Duplicate Item',
        unit: 'PCS',
        salePrice: '100.00',
        purchasePrice: '80.00',
        taxRate: '0.00',
        stockQty: '10.000',
        reorderLevel: '2.000',
        batchNumber: 'DEFAULT',
        isActive: true,
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('creates product, upserts InventoryBalance, and writes PRODUCT_CREATED AuditLog', async () => {
    const createdRecord = makeProductRecord();
    const tx = {
      product: {
        create: jest.fn().mockResolvedValue(createdRecord),
        findUniqueOrThrow: jest.fn().mockResolvedValue(createdRecord),
      },
      inventoryBalance: {
        upsert: jest.fn().mockResolvedValue({}),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(null) },
      warehouse: { findFirst: jest.fn().mockResolvedValue({ id: 'wh-1' }) },
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    const result = await service.createProduct('biz-1', 'user-1', {
      sku: 'SKU-001',
      name: 'Sona Masoori Rice',
      unit: 'BAG',
      salePrice: '1450.00',
      purchasePrice: '1280.00',
      taxRate: '5.00',
      stockQty: '25.000',
      reorderLevel: '5.000',
      batchNumber: 'DEFAULT',
      isActive: true,
    });

    expect(tx.inventoryBalance.upsert).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'PRODUCT_CREATED',
          entityType: 'Product',
          entityId: 'prod-1',
        }),
      }),
    );
    expect(result.sku).toBe('SKU-001');
  });

  it('rejects negative resulting stock on adjustStock with BadRequestException', async () => {
    const tx = {
      inventoryBalance: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'bal-1',
          quantity: new Prisma.Decimal('5.000'),
          expiryDate: null,
        }),
      },
    };

    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(makeProductRecord()) },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: 'wh-1', branchId: 'b-1' }),
      },
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    await expect(
      service.adjustStock('biz-1', 'user-1', 'prod-1', {
        warehouseId: 'wh-1',
        batchNumber: 'DEFAULT',
        adjustmentType: 'DECREASE',
        quantity: '6.000',
        reason: 'Damaged stock write-off',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('adjusts stock, syncs Product.stockQty from aggregate balances, and logs STOCK_ADJUSTED', async () => {
    const updatedRecord = makeProductRecord({
      stockQty: new Prisma.Decimal('35.000'),
    });
    const tx = {
      inventoryBalance: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'bal-1',
          quantity: new Prisma.Decimal('25.000'),
          expiryDate: null,
        }),
        upsert: jest.fn().mockResolvedValue({}),
        aggregate: jest.fn().mockResolvedValue({
          _sum: { quantity: new Prisma.Decimal('35.000') },
        }),
      },
      product: {
        update: jest.fn().mockResolvedValue(updatedRecord),
      },
      auditLog: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(makeProductRecord()) },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: 'wh-1', branchId: 'b-1' }),
      },
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    const result = await service.adjustStock('biz-1', 'user-1', 'prod-1', {
      warehouseId: 'wh-1',
      batchNumber: 'DEFAULT',
      adjustmentType: 'INCREASE',
      quantity: '10.000',
      reason: 'New purchase arrival',
    });

    expect(tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prod-1' },
        data: { stockQty: new Prisma.Decimal('35.000') },
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'STOCK_ADJUSTED',
          entityType: 'Product',
          entityId: 'prod-1',
          payload: expect.objectContaining({
            previousQty: '25.000',
            newQty: '35.000',
            adjustmentType: 'INCREASE',
          }),
        }),
      }),
    );
    expect(result.stockQty).toBe('35.000');
  });

  it('prevents deleting product with existing invoice or bill items', async () => {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(
          makeProductRecord({
            _count: { salesInvoiceItems: 1, purchaseBillItems: 0 },
          }),
        ),
      },
    } as unknown as PrismaService;

    const service = new InventoryService(prisma);
    await expect(
      service.deleteProduct('biz-1', 'user-1', 'prod-1'),
    ).rejects.toThrow(ConflictException);
  });
});
