import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import { PurchaseReturnsService } from './purchase-returns.service';

describe('PurchaseReturnsService (unit)', () => {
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
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'bill-1' }]),
      idempotencyKey: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
      },
      purchaseBill: {
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      warehouse: {
        findFirst: jest.fn(),
      },
      purchaseReturnItem: {
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn(),
      },
      documentSequence: {
        upsert: jest.fn(),
      },
      purchaseReturn: {
        create: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
      purchaseReturnCreditApplication: {
        create: jest.fn(),
      },
      inventoryBalance: {
        findUnique: jest.fn(),
        upsert: jest.fn(),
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
        findUnique: jest
          .fn()
          .mockResolvedValue({ permissions: { purchases: true } }),
      },
      branch: {
        findFirst: jest.fn(),
      },
      purchaseReturn: {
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
    const service = new PurchaseReturnsService(prisma);

    await expect(
      service.createReturn('biz-1', staffUser, {
        originalBillId: 'bill-1',
        reason: 'DEFECTIVE',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalBillItemId: 'item-1',
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws 409 Conflict when idempotency key is reused with different payload', async () => {
    const { prisma, rawPrisma } = createMockPrisma();
    rawPrisma.idempotencyKey.findUnique.mockResolvedValue({
      requestHash: 'different-hash',
      responseBody: { id: 'existing' },
      expiresAt: new Date(Date.now() + 60_000),
    });

    const service = new PurchaseReturnsService(prisma);

    await expect(
      service.createReturn(
        'biz-1',
        ownerUser,
        {
          originalBillId: 'bill-1',
          reason: 'DEFECTIVE',
          settlementType: 'SUPPLIER_CREDIT',
          autoApprove: false,
          items: [
            {
              originalBillItemId: 'item-1',
              quantity: '1.000',
              condition: 'SALEABLE',
            },
          ],
        },
        'idem-1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('throws 400 when approving SALEABLE return with insufficient warehouse stock', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.purchaseReturn.findFirst.mockResolvedValue({
      id: 'pret-1',
      businessId: 'biz-1',
      branchId: 'br-1',
      warehouseId: 'wh-1',
      originalBillId: 'bill-1',
      supplierId: 'sup-1',
      debitNoteNumber: 'DN-2026-27-0001',
      status: 'PENDING',
      settlementType: 'SUPPLIER_CREDIT',
      refundMode: null,
      refundAmount: new Prisma.Decimal('0.00'),
      creditAmount: new Prisma.Decimal('100.00'),
      items: [
        {
          id: 'pri-1',
          productId: 'prod-1',
          quantity: new Prisma.Decimal('5.000'),
          costPriceSnapshot: new Prisma.Decimal('100.00'),
          batchNumber: 'DEFAULT',
          condition: 'SALEABLE',
          originalBillItem: { batchNumber: 'DEFAULT' },
          product: { id: 'prod-1', name: 'Test Item', sku: 'SKU-1' },
        },
      ],
    });
    tx.inventoryBalance.findUnique.mockResolvedValue({
      id: 'bal-1',
      batchNumber: 'DEFAULT',
      quantity: new Prisma.Decimal('2.000'),
    });

    const service = new PurchaseReturnsService(prisma);

    await expect(
      service.approveReturn('biz-1', ownerUser, 'pret-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws 404 when purchase return is not found on getReturn', async () => {
    const { prisma, rawPrisma } = createMockPrisma();
    rawPrisma.purchaseReturn.findFirst.mockResolvedValue(null);

    const service = new PurchaseReturnsService(prisma);

    await expect(service.getReturn('biz-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('throws 400 when applying supplier credit exceeds remainingCreditAmount', async () => {
    const { prisma, tx } = createMockPrisma();
    tx.purchaseReturn.findFirst.mockResolvedValue({
      id: 'pret-1',
      businessId: 'biz-1',
      supplierId: 'sup-1',
      status: 'APPROVED',
      settlementType: 'SUPPLIER_CREDIT',
      remainingCreditAmount: new Prisma.Decimal('100.00'),
    });

    const service = new PurchaseReturnsService(prisma);

    await expect(
      service.applySupplierCredit('biz-1', ownerUser, 'pret-1', {
        purchaseBillId: 'bill-2',
        amount: '150.00',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
