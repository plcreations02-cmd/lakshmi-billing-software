import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';

export const PartyTypeEnum = z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']);
export type PartyTypeValue = z.infer<typeof PartyTypeEnum>;

export const MoneyDecimalSchema = z
  .string()
  .regex(/^-?\d+(\.\d{1,2})?$/, 'Must be a valid decimal amount (up to 2 decimal places)');

const OptionalTrimmedString = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val));

export const ListPartiesQuerySchema = z.object({
  type: PartyTypeEnum.optional(),
  search: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val ? val : undefined)),
  branchId: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val ? val : undefined)),
  isActive: z
    .enum(['true', 'false'])
    .transform((val) => val === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListPartiesQuery = z.infer<typeof ListPartiesQuerySchema>;

const BasePartyFieldsSchema = z.object({
  type: PartyTypeEnum,
  name: z.string().trim().min(2).max(120),
  phone: OptionalTrimmedString(20),
  email: z
    .union([z.string().trim().toLowerCase().email(), z.literal('')])
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val)),
  gstin: OptionalTrimmedString(15),
  stateCode: OptionalTrimmedString(10),
  address: OptionalTrimmedString(300),
  branchId: OptionalTrimmedString(64),
  openingBalance: MoneyDecimalSchema,
  creditLimit: MoneyDecimalSchema.optional().nullable(),
  isActive: z.boolean(),
});

export const CreatePartySchema = BasePartyFieldsSchema.extend({
  openingBalance: MoneyDecimalSchema.default('0.00'),
  isActive: z.boolean().default(true),
});

export type CreatePartyInput = z.infer<typeof CreatePartySchema>;

export const UpdatePartySchema = BasePartyFieldsSchema.partial().refine(
  (data) => Object.values(data).some((value) => value !== undefined),
  {
    message: 'At least one field must be provided to update a party',
  },
);

export type UpdatePartyInput = z.infer<typeof UpdatePartySchema>;

export class CreatePartyDto {
  @ApiProperty({ enum: ['CUSTOMER', 'SUPPLIER', 'BOTH'], example: 'CUSTOMER' })
  type!: PartyTypeValue;

  @ApiProperty({ example: 'Sri Venkateswara Traders', minLength: 2, maxLength: 120 })
  name!: string;

  @ApiPropertyOptional({ example: '9876543210', maxLength: 20 })
  phone?: string | null;

  @ApiPropertyOptional({ example: 'accounts@svtraders.in' })
  email?: string | null;

  @ApiPropertyOptional({ example: '29ABCDE1234F1Z5', maxLength: 15 })
  gstin?: string | null;

  @ApiPropertyOptional({ example: '29', maxLength: 10 })
  stateCode?: string | null;

  @ApiPropertyOptional({ example: '12 MG Road, Bengaluru', maxLength: 300 })
  address?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: '1500.50', default: '0.00' })
  openingBalance?: string;

  @ApiPropertyOptional({ example: '50000.00' })
  creditLimit?: string | null;

  @ApiPropertyOptional({ example: true, default: true })
  isActive?: boolean;
}

export class UpdatePartyDto {
  @ApiPropertyOptional({ enum: ['CUSTOMER', 'SUPPLIER', 'BOTH'], example: 'BOTH' })
  type?: PartyTypeValue;

  @ApiPropertyOptional({ example: 'Sri Venkateswara Enterprises', minLength: 2, maxLength: 120 })
  name?: string;

  @ApiPropertyOptional({ example: '9876543210', maxLength: 20 })
  phone?: string | null;

  @ApiPropertyOptional({ example: 'accounts@svtraders.in' })
  email?: string | null;

  @ApiPropertyOptional({ example: '29ABCDE1234F1Z5', maxLength: 15 })
  gstin?: string | null;

  @ApiPropertyOptional({ example: '29', maxLength: 10 })
  stateCode?: string | null;

  @ApiPropertyOptional({ example: '12 MG Road, Bengaluru', maxLength: 300 })
  address?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: '2000.00' })
  openingBalance?: string;

  @ApiPropertyOptional({ example: '75000.00' })
  creditLimit?: string | null;

  @ApiPropertyOptional({ example: false })
  isActive?: boolean;
}
