import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from './payments.service';

function makePaymentDetailRecord(
  overrides: Partial<Record<string, unknown>> = {},
) {
  const now = new Date('2026-05-10T10:00:00.000Z');
  return {
    id: 'pay-1',
    businessId: 'biz-1',
    branchId: 'branch-1',
    partyId: 'party-1',
    salesInvoiceId: 'inv-1',
    purchaseBillId: null,
    referenceNumber: 'RCPT-2026-27-0001',
    direction: 'IN',
    mode: 'UPI',
    status: 'POSTED',
    amount: new Prisma.Decimal('1000.00'),
    unallocatedAmount: new Prisma.Decimal('200.00'),
    paidAt: now,
    notes: 'UPI settlement',
    cancelledAt: null,
    cancellationReason: null,
    createdByUserId: 'user-1',
    createdAt: now,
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
    party: {
      id: 'party-1',
      type: 'CUSTOMER',
      name: 'Ramesh Traders',
      phone: '9876543210',
      email: null,
      gstin: null,
      stateCode: '29',
      address: null,
      currentBalance: new Prisma.Decimal('500.00'),
    },
    allocations: [
      {
        id: 'alloc-1',
        businessId: 'biz-1',
        paymentId: 'pay-1',
        salesInvoiceId: 'inv-1',
        purchaseBillId: null,
        allocatedAmount: new Prisma.Decimal('800.00'),
        createdAt: now,
        salesInvoice: {
          id: 'inv-1',
          invoiceNumber: 'INV-2026-27-0001',
          issuedAt: now,
          totalAmount: new Prisma.Decimal('800.00'),
          paidAmount: new Prisma.Decimal('800.00'),
          status: 'PAID',
        },
        purchaseBill: null,
      },
    ],
    ...overrides,
  };
}

describe('PaymentsService', () => {
  it('throws 409 Conflict when idempotency key is reused with a different receipt payload', async () => {
    const findUnique = jest.fn().mockResolvedValueOnce({
      id: 'idem-1',
      businessId: 'biz-1',
      key: 'rcpt-key-1',
      requestHash: 'different-hash',
      responseStatus: 201,
      responseBody: { id: 'pay-cached' },
      expiresAt: new Date(Date.now() + 60_000),
    });

    const prismaMock = {
      idempotencyKey: { findUnique },
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    await expect(
      service.createReceipt(
        'biz-1',
        'user-1',
        {
          partyId: 'party-1',
          mode: 'UPI',
          amount: '1000.00',
          allocations: [],
        },
        'rcpt-key-1',
      ),
    ).rejects.toThrow(ConflictException);
  });

  it('rejects receipt when selected party is a SUPPLIER only', async () => {
    const txMock = {
      business: { findUnique: jest.fn().mockResolvedValue({ id: 'biz-1' }) },
      branch: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'branch-1', code: 'MAIN', name: 'Main' }),
      },
      party: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'sup-1',
          businessId: 'biz-1',
          type: 'SUPPLIER',
        }),
      },
    };

    const prismaMock = {
      $transaction: jest.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
        cb(txMock),
      ),
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    await expect(
      service.createReceipt('biz-1', 'user-1', {
        partyId: 'sup-1',
        mode: 'CASH',
        amount: '500.00',
        allocations: [],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects payout when selected party is a CUSTOMER only', async () => {
    const txMock = {
      business: { findUnique: jest.fn().mockResolvedValue({ id: 'biz-1' }) },
      branch: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'branch-1', code: 'MAIN', name: 'Main' }),
      },
      party: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'cust-1',
          businessId: 'biz-1',
          type: 'CUSTOMER',
        }),
      },
    };

    const prismaMock = {
      $transaction: jest.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
        cb(txMock),
      ),
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    await expect(
      service.createPayout('biz-1', 'user-1', {
        partyId: 'cust-1',
        mode: 'BANK_TRANSFER',
        amount: '500.00',
        allocations: [],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws 403 Forbidden when listing payments for a branch outside business scope', async () => {
    const prismaMock = {
      branch: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    await expect(
      service.listPayments('biz-1', {
        branchId: 'other-branch',
        page: 1,
        limit: 20,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws 404 NotFound when getting a payment outside business scope', async () => {
    const prismaMock = {
      paymentTransaction: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    await expect(service.getPayment('biz-1', 'missing-pay')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('throws 409 Conflict when cancelling an already cancelled payment', async () => {
    const txMock = {
      paymentTransaction: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'pay-1',
          businessId: 'biz-1',
          status: 'CANCELLED',
          allocations: [],
        }),
      },
    };

    const prismaMock = {
      $transaction: jest.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
        cb(txMock),
      ),
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    await expect(
      service.cancelPayment('biz-1', 'user-1', 'pay-1', {
        reason: 'Duplicate cancellation',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('reverses allocations, preserves cancelled invoice status, restores party balance, and writes audit log on cancelPayment', async () => {
    const invoiceUpdate = jest.fn().mockResolvedValue({});
    const partyUpdate = jest.fn().mockResolvedValue({});
    const paymentUpdate = jest.fn().mockResolvedValue(
      makePaymentDetailRecord({
        status: 'CANCELLED',
        cancelledAt: new Date('2026-05-11T10:00:00.000Z'),
        cancellationReason: 'Entered in error',
      }),
    );
    const auditCreate = jest.fn().mockResolvedValue({});

    const txMock = {
      paymentTransaction: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'pay-1',
          businessId: 'biz-1',
          partyId: 'party-1',
          referenceNumber: 'RCPT-2026-27-0001',
          direction: 'IN',
          status: 'POSTED',
          amount: new Prisma.Decimal('1000.00'),
          allocations: [
            {
              id: 'alloc-1',
              salesInvoiceId: 'inv-1',
              purchaseBillId: null,
              allocatedAmount: new Prisma.Decimal('800.00'),
            },
          ],
        }),
        update: paymentUpdate,
      },
      salesInvoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'inv-1',
          businessId: 'biz-1',
          totalAmount: new Prisma.Decimal('800.00'),
          paidAmount: new Prisma.Decimal('800.00'),
          status: 'CANCELLED',
        }),
        update: invoiceUpdate,
      },
      party: {
        update: partyUpdate,
      },
      auditLog: {
        create: auditCreate,
      },
    };

    const prismaMock = {
      $transaction: jest.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
        cb(txMock),
      ),
    } as unknown as PrismaService;

    const service = new PaymentsService(prismaMock);

    const result = await service.cancelPayment('biz-1', 'user-1', 'pay-1', {
      reason: 'Entered in error',
    });

    expect(result.status).toBe('CANCELLED');
    expect(result.cancellationReason).toBe('Entered in error');
    expect(invoiceUpdate).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: {
        paidAmount: new Prisma.Decimal(0),
        status: 'CANCELLED',
      },
    });
    expect(partyUpdate).toHaveBeenCalledWith({
      where: { id: 'party-1' },
      data: {
        currentBalance: {
          increment: new Prisma.Decimal('1000.00'),
        },
      },
    });
    expect(auditCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'PAYMENT_CANCELLED',
          entityType: 'PaymentTransaction',
          entityId: 'pay-1',
        }),
      }),
    );
  });
});
