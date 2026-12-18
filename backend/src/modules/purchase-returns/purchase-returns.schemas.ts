import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const PurchaseReturnReasonEnum = z.enum([
  'DAMAGED',
  'DEFECTIVE',
  'EXPIRED',
  'EXCESS_STOCK',
  'WRONG_ITEM',
  'OTHER',
]);
export type PurchaseReturnReasonValue = z.infer<
  typeof PurchaseReturnReasonEnum
>;

export const PurchaseReturnConditionEnum = z.enum(['SALEABLE', 'DAMAGED']);
export type PurchaseReturnConditionValue = z.infer<
  typeof PurchaseReturnConditionEnum
>;

export const PurchaseReturnSettlementTypeEnum = z.enum([
  'SUPPLIER_REFUND',
  'SUPPLIER_CREDIT',
]);
export type PurchaseReturnSettlementTypeValue = z.infer<
  typeof PurchaseReturnSettlementTypeEnum
>;

export const RefundModeEnum = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
]);
export type RefundModeValue = z.infer<typeof RefundModeEnum>;

export const PurchaseReturnStatusEnum = z.enum([
  'PENDING',
  'APPROVED',
  'CANCELLED',
]);
export type PurchaseReturnStatusValue = z.infer<
  typeof PurchaseReturnStatusEnum
>;

export const PositiveQuantityDecimalSchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,3})?$/,
    'Must be a valid positive quantity (up to 3 decimal places)',
  )
  .refine(
    (val) => new Prisma.Decimal(val).gt(0),
    'Quantity must be greater than zero',
  );

export const PositiveMoneySchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    'Must be a valid positive decimal amount (up to 2 decimal places)',
  )
  .refine(
    (val) => new Prisma.Decimal(val).gt(0),
    'Amount must be greater than zero',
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

const OptionalQueryDateString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val ? val : undefined))
  .refine(
    (val) => val === undefined || !Number.isNaN(Date.parse(val)),
    'Must be a valid ISO date or datetime string',
  );

export const CreatePurchaseReturnItemSchema = z.object({
  originalBillItemId: z.string().trim().min(1).max(64),
  quantity: PositiveQuantityDecimalSchema,
  condition: PurchaseReturnConditionEnum,
  reason: PurchaseReturnReasonEnum.optional().nullable(),
  batchNumber: OptionalTrimmedString(64),
});

export type CreatePurchaseReturnItemInput = z.infer<
  typeof CreatePurchaseReturnItemSchema
>;

export const CreatePurchaseReturnSchema = z
  .object({
    originalBillId: z.string().trim().min(1).max(64),
    warehouseId: OptionalTrimmedString(64),
    reason: PurchaseReturnReasonEnum,
    notes: OptionalTrimmedString(1000),
    settlementType: PurchaseReturnSettlementTypeEnum,
    refundMode: RefundModeEnum.optional().nullable(),
    returnedAt: OptionalIsoDateString,
    autoApprove: z.boolean().default(false),
    idempotencyKey: OptionalTrimmedString(128),
    items: z
      .array(CreatePurchaseReturnItemSchema)
      .min(1, 'At least one return item is required'),
  })
  .superRefine((data, ctx) => {
    if (data.settlementType === 'SUPPLIER_REFUND' && !data.refundMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['refundMode'],
        message: 'refundMode is required when settlementType is SUPPLIER_REFUND',
      });
    }
  });

export type CreatePurchaseReturnInput = z.infer<
  typeof CreatePurchaseReturnSchema
>;

export const UpdatePurchaseReturnSchema = z
  .object({
    reason: PurchaseReturnReasonEnum.optional(),
    notes: OptionalTrimmedString(1000),
    settlementType: PurchaseReturnSettlementTypeEnum.optional(),
    refundMode: RefundModeEnum.optional().nullable(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message:
      'At least one field (reason, notes, settlementType, or refundMode) must be provided',
  })
  .superRefine((data, ctx) => {
    if (
      data.settlementType === 'SUPPLIER_REFUND' &&
      data.refundMode === null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['refundMode'],
        message: 'refundMode is required when settlementType is SUPPLIER_REFUND',
      });
    }
  });

export type UpdatePurchaseReturnInput = z.infer<
  typeof UpdatePurchaseReturnSchema
>;

export const CancelPurchaseReturnSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});

export type CancelPurchaseReturnInput = z.infer<
  typeof CancelPurchaseReturnSchema
>;

