import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PurchasesService } from './purchases.service';

function makeBillDetailRecord(
  overrides: Partial<Record<string, unknown>> = {},
) {
  const now = new Date('2026-05-01T10:00:00.000Z');
  return {
    id: 'bill-1',
    businessId: 'biz-1',
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    supplierId: 'sup-1',
    billNumber: 'PUR-2026-27-0001',
    billedAt: now,
    dueDate: null,
    paymentMode: 'BANK_TRANSFER',
    status: 'PAID',
    subtotal: new Prisma.Decimal('1000.00'),
    discountAmount: new Prisma.Decimal('0.00'),
    taxAmount: new Prisma.Decimal('180.00'),
    totalAmount: new Prisma.Decimal('1180.00'),
    paidAmount: new Prisma.Decimal('1180.00'),
    notes: '[Supplier Invoice: SUP-INV-001]\nWholesale restock',
    createdByUserId: 'user-1',
    createdAt: now,
    updatedAt: now,
    business: {
      id: 'biz-1',
      name: 'Lakshmi Stores',
      legalName: 'Lakshmi Stores Pvt Ltd',
      gstin: '29ABCDE1234F1Z5',
      stateCode: '29',
      currency: 'INR',
    },
    branch: {
      id: 'branch-1',
      code: 'MAIN',
      name: 'Main Branch',
    },
    warehouse: {
      id: 'wh-1',
      code: 'WH1',
      name: 'Main Warehouse',
    },
    supplier: {
      id: 'sup-1',
      name: 'Sri Balaji Wholesale',
      phone: '9988776655',
      email: null,
      gstin: '29ZZZZZ1234F1Z5',
      stateCode: '29',
      address: null,
      currentBalance: new Prisma.Decimal('0.00'),
    },
    items: [
      {
        id: 'item-1',
        businessId: 'biz-1',
        billId: 'bill-1',
        productId: 'prod-1',
        quantity: new Prisma.Decimal('5.000'),
        unitCost: new Prisma.Decimal('200.00'),
        discountAmount: new Prisma.Decimal('0.00'),
        taxRate: new Prisma.Decimal('18.00'),
        taxAmount: new Prisma.Decimal('180.00'),
        lineTotal: new Prisma.Decimal('1180.00'),
        batchNumber: 'BATCH-01',
        expiryDate: new Date('2027-06-30T00:00:00.000Z'),
        product: {
          id: 'prod-1',
          sku: 'SKU-1',
          name: 'Rice 25kg',
          hsnCode: '100630',
          unit: 'BAG',
        },
      },
    ],
    paymentTransactions: [
      {
        id: 'pay-1',
        businessId: 'biz-1',
        branchId: 'branch-1',
        partyId: 'sup-1',
        purchaseBillId: 'bill-1',
        referenceNumber: 'PAY-PUR-2026-27-0001',
        direction: 'OUT',
        mode: 'BANK_TRANSFER',
        amount: new Prisma.Decimal('1180.00'),
        paidAt: now,
        notes: 'Payment made for purchase bill PUR-2026-27-0001',
        createdByUserId: 'user-1',
        createdAt: now,
      },
    ],
    ...overrides,
  };
}

