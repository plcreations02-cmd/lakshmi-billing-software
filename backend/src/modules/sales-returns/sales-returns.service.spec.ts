import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import { SalesReturnsService } from './sales-returns.service';

describe('SalesReturnsService (unit)', () => {
  const ownerUser: AuthenticatedUser = {
    userId: 'user-owner',
    email: 'owner@test.in',
    businessId: 'biz-1',
    roleId: 'role-owner',
    roleName: 'OWNER',
  };

  const staffUser: AuthenticatedUser = {
    userId: 'user-staff',
    email: 'staff@test.in',
    businessId: 'biz-1',
    roleId: 'role-staff',
    roleName: 'BILLING_STAFF',
  };

  function createMockPrisma() {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'inv-1' }]),
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
      },
      salesInvoice: {
        findFirst: jest.fn(),
      },
      warehouse: {
        findFirst: jest.fn(),
      },
      salesReturnItem: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      documentSequence: {
        upsert: jest.fn(),
      },
      salesReturn: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      inventoryBalance: {
        upsert: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        aggregate: jest.fn(),
      },
      product: {
        update: jest.fn(),
      },
      inventoryMovement: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      paymentTransaction: {
        create: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      party: {
        update: jest.fn(),
      },
      auditLog: {
        create: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    const prisma = {
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      role: {
        findUnique: jest.fn().mockResolvedValue({ permissions: { sales: true } }),
      },
      branch: {
        findFirst: jest.fn(),
      },
      salesReturn: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
      },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    };

    return { prisma: prisma as unknown as PrismaService, rawPrisma: prisma, tx };
  }

  it('blocks BILLING_STAFF from creating a return with autoApprove: true', async () => {
    const { prisma } = createMockPrisma();
    const service = new SalesReturnsService(prisma);

    await expect(
      service.createReturn('biz-1', staffUser, {
        originalInvoiceId: 'inv-1',
        reason: 'DEFECTIVE',
        settlementType: 'CUSTOMER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalInvoiceItemId: 'item-1',
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('rejects return creation when idempotency key is reused with different payload', async () => {
    const { prisma, rawPrisma } = createMockPrisma();
    rawPrisma.idempotencyKey.findUnique.mockResolvedValue({
      requestHash: 'different-hash',
      expiresAt: new Date(Date.now() + 60_000),
      responseBody: { id: 'ret-1' },
    });

    const service = new SalesReturnsService(prisma);

    await expect(
      service.createReturn(
        'biz-1',
        ownerUser,
        {
          originalInvoiceId: 'inv-1',
          reason: 'DAMAGED',
          settlementType: 'CUSTOMER_CREDIT',
          autoApprove: false,
          items: [
            {
              originalInvoiceItemId: 'item-1',
              quantity: '1.000',
              condition: 'DAMAGED',
            },
          ],
        },
        'idem-key-1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects return creation for a cancelled original invoice', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.salesInvoice.findFirst.mockResolvedValue({
      id: 'inv-1',
      invoiceNumber: 'INV-2026-27-0001',
      status: 'CANCELLED',
      business: { id: 'biz-1', stateCode: '29' },
      customer: { id: 'cust-1', stateCode: '29' },
      items: [],
    });

    const service = new SalesReturnsService(prisma);

    await expect(
      service.createReturn('biz-1', ownerUser, {
        originalInvoiceId: 'inv-1',
        reason: 'OTHER',
        settlementType: 'CUSTOMER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalInvoiceItemId: 'item-1',
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects over-returning when combined with previously returned quantity', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.salesInvoice.findFirst.mockResolvedValue({
      id: 'inv-1',
      branchId: 'br-1',
      warehouseId: 'wh-1',
      customerId: 'cust-1',
      invoiceNumber: 'INV-2026-27-0001',
      status: 'PAID',
      subtotal: new Prisma.Decimal('200.00'),
      discountAmount: new Prisma.Decimal('0.00'),
      taxAmount: new Prisma.Decimal('0.00'),
      totalAmount: new Prisma.Decimal('200.00'),
      business: { id: 'biz-1', stateCode: '29' },
      customer: { id: 'cust-1', stateCode: '29' },
      items: [
        {
          id: 'item-1',
          productId: 'prod-1',
          quantity: new Prisma.Decimal('2.000'),
          unitPrice: new Prisma.Decimal('100.00'),
          discountAmount: new Prisma.Decimal('0.00'),
          taxRate: new Prisma.Decimal('0.00'),
          taxAmount: new Prisma.Decimal('0.00'),
          lineTotal: new Prisma.Decimal('200.00'),
          costPriceSnapshot: new Prisma.Decimal('60.00'),
          product: { id: 'prod-1', name: 'Rice Bag', sku: 'RICE-1' },
        },
      ],
    });
    tx.warehouse.findFirst.mockResolvedValue({ id: 'wh-1' });
    tx.salesReturnItem.findMany.mockResolvedValue([
      {
        originalInvoiceItemId: 'item-1',
        quantity: new Prisma.Decimal('1.500'),
      },
    ]);

    const service = new SalesReturnsService(prisma);

    await expect(
      service.createReturn('biz-1', ownerUser, {
        originalInvoiceId: 'inv-1',
        reason: 'DEFECTIVE',
        settlementType: 'CUSTOMER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalInvoiceItemId: 'item-1',
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when approving a non-existent return', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.salesReturn.findFirst.mockResolvedValue(null);

    const service = new SalesReturnsService(prisma);

    await expect(
      service.approveReturn('biz-1', ownerUser, 'missing-id'),
    ).rejects.toThrow(NotFoundException);
  });

  it('throws ConflictException when approving an already approved return', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.salesReturn.findFirst
      .mockResolvedValueOnce({ id: 'ret-1', originalInvoiceId: 'inv-1' })
      .mockResolvedValueOnce({
        id: 'ret-1',
        originalInvoiceId: 'inv-1',
        status: 'APPROVED',
        items: [],
      });

    const service = new SalesReturnsService(prisma);

    await expect(
      service.approveReturn('biz-1', ownerUser, 'ret-1'),
    ).rejects.toThrow(ConflictException);
  });

  it('throws ConflictException when cancelling an already cancelled return', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.salesReturn.findFirst.mockResolvedValue({
      id: 'ret-1',
      originalInvoiceId: 'inv-1',
      status: 'CANCELLED',
      items: [],
    });

    const service = new SalesReturnsService(prisma);

    await expect(
      service.cancelReturn('biz-1', ownerUser, 'ret-1', {
        reason: 'Duplicate cancellation attempt',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws BadRequestException when updating a non-pending return', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.salesReturn.findFirst.mockResolvedValue({
      id: 'ret-1',
      status: 'APPROVED',
      creditNoteNumber: 'CN-2026-27-0001',
    });

    const service = new SalesReturnsService(prisma);

    await expect(
      service.updateReturn('biz-1', ownerUser.userId, 'ret-1', {
        notes: 'Attempt edit after approval',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
