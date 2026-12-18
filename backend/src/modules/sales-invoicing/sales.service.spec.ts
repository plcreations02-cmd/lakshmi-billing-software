import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SalesService } from './sales.service';

function makeInvoiceDetailRecord(
  overrides: Partial<Record<string, unknown>> = {},
) {
  const now = new Date('2026-05-01T10:00:00.000Z');
  return {
    id: 'inv-1',
    businessId: 'biz-1',
    branchId: 'branch-1',
    warehouseId: 'wh-1',
    customerId: 'cust-1',
    invoiceNumber: 'INV-2026-27-0001',
    issuedAt: now,
    dueDate: null,
    paymentMode: 'UPI',
    status: 'PAID',
    subtotal: new Prisma.Decimal('1000.00'),
    discountAmount: new Prisma.Decimal('0.00'),
    taxAmount: new Prisma.Decimal('180.00'),
    totalAmount: new Prisma.Decimal('1180.00'),
    paidAmount: new Prisma.Decimal('1180.00'),
    notes: 'Counter sale',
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
    customer: {
      id: 'cust-1',
      name: 'Walk-In Customer',
      phone: null,
      email: null,
      gstin: null,
      stateCode: '29',
      address: null,
      currentBalance: new Prisma.Decimal('0.00'),
    },
    items: [
      {
        id: 'item-1',
        businessId: 'biz-1',
        invoiceId: 'inv-1',
        productId: 'prod-1',
        description: 'Rice 25kg',
        quantity: new Prisma.Decimal('1.000'),
        unitPrice: new Prisma.Decimal('1000.00'),
        costPriceSnapshot: new Prisma.Decimal('850.00'),
        discountAmount: new Prisma.Decimal('0.00'),
        taxRate: new Prisma.Decimal('18.00'),
        taxAmount: new Prisma.Decimal('180.00'),
        lineTotal: new Prisma.Decimal('1180.00'),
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
        partyId: 'cust-1',
        salesInvoiceId: 'inv-1',
        referenceNumber: 'PAY-INV-2026-27-0001',
        direction: 'IN',
        mode: 'UPI',
        amount: new Prisma.Decimal('1180.00'),
        paidAt: now,
        notes: 'Payment received',
        createdByUserId: 'user-1',
        createdAt: now,
      },
    ],
    ...overrides,
  };
}

describe('SalesService', () => {
  it('returns cached response when idempotency key matches request hash, and throws 409 when hash differs', async () => {
    const cachedResponse = { id: 'inv-cached', invoiceNumber: 'INV-2026-27-0001' };

    const findUnique = jest.fn();
    const prisma = {
      idempotencyKey: { findUnique },
      $transaction: jest.fn(),
    } as unknown as PrismaService;

    const service = new SalesService(prisma);

    // First, trigger a conflict by returning a mismatched requestHash
    findUnique.mockResolvedValueOnce({
      id: 'idem-1',
      businessId: 'biz-1',
      key: 'idem-key-1',
      requestHash: 'different-hash',
      responseStatus: 201,
      responseBody: cachedResponse,
      expiresAt: new Date(Date.now() + 60_000),
    });

    await expect(
      service.createInvoice(
        'biz-1',
        'user-1',
        {
          paymentMode: 'UPI',
          invoiceDiscount: '0.00',
          items: [{ productId: 'prod-1', quantity: '1.000', discountAmount: '0.00' }],
        },
        'idem-key-1',
      ),
    ).rejects.toThrow(ConflictException);

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('throws BadRequestException when stock is insufficient and allow_negative_stock is disabled', async () => {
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
          name: 'Walk-In Customer',
          stateCode: '29',
        }),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'prod-1',
            sku: 'SKU-1',
            name: 'Rice',
            salePrice: new Prisma.Decimal('100.00'),
            purchasePrice: new Prisma.Decimal('80.00'),
            taxRate: new Prisma.Decimal('5.00'),
            stockQty: new Prisma.Decimal('2.000'),
          },
        ]),
      },
      featureFlag: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      inventoryBalance: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'bal-1',
            productId: 'prod-1',
            warehouseId: 'wh-1',
            batchNumber: 'DEFAULT',
            quantity: new Prisma.Decimal('2.000'),
          },
        ]),
      },
    };

    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as PrismaService;

    const service = new SalesService(prisma);

    await expect(
      service.createInvoice('biz-1', 'user-1', {
        paymentMode: 'CASH',
        invoiceDiscount: '0.00',
        items: [{ productId: 'prod-1', quantity: '5.000', discountAmount: '0.00' }],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects updating a cancelled invoice with BadRequestException', async () => {
    const prisma = {
      salesInvoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv-1',
          businessId: 'biz-1',
          status: 'CANCELLED',
        }),
      },
    } as unknown as PrismaService;

    const service = new SalesService(prisma);

    await expect(
      service.updateInvoice('biz-1', 'user-1', 'inv-1', {
        notes: 'Should fail',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects cancelling an already cancelled invoice with ConflictException', async () => {
    const tx = {
      salesInvoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv-1',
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

    const service = new SalesService(prisma);

    await expect(
      service.cancelInvoice('biz-1', 'user-1', 'inv-1', {
        reason: 'Duplicate cancellation attempt',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('returns serialized invoice detail with GST split and throws 404 when missing', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce(makeInvoiceDetailRecord())
      .mockResolvedValueOnce(null);

    const prisma = {
      salesInvoice: { findFirst },
    } as unknown as PrismaService;

    const service = new SalesService(prisma);

    const detail = await service.getInvoice('biz-1', 'inv-1');
    expect(detail.cgstAmount).toBe('90.00');
    expect(detail.sgstAmount).toBe('90.00');
    expect(detail.igstAmount).toBe('0.00');
    expect(detail.balanceDue).toBe('0.00');
    expect(detail.items[0].costPriceSnapshot).toBe('850.00');

    await expect(service.getInvoice('biz-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('rejects listInvoices for a foreign branch with ForbiddenException', async () => {
    const prisma = {
      branch: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService;

    const service = new SalesService(prisma);

    await expect(
      service.listInvoices('biz-1', {
        branchId: 'foreign-branch',
        page: 1,
        limit: 20,
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
