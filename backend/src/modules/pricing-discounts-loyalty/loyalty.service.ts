import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LoyaltyEarnTrigger, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  calculateLoyaltyEarnPoints,
  calculateProportionalReturnPointsReversal,
  DecimalInput,
  isEarnTriggerSatisfied,
  toDecimal,
  validateLoyaltyRedemptionLimits,
} from './pdl.math';
import {
  AdjustLoyaltyPointsInput,
  ListLoyaltyCustomersQuery,
  ListLoyaltyTransactionsQuery,
  UpdateLoyaltySettingInput,
} from './pdl.schemas';

const ZERO = new Prisma.Decimal(0);

function serializeMoney(val: Prisma.Decimal | string | number | null | undefined): string {
  if (val === null || val === undefined) {
    return '0.00';
  }
  return new Prisma.Decimal(val).toFixed(2);
}

function serializeRate(val: Prisma.Decimal | string | number | null | undefined): string {
  if (val === null || val === undefined) {
    return '1.0000';
  }
  return new Prisma.Decimal(val).toFixed(4);
}

@Injectable()
export class LoyaltyService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(businessId: string) {
    const existing = await this.prisma.loyaltySetting.findUnique({
      where: { businessId },
    });

    if (!existing) {
      return {
        businessId,
        isEnabled: false,
        earnAmountPerPoint: '100.00',
        pointsPerUnit: 1,
        pointValueInCurrency: '1.0000',
        minRedemptionPoints: 10,
        maxRedemptionPerInvoicePoints: null,
        maxRedemptionPercentOfInvoice: null,
        pointsExpiryDays: null,
        earnTrigger: 'PAID_ONLY' as LoyaltyEarnTrigger,
      };
    }

