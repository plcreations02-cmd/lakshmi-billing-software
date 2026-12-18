import {
  DiscountScope,
  DiscountValueType,
  LoyaltyEarnTrigger,
  PricingAdjustmentType,
  Prisma,
} from '@prisma/client';

export type DecimalInput = Prisma.Decimal | string | number;

const ZERO = new Prisma.Decimal(0);
const ONE = new Prisma.Decimal(1);
const HUNDRED = new Prisma.Decimal(100);
const IST_OFFSET_MS = 330 * 60 * 1000;

export const DISCOUNT_SCOPE_PRECEDENCE: Record<DiscountScope, number> = {
  CUSTOMER: 5,
  TIER: 4,
  PRODUCT: 3,
  INVOICE: 2,
  BUSINESS_DEFAULT: 1,
};

export function toDecimal(value: DecimalInput | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) {
    return ZERO;
  }
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function toIstDateKey(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const month = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const day = String(ist.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseEffectiveDateInput(
  value: string | Date | null | undefined,
  boundary: 'start' | 'end',
): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(
      boundary === 'start'
        ? `${trimmed}T00:00:00.000+05:30`
        : `${trimmed}T23:59:59.999+05:30`,
    );
  }
  return new Date(trimmed);
}

export function isWithinEffectiveWindow(
  effectiveFrom: Date | string | null | undefined,
  effectiveTo: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  const nowMs = now.getTime();
  if (effectiveFrom !== null && effectiveFrom !== undefined) {
    const fromDate =
      effectiveFrom instanceof Date ? effectiveFrom : new Date(effectiveFrom);
    if (nowMs < fromDate.getTime()) {
      return false;
    }
  }
  if (effectiveTo !== null && effectiveTo !== undefined) {
    const toDate =
      effectiveTo instanceof Date ? effectiveTo : new Date(effectiveTo);
    if (nowMs > toDate.getTime()) {
      return false;
    }
  }
  return true;
}

export type ResolvedPriceSource =
  | 'CUSTOMER_PRODUCT_PRICE'
  | 'TIER_PRODUCT_PRICE'
  | 'TIER_DEFAULT'
  | 'BASE_PRICE';

export interface ResolveProductPriceInput {
  basePrice: DecimalInput;
  customerProductPrice?: {
    customPrice: DecimalInput;
    isActive: boolean;
    effectiveFrom?: Date | null;
    effectiveTo?: Date | null;
  } | null;
  tier?: {
    id: string;
    name: string;
    isActive: boolean;
    effectiveFrom?: Date | null;
    effectiveTo?: Date | null;
    adjustmentType: PricingAdjustmentType;
    adjustmentValue: DecimalInput;
  } | null;
  tierProductPrice?: {
    isActive: boolean;
    effectiveFrom?: Date | null;
    effectiveTo?: Date | null;
    adjustmentType: PricingAdjustmentType;
    customPrice?: DecimalInput | null;
    adjustmentValue: DecimalInput;
  } | null;
  now?: Date;
}

export interface ResolvedProductPriceResult {
  basePrice: Prisma.Decimal;
  effectivePrice: Prisma.Decimal;
  source: ResolvedPriceSource;
  tierName: string | null;
}

function applyPricingAdjustment(
  basePrice: Prisma.Decimal,
  adjustmentType: PricingAdjustmentType,
  adjustmentValue: DecimalInput,
  customPrice?: DecimalInput | null,
): Prisma.Decimal {
  const adj = toDecimal(adjustmentValue);
  let computed: Prisma.Decimal;

  switch (adjustmentType) {
    case 'FIXED_PRICE':
      computed =
        customPrice !== null && customPrice !== undefined
          ? toDecimal(customPrice)
          : adj;
      break;
    case 'PERCENTAGE_DISCOUNT': {
      const clampedPct = Prisma.Decimal.min(
        Prisma.Decimal.max(adj, ZERO),
        HUNDRED,
      );
      computed = basePrice.mul(HUNDRED.sub(clampedPct)).div(HUNDRED);
      break;
    }
    case 'FIXED_DISCOUNT':
      computed = basePrice.sub(Prisma.Decimal.max(adj, ZERO));
      break;
    default:
      computed = basePrice;
  }

  return roundMoney(Prisma.Decimal.max(computed, ZERO));
}

