import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';

export const MoneyDecimalSchema = z
  .string()
  .regex(
    /^-?\d+(\.\d{1,2})?$/,
    'Must be a valid decimal amount (up to 2 decimal places)',
  );

export const QuantityDecimalSchema = z
  .string()
  .regex(
    /^\d+(\.\d{1,3})?$/,
    'Must be a valid non-negative quantity (up to 3 decimal places)',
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

const OptionalBooleanQuery = z
  .enum(['true', 'false'])
  .transform((val) => val === 'true')
  .optional();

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

export const ListWarehousesQuerySchema = z.object({
  branchId: OptionalQueryString,
});

export type ListWarehousesQuery = z.infer<typeof ListWarehousesQuerySchema>;

export const ListProductsQuerySchema = z.object({
  search: OptionalQueryString,
  category: OptionalQueryString,
  warehouseId: OptionalQueryString,
  branchId: OptionalQueryString,
  lowStock: OptionalBooleanQuery,
  expiringSoon: OptionalBooleanQuery,
  isActive: OptionalBooleanQuery,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type ListProductsQuery = z.infer<typeof ListProductsQuerySchema>;

const BaseProductFieldsSchema = z.object({
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(150),
  category: OptionalTrimmedString(80),
  hsnCode: OptionalTrimmedString(20),
  unit: z.string().trim().min(1).max(20),
  salePrice: MoneyDecimalSchema,
  purchasePrice: MoneyDecimalSchema,
  taxRate: MoneyDecimalSchema,
  stockQty: QuantityDecimalSchema,
  reorderLevel: QuantityDecimalSchema,
  expiryDate: OptionalIsoDateString,
  warehouseId: OptionalTrimmedString(64),
  batchNumber: z.string().trim().min(1).max(64),
  isActive: z.boolean(),
});

export const CreateProductSchema = BaseProductFieldsSchema.extend({
  unit: z.string().trim().min(1).max(20).default('PCS'),
  purchasePrice: MoneyDecimalSchema.default('0.00'),
  taxRate: MoneyDecimalSchema.default('0.00'),
  stockQty: QuantityDecimalSchema.default('0.000'),
  reorderLevel: QuantityDecimalSchema.default('0.000'),
  batchNumber: z.string().trim().min(1).max(64).default('DEFAULT'),
  isActive: z.boolean().default(true),
});

export type CreateProductInput = z.infer<typeof CreateProductSchema>;

export const UpdateProductSchema = BaseProductFieldsSchema.partial().refine(
  (data) => Object.values(data).some((value) => value !== undefined),
  {
    message: 'At least one field must be provided to update a product',
  },
);

export type UpdateProductInput = z.infer<typeof UpdateProductSchema>;

export const StockAdjustmentTypeEnum = z.enum(['INCREASE', 'DECREASE', 'SET']);
export type StockAdjustmentTypeValue = z.infer<typeof StockAdjustmentTypeEnum>;

export const AdjustStockSchema = z.object({
  warehouseId: OptionalTrimmedString(64),
  batchNumber: z.string().trim().min(1).max(64).default('DEFAULT'),
  adjustmentType: StockAdjustmentTypeEnum,
  quantity: QuantityDecimalSchema,
  reason: z.string().trim().min(3).max(200),
  expiryDate: OptionalIsoDateString,
});

export type AdjustStockInput = z.infer<typeof AdjustStockSchema>;

export class CreateProductDto {
  @ApiProperty({ example: 'SKU-RICE-25KG', minLength: 1, maxLength: 64 })
  sku!: string;

  @ApiProperty({ example: 'Sona Masoori Rice 25kg', minLength: 2, maxLength: 150 })
  name!: string;

  @ApiPropertyOptional({ example: 'Groceries', maxLength: 80 })
  category?: string | null;

  @ApiPropertyOptional({ example: '100630', maxLength: 20 })
  hsnCode?: string | null;

  @ApiPropertyOptional({ example: 'BAG', default: 'PCS', maxLength: 20 })
  unit?: string;

  @ApiProperty({ example: '1450.00' })
  salePrice!: string;

  @ApiPropertyOptional({ example: '1280.00', default: '0.00' })
  purchasePrice?: string;

  @ApiPropertyOptional({ example: '5.00', default: '0.00' })
  taxRate?: string;

  @ApiPropertyOptional({ example: '25.000', default: '0.000' })
  stockQty?: string;

  @ApiPropertyOptional({ example: '5.000', default: '0.000' })
  reorderLevel?: string;

  @ApiPropertyOptional({ example: '2027-06-30T00:00:00.000Z' })
  expiryDate?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ example: 'DEFAULT', default: 'DEFAULT', maxLength: 64 })
  batchNumber?: string;

  @ApiPropertyOptional({ example: true, default: true })
  isActive?: boolean;
}

export class UpdateProductDto {
  @ApiPropertyOptional({ example: 'SKU-RICE-25KG-V2', minLength: 1, maxLength: 64 })
  sku?: string;

  @ApiPropertyOptional({ example: 'Sona Masoori Premium Rice 25kg', minLength: 2, maxLength: 150 })
  name?: string;

  @ApiPropertyOptional({ example: 'Staples', maxLength: 80 })
  category?: string | null;

  @ApiPropertyOptional({ example: '100630', maxLength: 20 })
  hsnCode?: string | null;

  @ApiPropertyOptional({ example: 'BAG', maxLength: 20 })
  unit?: string;

  @ApiPropertyOptional({ example: '1500.00' })
  salePrice?: string;

  @ApiPropertyOptional({ example: '1300.00' })
  purchasePrice?: string;

  @ApiPropertyOptional({ example: '5.00' })
  taxRate?: string;

  @ApiPropertyOptional({ example: '25.000' })
  stockQty?: string;

  @ApiPropertyOptional({ example: '10.000' })
  reorderLevel?: string;

  @ApiPropertyOptional({ example: '2027-08-31T00:00:00.000Z' })
  expiryDate?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ example: 'BATCH-01', maxLength: 64 })
  batchNumber?: string;

  @ApiPropertyOptional({ example: true })
  isActive?: boolean;
}

export class AdjustStockDto {
  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ example: 'DEFAULT', default: 'DEFAULT', maxLength: 64 })
  batchNumber?: string;

  @ApiProperty({ enum: ['INCREASE', 'DECREASE', 'SET'], example: 'INCREASE' })
  adjustmentType!: StockAdjustmentTypeValue;

  @ApiProperty({ example: '10.000' })
  quantity!: string;

  @ApiProperty({ example: 'Physical stock count reconciliation', minLength: 3, maxLength: 200 })
  reason!: string;

  @ApiPropertyOptional({ example: '2027-06-30T00:00:00.000Z' })
  expiryDate?: string | null;
}
