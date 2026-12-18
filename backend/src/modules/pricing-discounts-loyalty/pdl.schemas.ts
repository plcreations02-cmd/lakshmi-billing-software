import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const PricingAdjustmentTypeEnum = z.enum([
  'FIXED_PRICE',
  'PERCENTAGE_DISCOUNT',
  'FIXED_DISCOUNT',
]);
export type PricingAdjustmentTypeValue = z.infer<
  typeof PricingAdjustmentTypeEnum
>;

export const DiscountScopeEnum = z.enum([
  'PRODUCT',
  'INVOICE',
  'CUSTOMER',
  'TIER',
  'BUSINESS_DEFAULT',
]);
export type DiscountScopeValue = z.infer<typeof DiscountScopeEnum>;

export const DiscountValueTypeEnum = z.enum(['PERCENTAGE', 'FIXED']);
export type DiscountValueTypeValue = z.infer<typeof DiscountValueTypeEnum>;

export const LoyaltyEarnTriggerEnum = z.enum([
  'PAID_ONLY',
  'PARTIAL_OR_PAID',
  'ANY_POSTED',
]);
export type LoyaltyEarnTriggerValue = z.infer<typeof LoyaltyEarnTriggerEnum>;

export const LoyaltyTransactionTypeEnum = z.enum([
  'EARN',
  'REDEEM',
  'REVERSAL_RETURN',
  'REVERSAL_CANCEL',
  'MANUAL_ADJUST',
  'EXPIRE',
]);
export type LoyaltyTransactionTypeValue = z.infer<
  typeof LoyaltyTransactionTypeEnum
>;

export const NonNegativeDecimalSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine(
    (val) => /^\d+(\.\d{1,4})?$/.test(val),
    'Must be a valid non-negative decimal number',
  );

export const MoneyDecimalSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine(
    (val) => /^\d+(\.\d{1,2})?$/.test(val),
    'Must be a valid non-negative decimal amount (up to 2 decimal places)',
  );

export const PercentDecimalSchema = MoneyDecimalSchema.refine(
  (val) => new Prisma.Decimal(val).lte(100),
  'Percentage must be between 0 and 100',
);

const OptionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val));

const OptionalQueryString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val ? val : undefined));

const OptionalIsoDateString = z
  .union([
    z
      .string()
      .trim()
      .refine(
        (val) => !Number.isNaN(Date.parse(val)),
        'Must be a valid ISO date or datetime string',
      ),
    z.literal(''),
  ])
  .optional()
  .nullable()
  .transform((val) => (val === '' ? null : val));

// --- Pricing Schemas ---

export const CreatePricingTierSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: OptionalTrimmedString(500),
  adjustmentType: PricingAdjustmentTypeEnum.default('PERCENTAGE_DISCOUNT'),
  adjustmentValue: MoneyDecimalSchema.default('0.00'),
  effectiveFrom: OptionalIsoDateString,
  effectiveTo: OptionalIsoDateString,
  isActive: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});
export type CreatePricingTierInput = z.infer<typeof CreatePricingTierSchema>;

export const UpdatePricingTierSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: OptionalTrimmedString(500),
    adjustmentType: PricingAdjustmentTypeEnum.optional(),
    adjustmentValue: MoneyDecimalSchema.optional(),
    effectiveFrom: OptionalIsoDateString,
    effectiveTo: OptionalIsoDateString,
    isActive: z.boolean().optional(),
    isDefault: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });
export type UpdatePricingTierInput = z.infer<typeof UpdatePricingTierSchema>;

export const TierProductPriceItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  adjustmentType: PricingAdjustmentTypeEnum.default('FIXED_PRICE'),
  customPrice: MoneyDecimalSchema.optional().nullable(),
  adjustmentValue: MoneyDecimalSchema.default('0.00'),
  effectiveFrom: OptionalIsoDateString,
  effectiveTo: OptionalIsoDateString,
  isActive: z.boolean().default(true),
});

export const UpsertTierProductPricesSchema = z.object({
  items: z.array(TierProductPriceItemSchema).min(1),
});
export type UpsertTierProductPricesInput = z.infer<
  typeof UpsertTierProductPricesSchema
>;

export const AssignCustomerTierSchema = z.object({
  pricingTierId: z.string().trim().min(1).max(64).nullable(),
});
export type AssignCustomerTierInput = z.infer<typeof AssignCustomerTierSchema>;

export const CustomerProductPriceItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  customPrice: MoneyDecimalSchema,
  effectiveFrom: OptionalIsoDateString,
  effectiveTo: OptionalIsoDateString,
  isActive: z.boolean().default(true),
});

