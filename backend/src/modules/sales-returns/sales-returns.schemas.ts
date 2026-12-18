import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const ReturnReasonEnum = z.enum([
  'DAMAGED',
  'DEFECTIVE',
  'EXPIRED',
  'UNOPENED',
  'OTHER',
]);
export type ReturnReasonValue = z.infer<typeof ReturnReasonEnum>;

export const ReturnItemConditionEnum = z.enum(['SALEABLE', 'DAMAGED']);
export type ReturnItemConditionValue = z.infer<typeof ReturnItemConditionEnum>;

export const RefundSettlementTypeEnum = z.enum(['REFUND', 'CUSTOMER_CREDIT']);
export type RefundSettlementTypeValue = z.infer<
  typeof RefundSettlementTypeEnum
>;

export const RefundModeEnum = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
]);
export type RefundModeValue = z.infer<typeof RefundModeEnum>;

export const SalesReturnStatusEnum = z.enum([
  'PENDING',
  'APPROVED',
  'CANCELLED',
]);
export type SalesReturnStatusValue = z.infer<typeof SalesReturnStatusEnum>;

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

export const CreateSalesReturnItemSchema = z.object({
  originalInvoiceItemId: z.string().trim().min(1).max(64),
  quantity: PositiveQuantityDecimalSchema,
  condition: ReturnItemConditionEnum,
  reason: ReturnReasonEnum.optional().nullable(),
});

export type CreateSalesReturnItemInput = z.infer<
  typeof CreateSalesReturnItemSchema
>;

export const CreateSalesReturnSchema = z
  .object({
    originalInvoiceId: z.string().trim().min(1).max(64),
    warehouseId: OptionalTrimmedString(64),
    reason: ReturnReasonEnum,
    notes: OptionalTrimmedString(1000),
    settlementType: RefundSettlementTypeEnum,
    refundMode: RefundModeEnum.optional().nullable(),
    returnedAt: OptionalIsoDateString,
    autoApprove: z.boolean().default(false),
    idempotencyKey: OptionalTrimmedString(128),
    items: z
      .array(CreateSalesReturnItemSchema)
      .min(1, 'At least one return item is required'),
  })
  .superRefine((data, ctx) => {
    if (data.settlementType === 'REFUND' && !data.refundMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['refundMode'],
        message: 'refundMode is required when settlementType is REFUND',
      });
    }
  });

export type CreateSalesReturnInput = z.infer<typeof CreateSalesReturnSchema>;

export const UpdateSalesReturnSchema = z
  .object({
    reason: ReturnReasonEnum.optional(),
    notes: OptionalTrimmedString(1000),
    settlementType: RefundSettlementTypeEnum.optional(),
    refundMode: RefundModeEnum.optional().nullable(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message:
      'At least one field (reason, notes, settlementType, or refundMode) must be provided',
  })
  .superRefine((data, ctx) => {
    if (data.settlementType === 'REFUND' && data.refundMode === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['refundMode'],
        message: 'refundMode is required when settlementType is REFUND',
      });
    }
  });

export type UpdateSalesReturnInput = z.infer<typeof UpdateSalesReturnSchema>;

export const CancelSalesReturnSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});

export type CancelSalesReturnInput = z.infer<typeof CancelSalesReturnSchema>;

export const ListSalesReturnsQuerySchema = z.object({
  search: OptionalQueryString,
  status: SalesReturnStatusEnum.optional(),
  reason: ReturnReasonEnum.optional(),
  settlementType: RefundSettlementTypeEnum.optional(),
  branchId: OptionalQueryString,
  customerId: OptionalQueryString,
  originalInvoiceId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListSalesReturnsQuery = z.infer<typeof ListSalesReturnsQuerySchema>;

export const SalesReturnSummaryQuerySchema = z.object({
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
});

export type SalesReturnSummaryQuery = z.infer<
  typeof SalesReturnSummaryQuerySchema
>;

export class CreateSalesReturnItemDto {
  @ApiProperty({ example: 'clxinvoiceitem123' })
  originalInvoiceItemId!: string;

  @ApiProperty({ example: '1.000' })
  quantity!: string;

  @ApiProperty({
    enum: ['SALEABLE', 'DAMAGED'],
    example: 'SALEABLE',
  })
  condition!: ReturnItemConditionValue;

  @ApiPropertyOptional({
    enum: ['DAMAGED', 'DEFECTIVE', 'EXPIRED', 'UNOPENED', 'OTHER'],
    example: 'UNOPENED',
  })
  reason?: ReturnReasonValue | null;
}

export class CreateSalesReturnDto {
  @ApiProperty({ example: 'clxinvoice123' })
  originalInvoiceId!: string;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiProperty({
    enum: ['DAMAGED', 'DEFECTIVE', 'EXPIRED', 'UNOPENED', 'OTHER'],
    example: 'DEFECTIVE',
  })
  reason!: ReturnReasonValue;

  @ApiPropertyOptional({ example: 'Customer returned unopened unit at counter' })
  notes?: string | null;

  @ApiProperty({
    enum: ['REFUND', 'CUSTOMER_CREDIT'],
    example: 'REFUND',
  })
  settlementType!: RefundSettlementTypeValue;

  @ApiPropertyOptional({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'UPI',
  })
  refundMode?: RefundModeValue | null;

  @ApiPropertyOptional({ example: '2026-12-17T10:00:00.000Z' })
  returnedAt?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  autoApprove?: boolean;

  @ApiPropertyOptional({ example: 'ret-txn-2026-0001' })
  idempotencyKey?: string | null;

  @ApiProperty({ type: [CreateSalesReturnItemDto] })
  items!: CreateSalesReturnItemDto[];
}

export class UpdateSalesReturnDto {
  @ApiPropertyOptional({
    enum: ['DAMAGED', 'DEFECTIVE', 'EXPIRED', 'UNOPENED', 'OTHER'],
    example: 'DAMAGED',
  })
  reason?: ReturnReasonValue;

  @ApiPropertyOptional({ example: 'Updated return inspection notes' })
  notes?: string | null;

  @ApiPropertyOptional({
    enum: ['REFUND', 'CUSTOMER_CREDIT'],
    example: 'CUSTOMER_CREDIT',
  })
  settlementType?: RefundSettlementTypeValue;

  @ApiPropertyOptional({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'CASH',
  })
  refundMode?: RefundModeValue | null;
}

export class CancelSalesReturnDto {
  @ApiProperty({
    example: 'Return created against wrong invoice line',
    minLength: 3,
    maxLength: 250,
  })
  reason!: string;
}
