import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  GstFilingFrequency,
  GstFilingStatus,
  GstRegistrationType,
  GstReturnType,
  Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { isValidGstin } from './gst.math';

export const GstRegistrationTypeEnum = z.nativeEnum(GstRegistrationType);
export const GstFilingFrequencyEnum = z.nativeEnum(GstFilingFrequency);
export const GstReturnTypeEnum = z.nativeEnum(GstReturnType);
export const GstFilingStatusEnum = z.nativeEnum(GstFilingStatus);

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

export const UpdateGstSettingSchema = z.object({
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val))
    .refine(
      (val) => val === undefined || val === null || isValidGstin(val),
      'Invalid GSTIN format (expected 15-character Indian GSTIN)',
    ),
  legalName: OptionalTrimmedString(200),
  tradeName: OptionalTrimmedString(200),
  stateCode: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val))
    .refine(
      (val) => val === undefined || val === null || /^\d{2}$/.test(val),
      'stateCode must be a 2-digit Indian GST state code',
    ),
  registrationType: GstRegistrationTypeEnum.optional(),
  filingFrequency: GstFilingFrequencyEnum.optional(),
  defaultPlaceOfSupply: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val))
    .refine(
      (val) => val === undefined || val === null || /^\d{2}$/.test(val),
      'defaultPlaceOfSupply must be a 2-digit state code',
    ),
  reverseChargeDefault: z.boolean().optional(),
  compositionRate: z
    .union([z.string(), z.number()])
    .optional()
    .nullable()
    .transform((val) =>
      val === undefined ? undefined : val === null || val === '' ? null : String(val).trim(),
    )
    .refine(
      (val) =>
        val === undefined ||
        val === null ||
        (/^\d+(\.\d{1,2})?$/.test(val) &&
          new Prisma.Decimal(val).gte(0) &&
          new Prisma.Decimal(val).lte(100)),
      'compositionRate must be a valid percentage between 0 and 100',
    ),
});

export type UpdateGstSettingInput = z.infer<typeof UpdateGstSettingSchema>;

export const GstReportQuerySchema = z.object({
  periodKey: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  branchId: OptionalQueryString,
});

export type GstReportQuery = z.infer<typeof GstReportQuerySchema>;

export const GstExportQuerySchema = GstReportQuerySchema.extend({
  format: z.enum(['xlsx', 'csv']).default('xlsx'),
});

export type GstExportQuery = z.infer<typeof GstExportQuerySchema>;

export const ListGstFilingsQuerySchema = z.object({
  returnType: GstReturnTypeEnum.optional(),
  financialYear: OptionalQueryString,
  status: GstFilingStatusEnum.optional(),
  branchId: OptionalQueryString,
});

export type ListGstFilingsQuery = z.infer<typeof ListGstFilingsQuerySchema>;

export const ReviewGstFilingSchema = z.object({
  returnType: GstReturnTypeEnum,
  periodKey: z.string().trim().min(1, 'periodKey is required').max(32),
  branchId: OptionalTrimmedString(64),
  notes: OptionalTrimmedString(1000),
});

export type ReviewGstFilingInput = z.infer<typeof ReviewGstFilingSchema>;

export const FileGstFilingSchema = z.object({
  returnType: GstReturnTypeEnum,
  periodKey: z.string().trim().min(1, 'periodKey is required').max(32),
  branchId: OptionalTrimmedString(64),
  acknowledgementNumber: OptionalTrimmedString(100),
  notes: OptionalTrimmedString(1000),
});

export type FileGstFilingInput = z.infer<typeof FileGstFilingSchema>;

export const ReopenGstFilingSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Reopen reason must be at least 3 characters')
    .max(500),
});

export type ReopenGstFilingInput = z.infer<typeof ReopenGstFilingSchema>;

// --- Swagger DTOs ---

export class UpdateGstSettingDto {
  @ApiPropertyOptional({ example: '29ABCDE1234F1Z5', nullable: true })
  gstin?: string | null;

  @ApiPropertyOptional({ example: 'Lakshmi Traders Pvt Ltd', nullable: true })
  legalName?: string | null;

  @ApiPropertyOptional({ example: 'Lakshmi Mart', nullable: true })
  tradeName?: string | null;

  @ApiPropertyOptional({ example: '29', nullable: true })
  stateCode?: string | null;

  @ApiPropertyOptional({ enum: GstRegistrationType })
  registrationType?: GstRegistrationType;

  @ApiPropertyOptional({ enum: GstFilingFrequency })
  filingFrequency?: GstFilingFrequency;

  @ApiPropertyOptional({ example: '29', nullable: true })
  defaultPlaceOfSupply?: string | null;

  @ApiPropertyOptional({ example: false })
  reverseChargeDefault?: boolean;

  @ApiPropertyOptional({ example: '1.00', nullable: true })
  compositionRate?: string | number | null;
}

export class ReviewGstFilingDto {
  @ApiProperty({ enum: GstReturnType, example: GstReturnType.GSTR1 })
  returnType!: GstReturnType;

  @ApiProperty({ example: '2026-04' })
  periodKey!: string;

  @ApiPropertyOptional({ nullable: true })
  branchId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  notes?: string | null;
}

export class FileGstFilingDto {
  @ApiProperty({ enum: GstReturnType, example: GstReturnType.GSTR1 })
  returnType!: GstReturnType;

  @ApiProperty({ example: '2026-04' })
  periodKey!: string;

  @ApiPropertyOptional({ nullable: true })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'AA2904261234567', nullable: true })
  acknowledgementNumber?: string | null;

  @ApiPropertyOptional({ nullable: true })
  notes?: string | null;
}

export class ReopenGstFilingDto {
  @ApiProperty({ example: 'Need to include late credit note for invoice INV-004' })
  reason!: string;
}
