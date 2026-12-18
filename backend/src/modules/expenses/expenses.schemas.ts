import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const ExpensePaymentModeEnum = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
]);
export type ExpensePaymentModeValue = z.infer<typeof ExpensePaymentModeEnum>;

export const ExpenseStatusEnum = z.enum(['POSTED', 'CANCELLED']);
export type ExpenseStatusValue = z.infer<typeof ExpenseStatusEnum>;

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

export const ReceiptAttachmentSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(100),
  sizeBytes: z.number().int().nonnegative().max(10_485_760),
  storageKey: z.string().trim().min(1).max(300).optional(),
});
export type ReceiptAttachmentInput = z.infer<typeof ReceiptAttachmentSchema>;

export const CreateExpenseSchema = z.object({
  category: z.string().trim().min(2).max(80),
  title: z.string().trim().min(2).max(160),
  amount: PositiveMoneySchema,
  paymentMode: ExpensePaymentModeEnum,
  branchId: OptionalTrimmedString(64),
  payeeName: OptionalTrimmedString(120),
  isPettyCash: z.boolean().default(false),
  incurredAt: OptionalIsoDateString,
  notes: OptionalTrimmedString(1000),
  receiptAttachment: ReceiptAttachmentSchema.optional().nullable(),
  idempotencyKey: OptionalTrimmedString(128),
});
export type CreateExpenseInput = z.infer<typeof CreateExpenseSchema>;

export const UpdateExpenseSchema = z.object({
  category: z.string().trim().min(2).max(80).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  payeeName: OptionalTrimmedString(120),
  incurredAt: OptionalIsoDateString,
  notes: OptionalTrimmedString(1000),
  receiptAttachment: ReceiptAttachmentSchema.optional().nullable(),
});
export type UpdateExpenseInput = z.infer<typeof UpdateExpenseSchema>;

export const CancelExpenseSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});
export type CancelExpenseInput = z.infer<typeof CancelExpenseSchema>;

export const ListExpensesQuerySchema = z.object({
  search: OptionalQueryString,
  category: OptionalQueryString,
  paymentMode: ExpensePaymentModeEnum.optional(),
  status: ExpenseStatusEnum.optional(),
  isPettyCash: z.enum(['true', 'false']).optional(),
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListExpensesQuery = z.infer<typeof ListExpensesQuerySchema>;

export const ExpenseSummaryQuerySchema = z.object({
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  category: OptionalQueryString,
  isPettyCash: z.enum(['true', 'false']).optional(),
});
export type ExpenseSummaryQuery = z.infer<typeof ExpenseSummaryQuerySchema>;

export class ReceiptAttachmentDto {
  @ApiProperty({ example: 'bescom-bill-may-2026.pdf' })
  fileName!: string;

  @ApiProperty({ example: 'application/pdf' })
  mimeType!: string;

  @ApiProperty({ example: 245120 })
  sizeBytes!: number;

  @ApiPropertyOptional({ example: 'receipts/2026/05/bescom-bill-may-2026.pdf' })
  storageKey?: string;
}

export class CreateExpenseDto {
  @ApiProperty({ example: 'Electricity' })
  category!: string;

  @ApiProperty({ example: 'May 2026 Shop Electricity Bill' })
  title!: string;

  @ApiProperty({ example: '3450.00' })
  amount!: string;

  @ApiProperty({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'UPI',
  })
  paymentMode!: ExpensePaymentModeValue;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'BESCOM' })
  payeeName?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  isPettyCash?: boolean;

  @ApiPropertyOptional({ example: '2026-05-10T10:30:00.000Z' })
  incurredAt?: string | null;

  @ApiPropertyOptional({ example: 'Paid via business UPI' })
  notes?: string | null;

  @ApiPropertyOptional({ type: ReceiptAttachmentDto })
  receiptAttachment?: ReceiptAttachmentDto | null;

  @ApiPropertyOptional({ example: 'exp-idem-2026-0001' })
  idempotencyKey?: string | null;
}

export class UpdateExpenseDto {
  @ApiPropertyOptional({ example: 'Electricity' })
  category?: string;

  @ApiPropertyOptional({ example: 'May 2026 Shop Electricity Bill (Updated)' })
  title?: string;

  @ApiPropertyOptional({ example: 'BESCOM Utility' })
  payeeName?: string | null;

  @ApiPropertyOptional({ example: '2026-05-11T09:00:00.000Z' })
  incurredAt?: string | null;

  @ApiPropertyOptional({ example: 'Updated bill reference number' })
  notes?: string | null;

  @ApiPropertyOptional({ type: ReceiptAttachmentDto })
  receiptAttachment?: ReceiptAttachmentDto | null;
}

export class CancelExpenseDto {
  @ApiProperty({
    example: 'Duplicate expense entry recorded by mistake',
    minLength: 3,
    maxLength: 250,
  })
  reason!: string;
}