export const ApplySupplierCreditSchema = z.object({
  purchaseBillId: z.string().trim().min(1).max(64),
  amount: PositiveMoneySchema,
  notes: OptionalTrimmedString(250),
});

export type ApplySupplierCreditInput = z.infer<
  typeof ApplySupplierCreditSchema
>;

export const ListPurchaseReturnsQuerySchema = z.object({
  search: OptionalQueryString,
  status: PurchaseReturnStatusEnum.optional(),
  reason: PurchaseReturnReasonEnum.optional(),
  settlementType: PurchaseReturnSettlementTypeEnum.optional(),
  branchId: OptionalQueryString,
  supplierId: OptionalQueryString,
  originalBillId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListPurchaseReturnsQuery = z.infer<
  typeof ListPurchaseReturnsQuerySchema
>;

export const PurchaseReturnSummaryQuerySchema = z.object({
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
});

export type PurchaseReturnSummaryQuery = z.infer<
  typeof PurchaseReturnSummaryQuerySchema
>;

export class CreatePurchaseReturnItemDto {
  @ApiProperty({ example: 'clxbillitem123' })
  originalBillItemId!: string;

  @ApiProperty({ example: '1.000' })
  quantity!: string;

  @ApiProperty({
    enum: ['SALEABLE', 'DAMAGED'],
    example: 'SALEABLE',
  })
  condition!: PurchaseReturnConditionValue;

  @ApiPropertyOptional({
    enum: ['DAMAGED', 'DEFECTIVE', 'EXPIRED', 'EXCESS_STOCK', 'WRONG_ITEM', 'OTHER'],
    example: 'EXCESS_STOCK',
  })
  reason?: PurchaseReturnReasonValue | null;

  @ApiPropertyOptional({ example: 'BATCH-001' })
  batchNumber?: string | null;
}

export class CreatePurchaseReturnDto {
  @ApiProperty({ example: 'clxbill123' })
  originalBillId!: string;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiProperty({
    enum: ['DAMAGED', 'DEFECTIVE', 'EXPIRED', 'EXCESS_STOCK', 'WRONG_ITEM', 'OTHER'],
    example: 'EXCESS_STOCK',
  })
  reason!: PurchaseReturnReasonValue;

  @ApiPropertyOptional({ example: 'Returning excess stock to supplier' })
  notes?: string | null;

  @ApiProperty({
    enum: ['SUPPLIER_REFUND', 'SUPPLIER_CREDIT'],
    example: 'SUPPLIER_CREDIT',
  })
  settlementType!: PurchaseReturnSettlementTypeValue;

  @ApiPropertyOptional({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'BANK_TRANSFER',
  })
  refundMode?: RefundModeValue | null;

  @ApiPropertyOptional({ example: '2026-12-17T10:00:00.000Z' })
  returnedAt?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  autoApprove?: boolean;

  @ApiPropertyOptional({ example: 'pret-txn-2026-0001' })
  idempotencyKey?: string | null;

  @ApiProperty({ type: [CreatePurchaseReturnItemDto] })
  items!: CreatePurchaseReturnItemDto[];
}

export class UpdatePurchaseReturnDto {
  @ApiPropertyOptional({
    enum: ['DAMAGED', 'DEFECTIVE', 'EXPIRED', 'EXCESS_STOCK', 'WRONG_ITEM', 'OTHER'],
    example: 'DAMAGED',
  })
  reason?: PurchaseReturnReasonValue;

  @ApiPropertyOptional({ example: 'Updated return inspection notes' })
  notes?: string | null;

  @ApiPropertyOptional({
    enum: ['SUPPLIER_REFUND', 'SUPPLIER_CREDIT'],
    example: 'SUPPLIER_REFUND',
  })
  settlementType?: PurchaseReturnSettlementTypeValue;

  @ApiPropertyOptional({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'UPI',
  })
  refundMode?: RefundModeValue | null;
}

export class CancelPurchaseReturnDto {
  @ApiProperty({
    example: 'Debit note created against wrong purchase bill line',
    minLength: 3,
    maxLength: 250,
  })
  reason!: string;
}

export class ApplySupplierCreditDto {
  @ApiProperty({ example: 'clxbill456' })
  purchaseBillId!: string;

  @ApiProperty({ example: '500.00' })
  amount!: string;

  @ApiPropertyOptional({ example: 'Applied debit note credit to bill PB-002' })
  notes?: string | null;
}