export function resolveProductEffectivePrice(
  input: ResolveProductPriceInput,
): ResolvedProductPriceResult {
  const now = input.now ?? new Date();
  const basePrice = roundMoney(Prisma.Decimal.max(toDecimal(input.basePrice), ZERO));

  const tierIsActive =
    Boolean(input.tier) &&
    input.tier!.isActive &&
    isWithinEffectiveWindow(input.tier!.effectiveFrom, input.tier!.effectiveTo, now);
  const activeTierName = tierIsActive ? input.tier!.name : null;

  if (
    input.customerProductPrice &&
    input.customerProductPrice.isActive &&
    isWithinEffectiveWindow(
      input.customerProductPrice.effectiveFrom,
      input.customerProductPrice.effectiveTo,
      now,
    )
  ) {
    return {
      basePrice,
      effectivePrice: roundMoney(
        Prisma.Decimal.max(toDecimal(input.customerProductPrice.customPrice), ZERO),
      ),
      source: 'CUSTOMER_PRODUCT_PRICE',
      tierName: activeTierName,
    };
  }

  if (tierIsActive && input.tier) {
    if (
      input.tierProductPrice &&
      input.tierProductPrice.isActive &&
      isWithinEffectiveWindow(
        input.tierProductPrice.effectiveFrom,
        input.tierProductPrice.effectiveTo,
        now,
      )
    ) {
      return {
        basePrice,
        effectivePrice: applyPricingAdjustment(
          basePrice,
          input.tierProductPrice.adjustmentType,
          input.tierProductPrice.adjustmentValue,
          input.tierProductPrice.customPrice,
        ),
        source: 'TIER_PRODUCT_PRICE',
        tierName: input.tier.name,
      };
    }

    return {
      basePrice,
      effectivePrice: applyPricingAdjustment(
        basePrice,
        input.tier.adjustmentType,
        input.tier.adjustmentValue,
      ),
      source: 'TIER_DEFAULT',
      tierName: input.tier.name,
    };
  }

  return {
    basePrice,
    effectivePrice: basePrice,
    source: 'BASE_PRICE',
    tierName: null,
  };
}

export interface DiscountCalculationResult {
  discountAmount: Prisma.Decimal;
  effectivePercent: Prisma.Decimal;
}

export function computeDiscountAmountForBase(
  baseAmount: DecimalInput,
  valueType: DiscountValueType,
  value: DecimalInput,
  maxDiscountAmount?: DecimalInput | null,
): DiscountCalculationResult {
  const base = roundMoney(Prisma.Decimal.max(toDecimal(baseAmount), ZERO));
  if (base.lte(ZERO)) {
    return { discountAmount: ZERO, effectivePercent: ZERO };
  }

  const rawValue = Prisma.Decimal.max(toDecimal(value), ZERO);
  let discountAmount =
    valueType === 'PERCENTAGE'
      ? roundMoney(base.mul(Prisma.Decimal.min(rawValue, HUNDRED)).div(HUNDRED))
      : roundMoney(rawValue);

  if (maxDiscountAmount !== null && maxDiscountAmount !== undefined) {
    const cap = roundMoney(Prisma.Decimal.max(toDecimal(maxDiscountAmount), ZERO));
    discountAmount = Prisma.Decimal.min(discountAmount, cap);
  }

  discountAmount = roundMoney(Prisma.Decimal.min(discountAmount, base));
  const effectivePercent = roundMoney(discountAmount.mul(HUNDRED).div(base));

  return { discountAmount, effectivePercent };
}

export interface DiscountCandidateRule {
  id: string;
  name: string;
  scope: DiscountScope;
  valueType: DiscountValueType;
  value: DecimalInput;
  minDiscountPercent?: DecimalInput | null;
  maxDiscountPercent?: DecimalInput | null;
  maxDiscountAmount?: DecimalInput | null;
  minOrderAmount?: DecimalInput | null;
  productId?: string | null;
  partyId?: string | null;
  tierId?: string | null;
  priority: number;
  stackable: boolean;
  effectiveFrom?: Date | null;
  effectiveTo?: Date | null;
  isActive: boolean;
}

export function sortDiscountRulesByPrecedence<T extends DiscountCandidateRule>(
  rules: T[],
): T[] {
  return [...rules].sort((a, b) => {
    const scopeDiff =
      DISCOUNT_SCOPE_PRECEDENCE[b.scope] - DISCOUNT_SCOPE_PRECEDENCE[a.scope];
    if (scopeDiff !== 0) {
      return scopeDiff;
    }
    return a.priority - b.priority;
  });
}

export function isDiscountRuleEligible(
  rule: DiscountCandidateRule,
  context: {
    orderSubtotal: DecimalInput;
    partyId?: string | null;
    tierId?: string | null;
    productIds?: string[];
    now?: Date;
  },
): boolean {
  if (!rule.isActive) {
    return false;
  }
  if (
    !isWithinEffectiveWindow(rule.effectiveFrom, rule.effectiveTo, context.now)
  ) {
    return false;
  }
  if (rule.minOrderAmount !== null && rule.minOrderAmount !== undefined) {
    if (toDecimal(context.orderSubtotal).lt(toDecimal(rule.minOrderAmount))) {
      return false;
    }
  }
  if (rule.partyId && rule.partyId !== context.partyId) {
    return false;
  }
  if (rule.tierId && rule.tierId !== context.tierId) {
    return false;
  }
  if (rule.productId) {
    const productSet = new Set(context.productIds ?? []);
    if (!productSet.has(rule.productId)) {
      return false;
    }
  }
  return true;
}

export function isEarnTriggerSatisfied(
  earnTrigger: LoyaltyEarnTrigger,
  invoiceStatus: string,
): boolean {
  if (invoiceStatus === 'CANCELLED') {
    return false;
  }
  switch (earnTrigger) {
    case 'PAID_ONLY':
      return invoiceStatus === 'PAID';
    case 'PARTIAL_OR_PAID':
      return invoiceStatus === 'PAID' || invoiceStatus === 'PARTIAL';
    case 'ANY_POSTED':
      return true;
    default:
      return false;
  }
}