export const UpsertCustomerProductPricesSchema = z.object({
  items: z.array(CustomerProductPriceItemSchema).min(1),
});
export type UpsertCustomerProductPricesInput = z.infer<
  typeof UpsertCustomerProductPricesSchema
>;

export const ResolvePricingSchema = z.object({
  partyId: OptionalTrimmedString(64),
  productIds: z.array(z.string().trim().min(1).max(64)).default([]),
});
export type ResolvePricingInput = z.infer<typeof ResolvePricingSchema>;

// --- Discount Schemas ---

export const UpdateBusinessDiscountSettingSchema = z
  .object({
    defaultDiscountType: DiscountValueTypeEnum.optional(),
    defaultDiscountValue: MoneyDecimalSchema.optional(),
    minDiscountPercent: PercentDecimalSchema.optional(),
    maxDiscountPercent: PercentDecimalSchema.optional(),
    maxInvoiceDiscountAmount: MoneyDecimalSchema.optional().nullable(),
    allowManualOverride: z.boolean().optional(),
    allowStaffDiscounts: z.boolean().optional(),
    staffMaxDiscountPercent: PercentDecimalSchema.optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one setting field must be provided',
  });
export type UpdateBusinessDiscountSettingInput = z.infer<
  typeof UpdateBusinessDiscountSettingSchema
>;

export const CreateDiscountRuleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: OptionalTrimmedString(64),
  scope: DiscountScopeEnum,
  valueType: DiscountValueTypeEnum,
  value: MoneyDecimalSchema,
  minDiscountPercent: PercentDecimalSchema.optional().nullable(),
  maxDiscountPercent: PercentDecimalSchema.optional().nullable(),
  maxDiscountAmount: MoneyDecimalSchema.optional().nullable(),
  minOrderAmount: MoneyDecimalSchema.optional().nullable(),
  productId: OptionalTrimmedString(64),
  partyId: OptionalTrimmedString(64),
  tierId: OptionalTrimmedString(64),
  priority: z.coerce.number().int().min(1).max(10000).default(100),
  stackable: z.boolean().default(false),
  effectiveFrom: OptionalIsoDateString,
  effectiveTo: OptionalIsoDateString,
  isActive: z.boolean().default(true),
  reason: OptionalTrimmedString(250),
});
export type CreateDiscountRuleInput = z.infer<typeof CreateDiscountRuleSchema>;

export const UpdateDiscountRuleSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    code: OptionalTrimmedString(64),
    scope: DiscountScopeEnum.optional(),
    valueType: DiscountValueTypeEnum.optional(),
    value: MoneyDecimalSchema.optional(),
    minDiscountPercent: PercentDecimalSchema.optional().nullable(),
    maxDiscountPercent: PercentDecimalSchema.optional().nullable(),
    maxDiscountAmount: MoneyDecimalSchema.optional().nullable(),
    minOrderAmount: MoneyDecimalSchema.optional().nullable(),
    productId: OptionalTrimmedString(64),
    partyId: OptionalTrimmedString(64),
    tierId: OptionalTrimmedString(64),
    priority: z.coerce.number().int().min(1).max(10000).optional(),
    stackable: z.boolean().optional(),
    effectiveFrom: OptionalIsoDateString,
    effectiveTo: OptionalIsoDateString,
    isActive: z.boolean().optional(),
    reason: OptionalTrimmedString(250),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });
export type UpdateDiscountRuleInput = z.infer<typeof UpdateDiscountRuleSchema>;

export const ListDiscountRulesQuerySchema = z.object({
  scope: DiscountScopeEnum.optional(),
  isActive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  search: OptionalQueryString,
});
export type ListDiscountRulesQuery = z.infer<
  typeof ListDiscountRulesQuerySchema
>;

export const EvaluateDiscountItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  quantity: NonNegativeDecimalSchema,
  unitPrice: MoneyDecimalSchema.optional(),
});

export const EvaluateDiscountSchema = z.object({
  partyId: OptionalTrimmedString(64),
  discountRuleId: OptionalTrimmedString(64),
  manualDiscountAmount: MoneyDecimalSchema.optional().nullable(),
  manualDiscountPercent: PercentDecimalSchema.optional().nullable(),
  discountReason: OptionalTrimmedString(250),
  items: z.array(EvaluateDiscountItemSchema).min(1),
});
export type EvaluateDiscountInput = z.infer<typeof EvaluateDiscountSchema>;

// --- Loyalty Schemas ---

