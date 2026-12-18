import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DiscountScope, DiscountValueType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import {
  computeDiscountAmountForBase,
  isDiscountRuleEligible,
  parseEffectiveDateInput,
  roundMoney,
  sortDiscountRulesByPrecedence,
  toDecimal,
} from './pdl.math';
import { hasPdlPermission } from './pdl.role-guard';
import {
  CreateDiscountRuleInput,
  EvaluateDiscountInput,
  ListDiscountRulesQuery,
  UpdateBusinessDiscountSettingInput,
  UpdateDiscountRuleInput,
} from './pdl.schemas';

const ZERO = new Prisma.Decimal(0);

function serializeMoney(val: Prisma.Decimal | string | number | null | undefined): string {
  if (val === null || val === undefined) {
    return '0.00';
  }
  return new Prisma.Decimal(val).toFixed(2);
}

export interface EvaluatedDiscountResult {
  appliedRuleId: string | null;
  appliedRuleName: string | null;
  scope: DiscountScope | 'MANUAL' | null;
  discountAmount: string;
  effectivePercent: string;
  orderSubtotal: string;
  discountReason: string | null;
  discountOverrideByUserId: string | null;
}

@Injectable()
export class DiscountsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(businessId: string) {
    const existing = await this.prisma.businessDiscountSetting.findUnique({
      where: { businessId },
    });

    if (!existing) {
      return {
        businessId,
        defaultDiscountType: 'PERCENTAGE' as DiscountValueType,
        defaultDiscountValue: '0.00',
        minDiscountPercent: '0.00',
        maxDiscountPercent: '50.00',
        maxInvoiceDiscountAmount: null,
        allowManualOverride: true,
        allowStaffDiscounts: false,
        staffMaxDiscountPercent: '10.00',
      };
    }

