import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const SettlementPaymentModeEnum = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
]);
export type SettlementPaymentModeValue = z.infer<
  typeof SettlementPaymentModeEnum
>;

export const PaymentModeFilterEnum = z.enum([
  'CASH',
  'UPI',
  'CARD',
  'BANK_TRANSFER',
  'CREDIT',
]);
export type PaymentModeFilterValue = z.infer<typeof PaymentModeFilterEnum>;

export const PaymentDirectionEnum = z.enum(['IN', 'OUT']);
export type PaymentDirectionValue = z.infer<typeof PaymentDirectionEnum>;

export const PaymentStatusEnum = z.enum(['POSTED', 'CANCELLED']);
export type PaymentStatusValue = z.infer<typeof PaymentStatusEnum>;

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

export const ReceiptAllocationSchema = z.object({
  salesInvoiceId: z.string().trim().min(1),
  amount: PositiveMoneySchema,
});
export type ReceiptAllocationInput = z.infer<typeof ReceiptAllocationSchema>;

export const PayoutAllocationSchema = z.object({
  purchaseBillId: z.string().trim().min(1),
  amount: PositiveMoneySchema,
});
export type PayoutAllocationInput = z.infer<typeof PayoutAllocationSchema>;

export const CreateReceiptSchema = z.object({
  partyId: z.string().trim().min(1).max(64),
  branchId: OptionalTrimmedString(64),
  mode: SettlementPaymentModeEnum,
  amount: PositiveMoneySchema,
  paidAt: OptionalIsoDateString,
  notes: OptionalTrimmedString(1000),
  allocations: z.array(ReceiptAllocationSchema).default([]),
  idempotencyKey: OptionalTrimmedString(128),
});
export type CreateReceiptInput = z.infer<typeof CreateReceiptSchema>;

export const CreatePayoutSchema = z.object({
  partyId: z.string().trim().min(1).max(64),
  branchId: OptionalTrimmedString(64),
  mode: SettlementPaymentModeEnum,
  amount: PositiveMoneySchema,
  paidAt: OptionalIsoDateString,
  notes: OptionalTrimmedString(1000),
  allocations: z.array(PayoutAllocationSchema).default([]),
  idempotencyKey: OptionalTrimmedString(128),
});
export type CreatePayoutInput = z.infer<typeof CreatePayoutSchema>;

export const CancelPaymentSchema = z.object({
  reason: z.string().trim().min(3).max(250),
});
export type CancelPaymentInput = z.infer<typeof CancelPaymentSchema>;

export const ListPaymentsQuerySchema = z.object({
  direction: PaymentDirectionEnum.optional(),
  mode: PaymentModeFilterEnum.optional(),
  status: PaymentStatusEnum.optional(),
  partyId: OptionalQueryString,
  branchId: OptionalQueryString,
  search: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListPaymentsQuery = z.infer<typeof ListPaymentsQuerySchema>;

export class ReceiptAllocationDto {
  @ApiProperty({ example: 'clxinvoice123' })
  salesInvoiceId!: string;

  @ApiProperty({ example: '1500.00' })
  amount!: string;
}

export class PayoutAllocationDto {
  @ApiProperty({ example: 'clxbill123' })
  purchaseBillId!: string;

  @ApiProperty({ example: '2500.00' })
  amount!: string;
}

export class CreateReceiptDto {
  @ApiProperty({ example: 'clxcustomer123' })
  partyId!: string;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiProperty({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'UPI',
  })
  mode!: SettlementPaymentModeValue;

  @ApiProperty({ example: '2000.00' })
  amount!: string;

  @ApiPropertyOptional({ example: '2026-05-10T10:30:00.000Z' })
  paidAt?: string | null;

  @ApiPropertyOptional({ example: 'UTR 412345678901' })
  notes?: string | null;

  @ApiPropertyOptional({ type: [ReceiptAllocationDto], default: [] })
  allocations?: ReceiptAllocationDto[];

  @ApiPropertyOptional({ example: 'rcpt-idem-2026-0001' })
  idempotencyKey?: string | null;
}

export class CreatePayoutDto {
  @ApiProperty({ example: 'clxsupplier123' })
  partyId!: string;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiProperty({
    enum: ['CASH', 'UPI', 'CARD', 'BANK_TRANSFER'],
    example: 'BANK_TRANSFER',
  })
  mode!: SettlementPaymentModeValue;

  @ApiProperty({ example: '5000.00' })
  amount!: string;

  @ApiPropertyOptional({ example: '2026-05-10T11:00:00.000Z' })
  paidAt?: string | null;

  @ApiPropertyOptional({ example: 'NEFT Ref 9988776655' })
  notes?: string | null;

  @ApiPropertyOptional({ type: [PayoutAllocationDto], default: [] })
  allocations?: PayoutAllocationDto[];

  @ApiPropertyOptional({ example: 'pymt-idem-2026-0001' })
  idempotencyKey?: string | null;
}

export class CancelPaymentDto {
  @ApiProperty({
    example: 'Duplicate receipt entered by mistake',
    minLength: 3,
    maxLength: 250,
  })
  reason!: string;
}
