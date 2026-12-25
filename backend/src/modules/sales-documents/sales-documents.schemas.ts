import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { z } from 'zod';
import {
  GstTypeEnum,
  GstTypeValue,
  NonNegativeMoneyDecimalSchema,
  PaymentModeEnum,
  PaymentModeValue,
  PositiveQuantityDecimalSchema,
  SplitPaymentLineDto,
  SplitPaymentLineSchema,
  TaxRateDecimalSchema,
} from '../sales-invoicing/sales.schemas';

export const QuotationStatusEnum = z.enum([
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
  'CANCELLED',
]);
export type QuotationStatusValue = z.infer<typeof QuotationStatusEnum>;

export const ProformaStatusEnum = z.enum(['DRAFT', 'ISSUED', 'CANCELLED']);
export type ProformaStatusValue = z.infer<typeof ProformaStatusEnum>;

export const DeliveryChallanStatusEnum = z.enum([
  'PENDING',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'CANCELLED',
]);
export type DeliveryChallanStatusValue = z.infer<
  typeof DeliveryChallanStatusEnum
>;

export const DeliveryChallanReasonEnum = z.enum([
  'SALES_DELIVERY',
  'SUPPLY_ON_APPROVAL',
  'JOB_WORK',
  'STOCK_TRANSFER',
  'DEMO_SAMPLE',
  'OTHER',
]);
export type DeliveryChallanReasonValue = z.infer<
  typeof DeliveryChallanReasonEnum
>;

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

// ---------------------------------------------------------------------------
// Shared Line Item Schema
// ---------------------------------------------------------------------------

export const SalesDocumentItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  quantity: PositiveQuantityDecimalSchema,
  unitPrice: NonNegativeMoneyDecimalSchema.optional(),
  discountAmount: NonNegativeMoneyDecimalSchema.default('0.00'),
  taxRate: TaxRateDecimalSchema.optional(),
  description: OptionalTrimmedString(250),
});
export type SalesDocumentItemInput = z.infer<typeof SalesDocumentItemSchema>;

// ---------------------------------------------------------------------------
// Quotation Schemas
// ---------------------------------------------------------------------------

export const CreateQuotationSchema = z.object({
  customerId: OptionalTrimmedString(64),
  branchId: OptionalTrimmedString(64),
  warehouseId: OptionalTrimmedString(64),
  status: z.enum(['DRAFT', 'SENT']).default('DRAFT'),
  issuedAt: OptionalIsoDateString,
  validUntil: OptionalIsoDateString,
  gstType: GstTypeEnum.optional(),
  invoiceDiscount: NonNegativeMoneyDecimalSchema.default('0.00'),
  applyRoundOff: z.boolean().default(false),
  notes: OptionalTrimmedString(1000),
  termsAndConditions: OptionalTrimmedString(2000),
  items: z
    .array(SalesDocumentItemSchema)
    .min(1, 'At least one quotation item is required'),
});
export type CreateQuotationInput = z.infer<typeof CreateQuotationSchema>;

export const UpdateQuotationSchema = z
  .object({
    customerId: OptionalTrimmedString(64),
    branchId: OptionalTrimmedString(64),
    warehouseId: OptionalTrimmedString(64),
    validUntil: OptionalIsoDateString,
    gstType: GstTypeEnum.optional(),
    invoiceDiscount: NonNegativeMoneyDecimalSchema.optional(),
    applyRoundOff: z.boolean().optional(),
    notes: OptionalTrimmedString(1000),
    termsAndConditions: OptionalTrimmedString(2000),
    items: z
      .array(SalesDocumentItemSchema)
      .min(1, 'At least one quotation item is required')
      .optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });
export type UpdateQuotationInput = z.infer<typeof UpdateQuotationSchema>;

export const UpdateQuotationStatusSchema = z.object({
  status: QuotationStatusEnum,
  reason: OptionalTrimmedString(500),
});
export type UpdateQuotationStatusInput = z.infer<
  typeof UpdateQuotationStatusSchema
>;