export const UpdateLoyaltySettingSchema = z
  .object({
    isEnabled: z.boolean().optional(),
    earnAmountPerPoint: MoneyDecimalSchema.refine(
      (v) => new Prisma.Decimal(v).gt(0),
      'earnAmountPerPoint must be greater than 0',
    ).optional(),
    pointsPerUnit: z.coerce.number().int().min(1).max(100000).optional(),
    pointValueInCurrency: NonNegativeDecimalSchema.optional(),
    minRedemptionPoints: z.coerce.number().int().min(0).max(1000000).optional(),
    maxRedemptionPerInvoicePoints: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000000)
      .optional()
      .nullable(),
    maxRedemptionPercentOfInvoice: PercentDecimalSchema.optional().nullable(),
    pointsExpiryDays: z.coerce
      .number()
      .int()
      .min(1)
      .max(36500)
      .optional()
      .nullable(),
    earnTrigger: LoyaltyEarnTriggerEnum.optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one loyalty setting field must be provided',
  });
export type UpdateLoyaltySettingInput = z.infer<
  typeof UpdateLoyaltySettingSchema
>;

export const AdjustLoyaltyPointsSchema = z.object({
  points: z.coerce
    .number()
    .int()
    .refine((v) => v !== 0, 'Points adjustment cannot be zero'),
  reason: z.string().trim().min(3).max(250),
});
export type AdjustLoyaltyPointsInput = z.infer<
  typeof AdjustLoyaltyPointsSchema
>;