    return {
      ...existing,
      defaultDiscountValue: serializeMoney(existing.defaultDiscountValue),
      minDiscountPercent: serializeMoney(existing.minDiscountPercent),
      maxDiscountPercent: serializeMoney(existing.maxDiscountPercent),
      maxInvoiceDiscountAmount:
        existing.maxInvoiceDiscountAmount !== null
          ? serializeMoney(existing.maxInvoiceDiscountAmount)
          : null,
      staffMaxDiscountPercent: serializeMoney(existing.staffMaxDiscountPercent),
    };
  }

  async updateSettings(
    businessId: string,
    actorUserId: string,
    input: UpdateBusinessDiscountSettingInput,
  ) {
    const current = await this.getSettings(businessId);
    const minPct = new Prisma.Decimal(
      input.minDiscountPercent ?? current.minDiscountPercent,
    );
    const maxPct = new Prisma.Decimal(
      input.maxDiscountPercent ?? current.maxDiscountPercent,
    );
    if (minPct.gt(maxPct)) {
      throw new BadRequestException(
        'minDiscountPercent cannot exceed maxDiscountPercent',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.businessDiscountSetting.upsert({
        where: { businessId },
        create: {
          businessId,
          defaultDiscountType: input.defaultDiscountType ?? 'PERCENTAGE',
          defaultDiscountValue: new Prisma.Decimal(
            input.defaultDiscountValue ?? '0.00',
          ),
          minDiscountPercent: minPct,
          maxDiscountPercent: maxPct,
          maxInvoiceDiscountAmount:
            input.maxInvoiceDiscountAmount !== undefined &&
            input.maxInvoiceDiscountAmount !== null
              ? new Prisma.Decimal(input.maxInvoiceDiscountAmount)
              : null,
          allowManualOverride: input.allowManualOverride ?? true,
          allowStaffDiscounts: input.allowStaffDiscounts ?? false,
          staffMaxDiscountPercent: new Prisma.Decimal(
            input.staffMaxDiscountPercent ?? '10.00',
          ),
          updatedByUserId: actorUserId,
        },
        update: {
          defaultDiscountType: input.defaultDiscountType,
          defaultDiscountValue:
            input.defaultDiscountValue !== undefined
              ? new Prisma.Decimal(input.defaultDiscountValue)
              : undefined,
          minDiscountPercent:
            input.minDiscountPercent !== undefined ? minPct : undefined,
          maxDiscountPercent:
            input.maxDiscountPercent !== undefined ? maxPct : undefined,
          maxInvoiceDiscountAmount:
            input.maxInvoiceDiscountAmount !== undefined
              ? input.maxInvoiceDiscountAmount !== null
                ? new Prisma.Decimal(input.maxInvoiceDiscountAmount)
                : null
              : undefined,
          allowManualOverride: input.allowManualOverride,
          allowStaffDiscounts: input.allowStaffDiscounts,
          staffMaxDiscountPercent:
            input.staffMaxDiscountPercent !== undefined
              ? new Prisma.Decimal(input.staffMaxDiscountPercent)
              : undefined,
          updatedByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'DISCOUNT_SETTINGS_UPDATED',
          entityType: 'BusinessDiscountSetting',
          entityId: record.id,
          payload: {
            maxDiscountPercent: serializeMoney(record.maxDiscountPercent),
            allowStaffDiscounts: record.allowStaffDiscounts,
            staffMaxDiscountPercent: serializeMoney(
              record.staffMaxDiscountPercent,
            ),
          },
        },
      });

      return record;
    });

    return {
      ...updated,
      defaultDiscountValue: serializeMoney(updated.defaultDiscountValue),
      minDiscountPercent: serializeMoney(updated.minDiscountPercent),
      maxDiscountPercent: serializeMoney(updated.maxDiscountPercent),
      maxInvoiceDiscountAmount:
        updated.maxInvoiceDiscountAmount !== null
          ? serializeMoney(updated.maxInvoiceDiscountAmount)
          : null,
      staffMaxDiscountPercent: serializeMoney(updated.staffMaxDiscountPercent),
    };
  }

  async listRules(businessId: string, query: ListDiscountRulesQuery) {
    const where: Prisma.DiscountRuleWhereInput = { businessId };
    if (query.scope) {
      where.scope = query.scope;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { code: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const rules = await this.prisma.discountRule.findMany({
      where,
      orderBy: [{ priority: 'asc' }, { createdAt: 'desc' }],
    });

    return rules.map((r) => this.serializeRule(r));
  }

  async createRule(
    businessId: string,
    actorUserId: string,
    input: CreateDiscountRuleInput,
  ) {
    await this.validateRuleRelations(businessId, input);

    const effectiveFrom = parseEffectiveDateInput(input.effectiveFrom, 'start');
    const effectiveTo = parseEffectiveDateInput(input.effectiveTo, 'end');
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      throw new BadRequestException(
        'effectiveFrom cannot be after effectiveTo',
      );
    }

    if (
      input.minDiscountPercent !== undefined &&
      input.minDiscountPercent !== null &&
      input.maxDiscountPercent !== undefined &&
      input.maxDiscountPercent !== null &&
      new Prisma.Decimal(input.minDiscountPercent).gt(
        new Prisma.Decimal(input.maxDiscountPercent),
      )
    ) {
      throw new BadRequestException(
        'minDiscountPercent cannot exceed maxDiscountPercent',
      );
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.discountRule.create({
        data: {
          businessId,
          name: input.name,
          code: input.code ?? null,
          scope: input.scope,
          valueType: input.valueType,
          value: new Prisma.Decimal(input.value),
          minDiscountPercent:
            input.minDiscountPercent !== undefined &&
            input.minDiscountPercent !== null
              ? new Prisma.Decimal(input.minDiscountPercent)
              : null,
          maxDiscountPercent:
            input.maxDiscountPercent !== undefined &&
            input.maxDiscountPercent !== null
              ? new Prisma.Decimal(input.maxDiscountPercent)
              : null,
          maxDiscountAmount:
            input.maxDiscountAmount !== undefined &&
            input.maxDiscountAmount !== null
              ? new Prisma.Decimal(input.maxDiscountAmount)
              : null,
          minOrderAmount:
            input.minOrderAmount !== undefined && input.minOrderAmount !== null
              ? new Prisma.Decimal(input.minOrderAmount)
              : null,
          productId: input.productId ?? null,
          partyId: input.partyId ?? null,
          tierId: input.tierId ?? null,
          priority: input.priority,
          stackable: input.stackable,
          effectiveFrom,
          effectiveTo,
          isActive: input.isActive,
          reason: input.reason ?? null,
          createdByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'DISCOUNT_RULE_CREATED',
          entityType: 'DiscountRule',
          entityId: rule.id,
          payload: {
            name: rule.name,
            scope: rule.scope,
            valueType: rule.valueType,
            value: serializeMoney(rule.value),
          },
        },
      });

      return rule;
    });

    return this.serializeRule(created);
  }

  async updateRule(
    businessId: string,
    actorUserId: string,
    ruleId: string,
    input: UpdateDiscountRuleInput,
  ) {
    const existing = await this.prisma.discountRule.findFirst({
      where: { id: ruleId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Discount rule not found');
    }

    await this.validateRuleRelations(businessId, input);

    const effectiveFrom =
      input.effectiveFrom !== undefined
        ? parseEffectiveDateInput(input.effectiveFrom, 'start')
        : existing.effectiveFrom;
    const effectiveTo =
      input.effectiveTo !== undefined
        ? parseEffectiveDateInput(input.effectiveTo, 'end')
        : existing.effectiveTo;
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      throw new BadRequestException(
        'effectiveFrom cannot be after effectiveTo',
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.discountRule.update({
        where: { id: ruleId },
        data: {
          name: input.name,
          code: input.code,
          scope: input.scope,
          valueType: input.valueType,
          value:
            input.value !== undefined
              ? new Prisma.Decimal(input.value)
              : undefined,
          minDiscountPercent:
            input.minDiscountPercent !== undefined
              ? input.minDiscountPercent !== null
                ? new Prisma.Decimal(input.minDiscountPercent)
                : null
              : undefined,
          maxDiscountPercent:
            input.maxDiscountPercent !== undefined
              ? input.maxDiscountPercent !== null
                ? new Prisma.Decimal(input.maxDiscountPercent)
                : null
              : undefined,
          maxDiscountAmount:
            input.maxDiscountAmount !== undefined
              ? input.maxDiscountAmount !== null
                ? new Prisma.Decimal(input.maxDiscountAmount)
                : null
              : undefined,
          minOrderAmount:
            input.minOrderAmount !== undefined
              ? input.minOrderAmount !== null
                ? new Prisma.Decimal(input.minOrderAmount)
                : null
              : undefined,
          productId: input.productId,
          partyId: input.partyId,
          tierId: input.tierId,
          priority: input.priority,
          stackable: input.stackable,
          effectiveFrom:
            input.effectiveFrom !== undefined ? effectiveFrom : undefined,
          effectiveTo:
            input.effectiveTo !== undefined ? effectiveTo : undefined,
          isActive: input.isActive,
          reason: input.reason,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'DISCOUNT_RULE_UPDATED',
          entityType: 'DiscountRule',
          entityId: rule.id,
          payload: { name: rule.name, isActive: rule.isActive },
        },
      });

      return rule;
    });

    return this.serializeRule(updated);
  }

  async setRuleActive(
    businessId: string,
    actorUserId: string,
    ruleId: string,
    isActive: boolean,
  ) {
    const existing = await this.prisma.discountRule.findFirst({
      where: { id: ruleId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Discount rule not found');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const rule = await tx.discountRule.update({
        where: { id: ruleId },
        data: { isActive },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: isActive
            ? 'DISCOUNT_RULE_ACTIVATED'
            : 'DISCOUNT_RULE_DEACTIVATED',
          entityType: 'DiscountRule',
          entityId: rule.id,
          payload: { name: rule.name, isActive },
        },
      });

      return rule;
    });

    return this.serializeRule(updated);
  }

  async evaluateDiscount(
    businessId: string,
    user: AuthenticatedUser,
    input: EvaluateDiscountInput,
  ): Promise<EvaluatedDiscountResult> {
    return this.evaluateDiscountInTx(this.prisma, businessId, user.userId, input);
  }

  async evaluateDiscountInTx(
    tx: Prisma.TransactionClient | PrismaService,
    businessId: string,
    actorUserId: string,
    input: EvaluateDiscountInput,
    now: Date = new Date(),
  ): Promise<EvaluatedDiscountResult> {
    const settingsRecord = await tx.businessDiscountSetting.findUnique({
      where: { businessId },
    });

    const settings = {
      defaultDiscountType: settingsRecord?.defaultDiscountType ?? 'PERCENTAGE',
      defaultDiscountValue: settingsRecord?.defaultDiscountValue ?? ZERO,
      minDiscountPercent: settingsRecord?.minDiscountPercent ?? ZERO,
      maxDiscountPercent:
        settingsRecord?.maxDiscountPercent ?? new Prisma.Decimal('50.00'),
      maxInvoiceDiscountAmount: settingsRecord?.maxInvoiceDiscountAmount ?? null,
      allowManualOverride: settingsRecord?.allowManualOverride ?? true,
      allowStaffDiscounts: settingsRecord?.allowStaffDiscounts ?? false,
      staffMaxDiscountPercent:
        settingsRecord?.staffMaxDiscountPercent ?? new Prisma.Decimal('10.00'),
    };

    const productIds = Array.from(
      new Set(input.items.map((item) => item.productId)),
    );
    const products = await tx.product.findMany({
      where: { businessId, id: { in: productIds } },
      select: { id: true, salePrice: true },
    });
    if (products.length !== productIds.length) {
      throw new NotFoundException('One or more products were not found');
    }
    const productMap = new Map(products.map((p) => [p.id, p]));

    let orderSubtotal = ZERO;
    const lineSubtotalsByProduct = new Map<string, Prisma.Decimal>();
    for (const item of input.items) {
      const product = productMap.get(item.productId)!;
      const unitPrice = toDecimal(item.unitPrice ?? product.salePrice);
      const lineSub = roundMoney(toDecimal(item.quantity).mul(unitPrice));
      orderSubtotal = orderSubtotal.add(lineSub);
      const prev = lineSubtotalsByProduct.get(item.productId) ?? ZERO;
      lineSubtotalsByProduct.set(item.productId, prev.add(lineSub));
    }
    orderSubtotal = roundMoney(orderSubtotal);

    let tierId: string | null = null;
    if (input.partyId) {
      const party = await tx.party.findFirst({
        where: { id: input.partyId, businessId },
        select: { id: true, pricingTierId: true },
      });
      if (!party) {
        throw new NotFoundException('Customer not found');
      }
      tierId = party.pricingTierId;
    }

    const actor = await tx.user.findFirst({
      where: { id: actorUserId, businessId },
      include: { role: { select: { name: true, permissions: true } } },
    });
    const isManager = hasPdlPermission(
      actor?.role?.name,
      actor?.role?.permissions,
    );

    const hasManualInput =
      (input.manualDiscountAmount !== undefined &&
        input.manualDiscountAmount !== null &&
        new Prisma.Decimal(input.manualDiscountAmount).gt(ZERO)) ||
      (input.manualDiscountPercent !== undefined &&
        input.manualDiscountPercent !== null &&
        new Prisma.Decimal(input.manualDiscountPercent).gt(ZERO));

    // 1. Explicit manual discount
    if (hasManualInput) {
      if (!settings.allowManualOverride) {
        throw new ForbiddenException(
          'Manual discount overrides are disabled for this business',
        );
      }

      const calc =
        input.manualDiscountPercent !== undefined &&
        input.manualDiscountPercent !== null
          ? computeDiscountAmountForBase(
              orderSubtotal,
              'PERCENTAGE',
              input.manualDiscountPercent,
              settings.maxInvoiceDiscountAmount,
            )
          : computeDiscountAmountForBase(
              orderSubtotal,
              'FIXED',
              input.manualDiscountAmount ?? '0.00',
              settings.maxInvoiceDiscountAmount,
            );

      const effectivePercent = orderSubtotal.gt(ZERO)
        ? roundMoney(calc.discountAmount.mul(new Prisma.Decimal(100)).div(orderSubtotal))
        : ZERO;

      if (!isManager) {
        if (!settings.allowStaffDiscounts) {
          throw new ForbiddenException(
            'Staff users are not permitted to apply manual discounts',
          );
        }
        if (effectivePercent.gt(settings.staffMaxDiscountPercent)) {
          throw new ForbiddenException(
            `Discount ${effectivePercent.toFixed(2)}% exceeds staff maximum limit of ${settings.staffMaxDiscountPercent.toFixed(2)}%`,
          );
        }
      }

      this.assertWithinBusinessLimits(
        calc.discountAmount,
        effectivePercent,
        settings,
      );

      return {
        appliedRuleId: null,
        appliedRuleName: null,
        scope: 'MANUAL',
        discountAmount: serializeMoney(calc.discountAmount),
        effectivePercent: serializeMoney(effectivePercent),
        orderSubtotal: serializeMoney(orderSubtotal),
        discountReason: input.discountReason ?? null,
        discountOverrideByUserId: isManager ? actorUserId : null,
      };
    }

    // 2. Explicit discount rule
    if (input.discountRuleId) {
      const rule = await tx.discountRule.findFirst({
        where: { id: input.discountRuleId, businessId },
      });
      if (!rule) {
        throw new NotFoundException('Discount rule not found');
      }
      if (
        !isDiscountRuleEligible(rule, {
          orderSubtotal,
          partyId: input.partyId,
          tierId,
          productIds,
          now,
        })
      ) {
        throw new BadRequestException(
          `Discount rule "${rule.name}" is not eligible for this order`,
        );
      }

      const targetBase =
        rule.scope === 'PRODUCT' && rule.productId
          ? (lineSubtotalsByProduct.get(rule.productId) ?? ZERO)
          : orderSubtotal;

      const calc = computeDiscountAmountForBase(
        targetBase,
        rule.valueType,
        rule.value,
        rule.maxDiscountAmount,
      );

      const overallPercent = orderSubtotal.gt(ZERO)
        ? roundMoney(calc.discountAmount.mul(new Prisma.Decimal(100)).div(orderSubtotal))
        : ZERO;

      this.assertWithinRuleLimits(calc.effectivePercent, rule);
      this.assertWithinBusinessLimits(
        calc.discountAmount,
        overallPercent,
        settings,
      );

      return {
        appliedRuleId: rule.id,
        appliedRuleName: rule.name,
        scope: rule.scope,
        discountAmount: serializeMoney(calc.discountAmount),
        effectivePercent: serializeMoney(overallPercent),
        orderSubtotal: serializeMoney(orderSubtotal),
        discountReason: input.discountReason ?? rule.reason ?? rule.name,
        discountOverrideByUserId: null,
      };
    }

    // 3. Auto-evaluate highest-precedence eligible rule (non-stacking by default)
    const activeRules = await tx.discountRule.findMany({
      where: { businessId, isActive: true },
    });

    const eligible = sortDiscountRulesByPrecedence(
      activeRules.filter((rule) =>
        isDiscountRuleEligible(rule, {
          orderSubtotal,
          partyId: input.partyId,
          tierId,
          productIds,
          now,
        }),
      ),
    );

    if (eligible.length > 0) {
      const winner = eligible[0];
      const targetBase =
        winner.scope === 'PRODUCT' && winner.productId
          ? (lineSubtotalsByProduct.get(winner.productId) ?? ZERO)
          : orderSubtotal;

      const calc = computeDiscountAmountForBase(
        targetBase,
        winner.valueType,
        winner.value,
        winner.maxDiscountAmount,
      );

      const overallPercent = orderSubtotal.gt(ZERO)
        ? roundMoney(calc.discountAmount.mul(new Prisma.Decimal(100)).div(orderSubtotal))
        : ZERO;

      this.assertWithinRuleLimits(calc.effectivePercent, winner);
      this.assertWithinBusinessLimits(
        calc.discountAmount,
        overallPercent,
        settings,
      );

      return {
        appliedRuleId: winner.id,
        appliedRuleName: winner.name,
        scope: winner.scope,
        discountAmount: serializeMoney(calc.discountAmount),
        effectivePercent: serializeMoney(overallPercent),
        orderSubtotal: serializeMoney(orderSubtotal),
        discountReason: input.discountReason ?? winner.reason ?? winner.name,
        discountOverrideByUserId: null,
      };
    }

    // 4. Fallback to business default discount if > 0
    if (settings.defaultDiscountValue.gt(ZERO)) {
      const calc = computeDiscountAmountForBase(
        orderSubtotal,
        settings.defaultDiscountType,
        settings.defaultDiscountValue,
        settings.maxInvoiceDiscountAmount,
      );

      return {
        appliedRuleId: null,
        appliedRuleName: 'Business Default Discount',
        scope: 'BUSINESS_DEFAULT',
        discountAmount: serializeMoney(calc.discountAmount),
        effectivePercent: serializeMoney(calc.effectivePercent),
        orderSubtotal: serializeMoney(orderSubtotal),
        discountReason: input.discountReason ?? 'Business default discount',
        discountOverrideByUserId: null,
      };
    }

    return {
      appliedRuleId: null,
      appliedRuleName: null,
      scope: null,
      discountAmount: '0.00',
      effectivePercent: '0.00',
      orderSubtotal: serializeMoney(orderSubtotal),
      discountReason: null,
      discountOverrideByUserId: null,
    };
  }

  private assertWithinRuleLimits(
    effectivePercent: Prisma.Decimal,
    rule: {
      name: string;
      minDiscountPercent: Prisma.Decimal | null;
      maxDiscountPercent: Prisma.Decimal | null;
    },
  ) {
    if (
      rule.minDiscountPercent !== null &&
      effectivePercent.lt(rule.minDiscountPercent)
    ) {
      throw new BadRequestException(
        `Discount for rule "${rule.name}" is below minimum ${rule.minDiscountPercent.toFixed(2)}%`,
      );
    }
    if (
      rule.maxDiscountPercent !== null &&
      effectivePercent.gt(rule.maxDiscountPercent)
    ) {
      throw new BadRequestException(
        `Discount for rule "${rule.name}" exceeds maximum ${rule.maxDiscountPercent.toFixed(2)}%`,
      );
    }
  }

  private assertWithinBusinessLimits(
    discountAmount: Prisma.Decimal,
    effectivePercent: Prisma.Decimal,
    settings: {
      minDiscountPercent: Prisma.Decimal;
      maxDiscountPercent: Prisma.Decimal;
      maxInvoiceDiscountAmount: Prisma.Decimal | null;
    },
  ) {
    if (
      discountAmount.gt(ZERO) &&
      effectivePercent.lt(settings.minDiscountPercent)
    ) {
      throw new BadRequestException(
        `Discount ${effectivePercent.toFixed(2)}% is below business minimum ${settings.minDiscountPercent.toFixed(2)}%`,
      );
    }
    if (effectivePercent.gt(settings.maxDiscountPercent)) {
      throw new BadRequestException(
        `Discount ${effectivePercent.toFixed(2)}% exceeds business maximum ${settings.maxDiscountPercent.toFixed(2)}%`,
      );
    }
    if (
      settings.maxInvoiceDiscountAmount !== null &&
      discountAmount.gt(settings.maxInvoiceDiscountAmount)
    ) {
      throw new BadRequestException(
        `Discount amount ${discountAmount.toFixed(2)} exceeds maximum invoice discount ${settings.maxInvoiceDiscountAmount.toFixed(2)}`,
      );
    }
  }

  private async validateRuleRelations(
    businessId: string,
    input: {
      productId?: string | null;
      partyId?: string | null;
      tierId?: string | null;
    },
  ) {
    if (input.productId) {
      const product = await this.prisma.product.findFirst({
        where: { id: input.productId, businessId },
        select: { id: true },
      });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
    }
    if (input.partyId) {
      const party = await this.prisma.party.findFirst({
        where: { id: input.partyId, businessId },
        select: { id: true },
      });
      if (!party) {
        throw new NotFoundException('Customer not found');
      }
    }
    if (input.tierId) {
      const tier = await this.prisma.pricingTier.findFirst({
        where: { id: input.tierId, businessId },
        select: { id: true },
      });
      if (!tier) {
        throw new NotFoundException('Pricing tier not found');
      }
    }
  }

  private serializeRule(rule: Prisma.DiscountRuleGetPayload<object>) {
    return {
      ...rule,
      value: serializeMoney(rule.value),
      minDiscountPercent:
        rule.minDiscountPercent !== null
          ? serializeMoney(rule.minDiscountPercent)
          : null,
      maxDiscountPercent:
        rule.maxDiscountPercent !== null
          ? serializeMoney(rule.maxDiscountPercent)
          : null,
      maxDiscountAmount:
        rule.maxDiscountAmount !== null
          ? serializeMoney(rule.maxDiscountAmount)
          : null,
      minOrderAmount:
        rule.minOrderAmount !== null ? serializeMoney(rule.minOrderAmount) : null,
    };
  }
}
