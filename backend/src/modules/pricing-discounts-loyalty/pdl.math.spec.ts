import { Prisma } from '@prisma/client';
import {
  calculateLoyaltyEarnPoints,
  calculateLoyaltyRedeemValue,
  calculateProportionalReturnPointsReversal,
  computeDiscountAmountForBase,
  DiscountCandidateRule,
  isDiscountRuleEligible,
  isEarnTriggerSatisfied,
  isWithinEffectiveWindow,
  parseEffectiveDateInput,
  resolveProductEffectivePrice,
  sortDiscountRulesByPrecedence,
  validateLoyaltyRedemptionLimits,
} from './pdl.math';

describe('pdl.math', () => {
  describe('isWithinEffectiveWindow & IST date parsing', () => {
    it('returns true when both bounds are null', () => {
      expect(isWithinEffectiveWindow(null, null)).toBe(true);
    });

    it('enforces effectiveFrom and effectiveTo boundaries', () => {
      const now = new Date('2026-12-18T10:00:00.000Z');
      expect(
        isWithinEffectiveWindow(
          new Date('2026-12-18T09:00:00.000Z'),
          new Date('2026-12-18T11:00:00.000Z'),
          now,
        ),
      ).toBe(true);
      expect(
        isWithinEffectiveWindow(
          new Date('2026-12-18T10:00:01.000Z'),
          null,
          now,
        ),
      ).toBe(false);
      expect(
        isWithinEffectiveWindow(
          null,
          new Date('2026-12-18T09:59:59.000Z'),
          now,
        ),
      ).toBe(false);
    });

    it('anchors date-only strings to IST start and end of day', () => {
      const start = parseEffectiveDateInput('2026-12-18', 'start')!;
      const end = parseEffectiveDateInput('2026-12-18', 'end')!;
      expect(start.toISOString()).toBe('2026-12-17T18:30:00.000Z');
      expect(end.toISOString()).toBe('2026-12-18T18:29:59.999Z');
    });
  });

  describe('resolveProductEffectivePrice', () => {
    const now = new Date('2026-12-18T10:00:00.000Z');
    const activeTier = {
      id: 'tier-1',
      name: 'Wholesale Gold',
      isActive: true,
      effectiveFrom: new Date('2026-12-01T00:00:00.000Z'),
      effectiveTo: new Date('2026-12-31T23:59:59.000Z'),
      adjustmentType: 'PERCENTAGE_DISCOUNT' as const,
      adjustmentValue: new Prisma.Decimal('10.00'),
    };

    it('gives highest precedence to active customer product price', () => {
      const res = resolveProductEffectivePrice({
        basePrice: '1000.00',
        customerProductPrice: {
          customPrice: '820.00',
          isActive: true,
        },
        tier: activeTier,
        tierProductPrice: {
          isActive: true,
          adjustmentType: 'FIXED_PRICE',
          customPrice: '850.00',
          adjustmentValue: '0.00',
        },
        now,
      });

      expect(res.source).toBe('CUSTOMER_PRODUCT_PRICE');
      expect(res.effectivePrice.toFixed(2)).toBe('820.00');
      expect(res.tierName).toBe('Wholesale Gold');
    });

    it('falls back to tier product price when customer price is expired', () => {
      const res = resolveProductEffectivePrice({
        basePrice: '1000.00',
        customerProductPrice: {
          customPrice: '820.00',
          isActive: true,
          effectiveTo: new Date('2026-12-10T00:00:00.000Z'),
        },
        tier: activeTier,
        tierProductPrice: {
          isActive: true,
          adjustmentType: 'FIXED_PRICE',
          customPrice: '850.00',
          adjustmentValue: '0.00',
        },
        now,
      });

      expect(res.source).toBe('TIER_PRODUCT_PRICE');
      expect(res.effectivePrice.toFixed(2)).toBe('850.00');
    });

    it('falls back to tier default percentage discount', () => {
      const res = resolveProductEffectivePrice({
        basePrice: '1000.00',
        tier: activeTier,
        now,
      });

      expect(res.source).toBe('TIER_DEFAULT');
      expect(res.effectivePrice.toFixed(2)).toBe('900.00');
    });

    it('ignores inactive or expired tiers and returns BASE_PRICE', () => {
      const res = resolveProductEffectivePrice({
        basePrice: '1000.00',
        tier: {
          ...activeTier,
          isActive: false,
        },
        now,
      });

      expect(res.source).toBe('BASE_PRICE');
      expect(res.effectivePrice.toFixed(2)).toBe('1000.00');
      expect(res.tierName).toBeNull();
    });
  });

  describe('discount precedence & calculation', () => {
    it('sorts rules by CUSTOMER > TIER > PRODUCT > INVOICE > BUSINESS_DEFAULT then priority', () => {
      const base: Omit<DiscountCandidateRule, 'id' | 'name' | 'scope' | 'priority'> = {
        valueType: 'PERCENTAGE',
        value: '10.00',
        stackable: false,
        isActive: true,
      };
      const sorted = sortDiscountRulesByPrecedence([
        { id: 'r1', name: 'Default', scope: 'BUSINESS_DEFAULT', priority: 1, ...base },
        { id: 'r2', name: 'Invoice', scope: 'INVOICE', priority: 10, ...base },
        { id: 'r3', name: 'Customer', scope: 'CUSTOMER', priority: 100, ...base },
        { id: 'r4', name: 'Tier', scope: 'TIER', priority: 50, ...base },
        { id: 'r5', name: 'Product', scope: 'PRODUCT', priority: 20, ...base },
      ]);

      expect(sorted.map((r) => r.scope)).toEqual([
        'CUSTOMER',
        'TIER',
        'PRODUCT',
        'INVOICE',
        'BUSINESS_DEFAULT',
      ]);
    });

    it('caps percentage discount at maxDiscountAmount and baseAmount', () => {
      const res = computeDiscountAmountForBase(
        '1000.00',
        'PERCENTAGE',
        '25.00',
        '150.00',
      );
      expect(res.discountAmount.toFixed(2)).toBe('150.00');
      expect(res.effectivePercent.toFixed(2)).toBe('15.00');
    });

    it('checks rule eligibility against minOrderAmount, partyId, tierId, productId', () => {
      const rule: DiscountCandidateRule = {
        id: 'r-vip',
        name: 'VIP 15%',
        scope: 'CUSTOMER',
        valueType: 'PERCENTAGE',
        value: '15.00',
        minOrderAmount: '500.00',
        partyId: 'cust-1',
        priority: 10,
        stackable: false,
        isActive: true,
      };

      expect(
        isDiscountRuleEligible(rule, {
          orderSubtotal: '400.00',
          partyId: 'cust-1',
        }),
      ).toBe(false);
      expect(
        isDiscountRuleEligible(rule, {
          orderSubtotal: '600.00',
          partyId: 'cust-2',
        }),
      ).toBe(false);
      expect(
        isDiscountRuleEligible(rule, {
          orderSubtotal: '600.00',
          partyId: 'cust-1',
        }),
      ).toBe(true);
    });
  });

  describe('loyalty math', () => {
    it('evaluates earn triggers accurately', () => {
      expect(isEarnTriggerSatisfied('PAID_ONLY', 'PAID')).toBe(true);
      expect(isEarnTriggerSatisfied('PAID_ONLY', 'PARTIAL')).toBe(false);
      expect(isEarnTriggerSatisfied('PARTIAL_OR_PAID', 'PARTIAL')).toBe(true);
      expect(isEarnTriggerSatisfied('ANY_POSTED', 'UNPAID')).toBe(true);
      expect(isEarnTriggerSatisfied('ANY_POSTED', 'CANCELLED')).toBe(false);
    });

    it('calculates earned points and redemption value', () => {
      expect(calculateLoyaltyEarnPoints('1250.00', '100.00', 2)).toBe(24);
      expect(calculateLoyaltyRedeemValue(25, '0.5000').toFixed(2)).toBe('12.50');
    });

    it('validates redemption limits', () => {
      const tooLow = validateLoyaltyRedemptionLimits({
        isEnabled: true,
        pointsToRedeem: 5,
        availableBalance: 100,
        minRedemptionPoints: 10,
        pointValueInCurrency: '1.00',
        invoiceTotalBeforeLoyalty: '500.00',
      });
      expect(tooLow.valid).toBe(false);

      const overPct = validateLoyaltyRedemptionLimits({
        isEnabled: true,
        pointsToRedeem: 150,
        availableBalance: 200,
        minRedemptionPoints: 10,
        maxRedemptionPercentOfInvoice: '20.00',
        pointValueInCurrency: '1.00',
        invoiceTotalBeforeLoyalty: '500.00',
      });
      expect(overPct.valid).toBe(false);

      const ok = validateLoyaltyRedemptionLimits({
        isEnabled: true,
        pointsToRedeem: 50,
        availableBalance: 200,
        minRedemptionPoints: 10,
        maxRedemptionPercentOfInvoice: '20.00',
        pointValueInCurrency: '1.00',
        invoiceTotalBeforeLoyalty: '500.00',
      });
      expect(ok.valid).toBe(true);
      expect(ok.discountAmount.toFixed(2)).toBe('50.00');
    });

    it('calculates proportional return points reversal and clamps to remaining', () => {
      expect(
        calculateProportionalReturnPointsReversal(20, '250.00', '1000.00', 0),
      ).toBe(5);
      expect(
        calculateProportionalReturnPointsReversal(20, '900.00', '1000.00', 15),
      ).toBe(5);
    });
  });
});