export const ListLoyaltyCustomersQuerySchema = z.object({
  search: OptionalQueryString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListLoyaltyCustomersQuery = z.infer<
  typeof ListLoyaltyCustomersQuerySchema
>;

export const ListLoyaltyTransactionsQuerySchema = z.object({
  partyId: OptionalQueryString,
  type: LoyaltyTransactionTypeEnum.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListLoyaltyTransactionsQuery = z.infer<
  typeof ListLoyaltyTransactionsQuerySchema
>;

// --- Swagger DTOs ---

export class CreatePricingTierDto {
  @ApiProperty({ example: 'Wholesale Gold' })
  name!: string;

  @ApiPropertyOptional({ example: '10% off on all regular items' })
  description?: string | null;

  @ApiPropertyOptional({
    enum: ['FIXED_PRICE', 'PERCENTAGE_DISCOUNT', 'FIXED_DISCOUNT'],
    default: 'PERCENTAGE_DISCOUNT',
  })
  adjustmentType?: PricingAdjustmentTypeValue;

  @ApiPropertyOptional({ example: '10.00', default: '0.00' })
  adjustmentValue?: string;

  @ApiPropertyOptional({ example: '2026-01-01T00:00:00.000Z' })
  effectiveFrom?: string | null;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  effectiveTo?: string | null;

  @ApiPropertyOptional({ default: true })
  isActive?: boolean;

  @ApiPropertyOptional({ default: false })
  isDefault?: boolean;
}

export class UpdatePricingTierDto {
  @ApiPropertyOptional({ example: 'Wholesale Platinum' })
  name?: string;

  @ApiPropertyOptional({ example: 'Updated tier description' })
  description?: string | null;

  @ApiPropertyOptional({
    enum: ['FIXED_PRICE', 'PERCENTAGE_DISCOUNT', 'FIXED_DISCOUNT'],
  })
  adjustmentType?: PricingAdjustmentTypeValue;

  @ApiPropertyOptional({ example: '12.00' })
  adjustmentValue?: string;

  @ApiPropertyOptional()
  effectiveFrom?: string | null;

  @ApiPropertyOptional()
  effectiveTo?: string | null;

  @ApiPropertyOptional()
  isActive?: boolean;

  @ApiPropertyOptional()
  isDefault?: boolean;
}

export class UpsertTierProductPricesDto {
  @ApiProperty({ type: [Object] })
  items!: Array<{
    productId: string;
    adjustmentType?: PricingAdjustmentTypeValue;
    customPrice?: string | null;
    adjustmentValue?: string;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
    isActive?: boolean;
  }>;
}

export class AssignCustomerTierDto {
  @ApiPropertyOptional({ example: 'clxtier123', nullable: true })
  pricingTierId!: string | null;
}

export class UpsertCustomerProductPricesDto {
  @ApiProperty({ type: [Object] })
  items!: Array<{
    productId: string;
    customPrice: string;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
    isActive?: boolean;
  }>;
}

export class ResolvePricingDto {
  @ApiPropertyOptional({ example: 'clxparty123' })
  partyId?: string | null;

  @ApiProperty({ example: ['clxprod1', 'clxprod2'] })
  productIds!: string[];
}

export class UpdateBusinessDiscountSettingDto {
  @ApiPropertyOptional({ enum: ['PERCENTAGE', 'FIXED'] })
  defaultDiscountType?: DiscountValueTypeValue;

  @ApiPropertyOptional({ example: '0.00' })
  defaultDiscountValue?: string;

  @ApiPropertyOptional({ example: '0.00' })
  minDiscountPercent?: string;

  @ApiPropertyOptional({ example: '50.00' })
  maxDiscountPercent?: string;

  @ApiPropertyOptional({ example: '5000.00', nullable: true })
  maxInvoiceDiscountAmount?: string | null;

  @ApiPropertyOptional()
  allowManualOverride?: boolean;

  @ApiPropertyOptional()
  allowStaffDiscounts?: boolean;

  @ApiPropertyOptional({ example: '10.00' })
  staffMaxDiscountPercent?: string;
}

export class CreateDiscountRuleDto {
  @ApiProperty({ example: 'Festive 10% Off' })
  name!: string;

  @ApiPropertyOptional({ example: 'FESTIVE10' })
  code?: string | null;

  @ApiProperty({
    enum: ['PRODUCT', 'INVOICE', 'CUSTOMER', 'TIER', 'BUSINESS_DEFAULT'],
  })
  scope!: DiscountScopeValue;

  @ApiProperty({ enum: ['PERCENTAGE', 'FIXED'] })
  valueType!: DiscountValueTypeValue;

  @ApiProperty({ example: '10.00' })
  value!: string;

  @ApiPropertyOptional({ example: '0.00' })
  minDiscountPercent?: string | null;

  @ApiPropertyOptional({ example: '25.00' })
  maxDiscountPercent?: string | null;

  @ApiPropertyOptional({ example: '500.00' })
  maxDiscountAmount?: string | null;

  @ApiPropertyOptional({ example: '1000.00' })
  minOrderAmount?: string | null;

  @ApiPropertyOptional()
  productId?: string | null;

  @ApiPropertyOptional()
  partyId?: string | null;

  @ApiPropertyOptional()
  tierId?: string | null;

  @ApiPropertyOptional({ default: 100 })
  priority?: number;

  @ApiPropertyOptional({ default: false })
  stackable?: boolean;

  @ApiPropertyOptional()
  effectiveFrom?: string | null;

  @ApiPropertyOptional()
  effectiveTo?: string | null;

  @ApiPropertyOptional({ default: true })
  isActive?: boolean;

  @ApiPropertyOptional()
  reason?: string | null;
}

export class UpdateDiscountRuleDto extends CreateDiscountRuleDto {}

export class EvaluateDiscountDto {
  @ApiPropertyOptional()
  partyId?: string | null;

  @ApiPropertyOptional()
  discountRuleId?: string | null;

  @ApiPropertyOptional({ example: '50.00' })
  manualDiscountAmount?: string | null;

  @ApiPropertyOptional({ example: '5.00' })
  manualDiscountPercent?: string | null;

  @ApiPropertyOptional({ example: 'Manager goodwill discount' })
  discountReason?: string | null;

  @ApiProperty({ type: [Object] })
  items!: Array<{
    productId: string;
    quantity: string;
    unitPrice?: string;
  }>;
}

export class UpdateLoyaltySettingDto {
  @ApiPropertyOptional()
  isEnabled?: boolean;

  @ApiPropertyOptional({ example: '100.00' })
  earnAmountPerPoint?: string;

  @ApiPropertyOptional({ example: 1 })
  pointsPerUnit?: number;

  @ApiPropertyOptional({ example: '1.0000' })
  pointValueInCurrency?: string;

  @ApiPropertyOptional({ example: 10 })
  minRedemptionPoints?: number;

  @ApiPropertyOptional({ example: 500, nullable: true })
  maxRedemptionPerInvoicePoints?: number | null;

  @ApiPropertyOptional({ example: '20.00', nullable: true })
  maxRedemptionPercentOfInvoice?: string | null;

  @ApiPropertyOptional({ example: 365, nullable: true })
  pointsExpiryDays?: number | null;

  @ApiPropertyOptional({ enum: ['PAID_ONLY', 'PARTIAL_OR_PAID', 'ANY_POSTED'] })
  earnTrigger?: LoyaltyEarnTriggerValue;
}

export class AdjustLoyaltyPointsDto {
  @ApiProperty({ example: 50 })
  points!: number;

  @ApiProperty({ example: 'Goodwill bonus points for delayed delivery' })
  reason!: string;
}