export function calculateLoyaltyEarnPoints(
  eligibleAmount: DecimalInput,
  earnAmountPerPoint: DecimalInput,
  pointsPerUnit: number,
): number {
  const amount = toDecimal(eligibleAmount);
  const perPoint = toDecimal(earnAmountPerPoint);

  if (amount.lte(ZERO) || perPoint.lte(ZERO) || pointsPerUnit <= 0) {
    return 0;
  }

  return amount.div(perPoint).floor().mul(pointsPerUnit).toNumber();
}

export function calculateLoyaltyRedeemValue(
  pointsToRedeem: number,
  pointValueInCurrency: DecimalInput,
): Prisma.Decimal {
  if (pointsToRedeem <= 0) {
    return ZERO;
  }
  const valuePerPoint = Prisma.Decimal.max(toDecimal(pointValueInCurrency), ZERO);
  return roundMoney(new Prisma.Decimal(pointsToRedeem).mul(valuePerPoint));
}

export function validateLoyaltyRedemptionLimits(input: {
  isEnabled: boolean;
  pointsToRedeem: number;
  availableBalance: number;
  minRedemptionPoints: number;
  maxRedemptionPerInvoicePoints?: number | null;
  maxRedemptionPercentOfInvoice?: DecimalInput | null;
  pointValueInCurrency: DecimalInput;
  invoiceTotalBeforeLoyalty: DecimalInput;
}): { valid: boolean; reason?: string; discountAmount: Prisma.Decimal } {
  const { pointsToRedeem } = input;
  if (pointsToRedeem <= 0) {
    return { valid: true, discountAmount: ZERO };
  }
  if (!input.isEnabled) {
    return {
      valid: false,
      reason: 'Loyalty program is not enabled for this business',
      discountAmount: ZERO,
    };
  }
  if (pointsToRedeem < input.minRedemptionPoints) {
    return {
      valid: false,
      reason: `Minimum ${input.minRedemptionPoints} loyalty points required to redeem`,
      discountAmount: ZERO,
    };
  }
  if (pointsToRedeem > input.availableBalance) {
    return {
      valid: false,
      reason: `Insufficient loyalty points balance. Available: ${input.availableBalance}, requested: ${pointsToRedeem}`,
      discountAmount: ZERO,
    };
  }
  if (
    input.maxRedemptionPerInvoicePoints !== null &&
    input.maxRedemptionPerInvoicePoints !== undefined &&
    pointsToRedeem > input.maxRedemptionPerInvoicePoints
  ) {
    return {
      valid: false,
      reason: `Cannot redeem more than ${input.maxRedemptionPerInvoicePoints} points per invoice`,
      discountAmount: ZERO,
    };
  }

  const invoiceTotal = roundMoney(
    Prisma.Decimal.max(toDecimal(input.invoiceTotalBeforeLoyalty), ZERO),
  );
  const discountAmount = calculateLoyaltyRedeemValue(
    pointsToRedeem,
    input.pointValueInCurrency,
  );

  if (discountAmount.gt(invoiceTotal)) {
    return {
      valid: false,
      reason: 'Loyalty redemption value cannot exceed invoice total',
      discountAmount: ZERO,
    };
  }

  if (
    input.maxRedemptionPercentOfInvoice !== null &&
    input.maxRedemptionPercentOfInvoice !== undefined
  ) {
    const maxPct = toDecimal(input.maxRedemptionPercentOfInvoice);
    const maxAllowedAmount = roundMoney(invoiceTotal.mul(maxPct).div(HUNDRED));
    if (discountAmount.gt(maxAllowedAmount)) {
      return {
        valid: false,
        reason: `Loyalty redemption exceeds maximum allowed ${maxPct.toFixed(2)}% of invoice total`,
        discountAmount: ZERO,
      };
    }
  }

  return { valid: true, discountAmount };
}

export function calculateProportionalReturnPointsReversal(
  originalEarnedPoints: number,
  returnTotalAmount: DecimalInput,
  originalInvoiceTotalAmount: DecimalInput,
  alreadyReversedPoints: number = 0,
): number {
  if (originalEarnedPoints <= 0) {
    return 0;
  }
  const returnTotal = toDecimal(returnTotalAmount);
  const originalTotal = toDecimal(originalInvoiceTotalAmount);
  if (returnTotal.lte(ZERO) || originalTotal.lte(ZERO)) {
    return 0;
  }

  const ratio = Prisma.Decimal.min(returnTotal.div(originalTotal), ONE);
  const rawReversal = new Prisma.Decimal(originalEarnedPoints)
    .mul(ratio)
    .floor()
    .toNumber();

  const remainingReversible = Math.max(
    0,
    originalEarnedPoints - Math.max(0, alreadyReversedPoints),
  );
  return Math.max(0, Math.min(rawReversal, remainingReversible));
}
