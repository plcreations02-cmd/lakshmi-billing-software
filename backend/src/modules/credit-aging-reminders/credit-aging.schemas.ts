import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

const NonNegativeMoneySchema = z
  .union([
    z
      .string()
      .trim()
      .regex(
        /^\d+(\.\d{1,2})?$/,
        'Must be a valid non-negative decimal amount (up to 2 decimal places)',
      ),
    z
      .number()
      .finite()
      .nonnegative()
      .transform((val) => val.toFixed(2)),
  ])
  .transform((val) => new Prisma.Decimal(val).toFixed(2));

const NullableNonNegativeMoneySchema = z
  .union([NonNegativeMoneySchema, z.literal(''), z.null()])
  .optional()
  .transform((val) => (val === '' ? null : val));

const PercentDecimalSchema = z
  .union([
    z
      .string()
      .trim()
      .regex(
        /^\d+(\.\d{1,2})?$/,
        'Must be a valid percentage (0 to 100, up to 2 decimal places)',
      ),
    z
      .number()
      .finite()
      .nonnegative()
      .transform((val) => val.toFixed(2)),
  ])
  .refine((val) => {
    const d = new Prisma.Decimal(val);
    return d.gte(0) && d.lte(100);
  }, 'Percentage must be between 0 and 100')
  .transform((val) => new Prisma.Decimal(val).toFixed(2));

const NullablePercentDecimalSchema = z
  .union([PercentDecimalSchema, z.literal(''), z.null()])
  .optional()
  .transform((val) => (val === '' ? null : val));

const OptionalQueryString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val ? val : undefined));

const OptionalQueryDateString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val ? val : undefined))
  .refine(
    (val) => val === undefined || !Number.isNaN(Date.parse(val)),
    'Must be a valid ISO date or datetime string',
  );

export const CreditStatusEnum = z.enum([
  'OK',
  'WARNING',
  'EXCEEDED',
  'UNLIMITED',
]);

export const AgingBucketEnum = z.enum([
  'CURRENT',
  'DAYS_1_30',
  'DAYS_31_60',
  'DAYS_61_90',
  'DAYS_OVER_90',
]);

export const ReminderChannelEnum = z.enum([
  'IN_APP',
  'EMAIL',
  'SMS',
  'WHATSAPP',
]);

export const ReminderStatusEnum = z.enum(['RECORDED', 'SENT', 'FAILED']);

export const UpdateCreditSettingsSchema = z
  .object({
    defaultCreditLimit: NullableNonNegativeMoneySchema,
    defaultUnlimited: z.boolean().optional(),
    warningThresholdPercent: PercentDecimalSchema.optional(),
    blockOnLimitExceeded: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one credit setting field must be provided',
  });

export type UpdateCreditSettingsInput = z.infer<
  typeof UpdateCreditSettingsSchema
>;

export const ListCreditCustomersQuerySchema = z.object({
  search: OptionalQueryString,
  branchId: OptionalQueryString,
  status: CreditStatusEnum.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListCreditCustomersQuery = z.infer<
  typeof ListCreditCustomersQuerySchema
>;

export const UpdateCustomerCreditSchema = z
  .object({
    creditLimit: NullableNonNegativeMoneySchema,
    isCreditUnlimited: z.boolean().optional(),
    creditWarningThresholdPercent: NullablePercentDecimalSchema,
    creditBlockEnabled: z.boolean().nullable().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one customer credit field must be provided',
  });

export type UpdateCustomerCreditInput = z.infer<
  typeof UpdateCustomerCreditSchema
>;

export const CheckCustomerCreditSchema = z.object({
  additionalAmount: NonNegativeMoneySchema,
  branchId: z
    .string()
    .trim()
    .max(64)
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val)),
});

export type CheckCustomerCreditInput = z.infer<
  typeof CheckCustomerCreditSchema
>;