    return {
      ...existing,
      earnAmountPerPoint: serializeMoney(existing.earnAmountPerPoint),
      pointValueInCurrency: serializeRate(existing.pointValueInCurrency),
      maxRedemptionPercentOfInvoice:
        existing.maxRedemptionPercentOfInvoice !== null
          ? serializeMoney(existing.maxRedemptionPercentOfInvoice)
          : null,
    };
  }

  async updateSettings(
    businessId: string,
    actorUserId: string,
    input: UpdateLoyaltySettingInput,
  ) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.loyaltySetting.upsert({
        where: { businessId },
        create: {
          businessId,
          isEnabled: input.isEnabled ?? false,
          earnAmountPerPoint: new Prisma.Decimal(
            input.earnAmountPerPoint ?? '100.00',
          ),
          pointsPerUnit: input.pointsPerUnit ?? 1,
          pointValueInCurrency: new Prisma.Decimal(
            input.pointValueInCurrency ?? '1.0000',
          ),
          minRedemptionPoints: input.minRedemptionPoints ?? 10,
          maxRedemptionPerInvoicePoints:
            input.maxRedemptionPerInvoicePoints ?? null,
          maxRedemptionPercentOfInvoice:
            input.maxRedemptionPercentOfInvoice !== undefined &&
            input.maxRedemptionPercentOfInvoice !== null
              ? new Prisma.Decimal(input.maxRedemptionPercentOfInvoice)
              : null,
          pointsExpiryDays: input.pointsExpiryDays ?? null,
          earnTrigger: input.earnTrigger ?? 'PAID_ONLY',
          updatedByUserId: actorUserId,
        },
        update: {
          isEnabled: input.isEnabled,
          earnAmountPerPoint:
            input.earnAmountPerPoint !== undefined
              ? new Prisma.Decimal(input.earnAmountPerPoint)
              : undefined,
          pointsPerUnit: input.pointsPerUnit,
          pointValueInCurrency:
            input.pointValueInCurrency !== undefined
              ? new Prisma.Decimal(input.pointValueInCurrency)
              : undefined,
          minRedemptionPoints: input.minRedemptionPoints,
          maxRedemptionPerInvoicePoints: input.maxRedemptionPerInvoicePoints,
          maxRedemptionPercentOfInvoice:
            input.maxRedemptionPercentOfInvoice !== undefined
              ? input.maxRedemptionPercentOfInvoice !== null
                ? new Prisma.Decimal(input.maxRedemptionPercentOfInvoice)
                : null
              : undefined,
          pointsExpiryDays: input.pointsExpiryDays,
          earnTrigger: input.earnTrigger,
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'LOYALTY_SETTINGS_UPDATED',
          entityType: 'LoyaltySetting',
          entityId: record.id,
          payload: {
            isEnabled: record.isEnabled,
            earnTrigger: record.earnTrigger,
            earnAmountPerPoint: serializeMoney(record.earnAmountPerPoint),
            pointsPerUnit: record.pointsPerUnit,
          },
        },
      });

      return record;
    });

    return {
      ...updated,
      earnAmountPerPoint: serializeMoney(updated.earnAmountPerPoint),
      pointValueInCurrency: serializeRate(updated.pointValueInCurrency),
      maxRedemptionPercentOfInvoice:
        updated.maxRedemptionPercentOfInvoice !== null
          ? serializeMoney(updated.maxRedemptionPercentOfInvoice)
          : null,
    };
  }

  async listCustomers(businessId: string, query: ListLoyaltyCustomersQuery) {
    const where: Prisma.PartyWhereInput = {
      businessId,
      type: { in: ['CUSTOMER', 'BOTH'] },
    };

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [total, items] = await Promise.all([
      this.prisma.party.count({ where }),
      this.prisma.party.findMany({
        where,
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          loyaltyPointsBalance: true,
          pricingTierId: true,
          pricingTier: {
            select: { id: true, name: true },
          },
        },
        orderBy: [{ loyaltyPointsBalance: 'desc' }, { name: 'asc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getCustomerLoyalty(businessId: string, partyId: string) {
    const party = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        loyaltyPointsBalance: true,
        pricingTierId: true,
        pricingTier: {
          select: { id: true, name: true },
        },
      },
    });
    if (!party) {
      throw new NotFoundException('Customer not found');
    }

    const transactions = await this.prisma.loyaltyTransaction.findMany({
      where: { businessId, partyId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return {
      customer: party,
      transactions: transactions.map((t) => ({
        ...t,
        monetaryValue: serializeMoney(t.monetaryValue),
      })),
    };
  }

  async listTransactions(
    businessId: string,
    query: ListLoyaltyTransactionsQuery,
  ) {
    const where: Prisma.LoyaltyTransactionWhereInput = { businessId };
    if (query.partyId) {
      where.partyId = query.partyId;
    }
    if (query.type) {
      where.type = query.type;
    }

    const skip = (query.page - 1) * query.limit;
    const [total, items] = await Promise.all([
      this.prisma.loyaltyTransaction.count({ where }),
      this.prisma.loyaltyTransaction.findMany({
        where,
        include: {
          party: {
            select: { id: true, name: true, phone: true },
          },
          salesInvoice: {
            select: { id: true, invoiceNumber: true },
          },
          salesReturn: {
            select: { id: true, creditNoteNumber: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    return {
      items: items.map((t) => ({
        ...t,
        monetaryValue: serializeMoney(t.monetaryValue),
      })),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async adjustCustomerPoints(
    businessId: string,
    actorUserId: string,
    partyId: string,
    input: AdjustLoyaltyPointsInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const party = await tx.party.findFirst({
        where: { id: partyId, businessId },
        select: { id: true, branchId: true, loyaltyPointsBalance: true },
      });
      if (!party) {
        throw new NotFoundException('Customer not found');
      }

      if (input.points < 0) {
        const required = Math.abs(input.points);
        const updated = await tx.party.updateMany({
          where: {
            id: partyId,
            businessId,
            loyaltyPointsBalance: { gte: required },
          },
          data: {
            loyaltyPointsBalance: { decrement: required },
          },
        });
        if (updated.count === 0) {
          throw new BadRequestException(
            'Adjustment would result in negative loyalty points balance',
          );
        }
      } else {
        await tx.party.update({
          where: { id: partyId },
          data: {
            loyaltyPointsBalance: { increment: input.points },
          },
        });
      }

      const refreshed = await tx.party.findUniqueOrThrow({
        where: { id: partyId },
        select: { loyaltyPointsBalance: true },
      });

      const txn = await tx.loyaltyTransaction.create({
        data: {
          businessId,
          branchId: party.branchId,
          partyId,
          type: 'MANUAL_ADJUST',
          points: input.points,
          balanceAfter: refreshed.loyaltyPointsBalance,
          monetaryValue: ZERO,
          reason: input.reason,
          createdByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'LOYALTY_POINTS_ADJUSTED',
          entityType: 'Party',
          entityId: partyId,
          payload: {
            points: input.points,
            balanceAfter: refreshed.loyaltyPointsBalance,
            reason: input.reason,
            transactionId: txn.id,
          },
        },
      });

      return {
        ...txn,
        monetaryValue: serializeMoney(txn.monetaryValue),
      };
    });
  }

  async getSummaryReport(businessId: string) {
    const [
      activeTiersCount,
      activeDiscountRulesCount,
      partyAggregate,
      earnedAggregate,
      redeemedAggregate,
      invoiceDiscountAggregate,
    ] = await Promise.all([
      this.prisma.pricingTier.count({
        where: { businessId, isActive: true },
      }),
      this.prisma.discountRule.count({
        where: { businessId, isActive: true },
      }),
      this.prisma.party.aggregate({
        where: { businessId },
        _sum: { loyaltyPointsBalance: true },
      }),
      this.prisma.loyaltyTransaction.aggregate({
        where: { businessId, type: 'EARN' },
        _sum: { points: true },
      }),
      this.prisma.loyaltyTransaction.aggregate({
        where: { businessId, type: 'REDEEM' },
        _sum: { points: true, monetaryValue: true },
      }),
      this.prisma.salesInvoice.aggregate({
        where: { businessId, status: { not: 'CANCELLED' } },
        _sum: { loyaltyDiscountAmount: true },
      }),
    ]);

    return {
      activeTiersCount,
      activeDiscountRulesCount,
      totalPointsOutstanding: partyAggregate._sum.loyaltyPointsBalance ?? 0,
      totalPointsEarned: earnedAggregate._sum.points ?? 0,
      totalPointsRedeemed: Math.abs(redeemedAggregate._sum.points ?? 0),
      totalLoyaltyDiscountAmount: serializeMoney(
        invoiceDiscountAggregate._sum.loyaltyDiscountAmount ?? ZERO,
      ),
    };
  }

  // --- Transactional Helpers for Sales, Payments & SalesReturns ---

  async redeemPointsInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      branchId?: string | null;
      partyId: string;
      salesInvoiceId: string;
      points: number;
      invoiceTotalBeforeLoyalty: DecimalInput;
      actorUserId?: string | null;
    },
  ): Promise<{
    pointsRedeemed: number;
    discountAmount: Prisma.Decimal;
    balanceAfter: number | null;
  }> {
    if (params.points <= 0) {
      return { pointsRedeemed: 0, discountAmount: ZERO, balanceAfter: null };
    }

    const idempotencyKey = `REDEEM:${params.salesInvoiceId}`;
    const existing = await tx.loyaltyTransaction.findUnique({
      where: {
        businessId_idempotencyKey: {
          businessId: params.businessId,
          idempotencyKey,
        },
      },
    });
    if (existing) {
      return {
        pointsRedeemed: Math.abs(existing.points),
        discountAmount: new Prisma.Decimal(existing.monetaryValue),
        balanceAfter: existing.balanceAfter,
      };
    }

    const setting = await tx.loyaltySetting.findUnique({
      where: { businessId: params.businessId },
    });
    const party = await tx.party.findFirst({
      where: { id: params.partyId, businessId: params.businessId },
      select: { id: true, loyaltyPointsBalance: true },
    });
    if (!party) {
      throw new NotFoundException('Customer not found');
    }

    const validation = validateLoyaltyRedemptionLimits({
      isEnabled: Boolean(setting?.isEnabled),
      pointsToRedeem: params.points,
      availableBalance: party.loyaltyPointsBalance,
      minRedemptionPoints: setting?.minRedemptionPoints ?? 10,
      maxRedemptionPerInvoicePoints: setting?.maxRedemptionPerInvoicePoints,
      maxRedemptionPercentOfInvoice: setting?.maxRedemptionPercentOfInvoice,
      pointValueInCurrency: setting?.pointValueInCurrency ?? new Prisma.Decimal(1),
      invoiceTotalBeforeLoyalty: params.invoiceTotalBeforeLoyalty,
    });

    if (!validation.valid) {
      throw new BadRequestException(validation.reason);
    }

    const updated = await tx.party.updateMany({
      where: {
        id: params.partyId,
        businessId: params.businessId,
        loyaltyPointsBalance: { gte: params.points },
      },
      data: {
        loyaltyPointsBalance: { decrement: params.points },
      },
    });

    if (updated.count === 0) {
      throw new BadRequestException('Insufficient loyalty points balance');
    }

    const refreshed = await tx.party.findUniqueOrThrow({
      where: { id: params.partyId },
      select: { loyaltyPointsBalance: true },
    });

    await tx.loyaltyTransaction.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        partyId: params.partyId,
        salesInvoiceId: params.salesInvoiceId,
        type: 'REDEEM',
        points: -params.points,
        balanceAfter: refreshed.loyaltyPointsBalance,
        monetaryValue: validation.discountAmount,
        reason: `Redeemed ${params.points} points on invoice`,
        idempotencyKey,
        createdByUserId: params.actorUserId ?? null,
      },
    });

    return {
      pointsRedeemed: params.points,
      discountAmount: validation.discountAmount,
      balanceAfter: refreshed.loyaltyPointsBalance,
    };
  }

  async awardPointsForInvoiceIfEligibleInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      branchId?: string | null;
      partyId: string;
      salesInvoiceId: string;
      eligibleAmount: DecimalInput;
      invoiceStatus: string;
      actorUserId?: string | null;
    },
  ): Promise<number> {
    const setting = await tx.loyaltySetting.findUnique({
      where: { businessId: params.businessId },
    });
    if (!setting || !setting.isEnabled) {
      return 0;
    }

    if (!isEarnTriggerSatisfied(setting.earnTrigger, params.invoiceStatus)) {
      return 0;
    }

    const idempotencyKey = `EARN:${params.salesInvoiceId}`;
    const existing = await tx.loyaltyTransaction.findUnique({
      where: {
        businessId_idempotencyKey: {
          businessId: params.businessId,
          idempotencyKey,
        },
      },
    });
    if (existing) {
      return 0;
    }

    const points = calculateLoyaltyEarnPoints(
      params.eligibleAmount,
      setting.earnAmountPerPoint,
      setting.pointsPerUnit,
    );
    if (points <= 0) {
      return 0;
    }

    const expiresAt = setting.pointsExpiryDays
      ? new Date(Date.now() + setting.pointsExpiryDays * 86400_000)
      : null;

    const updatedParty = await tx.party.update({
      where: { id: params.partyId },
      data: {
        loyaltyPointsBalance: { increment: points },
      },
      select: { loyaltyPointsBalance: true },
    });

    await tx.loyaltyTransaction.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        partyId: params.partyId,
        salesInvoiceId: params.salesInvoiceId,
        type: 'EARN',
        points,
        balanceAfter: updatedParty.loyaltyPointsBalance,
        monetaryValue: ZERO,
        reason: `Earned ${points} points from invoice`,
        idempotencyKey,
        expiresAt,
        createdByUserId: params.actorUserId ?? null,
      },
    });

    await tx.salesInvoice.update({
      where: { id: params.salesInvoiceId },
      data: { loyaltyPointsEarned: points },
    });

    return points;
  }

  async reversePointsForCancelledInvoiceInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      branchId?: string | null;
      partyId: string;
      salesInvoiceId: string;
      reason: string;
      actorUserId?: string | null;
    },
  ): Promise<void> {
    const invoice = await tx.salesInvoice.findFirst({
      where: { id: params.salesInvoiceId, businessId: params.businessId },
      select: {
        id: true,
        loyaltyPointsEarned: true,
        loyaltyPointsRedeemed: true,
      },
    });
    if (!invoice) {
      return;
    }

    if (invoice.loyaltyPointsEarned > 0) {
      const cancelEarnKey = `CANCEL_EARN:${params.salesInvoiceId}`;
      const existingEarnRev = await tx.loyaltyTransaction.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId: params.businessId,
            idempotencyKey: cancelEarnKey,
          },
        },
      });
      if (!existingEarnRev) {
        const party = await tx.party.findUniqueOrThrow({
          where: { id: params.partyId },
          select: { loyaltyPointsBalance: true },
        });
        const pointsToDeduct = Math.min(
          invoice.loyaltyPointsEarned,
          Math.max(0, party.loyaltyPointsBalance),
        );
        if (pointsToDeduct > 0) {
          const updatedParty = await tx.party.update({
            where: { id: params.partyId },
            data: {
              loyaltyPointsBalance: { decrement: pointsToDeduct },
            },
            select: { loyaltyPointsBalance: true },
          });

          await tx.loyaltyTransaction.create({
            data: {
              businessId: params.businessId,
              branchId: params.branchId ?? null,
              partyId: params.partyId,
              salesInvoiceId: params.salesInvoiceId,
              type: 'REVERSAL_CANCEL',
              points: -pointsToDeduct,
              balanceAfter: updatedParty.loyaltyPointsBalance,
              monetaryValue: ZERO,
              reason: `Reversed earned points on cancelled invoice: ${params.reason}`,
              idempotencyKey: cancelEarnKey,
              createdByUserId: params.actorUserId ?? null,
            },
          });
        }
      }
    }

    if (invoice.loyaltyPointsRedeemed > 0) {
      const cancelRedeemKey = `CANCEL_REDEEM:${params.salesInvoiceId}`;
      const existingRedeemRev = await tx.loyaltyTransaction.findUnique({
        where: {
          businessId_idempotencyKey: {
            businessId: params.businessId,
            idempotencyKey: cancelRedeemKey,
          },
        },
      });
      if (!existingRedeemRev) {
        const updatedParty = await tx.party.update({
          where: { id: params.partyId },
          data: {
            loyaltyPointsBalance: { increment: invoice.loyaltyPointsRedeemed },
          },
          select: { loyaltyPointsBalance: true },
        });

        await tx.loyaltyTransaction.create({
          data: {
            businessId: params.businessId,
            branchId: params.branchId ?? null,
            partyId: params.partyId,
            salesInvoiceId: params.salesInvoiceId,
            type: 'REVERSAL_CANCEL',
            points: invoice.loyaltyPointsRedeemed,
            balanceAfter: updatedParty.loyaltyPointsBalance,
            monetaryValue: ZERO,
            reason: `Restored redeemed points on cancelled invoice: ${params.reason}`,
            idempotencyKey: cancelRedeemKey,
            createdByUserId: params.actorUserId ?? null,
          },
        });
      }
    }
  }

  async reversePointsForApprovedReturnInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      branchId?: string | null;
      partyId: string;
      salesInvoiceId: string;
      salesReturnId: string;
      returnTotalAmount: DecimalInput;
      actorUserId?: string | null;
    },
  ): Promise<number> {
    const idempotencyKey = `RETURN_EARN:${params.salesReturnId}`;
    const existing = await tx.loyaltyTransaction.findUnique({
      where: {
        businessId_idempotencyKey: {
          businessId: params.businessId,
          idempotencyKey,
        },
      },
    });
    if (existing) {
      return Math.abs(existing.points);
    }

    const invoice = await tx.salesInvoice.findFirst({
      where: { id: params.salesInvoiceId, businessId: params.businessId },
      select: {
        id: true,
        totalAmount: true,
        loyaltyPointsEarned: true,
      },
    });
    if (!invoice || invoice.loyaltyPointsEarned <= 0) {
      return 0;
    }

    const priorReturnsAgg = await tx.salesReturn.aggregate({
      where: {
        businessId: params.businessId,
        originalInvoiceId: params.salesInvoiceId,
        status: 'APPROVED',
        id: { not: params.salesReturnId },
      },
      _sum: { loyaltyPointsReversed: true },
    });
    const alreadyReversed = priorReturnsAgg._sum.loyaltyPointsReversed ?? 0;

    const pointsToReverse = calculateProportionalReturnPointsReversal(
      invoice.loyaltyPointsEarned,
      params.returnTotalAmount,
      toDecimal(invoice.totalAmount),
      alreadyReversed,
    );

    if (pointsToReverse <= 0) {
      return 0;
    }

    const party = await tx.party.findUniqueOrThrow({
      where: { id: params.partyId },
      select: { loyaltyPointsBalance: true },
    });
    const actualDeduct = Math.min(
      pointsToReverse,
      Math.max(0, party.loyaltyPointsBalance),
    );
    if (actualDeduct <= 0) {
      return 0;
    }

    const updatedParty = await tx.party.update({
      where: { id: params.partyId },
      data: {
        loyaltyPointsBalance: { decrement: actualDeduct },
      },
      select: { loyaltyPointsBalance: true },
    });

    await tx.loyaltyTransaction.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        partyId: params.partyId,
        salesInvoiceId: params.salesInvoiceId,
        salesReturnId: params.salesReturnId,
        type: 'REVERSAL_RETURN',
        points: -actualDeduct,
        balanceAfter: updatedParty.loyaltyPointsBalance,
        monetaryValue: ZERO,
        reason: `Proportional loyalty reversal for approved sales return`,
        idempotencyKey,
        createdByUserId: params.actorUserId ?? null,
      },
    });

    await tx.salesReturn.update({
      where: { id: params.salesReturnId },
      data: { loyaltyPointsReversed: actualDeduct },
    });

    return actualDeduct;
  }

  async restorePointsForCancelledReturnInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      branchId?: string | null;
      partyId: string;
      salesInvoiceId: string;
      salesReturnId: string;
      reason: string;
      actorUserId?: string | null;
    },
  ): Promise<number> {
    const idempotencyKey = `CANCEL_RETURN:${params.salesReturnId}`;
    const existing = await tx.loyaltyTransaction.findUnique({
      where: {
        businessId_idempotencyKey: {
          businessId: params.businessId,
          idempotencyKey,
        },
      },
    });
    if (existing) {
      return existing.points;
    }

    const salesReturn = await tx.salesReturn.findFirst({
      where: { id: params.salesReturnId, businessId: params.businessId },
      select: { id: true, loyaltyPointsReversed: true },
    });
    if (!salesReturn || salesReturn.loyaltyPointsReversed <= 0) {
      return 0;
    }

    const pointsToRestore = salesReturn.loyaltyPointsReversed;
    const updatedParty = await tx.party.update({
      where: { id: params.partyId },
      data: {
        loyaltyPointsBalance: { increment: pointsToRestore },
      },
      select: { loyaltyPointsBalance: true },
    });

    await tx.loyaltyTransaction.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        partyId: params.partyId,
        salesInvoiceId: params.salesInvoiceId,
        salesReturnId: params.salesReturnId,
        type: 'REVERSAL_CANCEL',
        points: pointsToRestore,
        balanceAfter: updatedParty.loyaltyPointsBalance,
        monetaryValue: ZERO,
        reason: `Restored points on cancelled sales return: ${params.reason}`,
        idempotencyKey,
        createdByUserId: params.actorUserId ?? null,
      },
    });

    return pointsToRestore;
  }
}
