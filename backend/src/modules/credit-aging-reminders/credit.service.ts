import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Party, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import {
  computeCreditStatus,
  CreditStatusValue,
  formatMoney,
  roundMoney,
  toDecimal,
  ZERO,
} from './credit-aging.math';
import { hasCreditOverridePermission } from './credit-aging.role-guard';
import {
  CheckCustomerCreditInput,
  ListCreditCustomersQuery,
  UpdateCreditSettingsInput,
  UpdateCustomerCreditInput,
} from './credit-aging.schemas';

type DbClient = PrismaService | Prisma.TransactionClient;

export interface EffectiveCreditConfig {
  effectiveLimit: Prisma.Decimal | null;
  effectiveUnlimited: boolean;
  effectiveWarningThresholdPercent: Prisma.Decimal;
  effectiveBlockEnabled: boolean;
}

export interface CustomerExposureBreakdown {
  totalInvoiced: Prisma.Decimal;
  allocatedPayments: Prisma.Decimal;
  directInvoicePayments: Prisma.Decimal;
  invoiceOutstanding: Prisma.Decimal;
  unallocatedAdvancePayments: Prisma.Decimal;
  salesReturnCredits: Prisma.Decimal;
  currentExposure: Prisma.Decimal;
  openInvoices: Array<{
    id: string;
    invoiceNumber: string;
    issuedAt: Date;
    dueDate: Date | null;
    totalAmount: string;
    paidAmount: string;
    returnedCreditAmount: string;
    outstandingAmount: string;
    status: string;
  }>;
}

export interface CustomerCreditEvaluation {
  currentExposure: Prisma.Decimal;
  projectedExposure: Prisma.Decimal;
  effectiveLimit: Prisma.Decimal | null;
  effectiveUnlimited: boolean;
  effectiveWarningThresholdPercent: Prisma.Decimal;
  effectiveBlockEnabled: boolean;
  willExceed: boolean;
  isWarning: boolean;
  status: CreditStatusValue;
  availableCredit: Prisma.Decimal | null;
  utilizationPercent: Prisma.Decimal | null;
}

const DEFAULT_WARNING_THRESHOLD = new Prisma.Decimal('80.00');

@Injectable()
export class CreditService {
  constructor(private readonly prisma: PrismaService) {}