export const AgingReceivablesQuerySchema = z.object({
  asOfDate: OptionalQueryDateString,
  customerId: OptionalQueryString,
  branchId: OptionalQueryString,
  bucket: AgingBucketEnum.optional(),
  search: OptionalQueryString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AgingReceivablesQuery = z.infer<typeof AgingReceivablesQuerySchema>;

export const AgingPayablesQuerySchema = z.object({
  asOfDate: OptionalQueryDateString,
  supplierId: OptionalQueryString,
  branchId: OptionalQueryString,
  bucket: AgingBucketEnum.optional(),
  search: OptionalQueryString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type AgingPayablesQuery = z.infer<typeof AgingPayablesQuerySchema>;

export const UpdateReminderSettingsSchema = z
  .object({
    upcomingDaysBefore: z.coerce.number().int().min(0).max(90).optional(),
    overdueIntervalsDays: z
      .array(z.coerce.number().int().min(1).max(365))
      .min(1)
      .max(20)
      .optional(),
    defaultChannel: ReminderChannelEnum.optional(),
    autoRemindersEnabled: z.boolean().optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one reminder setting field must be provided',
  });

export type UpdateReminderSettingsInput = z.infer<
  typeof UpdateReminderSettingsSchema
>;

export const ReminderCandidatesQuerySchema = z.object({
  branchId: OptionalQueryString,
  type: z.enum(['UPCOMING', 'OVERDUE', 'ALL']).default('ALL'),
});

export type ReminderCandidatesQuery = z.infer<
  typeof ReminderCandidatesQuerySchema
>;

export const SendReminderSchema = z.object({
  partyId: z.string().trim().min(1).max(64),
  invoiceId: z.string().trim().min(1).max(64),
  channel: ReminderChannelEnum.optional(),
  periodKey: z.string().trim().min(1).max(64).optional(),
  message: z.string().trim().min(1).max(1000).optional(),
});

export type SendReminderInput = z.infer<typeof SendReminderSchema>;

export const ReminderHistoryQuerySchema = z.object({
  partyId: OptionalQueryString,
  invoiceId: OptionalQueryString,
  status: ReminderStatusEnum.optional(),
  channel: ReminderChannelEnum.optional(),
  search: OptionalQueryString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ReminderHistoryQuery = z.infer<typeof ReminderHistoryQuerySchema>;

export class UpdateCreditSettingsDto {
  @ApiPropertyOptional({ example: '50000.00', nullable: true })
  defaultCreditLimit?: string | null;

  @ApiPropertyOptional({ example: false })
  defaultUnlimited?: boolean;

  @ApiPropertyOptional({ example: '80.00' })
  warningThresholdPercent?: string;

  @ApiPropertyOptional({ example: true })
  blockOnLimitExceeded?: boolean;
}

export class UpdateCustomerCreditDto {
  @ApiPropertyOptional({ example: '25000.00', nullable: true })
  creditLimit?: string | null;

  @ApiPropertyOptional({ example: false })
  isCreditUnlimited?: boolean;

  @ApiPropertyOptional({ example: '85.00', nullable: true })
  creditWarningThresholdPercent?: string | null;

  @ApiPropertyOptional({ example: true, nullable: true })
  creditBlockEnabled?: boolean | null;
}

export class CheckCustomerCreditDto {
  @ApiProperty({ example: '5000.00' })
  additionalAmount!: string;

  @ApiPropertyOptional({ example: 'clxbranch123', nullable: true })
  branchId?: string | null;
}

export class UpdateReminderSettingsDto {
  @ApiPropertyOptional({ example: 3 })
  upcomingDaysBefore?: number;

  @ApiPropertyOptional({ example: [1, 7, 15, 30], type: [Number] })
  overdueIntervalsDays?: number[];

  @ApiPropertyOptional({
    enum: ['IN_APP', 'EMAIL', 'SMS', 'WHATSAPP'],
    example: 'IN_APP',
  })
  defaultChannel?: 'IN_APP' | 'EMAIL' | 'SMS' | 'WHATSAPP';

  @ApiPropertyOptional({ example: true })
  autoRemindersEnabled?: boolean;
}

export class SendReminderDto {
  @ApiProperty({ example: 'clxparty123' })
  partyId!: string;

  @ApiProperty({ example: 'clxinvoice123' })
  invoiceId!: string;

  @ApiPropertyOptional({
    enum: ['IN_APP', 'EMAIL', 'SMS', 'WHATSAPP'],
    example: 'IN_APP',
  })
  channel?: 'IN_APP' | 'EMAIL' | 'SMS' | 'WHATSAPP';

  @ApiPropertyOptional({ example: 'OVERDUE_1D_2026-12-10' })
  periodKey?: string;

  @ApiPropertyOptional({
    example: 'Gentle reminder: Invoice INV-2026-27-0001 is overdue.',
  })
  message?: string;
}
