import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AccountCategory,
  JournalSourceType,
  JournalStatus,
  NormalBalance,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';

export const AccountCategoryEnum = z.nativeEnum(AccountCategory);
export const NormalBalanceEnum = z.nativeEnum(NormalBalance);
export const JournalStatusEnum = z.nativeEnum(JournalStatus);
export const JournalSourceTypeEnum = z.nativeEnum(JournalSourceType);

export const NonNegativeMoneySchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine(
    (val) => /^\d+(\.\d{1,2})?$/.test(val),
    'Must be a valid non-negative decimal amount (up to 2 decimal places)',
  )
  .refine(
    (val) => new Prisma.Decimal(val).gte(0),
    'Amount must be zero or greater',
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

const OptionalQueryDateString = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val ? val : undefined))
  .refine(
    (val) => val === undefined || !Number.isNaN(Date.parse(val)),
    'Must be a valid ISO date or datetime string',
  );

const OptionalIsoDateString = z
  .string()
  .trim()
  .refine(
    (val) => !Number.isNaN(Date.parse(val)),
    'Must be a valid ISO date or datetime string',
  );

const OptionalBooleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .optional()
  .transform((val) => {
    if (val === undefined) return undefined;
    if (typeof val === 'boolean') return val;
    return val === 'true';
  });

// --- Chart of Accounts ---

export const ListAccountsQuerySchema = z.object({
  category: AccountCategoryEnum.optional(),
  isActive: OptionalBooleanQuery,
  search: OptionalQueryString,
  includeBalances: OptionalBooleanQuery,
});
export type ListAccountsQuery = z.infer<typeof ListAccountsQuerySchema>;

export const CreateAccountSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(
      /^[A-Za-z0-9_-]+$/,
      'Account code must contain only letters, numbers, hyphens, or underscores',
    ),
  name: z.string().trim().min(2).max(120),
  category: AccountCategoryEnum,
  subType: OptionalTrimmedString(60),
  normalBalance: NormalBalanceEnum.optional(),
  parentId: OptionalTrimmedString(64),
  description: OptionalTrimmedString(500),
  isActive: z.boolean().optional().default(true),
});
export type CreateAccountInput = z.infer<typeof CreateAccountSchema>;

export class CreateAccountDto {
  @ApiProperty({ example: '5140' })
  code!: string;

  @ApiProperty({ example: 'Marketing & Advertising' })
  name!: string;

  @ApiProperty({ enum: AccountCategory, example: AccountCategory.EXPENSE })
  category!: AccountCategory;

  @ApiPropertyOptional({ example: 'OPERATING_EXPENSE', nullable: true })
  subType?: string | null;

  @ApiPropertyOptional({ enum: NormalBalance, example: NormalBalance.DEBIT })
  normalBalance?: NormalBalance;

  @ApiPropertyOptional({ nullable: true })
  parentId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  description?: string | null;

  @ApiPropertyOptional({ default: true })
  isActive?: boolean;
}

export const UpdateAccountSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    subType: OptionalTrimmedString(60),
    parentId: OptionalTrimmedString(64),
    description: OptionalTrimmedString(500),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    'At least one field must be provided to update account',
  );
export type UpdateAccountInput = z.infer<typeof UpdateAccountSchema>;

export class UpdateAccountDto {
  @ApiPropertyOptional({ example: 'Digital Marketing' })
  name?: string;

  @ApiPropertyOptional({ nullable: true })
  subType?: string | null;

  @ApiPropertyOptional({ nullable: true })
  parentId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  description?: string | null;

  @ApiPropertyOptional()
  isActive?: boolean;
}

// --- Journal Entries ---

export const JournalLineSchema = z.object({
  accountId: z.string().trim().min(1),
  debit: NonNegativeMoneySchema.optional().default('0.00'),
  credit: NonNegativeMoneySchema.optional().default('0.00'),
  description: OptionalTrimmedString(300),
});
export type JournalLineDtoInput = z.infer<typeof JournalLineSchema>;

export class JournalLineDto {
  @ApiProperty({ example: 'acc_123' })
  accountId!: string;

