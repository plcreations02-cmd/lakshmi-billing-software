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

export const CreateSalesInvoiceItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  quantity: PositiveQuantityDecimalSchema,
  unitPrice: NonNegativeMoneyDecimalSchema.optional(),
  discountAmount: NonNegativeMoneyDecimalSchema.default('0.00'),
  taxRate: TaxRateDecimalSchema.optional(),
  description: OptionalTrimmedString(250),
});

export type CreateSalesInvoiceItemInput = z.infer<
  typeof CreateSalesInvoiceItemSchema
>;

export const SplitPaymentModeEnum = z.enum([
  'UPI',
  'CASH',
  'CARD',
  'BANK_TRANSFER',
]);

export const SplitPaymentLineSchema = z.object({
  mode: SplitPaymentModeEnum,
  amount: NonNegativeMoneyDecimalSchema.refine(
    (val) => new Prisma.Decimal(val).gt(0),
    'Split payment amount must be greater than zero',
  ),
  referenceNumber: OptionalTrimmedString(64),
});

export type SplitPaymentLineInput = z.infer<typeof SplitPaymentLineSchema>;

export const CreateSalesInvoiceSchema = z.object({
  customerId: OptionalTrimmedString(64),
  branchId: OptionalTrimmedString(64),
  warehouseId: OptionalTrimmedString(64),
  paymentMode: PaymentModeEnum,
  paidAmount: z
    .union([NonNegativeMoneyDecimalSchema, z.literal('')])
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val)),
  payments: z.array(SplitPaymentLineSchema).max(5).optional(),
  invoiceDiscount: NonNegativeMoneyDecimalSchema.default('0.00'),
  gstType: GstTypeEnum.optional(),
  dueDate: OptionalIsoDateString,
  notes: OptionalTrimmedString(1000),
  items: z
    .array(CreateSalesInvoiceItemSchema)
    .min(1, 'At least one invoice item is required'),
  idempotencyKey: OptionalTrimmedString(128),
  creditOverrideReason: z.string().trim().min(3).max(500).optional().nullable(),
  discountRuleId: OptionalTrimmedString(64),
  discountReason: OptionalTrimmedString(250),
  loyaltyPointsToRedeem: z.coerce.number().int().min(0).optional(),
});

export type CreateSalesInvoiceInput = z.infer<typeof CreateSalesInvoiceSchema>;

export const UpdateSalesInvoiceSchema = z
  .object({
    dueDate: OptionalIsoDateString,
    notes: OptionalTrimmedString(1000),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field (dueDate or notes) must be provided',
  });

export type UpdateSalesInvoiceInput = z.infer<typeof UpdateSalesInvoiceSchema>;

export const CancelSalesInvoiceSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});

export type CancelSalesInvoiceInput = z.infer<typeof CancelSalesInvoiceSchema>;

export const ListSalesInvoicesQuerySchema = z.object({
  search: OptionalQueryString,
  status: InvoiceStatusEnum.optional(),
  paymentMode: PaymentModeEnum.optional(),
  branchId: OptionalQueryString,
  customerId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListSalesInvoicesQuery = z.infer<
  typeof ListSalesInvoicesQuerySchema
>;

export class CreateSalesInvoiceItemDto {
  @ApiProperty({ example: 'clxproduct123' })
  productId!: string;

  @ApiProperty({ example: '2.000' })
  quantity!: string;

  @ApiPropertyOptional({ example: '1450.00' })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '50.00', default: '0.00' })
  discountAmount?: string;

  @ApiPropertyOptional({ example: '5.00' })
  taxRate?: string;

  @ApiPropertyOptional({ example: 'Sona Masoori Rice 25kg' })
  description?: string | null;
}

export class SplitPaymentLineDto {
  @ApiProperty({ enum: ['UPI', 'CASH', 'CARD', 'BANK_TRANSFER'], example: 'CASH' })
  mode!: 'UPI' | 'CASH' | 'CARD' | 'BANK_TRANSFER';

  @ApiProperty({ example: '1500.00' })
  amount!: string;

  @ApiPropertyOptional({ example: 'UTR123456' })
  referenceNumber?: string | null;
}

export class CreateSalesInvoiceDto {
  @ApiPropertyOptional({ example: 'clxcustomer123' })
  customerId?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiProperty({
    enum: ['UPI', 'CASH', 'CARD', 'CREDIT', 'BANK_TRANSFER'],
    example: 'UPI',
  })
  paymentMode!: PaymentModeValue;

  @ApiPropertyOptional({ example: '3000.00' })
  paidAmount?: string | null;

  @ApiPropertyOptional({ type: [SplitPaymentLineDto] })
  payments?: SplitPaymentLineDto[];

  @ApiPropertyOptional({ example: '100.00', default: '0.00' })
  invoiceDiscount?: string;

  @ApiPropertyOptional({
    enum: ['INTRA_STATE', 'INTER_STATE'],
    example: 'INTRA_STATE',
  })
  gstType?: GstTypeValue;

  @ApiPropertyOptional({ example: '2026-12-31T00:00:00.000Z' })
  dueDate?: string | null;

  @ApiPropertyOptional({ example: 'Counter sale - thermal receipt printed' })
  notes?: string | null;

  @ApiProperty({ type: [CreateSalesInvoiceItemDto] })
  items!: CreateSalesInvoiceItemDto[];

  @ApiPropertyOptional({ example: 'pos-txn-2026-0001' })
  idempotencyKey?: string | null;

  @ApiPropertyOptional({
    example: 'Approved by store manager for regular wholesale buyer',
    minLength: 3,
    maxLength: 500,
  })
  creditOverrideReason?: string;

  @ApiPropertyOptional({ example: 'clxrule123' })
  discountRuleId?: string | null;

  @ApiPropertyOptional({ example: 'Festive discount' })
  discountReason?: string | null;

  @ApiPropertyOptional({ example: 50, default: 0 })
  loyaltyPointsToRedeem?: number;
}

export class UpdateSalesInvoiceDto {
  @ApiPropertyOptional({ example: '2027-01-15T00:00:00.000Z' })
  dueDate?: string | null;

  @ApiPropertyOptional({ example: 'Updated follow-up note for credit terms' })
  notes?: string | null;
}

export class CancelSalesInvoiceDto {
  @ApiProperty({
    example: 'Customer returned goods at billing counter',
    minLength: 3,
    maxLength: 250,
  })
  reason!: string;
}
