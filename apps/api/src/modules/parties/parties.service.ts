import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Party, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreatePartyInput,
  ListPartiesQuery,
  UpdatePartyInput,
} from './parties.schemas';

type PartyWithCounts = Party & {
  _count?: {
    salesInvoices: number;
    purchaseBills: number;
    paymentTransactions: number;
  };
};

export interface SerializedParty {
  id: string;
  businessId: string;
  branchId: string | null;
  type: Party['type'];
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  stateCode: string | null;
  address: string | null;
  openingBalance: string;
  currentBalance: string;
  creditLimit: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  _count?: {
    salesInvoices: number;
    purchaseBills: number;
    paymentTransactions: number;
  };
}

function formatDecimal(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function formatNullableDecimal(
  value: Prisma.Decimal | number | string | null | undefined,
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return formatDecimal(value);
}

function serializeParty(party: PartyWithCounts): SerializedParty {
  const serialized: SerializedParty = {
    id: party.id,
    businessId: party.businessId,
    branchId: party.branchId,
    type: party.type,
    name: party.name,
    phone: party.phone,
    email: party.email,
    gstin: party.gstin,
    stateCode: party.stateCode,
    address: party.address,
    openingBalance: formatDecimal(party.openingBalance),
    currentBalance: formatDecimal(party.currentBalance),
    creditLimit: formatNullableDecimal(party.creditLimit),
    isActive: party.isActive,
    createdAt: party.createdAt,
    updatedAt: party.updatedAt,
  };

  if (party._count) {
    serialized._count = party._count;
  }

  return serialized;
}

@Injectable()
export class PartiesService {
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

  async listParties(businessId: string, query: ListPartiesQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.PartyWhereInput = {
      businessId,
    };

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.type === 'CUSTOMER') {
      where.type = { in: ['CUSTOMER', 'BOTH'] };
    } else if (query.type === 'SUPPLIER') {
      where.type = { in: ['SUPPLIER', 'BOTH'] };
    } else if (query.type === 'BOTH') {
      where.type = 'BOTH';
    }

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { gstin: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [items, total] = await Promise.all([
      this.prisma.party.findMany({
        where,
        skip,
        take: query.limit,
        orderBy: [{ name: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.party.count({ where }),
    ]);

    return {
      items: items.map(serializeParty),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async getParty(businessId: string, partyId: string): Promise<SerializedParty> {
    const party = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
      include: {
        _count: {
          select: {
            salesInvoices: true,
            purchaseBills: true,
            paymentTransactions: true,
          },
        },
      },
    });

    if (!party) {
      throw new NotFoundException('Party not found');
    }

    return serializeParty(party);
  }

  async createParty(
    businessId: string,
    actorUserId: string,
    input: CreatePartyInput,
  ): Promise<SerializedParty> {
    if (input.branchId) {
      await this.verifyBranchOwnership(businessId, input.branchId);
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const party = await tx.party.create({
        data: {
          businessId,
          branchId: input.branchId ?? null,
          type: input.type,
          name: input.name,
          phone: input.phone ?? null,
          email: input.email ?? null,
          gstin: input.gstin ?? null,
          stateCode: input.stateCode ?? null,
          address: input.address ?? null,
          openingBalance: input.openingBalance,
          currentBalance: input.openingBalance,
          creditLimit: input.creditLimit ?? null,
          isActive: input.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PARTY_CREATED',
          entityType: 'Party',
          entityId: party.id,
          payload: {
            type: party.type,
            name: party.name,
            openingBalance: formatDecimal(party.openingBalance),
          },
        },
      });

      return party;
    });

    return serializeParty(created);
  }

  async updateParty(
    businessId: string,
    actorUserId: string,
    partyId: string,
    input: UpdatePartyInput,
  ): Promise<SerializedParty> {
    const existing = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
    });

    if (!existing) {
      throw new NotFoundException('Party not found');
    }

    if (input.branchId) {
      await this.verifyBranchOwnership(businessId, input.branchId);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.PartyUncheckedUpdateInput = {};

      if (input.type !== undefined) data.type = input.type;
      if (input.name !== undefined) data.name = input.name;
      if (input.phone !== undefined) data.phone = input.phone;
      if (input.email !== undefined) data.email = input.email;
      if (input.gstin !== undefined) data.gstin = input.gstin;
      if (input.stateCode !== undefined) data.stateCode = input.stateCode;
      if (input.address !== undefined) data.address = input.address;
      if (input.branchId !== undefined) data.branchId = input.branchId;
      if (input.creditLimit !== undefined) data.creditLimit = input.creditLimit;
      if (input.isActive !== undefined) data.isActive = input.isActive;

      if (input.openingBalance !== undefined) {
        const oldOpening = new Prisma.Decimal(existing.openingBalance);
        const newOpening = new Prisma.Decimal(input.openingBalance);
        const delta = newOpening.minus(oldOpening);
        const adjustedCurrent = new Prisma.Decimal(existing.currentBalance).plus(
          delta,
        );

        data.openingBalance = newOpening;
        data.currentBalance = adjustedCurrent;
      }

      const party = await tx.party.update({
        where: { id: partyId },
        data,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PARTY_UPDATED',
          entityType: 'Party',
          entityId: party.id,
          payload: {
            updatedFields: Object.keys(input).filter(
              (key) => input[key as keyof UpdatePartyInput] !== undefined,
            ),
          },
        },
      });

      return party;
    });

    return serializeParty(updated);
  }

  async deleteParty(
    businessId: string,
    actorUserId: string,
    partyId: string,
  ): Promise<{ id: string; deleted: boolean }> {
    const existing = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
      include: {
        _count: {
          select: {
            salesInvoices: true,
            purchaseBills: true,
            paymentTransactions: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Party not found');
    }

    const totalTransactions =
      existing._count.salesInvoices +
      existing._count.purchaseBills +
      existing._count.paymentTransactions;

    if (totalTransactions > 0) {
      throw new ConflictException(
        'Cannot delete party with existing financial transactions',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.party.delete({
        where: { id: partyId },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PARTY_DELETED',
          entityType: 'Party',
          entityId: partyId,
          payload: {
            name: existing.name,
            type: existing.type,
          },
        },
      });
    });

    return { id: partyId, deleted: true };
  }
}