export const ConvertQuotationSchema = z.object({
  paymentMode: PaymentModeEnum,
  paidAmount: z
    .union([NonNegativeMoneyDecimalSchema, z.literal('')])
    .optional()
    .nullable()
    .transform((val) => (val === '' ? null : val)),
  payments: z.array(SplitPaymentLineSchema).max(5).optional(),
  dueDate: OptionalIsoDateString,
  notes: OptionalTrimmedString(1000),
  creditOverrideReason: z
    .string()
    .trim()
    .min(3)
    .max(500)
    .optional()
    .nullable(),
  branchId: OptionalTrimmedString(64),
  warehouseId: OptionalTrimmedString(64),
  gstType: GstTypeEnum.optional(),
});
export type ConvertQuotationInput = z.infer<typeof ConvertQuotationSchema>;

export const ListQuotationsQuerySchema = z.object({
  search: OptionalQueryString,
  status: QuotationStatusEnum.optional(),
  customerId: OptionalQueryString,
  branchId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListQuotationsQuery = z.infer<typeof ListQuotationsQuerySchema>;

// ---------------------------------------------------------------------------
// Proforma Invoice Schemas
// ---------------------------------------------------------------------------

export const CreateProformaSchema = z
  .object({
    quotationId: OptionalTrimmedString(64),
    customerId: OptionalTrimmedString(64),
    branchId: OptionalTrimmedString(64),
    status: z.enum(['DRAFT', 'ISSUED']).default('ISSUED'),
    issuedAt: OptionalIsoDateString,
    validUntil: OptionalIsoDateString,
    gstType: GstTypeEnum.optional(),
    invoiceDiscount: NonNegativeMoneyDecimalSchema.optional(),
    applyRoundOff: z.boolean().default(false),
    notes: OptionalTrimmedString(1000),
    termsAndConditions: OptionalTrimmedString(2000),
    items: z
      .array(SalesDocumentItemSchema)
      .min(1, 'At least one proforma item is required')
      .optional(),
  })
  .refine(
    (data) =>
      Boolean(data.quotationId) ||
      (Array.isArray(data.items) && data.items.length > 0),
    {
      message: 'Either quotationId or at least one item is required',
    },
  );
export type CreateProformaInput = z.infer<typeof CreateProformaSchema>;

export const UpdateProformaSchema = z
  .object({
    customerId: OptionalTrimmedString(64),
    branchId: OptionalTrimmedString(64),
    validUntil: OptionalIsoDateString,
    gstType: GstTypeEnum.optional(),
    invoiceDiscount: NonNegativeMoneyDecimalSchema.optional(),
    applyRoundOff: z.boolean().optional(),
    notes: OptionalTrimmedString(1000),
    termsAndConditions: OptionalTrimmedString(2000),
    items: z
      .array(SalesDocumentItemSchema)
      .min(1, 'At least one proforma item is required')
      .optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: 'At least one field must be provided for update',
  });
export type UpdateProformaInput = z.infer<typeof UpdateProformaSchema>;

export const UpdateProformaStatusSchema = z.object({
  status: ProformaStatusEnum,
});
export type UpdateProformaStatusInput = z.infer<
  typeof UpdateProformaStatusSchema
>;

export const ListProformasQuerySchema = z.object({
  search: OptionalQueryString,
  status: ProformaStatusEnum.optional(),
  customerId: OptionalQueryString,
  branchId: OptionalQueryString,
  quotationId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListProformasQuery = z.infer<typeof ListProformasQuerySchema>;

// ---------------------------------------------------------------------------
// Delivery Challan Schemas
// ---------------------------------------------------------------------------

export const CreateChallanItemSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  orderedQuantity: PositiveQuantityDecimalSchema,
  unitPrice: NonNegativeMoneyDecimalSchema.optional(),
  taxRate: TaxRateDecimalSchema.optional(),
  description: OptionalTrimmedString(250),
});
export type CreateChallanItemInput = z.infer<typeof CreateChallanItemSchema>;

export const CreateChallanSchema = z
  .object({
    quotationId: OptionalTrimmedString(64),
    salesInvoiceId: OptionalTrimmedString(64),
    customerId: OptionalTrimmedString(64),
    branchId: OptionalTrimmedString(64),
    warehouseId: OptionalTrimmedString(64),
    reason: DeliveryChallanReasonEnum.default('SALES_DELIVERY'),
    challanDate: OptionalIsoDateString,
    deliveryAddress: OptionalTrimmedString(500),
    transportMode: OptionalTrimmedString(100),
    vehicleNumber: OptionalTrimmedString(64),
    transporterName: OptionalTrimmedString(150),
    lrNumber: OptionalTrimmedString(100),
    affectInventory: z.boolean().default(false),
    notes: OptionalTrimmedString(1000),
    termsAndConditions: OptionalTrimmedString(2000),
    items: z
      .array(CreateChallanItemSchema)
      .min(1, 'At least one challan item is required')
      .optional(),
  })
  .refine(
    (data) =>
      Boolean(data.quotationId) ||
      Boolean(data.salesInvoiceId) ||
      (Array.isArray(data.items) && data.items.length > 0),
    {
      message:
        'Either quotationId, salesInvoiceId, or at least one item is required',
    },
  );
export type CreateChallanInput = z.infer<typeof CreateChallanSchema>;

export const RecordChallanDeliveryItemSchema = z.object({
  challanItemId: z.string().trim().min(1).max(64),
  quantity: PositiveQuantityDecimalSchema,
});
export type RecordChallanDeliveryItemInput = z.infer<
  typeof RecordChallanDeliveryItemSchema
>;

export const RecordChallanDeliverySchema = z.object({
  items: z
    .array(RecordChallanDeliveryItemSchema)
    .min(1, 'At least one delivery line item is required'),
  notes: OptionalTrimmedString(1000),
  dispatchedAt: OptionalIsoDateString,
  idempotencyKey: OptionalTrimmedString(128),
});
export type RecordChallanDeliveryInput = z.infer<
  typeof RecordChallanDeliverySchema
>;

export const CancelChallanSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});
export type CancelChallanInput = z.infer<typeof CancelChallanSchema>;