  @ApiProperty({ example: '1000.00', default: '0.00' })
  debit!: string;

  @ApiProperty({ example: '0.00', default: '0.00' })
  credit!: string;

  @ApiPropertyOptional({ nullable: true })
  description?: string | null;
}

export const CreateJournalSchema = z.object({
  entryDate: OptionalIsoDateString.optional(),
  branchId: OptionalTrimmedString(64),
  description: z.string().trim().min(2).max(400),
  sourceReference: OptionalTrimmedString(100),
  postImmediately: z.boolean().optional().default(true),
  lines: z.array(JournalLineSchema).min(2),
});
export type CreateJournalInput = z.infer<typeof CreateJournalSchema>;

export class CreateJournalDto {
  @ApiPropertyOptional({ example: '2026-04-10T00:00:00.000Z' })
  entryDate?: string;

  @ApiPropertyOptional({ nullable: true })
  branchId?: string | null;

  @ApiProperty({ example: 'Monthly office rent accrual' })
  description!: string;

  @ApiPropertyOptional({ nullable: true })
  sourceReference?: string | null;

  @ApiPropertyOptional({ default: true })
  postImmediately?: boolean;

  @ApiProperty({ type: [JournalLineDto] })
  lines!: JournalLineDto[];
}

export const ReverseJournalSchema = z.object({
  reason: z.string().trim().min(2).max(300),
  reversalDate: OptionalIsoDateString.optional(),
});
export type ReverseJournalInput = z.infer<typeof ReverseJournalSchema>;

export class ReverseJournalDto {
  @ApiProperty({ example: 'Posted to wrong expense account' })
  reason!: string;

  @ApiPropertyOptional({ example: '2026-04-11T00:00:00.000Z' })
  reversalDate?: string;
}

export const ListJournalsQuerySchema = z.object({
  status: JournalStatusEnum.optional(),
  sourceType: JournalSourceTypeEnum.optional(),
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  search: OptionalQueryString,
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});
export type ListJournalsQuery = z.infer<typeof ListJournalsQuerySchema>;

// --- Opening Balances ---

export const CreateOpeningBalancesSchema = z.object({
  entryDate: OptionalIsoDateString.optional(),
  description: OptionalTrimmedString(300),
  lines: z.array(JournalLineSchema).min(2),
});
export type CreateOpeningBalancesInput = z.infer<
  typeof CreateOpeningBalancesSchema
>;

export class CreateOpeningBalancesDto {
  @ApiPropertyOptional({ example: '2026-04-01T00:00:00.000Z' })
  entryDate?: string;

  @ApiPropertyOptional({ example: 'Opening balances for FY 2026-27' })
  description?: string | null;

  @ApiProperty({ type: [JournalLineDto] })
  lines!: JournalLineDto[];
}

// --- Reports Queries ---

export const LedgerQuerySchema = z.object({
  accountId: z.string().trim().min(1),
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  fy: OptionalQueryString,
  branchId: OptionalQueryString,
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(200).optional().default(50),
});
export type LedgerQuery = z.infer<typeof LedgerQuerySchema>;

export const TrialBalanceQuerySchema = z.object({
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  asOfDate: OptionalQueryDateString,
  fy: OptionalQueryString,
  branchId: OptionalQueryString,
  includeZeroBalances: OptionalBooleanQuery,
});
export type TrialBalanceQuery = z.infer<typeof TrialBalanceQuerySchema>;

export const ProfitLossQuerySchema = z.object({
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  fy: OptionalQueryString,
  branchId: OptionalQueryString,
});
export type ProfitLossQuery = z.infer<typeof ProfitLossQuerySchema>;

export const BalanceSheetQuerySchema = z.object({
  asOfDate: OptionalQueryDateString,
  fy: OptionalQueryString,
  branchId: OptionalQueryString,
});
export type BalanceSheetQuery = z.infer<typeof BalanceSheetQuerySchema>;

export const AccountingSummaryQuerySchema = z.object({
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  fy: OptionalQueryString,
  branchId: OptionalQueryString,
});
export type AccountingSummaryQuery = z.infer<
  typeof AccountingSummaryQuerySchema
>;
