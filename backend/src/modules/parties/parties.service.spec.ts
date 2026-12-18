import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PartiesService } from './parties.service';

function makePartyRecord(overrides: Partial<Record<string, unknown>> = {}) {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    id: 'party-1',
    businessId: 'biz-1',
    branchId: null,
    type: 'CUSTOMER',
    name: 'Lakshmi Customer',
    phone: '9876543210',
    email: 'customer@example.com',
    gstin: '29ABCDE1234F1Z5',
    stateCode: '29',
    address: 'Bengaluru',
    openingBalance: new Prisma.Decimal('100.50'),
    currentBalance: new Prisma.Decimal('100.50'),
    creditLimit: new Prisma.Decimal('5000.00'),
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('PartiesService', () => {
  it('lists parties with CUSTOMER filter including BOTH, search, pagination, and decimal serialization', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([makePartyRecord(), makePartyRecord({ id: 'party-2', type: 'BOTH' })]);
    const count = jest.fn().mockResolvedValue(2);
    const branchFindFirst = jest.fn().mockResolvedValue({ id: 'branch-1' });

    const prisma = {
      branch: { findFirst: branchFindFirst },
      party: { findMany, count },
    } as unknown as PrismaService;

    const service = new PartiesService(prisma);
    const result = await service.listParties('biz-1', {
      type: 'CUSTOMER',
      search: 'Lakshmi',
      branchId: 'branch-1',
      isActive: true,
      page: 1,
      limit: 20,
    });

    expect(branchFindFirst).toHaveBeenCalledWith({
      where: { id: 'branch-1', businessId: 'biz-1' },
      select: { id: true },
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: 'biz-1',
          branchId: 'branch-1',
          type: { in: ['CUSTOMER', 'BOTH'] },
          isActive: true,
          OR: expect.any(Array),
        }),
        skip: 0,
        take: 20,
      }),
    );

    expect(result.total).toBe(2);
    expect(result.totalPages).toBe(1);
    expect(result.items[0].openingBalance).toBe('100.50');
    expect(result.items[0].currentBalance).toBe('100.50');
    expect(result.items[0].creditLimit).toBe('5000.00');
  });

  it('throws ForbiddenException when listing parties for a branch outside business', async () => {
    const prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;

    const service = new PartiesService(prisma);

    await expect(
      service.listParties('biz-1', {
        branchId: 'foreign-branch',
        page: 1,
        limit: 20,
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('gets party with transaction counts and throws NotFoundException when missing', async () => {
    const findFirst = jest
      .fn()
      .mockResolvedValueOnce({
        ...makePartyRecord(),
        _count: {
          salesInvoices: 1,
          purchaseBills: 0,
          paymentTransactions: 2,
        },
      })
      .mockResolvedValueOnce(null);

    const prisma = { party: { findFirst } } as unknown as PrismaService;
    const service = new PartiesService(prisma);

    const party = await service.getParty('biz-1', 'party-1');
    expect(party.id).toBe('party-1');
    expect(party._count).toEqual({
      salesInvoices: 1,
      purchaseBills: 0,
      paymentTransactions: 2,
    });

    await expect(service.getParty('biz-1', 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('creates party with openingBalance mirrored to currentBalance and writes AuditLog', async () => {
    const partyCreate = jest.fn().mockResolvedValue(
      makePartyRecord({
        openingBalance: new Prisma.Decimal('250.75'),
        currentBalance: new Prisma.Decimal('250.75'),
      }),
    );
    const auditCreate = jest.fn().mockResolvedValue({ id: 'audit-1' });
    const $transaction = jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        party: { create: partyCreate },
        auditLog: { create: auditCreate },
      }),
    );

    const prisma = {
      branch: { findFirst: jest.fn().mockResolvedValue({ id: 'branch-1' }) },
      $transaction,
    } as unknown as PrismaService;

    const service = new PartiesService(prisma);
    const created = await service.createParty('biz-1', 'user-1', {
      type: 'CUSTOMER',
      name: 'Lakshmi Customer',
      branchId: 'branch-1',
      openingBalance: '250.75',
      isActive: true,
    });

    expect(partyCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: 'biz-1',
        branchId: 'branch-1',
        openingBalance: '250.75',
        currentBalance: '250.75',
      }),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: 'biz-1',
        actorUserId: 'user-1',
        action: 'PARTY_CREATED',
        entityType: 'Party',
        entityId: 'party-1',
      }),
    });
    expect(created.openingBalance).toBe('250.75');
    expect(created.currentBalance).toBe('250.75');
  });

  it('updates openingBalance and adjusts currentBalance by delta', async () => {
    const existing = makePartyRecord({
      openingBalance: new Prisma.Decimal('100.00'),
      currentBalance: new Prisma.Decimal('350.00'),
    });
    const partyUpdate = jest.fn().mockResolvedValue(
      makePartyRecord({
        openingBalance: new Prisma.Decimal('150.00'),
        currentBalance: new Prisma.Decimal('400.00'),
      }),
    );
    const auditCreate = jest.fn().mockResolvedValue({ id: 'audit-2' });

    const prisma = {
      party: { findFirst: jest.fn().mockResolvedValue(existing) },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          party: { update: partyUpdate },
          auditLog: { create: auditCreate },
        }),
      ),
    } as unknown as PrismaService;

    const service = new PartiesService(prisma);
    const updated = await service.updateParty('biz-1', 'user-1', 'party-1', {
      openingBalance: '150.00',
    });

    expect(partyUpdate).toHaveBeenCalledWith({
      where: { id: 'party-1' },
      data: expect.objectContaining({
        openingBalance: new Prisma.Decimal('150.00'),
        currentBalance: new Prisma.Decimal('400.00'),
      }),
    });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PARTY_UPDATED',
        entityType: 'Party',
        entityId: 'party-1',
      }),
    });
    expect(updated.currentBalance).toBe('400.00');
  });

  it('blocks deletion with ConflictException when financial transactions exist', async () => {
    const prisma = {
      party: {
        findFirst: jest.fn().mockResolvedValue({
          ...makePartyRecord(),
          _count: {
            salesInvoices: 1,
            purchaseBills: 0,
            paymentTransactions: 0,
          },
        }),
      },
    } as unknown as PrismaService;

    const service = new PartiesService(prisma);
    await expect(
      service.deleteParty('biz-1', 'user-1', 'party-1'),
    ).rejects.toThrow(ConflictException);
  });

  it('deletes party without transactions and logs PARTY_DELETED', async () => {
    const partyDelete = jest.fn().mockResolvedValue(makePartyRecord());
    const auditCreate = jest.fn().mockResolvedValue({ id: 'audit-3' });

    const prisma = {
      party: {
        findFirst: jest.fn().mockResolvedValue({
          ...makePartyRecord(),
          _count: {
            salesInvoices: 0,
            purchaseBills: 0,
            paymentTransactions: 0,
          },
        }),
      },
      $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          party: { delete: partyDelete },
          auditLog: { create: auditCreate },
        }),
      ),
    } as unknown as PrismaService;

    const service = new PartiesService(prisma);
    const result = await service.deleteParty('biz-1', 'user-1', 'party-1');

    expect(result).toEqual({ id: 'party-1', deleted: true });
    expect(partyDelete).toHaveBeenCalledWith({ where: { id: 'party-1' } });
    expect(auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PARTY_DELETED',
        entityType: 'Party',
        entityId: 'party-1',
      }),
    });
  });
});