export const ListChallansQuerySchema = z.object({
  search: OptionalQueryString,
  status: DeliveryChallanStatusEnum.optional(),
  reason: DeliveryChallanReasonEnum.optional(),
  customerId: OptionalQueryString,
  branchId: OptionalQueryString,
  quotationId: OptionalQueryString,
  salesInvoiceId: OptionalQueryString,
  fromDate: OptionalQueryDateString,
  toDate: OptionalQueryDateString,
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListChallansQuery = z.infer<typeof ListChallansQuerySchema>;

// ---------------------------------------------------------------------------
// Swagger DTO Classes
// ---------------------------------------------------------------------------

export class SalesDocumentItemDto {
  @ApiProperty({ example: 'clxproduct123' })
  productId!: string;

  @ApiProperty({ example: '2.000' })
  quantity!: string;

  @ApiPropertyOptional({ example: '1250.00' })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '50.00', default: '0.00' })
  discountAmount?: string;

  @ApiPropertyOptional({ example: '18.00' })
  taxRate?: string;

  @ApiPropertyOptional({ example: 'Sona Masoori Rice 25kg' })
  description?: string | null;
}

export class CreateQuotationDto {
  @ApiPropertyOptional({ example: 'clxcustomer123' })
  customerId?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ enum: ['DRAFT', 'SENT'], default: 'DRAFT' })
  status?: 'DRAFT' | 'SENT';

  @ApiPropertyOptional({ example: '2026-12-25T10:00:00.000Z' })
  issuedAt?: string | null;

  @ApiPropertyOptional({ example: '2027-01-10T23:59:59.000Z' })
  validUntil?: string | null;

  @ApiPropertyOptional({ enum: ['INTRA_STATE', 'INTER_STATE'] })
  gstType?: GstTypeValue;

  @ApiPropertyOptional({ example: '100.00', default: '0.00' })
  invoiceDiscount?: string;

  @ApiPropertyOptional({ example: false, default: false })
  applyRoundOff?: boolean;

  @ApiPropertyOptional({ example: 'Prices valid for 15 days' })
  notes?: string | null;

  @ApiPropertyOptional({ example: '50% advance with order confirmation' })
  termsAndConditions?: string | null;

  @ApiProperty({ type: [SalesDocumentItemDto] })
  items!: SalesDocumentItemDto[];
}

