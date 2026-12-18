import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const PaymentModeEnum = z.enum([
  'UPI',
  'CASH',
  'CARD',
  'CREDIT',
  'BANK_TRANSFER',
]);
export type PaymentModeValue = z.infer<typeof PaymentModeEnum>;

export const InvoiceStatusEnum = z.enum([
  'PAID',
  'PARTIAL',
  'UNPAID',
  'OVERDUE',
  'CANCELLED',
]);
export type InvoiceStatusValue = z.infer<typeof InvoiceStatusEnum>;

export const GstTypeEnum = z.enum(['INTRA_STATE', 'INTER_STATE']);
export type GstTypeValue = z.infer<typeof GstTypeEnum>;

export const NonNegativeMoneyDecimalSchema = z
  .string()
  .trim()
  .regex(
    /^\d+(\.\d{1,2})?$/,
    'Must be a valid non-negative decimal amount (up to 2 decimal places)',
  );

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

export const TaxRateDecimalSchema = NonNegativeMoneyDecimalSchema.refine(
  (val) => new Prisma.Decimal(val).lte(100),
  'Tax rate must be between 0 and 100',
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

export const CreatePurchaseBillItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  quantity: PositiveQuantityDecimalSchema,
  unitCost: NonNegativeMoneyDecimalSchema.optional(),
  discountAmount: NonNegativeMoneyDecimalSchema.default('0.00'),
  taxRate: TaxRateDecimalSchema.optional(),
  batchNumber: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : 'DEFAULT')),
  expiryDate: OptionalIsoDateString,
});

export type CreatePurchaseBillItemInput = z.infer<
  typeof CreatePurchaseBillItemSchema
>;

export const CreatePurchaseBillSchema = z.object({
  supplierId: z.string().trim().min(1).max(64),
  branchId: OptionalTrimmedString(64),
  warehouseId: OptionalTrimmedString(64),
  supplierInvoiceNumber: OptionalTrimmedString(64),
  billedAt: OptionalIsoDateString,
  dueDate: OptionalIsoDateString,
  paymentMode: PaymentModeEnum,
  paidAmount: z
    .union([NonNegativeMoneyDecimalSchema, z.literal('')])
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val)),
  billDiscount: NonNegativeMoneyDecimalSchema.default('0.00'),
  gstType: GstTypeEnum.optional(),
  notes: OptionalTrimmedString(1000),
  items: z
    .array(CreatePurchaseBillItemSchema)
    .min(1, 'At least one purchase bill item is required'),
  idempotencyKey: OptionalTrimmedString(128),
});

export type CreatePurchaseBillInput = z.infer<typeof CreatePurchaseBillSchema>;

export const UpdatePurchaseBillSchema = z
  .object({
    dueDate: OptionalIsoDateString,
    notes: OptionalTrimmedString(1000),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field (dueDate or notes) must be provided',
  });

export type UpdatePurchaseBillInput = z.infer<typeof UpdatePurchaseBillSchema>;

export const CancelPurchaseBillSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});

export type CancelPurchaseBillInput = z.infer<typeof CancelPurchaseBillSchema>;

export const ListPurchaseBillsQuerySchema = z.object({
  search: OptionalQueryString,
  status: InvoiceStatusEnum.optional(),
  paymentMode: PaymentModeEnum.optional(),
  supplierId: OptionalQueryString,
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListPurchaseBillsQuery = z.infer<
  typeof ListPurchaseBillsQuerySchema
>;

export class CreatePurchaseBillItemDto {
  @ApiProperty({ example: 'clxproduct123' })
  productId!: string;

  @ApiProperty({ example: '10.000' })
  quantity!: string;

  @ApiPropertyOptional({ example: '820.00' })
  unitCost?: string;

  @ApiPropertyOptional({ example: '20.00', default: '0.00' })
  discountAmount?: string;

  @ApiPropertyOptional({ example: '5.00' })
  taxRate?: string;

  @ApiPropertyOptional({ example: 'BATCH-2026-01', default: 'DEFAULT' })
  batchNumber?: string | null;

  @ApiPropertyOptional({ example: '2027-06-30T00:00:00.000Z' })
  expiryDate?: string | null;
}

export class CreatePurchaseBillDto {
  @ApiProperty({ example: 'clxsupplier123' })
  supplierId!: string;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ example: 'SUP-INV-2026-889' })
  supplierInvoiceNumber?: string | null;

  @ApiPropertyOptional({ example: '2026-05-01T00:00:00.000Z' })
  billedAt?: string | null;

  @ApiPropertyOptional({ example: '2026-05-31T00:00:00.000Z' })
  dueDate?: string | null;

  @ApiProperty({
    enum: ['UPI', 'CASH', 'CARD', 'CREDIT', 'BANK_TRANSFER'],
    example: 'BANK_TRANSFER',
  })
  paymentMode!: PaymentModeValue;

  @ApiPropertyOptional({ example: '5000.00' })
  paidAmount?: string | null;

  @ApiPropertyOptional({ example: '100.00', default: '0.00' })
  billDiscount?: string;

  @ApiPropertyOptional({
    enum: ['INTRA_STATE', 'INTER_STATE'],
    example: 'INTRA_STATE',
  })
  gstType?: GstTypeValue;

  @ApiPropertyOptional({ example: 'Monthly wholesale restock' })
  notes?: string | null;

  @ApiProperty({ type: [CreatePurchaseBillItemDto] })
  items!: CreatePurchaseBillItemDto[];

  @ApiPropertyOptional({ example: 'pur-txn-2026-0001' })
  idempotencyKey?: string | null;
}

export class UpdatePurchaseBillDto {
  @ApiPropertyOptional({ example: '2026-06-15T00:00:00.000Z' })
  dueDate?: string | null;

  @ApiPropertyOptional({ example: 'Updated payment follow-up notes' })
  notes?: string | null;
}

export class CancelPurchaseBillDto {
  @ApiProperty({
    example: 'Duplicate supplier bill entry',
    minLength: 3,
    maxLength: 250,
  })
  reason!: string;
}