describe('PurchasesService', () => {
  it('throws 409 Conflict when idempotency key is reused with a different request payload', async () => {
    const cachedResponse = { id: 'bill-cached', billNumber: 'PUR-2026-27-0001' };

    const findUnique = jest.fn().mockResolvedValueOnce({
      id: 'idem-1',
      businessId: 'biz-1',
      key: 'idem-key-1',
      requestHash: 'different-hash',
      responseStatus: 201,
      responseBody: cachedResponse,
      expiresAt: new Date(Date.now() + 60_000),
    });

    const prisma = {
      idempotencyKey: { findUnique },
      $transaction: jest.fn(),
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    await expect(
      service.createBill(
        'biz-1',
        'user-1',
        {
          supplierId: 'sup-1',
          paymentMode: 'BANK_TRANSFER',
          billDiscount: '0.00',
          items: [
            {
              productId: 'prod-1',
              quantity: '5.000',
              discountAmount: '0.00',
              batchNumber: 'DEFAULT',
            },
          ],
        },
        'idem-key-1',
      ),
    ).rejects.toThrow(ConflictException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('rejects non-supplier party on createBill with BadRequestException', async () => {
    const tx = {
      business: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'biz-1',
          name: 'Lakshmi',
          legalName: 'Lakshmi Pvt Ltd',
          gstin: null,
          stateCode: '29',
          currency: 'INR',
        }),
      },
      branch: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'branch-1',
          code: 'MAIN',
          name: 'Main',
        }),
      },
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'wh-1',
          code: 'WH1',
          name: 'Main WH',
          branchId: 'branch-1',
        }),
      },
      party: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cust-1',
          type: 'CUSTOMER',
          name: 'Walk-In Customer',
          stateCode: '29',
        }),
      },
    };

    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    await expect(
      service.createBill('biz-1', 'user-1', {
        supplierId: 'cust-1',
        paymentMode: 'CASH',
        billDiscount: '0.00',
        items: [
          {
            productId: 'prod-1',
            quantity: '2.000',
            discountAmount: '0.00',
            batchNumber: 'DEFAULT',
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects updating a cancelled purchase bill with BadRequestException', async () => {
    const prisma = {
      purchaseBill: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'bill-1',
          businessId: 'biz-1',
          status: 'CANCELLED',
        }),
      },
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    await expect(
      service.updateBill('biz-1', 'user-1', 'bill-1', {
        notes: 'Should fail',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects cancelling an already cancelled purchase bill with ConflictException', async () => {
    const tx = {
      purchaseBill: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'bill-1',
          businessId: 'biz-1',
          status: 'CANCELLED',
          items: [],
        }),
      },
    };
    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    await expect(
      service.cancelBill('biz-1', 'user-1', 'bill-1', {
        reason: 'Duplicate cancellation attempt',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('blocks cancellation with BadRequestException when purchased stock has already been consumed', async () => {
    const tx = {
      purchaseBill: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'bill-1',
          businessId: 'biz-1',
          branchId: 'branch-1',
          warehouseId: 'wh-1',
          supplierId: 'sup-1',
          billNumber: 'PUR-2026-27-0001',
          status: 'PAID',
          totalAmount: new Prisma.Decimal('1000.00'),
          paidAmount: new Prisma.Decimal('1000.00'),
          items: [
            {
              productId: 'prod-1',
              batchNumber: 'BATCH-A',
              quantity: new Prisma.Decimal('10.000'),
            },
          ],
        }),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'prod-1',
            stockQty: new Prisma.Decimal('10.000'),
          },
        ]),
      },
      inventoryBalance: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'bal-1',
          quantity: new Prisma.Decimal('4.000'),
        }),
      },
    };

    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    await expect(
      service.cancelBill('biz-1', 'user-1', 'bill-1', {
        reason: 'Supplier invoice entered twice',
      }),
    ).rejects.toThrow(
      new BadRequestException(
        'Cannot cancel purchase bill: purchased stock has already been consumed',
      ),
    );
  });

  it('returns serialized purchase bill detail with GST split and supplierInvoiceNumber, and throws 404 when missing', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(makeBillDetailRecord())
      .mockResolvedValueOnce(null);

    const prisma = {
      purchaseBill: { findFirst },
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    const detail = await service.getBill('biz-1', 'bill-1');
    expect(detail.supplierInvoiceNumber).toBe('SUP-INV-001');
    expect(detail.notes).toBe('Wholesale restock');
    expect(detail.cgstAmount).toBe('90.00');
    expect(detail.sgstAmount).toBe('90.00');
    expect(detail.igstAmount).toBe('0.00');
    expect(detail.balanceDue).toBe('0.00');
    expect(detail.items[0].batchNumber).toBe('BATCH-01');

    await expect(service.getBill('biz-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects listBills for a foreign branch with ForbiddenException', async () => {
    const prisma = {
      branch: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const service = new PurchasesService(prisma);

    await expect(
      service.listBills('biz-1', {
        branchId: 'foreign-branch',
        page: 1,
        limit: 20,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