export class UpdateQuotationDto {
  @ApiPropertyOptional({ example: 'clxcustomer123' })
  customerId?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ example: '2027-01-20T23:59:59.000Z' })
  validUntil?: string | null;

  @ApiPropertyOptional({ enum: ['INTRA_STATE', 'INTER_STATE'] })
  gstType?: GstTypeValue;

  @ApiPropertyOptional({ example: '150.00' })
  invoiceDiscount?: string;

  @ApiPropertyOptional({ example: true })
  applyRoundOff?: boolean;

  @ApiPropertyOptional({ example: 'Updated quotation notes' })
  notes?: string | null;

  @ApiPropertyOptional({ example: 'Updated terms and conditions' })
  termsAndConditions?: string | null;

  @ApiPropertyOptional({ type: [SalesDocumentItemDto] })
  items?: SalesDocumentItemDto[];
}

export class UpdateQuotationStatusDto {
  @ApiProperty({
    enum: [
      'DRAFT',
      'SENT',
      'ACCEPTED',
      'REJECTED',
      'EXPIRED',
      'CONVERTED',
      'CANCELLED',
    ],
    example: 'ACCEPTED',
  })
  status!: QuotationStatusValue;

  @ApiPropertyOptional({ example: 'Customer approved via WhatsApp' })
  reason?: string | null;
}

export class ConvertQuotationDto {
  @ApiProperty({
    enum: ['UPI', 'CASH', 'CARD', 'CREDIT', 'BANK_TRANSFER'],
    example: 'UPI',
  })
  paymentMode!: PaymentModeValue;

  @ApiPropertyOptional({ example: '2500.00' })
  paidAmount?: string | null;

  @ApiPropertyOptional({ type: [SplitPaymentLineDto] })
  payments?: SplitPaymentLineDto[];

  @ApiPropertyOptional({ example: '2027-01-31T00:00:00.000Z' })
  dueDate?: string | null;

  @ApiPropertyOptional({ example: 'Converted from quotation' })
  notes?: string | null;

  @ApiPropertyOptional({ example: 'Manager approved credit override' })
  creditOverrideReason?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({ enum: ['INTRA_STATE', 'INTER_STATE'] })
  gstType?: GstTypeValue;
}

export class CreateProformaDto {
  @ApiPropertyOptional({ example: 'clxquotation123' })
  quotationId?: string | null;

  @ApiPropertyOptional({ example: 'clxcustomer123' })
  customerId?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ enum: ['DRAFT', 'ISSUED'], default: 'ISSUED' })
  status?: 'DRAFT' | 'ISSUED';

  @ApiPropertyOptional({ example: '2026-12-25T10:00:00.000Z' })
  issuedAt?: string | null;

  @ApiPropertyOptional({ example: '2027-01-10T23:59:59.000Z' })
  validUntil?: string | null;

  @ApiPropertyOptional({ enum: ['INTRA_STATE', 'INTER_STATE'] })
  gstType?: GstTypeValue;

  @ApiPropertyOptional({ example: '0.00' })
  invoiceDiscount?: string;

  @ApiPropertyOptional({ example: false, default: false })
  applyRoundOff?: boolean;

  @ApiPropertyOptional({ example: 'Proforma for advance payment processing' })
  notes?: string | null;

  @ApiPropertyOptional({ example: 'Not a tax invoice' })
  termsAndConditions?: string | null;

  @ApiPropertyOptional({ type: [SalesDocumentItemDto] })
  items?: SalesDocumentItemDto[];
}