  private async verifyBranchOwnership(
    db: DbClient,
    businessId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await db.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });
    if (!branch) {
      throw new ForbiddenException('Access denied for target branch');
    }
  }

  private async getBusinessSettingRecord(db: DbClient, businessId: string) {
    const existing = await db.businessCreditSetting.findUnique({
      where: { businessId },
    });

    if (existing) {
      return {
        id: existing.id,
        businessId: existing.businessId,
        defaultCreditLimit: existing.defaultCreditLimit,
        defaultUnlimited: existing.defaultUnlimited,
        warningThresholdPercent: new Prisma.Decimal(
          existing.warningThresholdPercent,
        ),
        blockOnLimitExceeded: existing.blockOnLimitExceeded,
        updatedByUserId: existing.updatedByUserId,
        createdAt: existing.createdAt,
        updatedAt: existing.updatedAt,
      };
    }

    return {
      id: null as string | null,
      businessId,
      defaultCreditLimit: null as Prisma.Decimal | null,
      defaultUnlimited: true,
      warningThresholdPercent: DEFAULT_WARNING_THRESHOLD,
      blockOnLimitExceeded: true,
      updatedByUserId: null as string | null,
      createdAt: null as Date | null,
      updatedAt: null as Date | null,
    };
  }

  resolveEffectiveConfig(
    party: Pick<
      Party,
      | 'creditLimit'
      | 'isCreditUnlimited'
      | 'creditWarningThresholdPercent'
      | 'creditBlockEnabled'
    >,
    businessSetting: {
      defaultCreditLimit: Prisma.Decimal | null;
      defaultUnlimited: boolean;
      warningThresholdPercent: Prisma.Decimal;
      blockOnLimitExceeded: boolean;
    },
  ): EffectiveCreditConfig {
    let effectiveUnlimited: boolean;
    let effectiveLimit: Prisma.Decimal | null;

    if (party.isCreditUnlimited) {
      effectiveUnlimited = true;
      effectiveLimit = null;
    } else if (party.creditLimit !== null && party.creditLimit !== undefined) {
      effectiveUnlimited = false;
      effectiveLimit = roundMoney(party.creditLimit);
    } else if (
      !businessSetting.defaultUnlimited &&
      businessSetting.defaultCreditLimit !== null
    ) {
      effectiveUnlimited = false;
      effectiveLimit = roundMoney(businessSetting.defaultCreditLimit);
    } else {
      effectiveUnlimited = true;
      effectiveLimit = null;
    }

    const effectiveWarningThresholdPercent =
      party.creditWarningThresholdPercent !== null &&
      party.creditWarningThresholdPercent !== undefined
        ? roundMoney(party.creditWarningThresholdPercent)
        : roundMoney(businessSetting.warningThresholdPercent);

    const effectiveBlockEnabled =
      party.creditBlockEnabled !== null &&
      party.creditBlockEnabled !== undefined
        ? party.creditBlockEnabled
        : businessSetting.blockOnLimitExceeded;

    return {
      effectiveLimit,
      effectiveUnlimited,
      effectiveWarningThresholdPercent,
      effectiveBlockEnabled,
    };
  }

  async computeCustomerExposure(
    db: DbClient,
    businessId: string,
    partyId: string,
  ): Promise<CustomerExposureBreakdown> {
    const [invoices, unallocatedPayments, approvedReturns] = await Promise.all([
      db.salesInvoice.findMany({
        where: {
          businessId,
          customerId: partyId,
          status: { not: 'CANCELLED' },
        },
        select: {
          id: true,
          invoiceNumber: true,
          issuedAt: true,
          dueDate: true,
          totalAmount: true,
          status: true,
          paymentAllocations: {
            where: {
              payment: {
                status: 'POSTED',
              },
            },
            select: {
              allocatedAmount: true,
            },
          },
          paymentTransactions: {
            where: {
              direction: 'IN',
              status: 'POSTED',
              allocations: { none: {} },
            },
            select: {
              amount: true,
            },
          },
          salesReturns: {
            where: {
              status: 'APPROVED',
              settlementType: 'CUSTOMER_CREDIT',
            },
            select: {
              creditAmount: true,
            },
          },
        },
        orderBy: { issuedAt: 'desc' },
      }),
      db.paymentTransaction.findMany({
        where: {
          businessId,
          partyId,
          direction: 'IN',
          status: 'POSTED',
          unallocatedAmount: { gt: 0 },
        },
        select: {
          unallocatedAmount: true,
        },
      }),
      db.salesReturn.findMany({
        where: {
          businessId,
          customerId: partyId,
          status: 'APPROVED',
          settlementType: 'CUSTOMER_CREDIT',
        },
        select: {
          creditAmount: true,
        },
      }),
    ]);

    let totalInvoiced = ZERO;
    let allocatedPayments = ZERO;
    let directInvoicePayments = ZERO;
    let invoiceOutstanding = ZERO;
    const openInvoices: CustomerExposureBreakdown['openInvoices'] = [];

    for (const inv of invoices) {
      const invTotal = roundMoney(inv.totalAmount);
      const invAllocated = inv.paymentAllocations.reduce(
        (sum, alloc) => sum.add(toDecimal(alloc.allocatedAmount)),
        ZERO,
      );
      const invDirect = inv.paymentTransactions.reduce(
        (sum, txn) => sum.add(toDecimal(txn.amount)),
        ZERO,
      );
      const invPaid = roundMoney(invAllocated.add(invDirect));
      const invReturnedCredit = roundMoney(
        inv.salesReturns.reduce(
          (sum, ret) => sum.add(toDecimal(ret.creditAmount)),
          ZERO,
        ),
      );
      const invRawOutstanding = roundMoney(invTotal.sub(invPaid));
      const invNetOutstanding = roundMoney(
        Prisma.Decimal.max(ZERO, invRawOutstanding.sub(invReturnedCredit)),
      );

      totalInvoiced = totalInvoiced.add(invTotal);
      allocatedPayments = allocatedPayments.add(invAllocated);
      directInvoicePayments = directInvoicePayments.add(invDirect);
      invoiceOutstanding = invoiceOutstanding.add(invRawOutstanding);

      if (invNetOutstanding.gt(ZERO)) {
        openInvoices.push({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          issuedAt: inv.issuedAt,
          dueDate: inv.dueDate,
          totalAmount: formatMoney(invTotal),
          paidAmount: formatMoney(invPaid),
          returnedCreditAmount: formatMoney(invReturnedCredit),
          outstandingAmount: formatMoney(invNetOutstanding),
          status: inv.status,
        });
      }
    }

    const unallocatedAdvancePayments = roundMoney(
      unallocatedPayments.reduce(
        (sum, p) => sum.add(toDecimal(p.unallocatedAmount)),
        ZERO,
      ),
    );

    const salesReturnCredits = roundMoney(
      approvedReturns.reduce(
        (sum, r) => sum.add(toDecimal(r.creditAmount)),
        ZERO,
      ),
    );

    const currentExposure = roundMoney(
      Prisma.Decimal.max(
        ZERO,
        invoiceOutstanding
          .sub(unallocatedAdvancePayments)
          .sub(salesReturnCredits),
      ),
    );

    return {
      totalInvoiced: roundMoney(totalInvoiced),
      allocatedPayments: roundMoney(allocatedPayments),
      directInvoicePayments: roundMoney(directInvoicePayments),
      invoiceOutstanding: roundMoney(invoiceOutstanding),
      unallocatedAdvancePayments,
      salesReturnCredits,
      currentExposure,
      openInvoices,
    };
  }

  async evaluateCustomerCreditInTx(
    db: DbClient,
    businessId: string,
    partyId: string,
    additionalAmount: Prisma.Decimal,
  ): Promise<CustomerCreditEvaluation> {
    const [party, businessSetting, exposure] = await Promise.all([
      db.party.findFirst({
        where: {
          id: partyId,
          businessId,
          type: { in: ['CUSTOMER', 'BOTH'] },
        },
      }),
      this.getBusinessSettingRecord(db, businessId),
      this.computeCustomerExposure(db, businessId, partyId),
    ]);

    if (!party) {
      throw new NotFoundException('Customer not found');
    }

    const effective = this.resolveEffectiveConfig(party, businessSetting);
    const projectedExposure = roundMoney(
      exposure.currentExposure.add(toDecimal(additionalAmount)),
    );
    const statusResult = computeCreditStatus(
      projectedExposure,
      effective.effectiveLimit,
      effective.effectiveUnlimited,
      effective.effectiveWarningThresholdPercent,
    );

    const willExceed =
      !effective.effectiveUnlimited &&
      effective.effectiveLimit !== null &&
      projectedExposure.gt(effective.effectiveLimit);

    return {
      currentExposure: exposure.currentExposure,
      projectedExposure,
      effectiveLimit: effective.effectiveLimit,
      effectiveUnlimited: effective.effectiveUnlimited,
      effectiveWarningThresholdPercent:
        effective.effectiveWarningThresholdPercent,
      effectiveBlockEnabled: effective.effectiveBlockEnabled,
      willExceed,
      isWarning: statusResult.status === 'WARNING',
      status: statusResult.status,
      availableCredit: statusResult.availableCredit,
      utilizationPercent: statusResult.utilizationPercent,
    };
  }

  async getSettings(businessId: string) {
    const setting = await this.getBusinessSettingRecord(this.prisma, businessId);
    return {
      id: setting.id,
      businessId: setting.businessId,
      defaultCreditLimit: setting.defaultCreditLimit
        ? formatMoney(setting.defaultCreditLimit)
        : null,
      defaultUnlimited: setting.defaultUnlimited,
      warningThresholdPercent: formatMoney(setting.warningThresholdPercent),
      blockOnLimitExceeded: setting.blockOnLimitExceeded,
      updatedByUserId: setting.updatedByUserId,
      updatedAt: setting.updatedAt,
    };
  }

  async updateSettings(
    businessId: string,
    actorUserId: string,
    input: UpdateCreditSettingsInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.businessCreditSetting.findUnique({
        where: { businessId },
      });

      const nextDefaultCreditLimit =
        input.defaultCreditLimit !== undefined
          ? input.defaultCreditLimit === null
            ? null
            : new Prisma.Decimal(input.defaultCreditLimit)
          : (existing?.defaultCreditLimit ?? null);

      const nextDefaultUnlimited =
        input.defaultUnlimited !== undefined
          ? input.defaultUnlimited
          : (existing?.defaultUnlimited ?? true);

      const nextWarningThreshold =
        input.warningThresholdPercent !== undefined
          ? new Prisma.Decimal(input.warningThresholdPercent)
          : (existing?.warningThresholdPercent ?? DEFAULT_WARNING_THRESHOLD);

      const nextBlockOnLimitExceeded =
        input.blockOnLimitExceeded !== undefined
          ? input.blockOnLimitExceeded
          : (existing?.blockOnLimitExceeded ?? true);

      const saved = await tx.businessCreditSetting.upsert({
        where: { businessId },
        create: {
          businessId,
          defaultCreditLimit: nextDefaultCreditLimit,
          defaultUnlimited: nextDefaultUnlimited,
          warningThresholdPercent: nextWarningThreshold,
          blockOnLimitExceeded: nextBlockOnLimitExceeded,
          updatedByUserId: actorUserId,
        },
        update: {
          defaultCreditLimit: nextDefaultCreditLimit,
          defaultUnlimited: nextDefaultUnlimited,
          warningThresholdPercent: nextWarningThreshold,
          blockOnLimitExceeded: nextBlockOnLimitExceeded,
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CREDIT_SETTINGS_UPDATED',
          entityType: 'BusinessCreditSetting',
          entityId: saved.id,
          payload: {
            defaultCreditLimit: saved.defaultCreditLimit
              ? formatMoney(saved.defaultCreditLimit)
              : null,
            defaultUnlimited: saved.defaultUnlimited,
            warningThresholdPercent: formatMoney(saved.warningThresholdPercent),
            blockOnLimitExceeded: saved.blockOnLimitExceeded,
          },
        },
      });

      return {
        id: saved.id,
        businessId: saved.businessId,
        defaultCreditLimit: saved.defaultCreditLimit
          ? formatMoney(saved.defaultCreditLimit)
          : null,
        defaultUnlimited: saved.defaultUnlimited,
        warningThresholdPercent: formatMoney(saved.warningThresholdPercent),
        blockOnLimitExceeded: saved.blockOnLimitExceeded,
        updatedByUserId: saved.updatedByUserId,
        updatedAt: saved.updatedAt,
      };
    });
  }

  async listCustomers(businessId: string, query: ListCreditCustomersQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(this.prisma, businessId, query.branchId);
    }

    const andFilters: Prisma.PartyWhereInput[] = [];
    if (query.branchId) {
      andFilters.push({
        OR: [{ branchId: query.branchId }, { branchId: null }],
      });
    }

    if (query.search) {
      andFilters.push({
        OR: [
          { name: { contains: query.search, mode: 'insensitive' } },
          { phone: { contains: query.search, mode: 'insensitive' } },
          { email: { contains: query.search, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.PartyWhereInput = {
      businessId,
      type: { in: ['CUSTOMER', 'BOTH'] },
      ...(andFilters.length > 0 ? { AND: andFilters } : {}),
    };

    const [parties, businessSetting] = await Promise.all([
      this.prisma.party.findMany({
        where,
        orderBy: { name: 'asc' },
      }),
      this.getBusinessSettingRecord(this.prisma, businessId),
    ]);

    const partyIds = parties.map((p) => p.id);

    const [invoices, unallocatedPayments, approvedReturns] =
      partyIds.length === 0
        ? [[], [], []]
        : await Promise.all([
            this.prisma.salesInvoice.findMany({
              where: {
                businessId,
                customerId: { in: partyIds },
                status: { not: 'CANCELLED' },
              },
              select: {
                customerId: true,
                totalAmount: true,
                paymentAllocations: {
                  where: { payment: { status: 'POSTED' } },
                  select: { allocatedAmount: true },
                },
                paymentTransactions: {
                  where: {
                    direction: 'IN',
                    status: 'POSTED',
                    allocations: { none: {} },
                  },
                  select: { amount: true },
                },
              },
            }),
            this.prisma.paymentTransaction.findMany({
              where: {
                businessId,
                partyId: { in: partyIds },
                direction: 'IN',
                status: 'POSTED',
                unallocatedAmount: { gt: 0 },
              },
              select: {
                partyId: true,
                unallocatedAmount: true,
              },
            }),
            this.prisma.salesReturn.findMany({
              where: {
                businessId,
                customerId: { in: partyIds },
                status: 'APPROVED',
                settlementType: 'CUSTOMER_CREDIT',
              },
              select: {
                customerId: true,
                creditAmount: true,
              },
            }),
          ]);

    const invoiceOutstandingByParty = new Map<string, Prisma.Decimal>();
    for (const inv of invoices) {
      const total = roundMoney(inv.totalAmount);
      const paidAlloc = inv.paymentAllocations.reduce(
        (s, a) => s.add(toDecimal(a.allocatedAmount)),
        ZERO,
      );
      const paidDirect = inv.paymentTransactions.reduce(
        (s, t) => s.add(toDecimal(t.amount)),
        ZERO,
      );
      const out = roundMoney(total.sub(paidAlloc).sub(paidDirect));
      const prev = invoiceOutstandingByParty.get(inv.customerId) ?? ZERO;
      invoiceOutstandingByParty.set(inv.customerId, prev.add(out));
    }

    const unallocatedByParty = new Map<string, Prisma.Decimal>();
    for (const p of unallocatedPayments) {
      if (!p.partyId) continue;
      const prev = unallocatedByParty.get(p.partyId) ?? ZERO;
      unallocatedByParty.set(
        p.partyId,
        prev.add(toDecimal(p.unallocatedAmount)),
      );
    }

    const returnsByParty = new Map<string, Prisma.Decimal>();
    for (const r of approvedReturns) {
      const prev = returnsByParty.get(r.customerId) ?? ZERO;
      returnsByParty.set(r.customerId, prev.add(toDecimal(r.creditAmount)));
    }

    const mapped = parties.map((party) => {
      const invOut = invoiceOutstandingByParty.get(party.id) ?? ZERO;
      const unalloc = unallocatedByParty.get(party.id) ?? ZERO;
      const retCredit = returnsByParty.get(party.id) ?? ZERO;
      const currentExposure = roundMoney(
        Prisma.Decimal.max(ZERO, invOut.sub(unalloc).sub(retCredit)),
      );

      const effective = this.resolveEffectiveConfig(party, businessSetting);
      const creditStatus = computeCreditStatus(
        currentExposure,
        effective.effectiveLimit,
        effective.effectiveUnlimited,
        effective.effectiveWarningThresholdPercent,
      );

      return {
        id: party.id,
        name: party.name,
        phone: party.phone,
        email: party.email,
        branchId: party.branchId,
        isActive: party.isActive,
        creditLimit: party.creditLimit ? formatMoney(party.creditLimit) : null,
        isCreditUnlimited: party.isCreditUnlimited,
        creditWarningThresholdPercent: party.creditWarningThresholdPercent
          ? formatMoney(party.creditWarningThresholdPercent)
          : null,
        creditBlockEnabled: party.creditBlockEnabled,
        effectiveLimit: effective.effectiveLimit
          ? formatMoney(effective.effectiveLimit)
          : null,
        effectiveUnlimited: effective.effectiveUnlimited,
        effectiveWarningThresholdPercent: formatMoney(
          effective.effectiveWarningThresholdPercent,
        ),
        effectiveBlockEnabled: effective.effectiveBlockEnabled,
        currentExposure: formatMoney(currentExposure),
        availableCredit: creditStatus.availableCredit
          ? formatMoney(creditStatus.availableCredit)
          : null,
        utilizationPercent: creditStatus.utilizationPercent
          ? formatMoney(creditStatus.utilizationPercent)
          : null,
        status: creditStatus.status,
      };
    });

    const filtered = query.status
      ? mapped.filter((item) => item.status === query.status)
      : mapped;

    let totalExposure = ZERO;
    let okCount = 0;
    let warningCount = 0;
    let exceededCount = 0;
    let unlimitedCount = 0;

    for (const item of filtered) {
      totalExposure = totalExposure.add(toDecimal(item.currentExposure));
      if (item.status === 'OK') okCount += 1;
      else if (item.status === 'WARNING') warningCount += 1;
      else if (item.status === 'EXCEEDED') exceededCount += 1;
      else unlimitedCount += 1;
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    const offset = (query.page - 1) * query.limit;
    const items = filtered.slice(offset, offset + query.limit);

    return {
      items,
      summary: {
        totalCustomers: total,
        totalExposure: formatMoney(totalExposure),
        okCount,
        warningCount,
        exceededCount,
        unlimitedCount,
      },
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
      },
    };
  }

  async getCustomerCredit(businessId: string, partyId: string) {
    const [party, businessSetting, breakdown] = await Promise.all([
      this.prisma.party.findFirst({
        where: {
          id: partyId,
          businessId,
          type: { in: ['CUSTOMER', 'BOTH'] },
        },
      }),
      this.getBusinessSettingRecord(this.prisma, businessId),
      this.computeCustomerExposure(this.prisma, businessId, partyId),
    ]);

    if (!party) {
      throw new NotFoundException('Customer not found');
    }

    const effective = this.resolveEffectiveConfig(party, businessSetting);
    const creditStatus = computeCreditStatus(
      breakdown.currentExposure,
      effective.effectiveLimit,
      effective.effectiveUnlimited,
      effective.effectiveWarningThresholdPercent,
    );

    return {
      party: {
        id: party.id,
        name: party.name,
        phone: party.phone,
        email: party.email,
        gstin: party.gstin,
        branchId: party.branchId,
        isActive: party.isActive,
        creditLimit: party.creditLimit ? formatMoney(party.creditLimit) : null,
        isCreditUnlimited: party.isCreditUnlimited,
        creditWarningThresholdPercent: party.creditWarningThresholdPercent
          ? formatMoney(party.creditWarningThresholdPercent)
          : null,
        creditBlockEnabled: party.creditBlockEnabled,
      },
      effectiveSettings: {
        effectiveLimit: effective.effectiveLimit
          ? formatMoney(effective.effectiveLimit)
          : null,
        effectiveUnlimited: effective.effectiveUnlimited,
        effectiveWarningThresholdPercent: formatMoney(
          effective.effectiveWarningThresholdPercent,
        ),
        effectiveBlockEnabled: effective.effectiveBlockEnabled,
      },
      creditStatus: {
        status: creditStatus.status,
        availableCredit: creditStatus.availableCredit
          ? formatMoney(creditStatus.availableCredit)
          : null,
        utilizationPercent: creditStatus.utilizationPercent
          ? formatMoney(creditStatus.utilizationPercent)
          : null,
      },
      breakdown: {
        totalInvoiced: formatMoney(breakdown.totalInvoiced),
        allocatedPayments: formatMoney(breakdown.allocatedPayments),
        directInvoicePayments: formatMoney(breakdown.directInvoicePayments),
        invoiceOutstanding: formatMoney(breakdown.invoiceOutstanding),
        unallocatedAdvancePayments: formatMoney(
          breakdown.unallocatedAdvancePayments,
        ),
        salesReturnCredits: formatMoney(breakdown.salesReturnCredits),
        currentExposure: formatMoney(breakdown.currentExposure),
      },
      openInvoices: breakdown.openInvoices,
    };
  }

  async updateCustomerCredit(
    businessId: string,
    actorUserId: string,
    partyId: string,
    input: UpdateCustomerCreditInput,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.party.findFirst({
        where: {
          id: partyId,
          businessId,
          type: { in: ['CUSTOMER', 'BOTH'] },
        },
      });

      if (!existing) {
        throw new NotFoundException('Customer not found');
      }

      const data: Prisma.PartyUpdateInput = {};
      if (input.creditLimit !== undefined) {
        data.creditLimit =
          input.creditLimit === null
            ? null
            : new Prisma.Decimal(input.creditLimit);
      }
      if (input.isCreditUnlimited !== undefined) {
        data.isCreditUnlimited = input.isCreditUnlimited;
      }
      if (input.creditWarningThresholdPercent !== undefined) {
        data.creditWarningThresholdPercent =
          input.creditWarningThresholdPercent === null
            ? null
            : new Prisma.Decimal(input.creditWarningThresholdPercent);
      }
      if (input.creditBlockEnabled !== undefined) {
        data.creditBlockEnabled = input.creditBlockEnabled;
      }

      const updated = await tx.party.update({
        where: { id: partyId },
        data,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CUSTOMER_CREDIT_UPDATED',
          entityType: 'Party',
          entityId: updated.id,
          payload: {
            creditLimit: updated.creditLimit
              ? formatMoney(updated.creditLimit)
              : null,
            isCreditUnlimited: updated.isCreditUnlimited,
            creditWarningThresholdPercent:
              updated.creditWarningThresholdPercent
                ? formatMoney(updated.creditWarningThresholdPercent)
                : null,
            creditBlockEnabled: updated.creditBlockEnabled,
          },
        },
      });
    });

    return this.getCustomerCredit(businessId, partyId);
  }

  async checkCustomerCredit(
    businessId: string,
    user: AuthenticatedUser,
    partyId: string,
    input: CheckCustomerCreditInput,
  ) {
    if (input.branchId) {
      await this.verifyBranchOwnership(this.prisma, businessId, input.branchId);
    }

    const additionalAmount = new Prisma.Decimal(input.additionalAmount);
    const evaluation = await this.evaluateCustomerCreditInTx(
      this.prisma,
      businessId,
      partyId,
      additionalAmount,
    );

    let rolePermissions: unknown = null;
    if (user.roleId) {
      const role = await this.prisma.role.findUnique({
        where: { id: user.roleId },
        select: { permissions: true },
      });
      rolePermissions = role?.permissions ?? null;
    }

    const canOverride = hasCreditOverridePermission(
      user.roleName,
      rolePermissions,
    );
    const allowed = !evaluation.willExceed || !evaluation.effectiveBlockEnabled;

    let message = 'Credit check passed';
    if (evaluation.effectiveUnlimited) {
      message = 'Customer has unlimited credit';
    } else if (evaluation.willExceed && evaluation.effectiveBlockEnabled) {
      message = `Credit limit exceeded: projected exposure ${formatMoney(evaluation.projectedExposure)} exceeds limit ${formatMoney(evaluation.effectiveLimit!)}`;
    } else if (evaluation.willExceed) {
      message = `Credit limit exceeded (blocking disabled): projected exposure ${formatMoney(evaluation.projectedExposure)} exceeds limit ${formatMoney(evaluation.effectiveLimit!)}`;
    } else if (evaluation.isWarning) {
      message = `Credit utilization warning: ${formatMoney(evaluation.utilizationPercent ?? ZERO)}% of credit limit used`;
    }

    return {
      allowed,
      willExceed: evaluation.willExceed,
      isWarning: evaluation.isWarning,
      status: evaluation.status,
      currentExposure: formatMoney(evaluation.currentExposure),
      projectedExposure: formatMoney(evaluation.projectedExposure),
      effectiveLimit: evaluation.effectiveLimit
        ? formatMoney(evaluation.effectiveLimit)
        : null,
      effectiveUnlimited: evaluation.effectiveUnlimited,
      availableCredit: evaluation.availableCredit
        ? formatMoney(evaluation.availableCredit)
        : null,
      canOverride,
      message,
    };
  }
}