export class UpdateProformaDto {
  @ApiPropertyOptional({ example: 'clxcustomer123' })
  customerId?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: '2027-01-20T23:59:59.000Z' })
  validUntil?: string | null;

  @ApiPropertyOptional({ enum: ['INTRA_STATE', 'INTER_STATE'] })
  gstType?: GstTypeValue;

  @ApiPropertyOptional({ example: '50.00' })
  invoiceDiscount?: string;

  @ApiPropertyOptional({ example: false })
  applyRoundOff?: boolean;

  @ApiPropertyOptional({ example: 'Updated proforma notes' })
  notes?: string | null;

  @ApiPropertyOptional({ example: 'Updated terms' })
  termsAndConditions?: string | null;

  @ApiPropertyOptional({ type: [SalesDocumentItemDto] })
  items?: SalesDocumentItemDto[];
}

export class UpdateProformaStatusDto {
  @ApiProperty({ enum: ['DRAFT', 'ISSUED', 'CANCELLED'], example: 'ISSUED' })
  status!: ProformaStatusValue;
}

export class CreateChallanItemDto {
  @ApiProperty({ example: 'clxproduct123' })
  productId!: string;

  @ApiProperty({ example: '5.000' })
  orderedQuantity!: string;

  @ApiPropertyOptional({ example: '1250.00' })
  unitPrice?: string;

  @ApiPropertyOptional({ example: '5.00' })
  taxRate?: string;

  @ApiPropertyOptional({ example: 'Sona Masoori Rice 25kg' })
  description?: string | null;
}

export class CreateChallanDto {
  @ApiPropertyOptional({ example: 'clxquotation123' })
  quotationId?: string | null;

  @ApiPropertyOptional({ example: 'clxinvoice123' })
  salesInvoiceId?: string | null;

  @ApiPropertyOptional({ example: 'clxcustomer123' })
  customerId?: string | null;

  @ApiPropertyOptional({ example: 'clxbranch123' })
  branchId?: string | null;

  @ApiPropertyOptional({ example: 'clxwarehouse123' })
  warehouseId?: string | null;

  @ApiPropertyOptional({
    enum: [
      'SALES_DELIVERY',
      'SUPPLY_ON_APPROVAL',
      'JOB_WORK',
      'STOCK_TRANSFER',
      'DEMO_SAMPLE',
      'OTHER',
    ],
    default: 'SALES_DELIVERY',
  })
  reason?: DeliveryChallanReasonValue;

  @ApiPropertyOptional({ example: '2026-12-25T10:00:00.000Z' })
  challanDate?: string | null;

  @ApiPropertyOptional({ example: 'Plot 12, Industrial Estate, Bengaluru' })
  deliveryAddress?: string | null;

  @ApiPropertyOptional({ example: 'Road' })
  transportMode?: string | null;

  @ApiPropertyOptional({ example: 'KA-01-AB-1234' })
  vehicleNumber?: string | null;

  @ApiPropertyOptional({ example: 'VRL Logistics' })
  transporterName?: string | null;

  @ApiPropertyOptional({ example: 'LR-998877' })
  lrNumber?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  affectInventory?: boolean;

  @ApiPropertyOptional({ example: 'Handle with care' })
  notes?: string | null;

  @ApiPropertyOptional({ example: 'Goods dispatched on buyer risk' })
  termsAndConditions?: string | null;

  @ApiPropertyOptional({ type: [CreateChallanItemDto] })
  items?: CreateChallanItemDto[];
}

export class RecordChallanDeliveryItemDto {
  @ApiProperty({ example: 'clxchallanitem123' })
  challanItemId!: string;

  @ApiProperty({ example: '2.000' })
  quantity!: string;
}

export class RecordChallanDeliveryDto {
  @ApiProperty({ type: [RecordChallanDeliveryItemDto] })
  items!: RecordChallanDeliveryItemDto[];

  @ApiPropertyOptional({ example: 'First partial dispatch via tempo' })
  notes?: string | null;

  @ApiPropertyOptional({ example: '2026-12-26T14:00:00.000Z' })
  dispatchedAt?: string | null;

  @ApiPropertyOptional({ example: 'dc-dispatch-001' })
  idempotencyKey?: string | null;
}

export class CancelChallanDto {
  @ApiProperty({
    example: 'Customer cancelled delivery schedule',
    minLength: 3,
    maxLength: 500,
  })
  reason!: string;
}
