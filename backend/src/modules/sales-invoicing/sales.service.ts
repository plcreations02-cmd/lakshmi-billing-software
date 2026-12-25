import * as crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  InvoiceStatus,
  PaymentMode,
  PaymentTransaction,
  Prisma,
  SalesInvoice,
  SalesInvoiceItem,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import { hasCreditOverridePermission } from '../credit-aging-reminders/credit-aging.role-guard';
import { CreditService } from '../credit-aging-reminders/credit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { DiscountsService } from '../pricing-discounts-loyalty/discounts.service';
import { LoyaltyService } from '../pricing-discounts-loyalty/loyalty.service';
import { validateLoyaltyRedemptionLimits } from '../pricing-discounts-loyalty/pdl.math';
import { PricingService } from '../pricing-discounts-loyalty/pricing.service';
import {
  computeSalesInvoiceTotals,
  determineGstType,
  getIndianFiscalYear,
  GstType,
  splitGstAmount,
} from './sales.math';
import {
  CancelSalesInvoiceInput,
  CreateSalesInvoiceInput,
  ListSalesInvoicesQuery,
  UpdateSalesInvoiceInput,
} from './sales.schemas';

const ZERO = new Prisma.Decimal(0);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const WALK_IN_CUSTOMER_NAME = 'Walk-In Customer';

type BusinessSummary = {
  id: string;
  name: string;
  legalName: string;
  gstin: string | null;
  stateCode: string | null;
  currency: string;
};

type BranchSummary = {
  id: string;
  code: string;
  name: string;
};

type WarehouseSummary = {
  id: string;
  code: string;
  name: string;
};

type CustomerSummary = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  stateCode: string | null;
  address: string | null;
  currentBalance?: Prisma.Decimal;
};

type ProductSummary = {
  id: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  unit: string;
};

type InvoiceListRecord = SalesInvoice & {
  customer: Pick<
    CustomerSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
  _count: {
    items: number;
  };
};

type InvoiceDetailRecord = SalesInvoice & {
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
  customer: CustomerSummary;
  items: Array<SalesInvoiceItem & { product: ProductSummary }>;
  paymentTransactions: PaymentTransaction[];
};

export interface SerializedSalesInvoiceListItem {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  invoiceNumber: string;
  issuedAt: Date;
  dueDate: Date | null;
  paymentMode: SalesInvoice['paymentMode'];
  status: SalesInvoice['status'];
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  itemCount: number;
  customer: Pick<
    CustomerSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
}

export interface SerializedSalesInvoiceItem {
  id: string;
  businessId: string;
  invoiceId: string;
  productId: string;
  description: string | null;
  quantity: string;
  unitPrice: string;
  baseUnitPrice: string | null;
  pricingSource: string | null;
  appliedDiscountRuleId: string | null;
  costPriceSnapshot: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  product: ProductSummary;
}

export interface SerializedPaymentTransaction {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  salesInvoiceId: string | null;
  referenceNumber: string;
  direction: PaymentTransaction['direction'];
  mode: PaymentTransaction['mode'];
  amount: string;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface SerializedSalesInvoiceDetail {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  invoiceNumber: string;
  issuedAt: Date;
  dueDate: Date | null;
  paymentMode: SalesInvoice['paymentMode'];
  status: SalesInvoice['status'];
  taxType: GstType;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceDue: string;
  changeAmount?: string;
  notes: string | null;
  pricingTierId: string | null;
  pricingTierNameSnapshot: string | null;
  appliedDiscountRuleId: string | null;
  discountReason: string | null;
  discountOverrideByUserId: string | null;
  loyaltyPointsRedeemed: number;
  loyaltyDiscountAmount: string;
  loyaltyPointsEarned: number;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance?: string;
  };
  items: SerializedSalesInvoiceItem[];
  paymentTransactions: SerializedPaymentTransaction[];
}

function formatMoney(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function formatQuantity(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(3);
}

function computeBalanceDue(
  status: SalesInvoice['status'],
  totalAmount: Prisma.Decimal,
  paidAmount: Prisma.Decimal,
): Prisma.Decimal {
  if (status === 'CANCELLED') {
    return ZERO;
  }
  return Prisma.Decimal.max(
    new Prisma.Decimal(totalAmount).sub(new Prisma.Decimal(paidAmount)),
    ZERO,
  );
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const val = (value as Record<string, unknown>)[key];
    if (val !== undefined) {
      sorted[key] = canonicalizeValue(val);
    }
  }
  return sorted;
}

function computeRequestHash(input: CreateSalesInvoiceInput): string {
  const { idempotencyKey: _ignored, ...payload } = input;
  const canonical = canonicalizeValue(payload);
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex');
}

function parseToDateFilter(value: string): Date {
  const parsed = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    parsed.setUTCHours(23, 59, 59, 999);
  }
  return parsed;
}

function serializeInvoiceListItem(
  invoice: InvoiceListRecord,
): SerializedSalesInvoiceListItem {
  const balanceDue = computeBalanceDue(
    invoice.status,
    invoice.totalAmount,
    invoice.paidAmount,
  );

  return {
    id: invoice.id,
    businessId: invoice.businessId,
    branchId: invoice.branchId,
    warehouseId: invoice.warehouseId,
    customerId: invoice.customerId,
    invoiceNumber: invoice.invoiceNumber,
    issuedAt: invoice.issuedAt,
    dueDate: invoice.dueDate,
    paymentMode: invoice.paymentMode,
    status: invoice.status,
    subtotal: formatMoney(invoice.subtotal),
    discountAmount: formatMoney(invoice.discountAmount),
    taxAmount: formatMoney(invoice.taxAmount),
    totalAmount: formatMoney(invoice.totalAmount),
    paidAmount: formatMoney(invoice.paidAmount),
    balanceDue: formatMoney(balanceDue),
    notes: invoice.notes,
    createdByUserId: invoice.createdByUserId,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    itemCount: invoice._count.items,
    customer: invoice.customer,
    branch: invoice.branch,
    warehouse: invoice.warehouse,
  };
}

function serializeInvoiceDetail(
  invoice: InvoiceDetailRecord,
  options?: {
    taxTypeOverride?: GstType;
    changeAmount?: Prisma.Decimal;
  },
): SerializedSalesInvoiceDetail {
  const taxType = determineGstType(
    invoice.business.stateCode,
    invoice.customer.stateCode,
    options?.taxTypeOverride,
  );
  const gst = splitGstAmount(invoice.taxAmount, taxType);
  const balanceDue = computeBalanceDue(
    invoice.status,
    invoice.totalAmount,
    invoice.paidAmount,
  );

  const detail: SerializedSalesInvoiceDetail = {
    id: invoice.id,
    businessId: invoice.businessId,
    branchId: invoice.branchId,
    warehouseId: invoice.warehouseId,
    customerId: invoice.customerId,
    invoiceNumber: invoice.invoiceNumber,
    issuedAt: invoice.issuedAt,
    dueDate: invoice.dueDate,
    paymentMode: invoice.paymentMode,
    status: invoice.status,
    taxType,
    subtotal: formatMoney(invoice.subtotal),
    discountAmount: formatMoney(invoice.discountAmount),
    taxAmount: formatMoney(invoice.taxAmount),
    cgstAmount: formatMoney(gst.cgstAmount),
    sgstAmount: formatMoney(gst.sgstAmount),
    igstAmount: formatMoney(gst.igstAmount),
    totalAmount: formatMoney(invoice.totalAmount),
    paidAmount: formatMoney(invoice.paidAmount),
    balanceDue: formatMoney(balanceDue),
    notes: invoice.notes,
    pricingTierId: invoice.pricingTierId ?? null,
    pricingTierNameSnapshot: invoice.pricingTierNameSnapshot ?? null,
    appliedDiscountRuleId: invoice.appliedDiscountRuleId ?? null,
    discountReason: invoice.discountReason ?? null,
    discountOverrideByUserId: invoice.discountOverrideByUserId ?? null,
    loyaltyPointsRedeemed: invoice.loyaltyPointsRedeemed ?? 0,
    loyaltyDiscountAmount: formatMoney(invoice.loyaltyDiscountAmount ?? ZERO),
    loyaltyPointsEarned: invoice.loyaltyPointsEarned ?? 0,
    createdByUserId: invoice.createdByUserId,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    business: invoice.business,
    branch: invoice.branch,
    warehouse: invoice.warehouse,
    customer: {
      id: invoice.customer.id,
      name: invoice.customer.name,
      phone: invoice.customer.phone,
      email: invoice.customer.email,
      gstin: invoice.customer.gstin,
      stateCode: invoice.customer.stateCode,
      address: invoice.customer.address,
      ...(invoice.customer.currentBalance !== undefined
        ? { currentBalance: formatMoney(invoice.customer.currentBalance) }
        : {}),
    },
    items: invoice.items.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      invoiceId: item.invoiceId,
      productId: item.productId,
      description: item.description,
      quantity: formatQuantity(item.quantity),
      unitPrice: formatMoney(item.unitPrice),
      baseUnitPrice:
        item.baseUnitPrice !== null && item.baseUnitPrice !== undefined
          ? formatMoney(item.baseUnitPrice)
          : null,
      pricingSource: item.pricingSource ?? null,
      appliedDiscountRuleId: item.appliedDiscountRuleId ?? null,
      costPriceSnapshot: formatMoney(item.costPriceSnapshot),
      discountAmount: formatMoney(item.discountAmount),
      taxRate: formatMoney(item.taxRate),
      taxAmount: formatMoney(item.taxAmount),
      lineTotal: formatMoney(item.lineTotal),
      product: item.product,
    })),
    paymentTransactions: invoice.paymentTransactions.map((txn) => ({
      id: txn.id,
      businessId: txn.businessId,
      branchId: txn.branchId,
      partyId: txn.partyId,
      salesInvoiceId: txn.salesInvoiceId,
      referenceNumber: txn.referenceNumber,
      direction: txn.direction,
      mode: txn.mode,
      amount: formatMoney(txn.amount),
      paidAt: txn.paidAt,
      notes: txn.notes,
      createdByUserId: txn.createdByUserId,
      createdAt: txn.createdAt,
    })),
  };

  if (options?.changeAmount !== undefined) {
    detail.changeAmount = formatMoney(options.changeAmount);
  }

  return detail;
}

const INVOICE_DETAIL_INCLUDE = {
  business: {
    select: {
      id: true,
      name: true,
      legalName: true,
      gstin: true,
      stateCode: true,
      currency: true,
    },
  },
  branch: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
  warehouse: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      gstin: true,
      stateCode: true,
      address: true,
      currentBalance: true,
    },
  },
  items: {
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          name: true,
          hsnCode: true,
          unit: true,
        },
      },
    },
  },
  paymentTransactions: {
    orderBy: { paidAt: 'asc' as const },
  },
} satisfies Prisma.SalesInvoiceInclude;

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly creditService?: CreditService,
    @Optional() private readonly pricingService?: PricingService,
    @Optional() private readonly discountsService?: DiscountsService,
    @Optional() private readonly loyaltyService?: LoyaltyService,
    @Optional() private readonly accountingService?: AccountingService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async verifyBranchOwnership(
    businessId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });

    if (!branch) {
      throw new ForbiddenException('Access denied for target branch');
    }
  }

  private async recalculateProductStock(
    tx: Prisma.TransactionClient,
    businessId: string,
    productId: string,
  ): Promise<Prisma.Decimal> {
    const aggregate = await tx.inventoryBalance.aggregate({
      where: { businessId, productId },
      _sum: { quantity: true },
    });
    const totalStockQty = aggregate._sum.quantity ?? ZERO;

    await tx.product.update({
      where: { id: productId },
      data: { stockQty: totalStockQty },
    });

    return totalStockQty;
  }

  async createInvoice(
    businessId: string,
    actorUserId: string,
    input: CreateSalesInvoiceInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedSalesInvoiceDetail> {
    const resolvedIdempotencyKey =
      headerIdempotencyKey?.trim() || input.idempotencyKey?.trim() || undefined;
    const requestHash = computeRequestHash(input);

    if (resolvedIdempotencyKey) {
      const existingKey = await this.prisma.idempotencyKey.findUnique({
        where: {
          businessId_key: {
            businessId,
            key: resolvedIdempotencyKey,
          },
        },
      });

      if (existingKey && existingKey.expiresAt > new Date()) {
        if (existingKey.requestHash !== requestHash) {
          throw new ConflictException(
            'Idempotency key has already been used with a different request payload',
          );
        }
        if (
          existingKey.responseBody !== null &&
          existingKey.responseBody !== undefined
        ) {
          return existingKey.responseBody as unknown as SerializedSalesInvoiceDetail;
        }
      }
    }

    const result = await this.prisma.$transaction(async (tx) => {
      if (resolvedIdempotencyKey) {
        const existingKey = await tx.idempotencyKey.findUnique({
          where: {
            businessId_key: {
              businessId,
              key: resolvedIdempotencyKey,
            },
          },
        });

        if (existingKey && existingKey.expiresAt > new Date()) {
          if (existingKey.requestHash !== requestHash) {
            throw new ConflictException(
              'Idempotency key has already been used with a different request payload',
            );
          }
          if (
            existingKey.responseBody !== null &&
            existingKey.responseBody !== undefined
          ) {
            return existingKey.responseBody as unknown as SerializedSalesInvoiceDetail;
          }
        }
      }

      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: {
          id: true,
          name: true,
          legalName: true,
          gstin: true,
          stateCode: true,
          currency: true,
        },
      });

      if (!business) {
        throw new NotFoundException('Business not found');
      }

      let branch: { id: string; code: string; name: string } | null = null;
      let warehouse: {
        id: string;
        code: string;
        name: string;
        branchId: string;
      } | null = null;

      if (input.branchId) {
        branch = await tx.branch.findFirst({
          where: { id: input.branchId, businessId },
          select: { id: true, code: true, name: true },
        });
        if (!branch) {
          throw new ForbiddenException('Access denied for target branch');
        }
      }

      if (input.warehouseId) {
        warehouse = await tx.warehouse.findFirst({
          where: { id: input.warehouseId, businessId },
          select: { id: true, code: true, name: true, branchId: true },
        });
        if (!warehouse) {
          throw new ForbiddenException('Access denied for target warehouse');
        }
        if (branch && warehouse.branchId !== branch.id) {
          throw new ForbiddenException(
            'Target warehouse does not belong to target branch',
          );
        }
        if (!branch) {
          branch = await tx.branch.findFirst({
            where: { id: warehouse.branchId, businessId },
            select: { id: true, code: true, name: true },
          });
        }
      }

      if (!branch) {
        branch = await tx.branch.findFirst({
          where: { businessId, isActive: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          select: { id: true, code: true, name: true },
        });
        if (!branch) {
          throw new BadRequestException('No active branch found for business');
        }
      }

      if (!warehouse) {
        warehouse =
          (await tx.warehouse.findFirst({
            where: { businessId, branchId: branch.id, isActive: true },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            select: { id: true, code: true, name: true, branchId: true },
          })) ??
          (await tx.warehouse.findFirst({
            where: { businessId, isActive: true },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            select: { id: true, code: true, name: true, branchId: true },
          }));

        if (!warehouse) {
          throw new BadRequestException(
            'No active warehouse found for business',
          );
        }
      }

      let customer = input.customerId
        ? await tx.party.findFirst({
            where: { id: input.customerId, businessId },
          })
        : await tx.party.findFirst({
            where: {
              businessId,
              name: WALK_IN_CUSTOMER_NAME,
              type: { in: ['CUSTOMER', 'BOTH'] },
            },
          });

      if (input.customerId && !customer) {
        throw new NotFoundException('Customer not found');
      }

      if (!customer) {
        customer = await tx.party.create({
          data: {
            businessId,
            branchId: branch.id,
            type: 'CUSTOMER',
            name: WALK_IN_CUSTOMER_NAME,
            isActive: true,
          },
        });
      }

      const uniqueProductIds = Array.from(
        new Set(input.items.map((item) => item.productId)),
      );

      const products = await tx.product.findMany({
        where: {
          businessId,
          id: { in: uniqueProductIds },
        },
      });

      if (products.length !== uniqueProductIds.length) {
        throw new NotFoundException('One or more products were not found');
      }

      const productMap = new Map(products.map((p) => [p.id, p]));

      const taxType = determineGstType(
        business.stateCode,
        customer.stateCode,
        input.gstType,
      );

      const resolvedPricing = this.pricingService
        ? await this.pricingService.resolvePricesInTx(
            tx,
            businessId,
            customer.id,
            uniqueProductIds,
          )
        : null;
      const resolvedPriceMap = new Map(
        (resolvedPricing?.items ?? []).map((item) => [item.productId, item]),
      );

      const itemUnitPrices = input.items.map((item) => {
        const product = productMap.get(item.productId)!;
        const resolved = resolvedPriceMap.get(item.productId);
        const baseUnitPrice = resolved
          ? new Prisma.Decimal(resolved.basePrice)
          : new Prisma.Decimal(product.salePrice);

        if (item.unitPrice !== undefined && item.unitPrice !== null) {
          const explicitPrice = new Prisma.Decimal(item.unitPrice);
          const pricingSource =
            resolved && explicitPrice.eq(new Prisma.Decimal(resolved.effectivePrice))
              ? resolved.source
              : 'MANUAL_OVERRIDE';
          return {
            unitPrice: explicitPrice,
            baseUnitPrice,
            pricingSource,
          };
        }

        if (resolved) {
          return {
            unitPrice: new Prisma.Decimal(resolved.effectivePrice),
            baseUnitPrice,
            pricingSource: resolved.source,
          };
        }

        return {
          unitPrice: new Prisma.Decimal(product.salePrice),
          baseUnitPrice,
          pricingSource: 'BASE_PRICE',
        };
      });

      const requestedInvoiceDiscount = new Prisma.Decimal(
        input.invoiceDiscount ?? '0.00',
      );
      let effectiveInvoiceDiscount = input.invoiceDiscount ?? '0.00';
      let appliedDiscountRuleId: string | null = null;
      let discountReason: string | null = input.discountReason ?? null;
      let discountOverrideByUserId: string | null = null;

      if (this.discountsService) {
        const evaluatedDiscount =
          await this.discountsService.evaluateDiscountInTx(
            tx,
            businessId,
            actorUserId,
            {
              partyId: customer.id,
              discountRuleId: input.discountRuleId ?? null,
              manualDiscountAmount: requestedInvoiceDiscount.gt(ZERO)
                ? requestedInvoiceDiscount.toFixed(2)
                : null,
              discountReason: input.discountReason ?? null,
              items: input.items.map((item, idx) => ({
                productId: item.productId,
                quantity: item.quantity,
                unitPrice: itemUnitPrices[idx].unitPrice.toFixed(2),
              })),
            },
          );

        if (
          input.discountRuleId ||
          requestedInvoiceDiscount.gt(ZERO) ||
          new Prisma.Decimal(evaluatedDiscount.discountAmount).gt(ZERO)
        ) {
          effectiveInvoiceDiscount = evaluatedDiscount.discountAmount;
          appliedDiscountRuleId = evaluatedDiscount.appliedRuleId;
          discountReason =
            evaluatedDiscount.discountReason ?? input.discountReason ?? null;
          discountOverrideByUserId = evaluatedDiscount.discountOverrideByUserId;
        }
      }

      const rawTotals = computeSalesInvoiceTotals({
        items: input.items.map((item, idx) => {
          const product = productMap.get(item.productId)!;
          return {
            quantity: item.quantity,
            unitPrice: itemUnitPrices[idx].unitPrice,
            discountAmount: item.discountAmount ?? '0.00',
            taxRate: item.taxRate ?? product.taxRate,
            costPriceSnapshot: product.purchasePrice,
          };
        }),
        invoiceDiscount: effectiveInvoiceDiscount,
        taxType,
        paymentMode: input.paymentMode,
        paidAmount: input.paidAmount,
      });

      const loyaltyPointsToRedeem = input.loyaltyPointsToRedeem ?? 0;
      let loyaltyDiscountAmount = ZERO;

      if (loyaltyPointsToRedeem > 0) {
        if (!this.loyaltyService) {
          throw new BadRequestException('Loyalty service is not available');
        }
        const loyaltySetting = await tx.loyaltySetting.findUnique({
          where: { businessId },
        });
        const redemptionValidation = validateLoyaltyRedemptionLimits({
          isEnabled: Boolean(loyaltySetting?.isEnabled),
          pointsToRedeem: loyaltyPointsToRedeem,
          availableBalance: customer.loyaltyPointsBalance,
          minRedemptionPoints: loyaltySetting?.minRedemptionPoints ?? 10,
          maxRedemptionPerInvoicePoints:
            loyaltySetting?.maxRedemptionPerInvoicePoints,
          maxRedemptionPercentOfInvoice:
            loyaltySetting?.maxRedemptionPercentOfInvoice,
          pointValueInCurrency:
            loyaltySetting?.pointValueInCurrency ?? new Prisma.Decimal(1),
          invoiceTotalBeforeLoyalty: rawTotals.grandTotal,
        });
        if (!redemptionValidation.valid) {
          throw new BadRequestException(redemptionValidation.reason);
        }
        loyaltyDiscountAmount = redemptionValidation.discountAmount;
      }

      const finalGrandTotal = Prisma.Decimal.max(
        rawTotals.grandTotal.sub(loyaltyDiscountAmount),
        ZERO,
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      const splitInputPayments =
        input.payments && input.payments.length > 0 ? input.payments : null;

      const hasExplicitPaidAmount =
        input.paidAmount !== undefined && input.paidAmount !== null;
      let finalEffectivePaid = rawTotals.effectivePaid;
      let finalChangeAmount = rawTotals.changeAmount;
      const allocatedSplitLegs: Array<{
        mode: PaymentMode;
        amount: Prisma.Decimal;
        referenceNumber: string | null;
      }> = [];

      if (splitInputPayments) {
        const tenderedTotal = splitInputPayments
          .reduce((sum, p) => sum.add(new Prisma.Decimal(p.amount)), ZERO)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        const nonCashTotal = splitInputPayments
          .filter((p) => p.mode !== 'CASH')
          .reduce((sum, p) => sum.add(new Prisma.Decimal(p.amount)), ZERO)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

        if (nonCashTotal.gt(finalGrandTotal)) {
          throw new BadRequestException(
            'Non-cash split payments cannot exceed invoice grand total',
          );
        }

        finalEffectivePaid = Prisma.Decimal.min(tenderedTotal, finalGrandTotal);
        finalChangeAmount = Prisma.Decimal.max(
          ZERO,
          tenderedTotal.sub(finalGrandTotal),
        ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

        // Allocate non-cash legs first, then cash legs up to remaining payable
        let remainingPayable = finalEffectivePaid;
        const orderedLegs = [
          ...splitInputPayments.filter((p) => p.mode !== 'CASH'),
          ...splitInputPayments.filter((p) => p.mode === 'CASH'),
        ];
        for (const leg of orderedLegs) {
          if (remainingPayable.lte(ZERO)) break;
          const legRaw = new Prisma.Decimal(leg.amount).toDecimalPlaces(
            2,
            Prisma.Decimal.ROUND_HALF_UP,
          );
          const legEffective = Prisma.Decimal.min(legRaw, remainingPayable);
          if (legEffective.gt(ZERO)) {
            allocatedSplitLegs.push({
              mode: leg.mode,
              amount: legEffective,
              referenceNumber: leg.referenceNumber ?? null,
            });
            remainingPayable = remainingPayable
              .sub(legEffective)
              .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          }
        }
      } else if (loyaltyDiscountAmount.gt(ZERO)) {
        if (input.paymentMode === 'CREDIT' && !hasExplicitPaidAmount) {
          finalEffectivePaid = ZERO;
          finalChangeAmount = ZERO;
        } else if (!hasExplicitPaidAmount) {
          finalEffectivePaid = finalGrandTotal;
          finalChangeAmount = ZERO;
        } else {
          const tendered = Prisma.Decimal.max(
            new Prisma.Decimal(input.paidAmount!),
            ZERO,
          ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
          finalEffectivePaid = Prisma.Decimal.min(tendered, finalGrandTotal);
          finalChangeAmount = Prisma.Decimal.max(
            ZERO,
            tendered.sub(finalGrandTotal),
          ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        }
      }

      const effectiveInvoicePaymentMode: PaymentMode =
        allocatedSplitLegs.length > 0
          ? allocatedSplitLegs.reduce((best, cur) =>
              cur.amount.gt(best.amount) ? cur : best,
            ).mode
          : input.paymentMode;

      const finalBalanceDue = finalGrandTotal
        .sub(finalEffectivePaid)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      const finalStatus: InvoiceStatus = finalBalanceDue.eq(ZERO)
        ? 'PAID'
        : finalEffectivePaid.eq(ZERO)
          ? 'UNPAID'
          : 'PARTIAL';

      const totals = {
        ...rawTotals,
        grandTotal: finalGrandTotal,
        effectivePaid: finalEffectivePaid,
        changeAmount: finalChangeAmount,
        balanceDue: finalBalanceDue,
        status: finalStatus,
      };

      const negativeStockFlag = await tx.featureFlag.findUnique({
        where: {
          businessId_key: {
            businessId,
            key: 'allow_negative_stock',
          },
        },
      });
      const allowNegativeStock = Boolean(negativeStockFlag?.enabled);

      const requestedQtyByProduct = new Map<string, Prisma.Decimal>();
      for (let i = 0; i < input.items.length; i += 1) {
        const productId = input.items[i].productId;
        const lineQty = totals.items[i].quantity;
        const prev = requestedQtyByProduct.get(productId) ?? ZERO;
        requestedQtyByProduct.set(productId, prev.add(lineQty));
      }

      const warehouseBalances = await tx.inventoryBalance.findMany({
        where: {
          businessId,
          warehouseId: warehouse.id,
          productId: { in: uniqueProductIds },
        },
        orderBy: { batchNumber: 'asc' },
      });

      const balancesByProduct = new Map<string, typeof warehouseBalances>();
      for (const balance of warehouseBalances) {
        const list = balancesByProduct.get(balance.productId) ?? [];
        list.push(balance);
        balancesByProduct.set(balance.productId, list);
      }

      const seedFromProductStock = new Map<string, Prisma.Decimal>();

      for (const [productId, requestedQty] of requestedQtyByProduct.entries()) {
        const product = productMap.get(productId)!;
        const balances = balancesByProduct.get(productId) ?? [];

        let availableStock: Prisma.Decimal;
        if (balances.length > 0) {
          availableStock = balances.reduce(
            (sum, bal) => sum.add(bal.quantity),
            ZERO,
          );
        } else {
          const anyOtherBalanceCount = await tx.inventoryBalance.count({
            where: { businessId, productId },
          });
          if (
            anyOtherBalanceCount === 0 &&
            new Prisma.Decimal(product.stockQty).gt(ZERO)
          ) {
            availableStock = new Prisma.Decimal(product.stockQty);
            seedFromProductStock.set(productId, availableStock);
          } else {
            availableStock = ZERO;
          }
        }

        if (!allowNegativeStock && availableStock.lt(requestedQty)) {
          throw new BadRequestException(
            `Insufficient stock for ${product.name} (${product.sku}). Available: ${formatQuantity(availableStock)}, requested: ${formatQuantity(requestedQty)}`,
          );
        }
      }

      const now = new Date();
      let creditOverrideData: {
        creditOverrideReason: string;
        creditOverrideByUserId: string;
        creditOverrideAt: Date;
      } | null = null;
      let creditOverrideAuditPayload: Record<string, unknown> | null = null;

      if (
        this.creditService &&
        input.customerId &&
        totals.balanceDue.gt(ZERO)
      ) {
        const creditEval = await this.creditService.evaluateCustomerCreditInTx(
          tx,
          businessId,
          customer.id,
          totals.balanceDue,
        );

        if (creditEval.willExceed && creditEval.effectiveBlockEnabled) {
          if (input.creditOverrideReason) {
            const actor = await tx.user.findFirst({
              where: {
                id: actorUserId,
                businessId,
              },
              include: {
                role: {
                  select: { name: true, permissions: true },
                },
              },
            });

            if (
              !hasCreditOverridePermission(
                actor?.role?.name,
                actor?.role?.permissions,
              )
            ) {
              throw new ForbiddenException(
                'Only authorized managers can override customer credit limits',
              );
            }

            creditOverrideData = {
              creditOverrideReason: input.creditOverrideReason,
              creditOverrideByUserId: actorUserId,
              creditOverrideAt: now,
            };
            creditOverrideAuditPayload = {
              customerId: customer.id,
              currentExposure: formatMoney(creditEval.currentExposure),
              newBalanceDue: formatMoney(totals.balanceDue),
              projectedExposure: formatMoney(creditEval.projectedExposure),
              effectiveLimit: creditEval.effectiveLimit
                ? formatMoney(creditEval.effectiveLimit)
                : null,
              creditOverrideReason: input.creditOverrideReason,
            };
          } else {
            throw new BadRequestException(
              `Customer credit limit exceeded. Current exposure: ${formatMoney(creditEval.currentExposure)}, new balance due: ${formatMoney(totals.balanceDue)}, projected exposure: ${formatMoney(creditEval.projectedExposure)}, effective limit: ${creditEval.effectiveLimit ? formatMoney(creditEval.effectiveLimit) : 'N/A'}`,
            );
          }
        }
      }

      const fiscalYear = getIndianFiscalYear(now);
      const sequence = await tx.documentSequence.upsert({
        where: {
          businessId_docType_fiscalYear: {
            businessId,
            docType: 'SALES_INVOICE',
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: branch.id,
          docType: 'SALES_INVOICE',
          prefix: 'INV-',
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const invoiceNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const parsedDueDate = input.dueDate ? new Date(input.dueDate) : null;

      const createdInvoice = await tx.salesInvoice.create({
        data: {
          businessId,
          branchId: branch.id,
          warehouseId: warehouse.id,
          customerId: customer.id,
          invoiceNumber,
          issuedAt: now,
          dueDate: parsedDueDate,
          paymentMode: effectiveInvoicePaymentMode,
          status: totals.status,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.grandTotal,
          paidAmount: totals.effectivePaid,
          notes: input.notes ?? null,
          pricingTierId: resolvedPricing?.tier?.id ?? null,
          pricingTierNameSnapshot: resolvedPricing?.tier?.name ?? null,
          appliedDiscountRuleId,
          discountReason,
          discountOverrideByUserId,
          loyaltyPointsRedeemed: loyaltyPointsToRedeem,
          loyaltyDiscountAmount,
          ...(creditOverrideData ?? {}),
          createdByUserId: actorUserId,
          items: {
            create: input.items.map((item, idx) => {
              const product = productMap.get(item.productId)!;
              const computed = totals.items[idx];
              const priceMeta = itemUnitPrices[idx];
              return {
                businessId,
                productId: product.id,
                description: item.description ?? product.name,
                quantity: computed.quantity,
                unitPrice: computed.unitPrice,
                baseUnitPrice: priceMeta.baseUnitPrice,
                pricingSource: priceMeta.pricingSource,
                appliedDiscountRuleId,
                costPriceSnapshot: computed.costPriceSnapshot,
                discountAmount: computed.totalLineDiscount,
                taxRate: computed.taxRate,
                taxAmount: computed.taxAmount,
                lineTotal: computed.lineTotal,
              };
            }),
          },
        },
      });

      if (this.loyaltyService && loyaltyPointsToRedeem > 0) {
        await this.loyaltyService.redeemPointsInTx(tx, {
          businessId,
          branchId: branch.id,
          partyId: customer.id,
          salesInvoiceId: createdInvoice.id,
          points: loyaltyPointsToRedeem,
          invoiceTotalBeforeLoyalty: rawTotals.grandTotal,
          actorUserId,
        });
      }

      if (this.loyaltyService) {
        await this.loyaltyService.awardPointsForInvoiceIfEligibleInTx(tx, {
          businessId,
          branchId: branch.id,
          partyId: customer.id,
          salesInvoiceId: createdInvoice.id,
          eligibleAmount: totals.grandTotal,
          invoiceStatus: totals.status,
          actorUserId,
        });
      }

      for (const [productId, requestedQty] of requestedQtyByProduct.entries()) {
        const balances = balancesByProduct.get(productId) ?? [];

        if (balances.length === 0) {
          const initialQty = seedFromProductStock.get(productId) ?? ZERO;
          const nextQty = initialQty.sub(requestedQty);
          await tx.inventoryBalance.upsert({
            where: {
              warehouseId_productId_batchNumber: {
                warehouseId: warehouse.id,
                productId,
                batchNumber: 'DEFAULT',
              },
            },
            create: {
              businessId,
              warehouseId: warehouse.id,
              productId,
              batchNumber: 'DEFAULT',
              quantity: nextQty,
            },
            update: {
              quantity: nextQty,
            },
          });
        } else {
          const ordered = [...balances].sort((a, b) => {
            if (a.batchNumber === 'DEFAULT') return -1;
            if (b.batchNumber === 'DEFAULT') return 1;
            return a.batchNumber.localeCompare(b.batchNumber);
          });

          let remaining = requestedQty;
          for (const bal of ordered) {
            if (remaining.lte(ZERO)) {
              break;
            }
            const balQty = new Prisma.Decimal(bal.quantity);
            if (balQty.lte(ZERO) && !allowNegativeStock) {
              continue;
            }
            const deduction =
              balQty.gt(ZERO) ? Prisma.Decimal.min(balQty, remaining) : ZERO;
            if (deduction.gt(ZERO)) {
              await tx.inventoryBalance.update({
                where: { id: bal.id },
                data: { quantity: balQty.sub(deduction) },
              });
              remaining = remaining.sub(deduction);
            }
          }

          if (remaining.gt(ZERO)) {
            const targetBatch = ordered[0];
            await tx.inventoryBalance.update({
              where: { id: targetBatch.id },
              data: {
                quantity: { decrement: remaining },
              },
            });
          }
        }

        await this.recalculateProductStock(tx, businessId, productId);
      }

      const createdInvoicePayments: Array<{
        id: string;
        mode: PaymentMode;
        amount: Prisma.Decimal;
        referenceNumber: string;
      }> = [];
      if (allocatedSplitLegs.length > 0) {
        for (let idx = 0; idx < allocatedSplitLegs.length; idx += 1) {
          const leg = allocatedSplitLegs[idx];
          const refNumber =
            leg.referenceNumber ||
            (allocatedSplitLegs.length > 1
              ? `PAY-${invoiceNumber}-${idx + 1}`
              : `PAY-${invoiceNumber}`);
          const createdPayment = await tx.paymentTransaction.create({
            data: {
              businessId,
              branchId: branch.id,
              partyId: customer.id,
              salesInvoiceId: createdInvoice.id,
              referenceNumber: refNumber,
              direction: 'IN',
              mode: leg.mode,
              amount: leg.amount,
              paidAt: now,
              notes: `Split payment (${leg.mode}) received for sales invoice ${invoiceNumber}`,
              createdByUserId: actorUserId,
            },
          });
          createdInvoicePayments.push({
            id: createdPayment.id,
            mode: leg.mode,
            amount: leg.amount,
            referenceNumber: refNumber,
          });
        }
      } else if (totals.effectivePaid.gt(ZERO)) {
        const refNumber = `PAY-${invoiceNumber}`;
        const createdPayment = await tx.paymentTransaction.create({
          data: {
            businessId,
            branchId: branch.id,
            partyId: customer.id,
            salesInvoiceId: createdInvoice.id,
            referenceNumber: refNumber,
            direction: 'IN',
            mode: effectiveInvoicePaymentMode,
            amount: totals.effectivePaid,
            paidAt: now,
            notes: `Payment received for sales invoice ${invoiceNumber}`,
            createdByUserId: actorUserId,
          },
        });
        createdInvoicePayments.push({
          id: createdPayment.id,
          mode: effectiveInvoicePaymentMode,
          amount: totals.effectivePaid,
          referenceNumber: refNumber,
        });
      }

      if (this.accountingService) {
        const gstSplit = splitGstAmount(totals.taxAmount, taxType);
        const cogsAmount = totals.items.reduce(
          (acc, item) =>
            acc.add(
              new Prisma.Decimal(item.costPriceSnapshot ?? 0).mul(
                item.quantity,
              ),
            ),
          ZERO,
        );

        await this.accountingService.postSalesInvoiceInTx(tx, {
          businessId,
          branchId: branch.id,
          invoiceId: createdInvoice.id,
          invoiceNumber,
          entryDate: now,
          actorUserId,
          customerName: customer.name,
          totalAmount: totals.grandTotal,
          cgstAmount: gstSplit.cgstAmount,
          sgstAmount: gstSplit.sgstAmount,
          igstAmount: gstSplit.igstAmount,
          cogsAmount,
        });

        for (const pmt of createdInvoicePayments) {
          await this.accountingService.postPaymentInTx(tx, {
            businessId,
            branchId: branch.id,
            paymentId: pmt.id,
            referenceNumber: pmt.referenceNumber,
            direction: 'IN',
            mode: pmt.mode,
            amount: pmt.amount,
            entryDate: now,
            actorUserId,
            partyName: customer.name,
          });
        }
      }

      if (totals.balanceDue.gt(ZERO)) {
        await tx.party.update({
          where: { id: customer.id },
          data: {
            currentBalance: {
              increment: totals.balanceDue,
            },
          },
        });
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'SALES_INVOICE_CREATED',
          entityType: 'SalesInvoice',
          entityId: createdInvoice.id,
          payload: {
            invoiceNumber,
            customerId: customer.id,
            branchId: branch.id,
            warehouseId: warehouse.id,
            paymentMode: effectiveInvoicePaymentMode,
            splitPayments:
              allocatedSplitLegs.length > 0
                ? allocatedSplitLegs.map((l) => ({
                    mode: l.mode,
                    amount: formatMoney(l.amount),
                    referenceNumber: l.referenceNumber,
                  }))
                : undefined,
            status: totals.status,
            totalAmount: formatMoney(totals.grandTotal),
            paidAmount: formatMoney(totals.effectivePaid),
            balanceDue: formatMoney(totals.balanceDue),
            itemCount: input.items.length,
          },
        },
      });

      if (creditOverrideAuditPayload) {
        await tx.auditLog.create({
          data: {
            businessId,
            actorUserId,
            action: 'CREDIT_LIMIT_OVERRIDE',
            entityType: 'SalesInvoice',
            entityId: createdInvoice.id,
            payload: {
              invoiceNumber,
              ...creditOverrideAuditPayload,
            },
          },
        });
      }

      const fullInvoice = await tx.salesInvoice.findUniqueOrThrow({
        where: { id: createdInvoice.id },
        include: INVOICE_DETAIL_INCLUDE,
      });

      const serialized = serializeInvoiceDetail(fullInvoice, {
        taxTypeOverride: taxType,
        changeAmount: totals.changeAmount,
      });

      if (resolvedIdempotencyKey) {
        const jsonSafeBody = JSON.parse(
          JSON.stringify(serialized),
        ) as Prisma.InputJsonValue;

        await tx.idempotencyKey.upsert({
          where: {
            businessId_key: {
              businessId,
              key: resolvedIdempotencyKey,
            },
          },
          create: {
            businessId,
            key: resolvedIdempotencyKey,
            requestHash,
            responseStatus: 201,
            responseBody: jsonSafeBody,
            expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          },
          update: {
            requestHash,
            responseStatus: 201,
            responseBody: jsonSafeBody,
            expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          },
        });
      }

      return serialized;
    });

    if (this.notificationsService) {
      try {
        await this.notificationsService.enqueueEvent({
          businessId,
          branchId: result.branchId,
          recipientUserId: actorUserId,
          channel: 'IN_APP',
          eventType: 'INVOICE_CREATED',
          templateCode: 'INVOICE_CREATED',
          notificationType: 'TRANSACTIONAL',
          category: 'SALES',
          subject: `Invoice ${result.invoiceNumber} created for ${result.customer.name}`,
          body: `Sales invoice ${result.invoiceNumber} for ${result.customer.name} totaling ${result.totalAmount} has been created (Status: ${result.status}).`,
          variables: {
            invoiceNumber: result.invoiceNumber,
            customerName: result.customer.name,
            totalAmount: result.totalAmount,
            status: result.status,
          },
          actionUrl: `/sales/invoices/${result.id}`,
          entityType: 'SalesInvoice',
          entityId: result.id,
          idempotencyKey: `invoice-created-${result.id}`,
          createdByUserId: actorUserId,
        });
        await this.notificationsService.processPendingOutbox({
          businessId,
          limit: 5,
        });
      } catch {
        // Non-blocking: invoice creation must never fail due to notification dispatch
      }
    }

    return result;
  }

  async listInvoices(businessId: string, query: ListSalesInvoicesQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.SalesInvoiceWhereInput = {
      businessId,
    };

    if (query.status) {
      where.status = query.status;
    }

    if (query.paymentMode) {
      where.paymentMode = query.paymentMode;
    }

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.fromDate || query.toDate) {
      where.issuedAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    if (query.search) {
      where.OR = [
        { invoiceNumber: { contains: query.search, mode: 'insensitive' } },
        {
          customer: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
        {
          customer: {
            phone: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [rows, total] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where,
        skip,
        take: query.limit,
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
            },
          },
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          warehouse: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          _count: {
            select: {
              items: true,
            },
          },
        },
        orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.salesInvoice.count({ where }),
    ]);

    return {
      items: rows.map(serializeInvoiceListItem),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async getInvoice(
    businessId: string,
    invoiceId: string,
  ): Promise<SerializedSalesInvoiceDetail> {
    const invoice = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, businessId },
      include: INVOICE_DETAIL_INCLUDE,
    });

    if (!invoice) {
      throw new NotFoundException('Sales invoice not found');
    }

    return serializeInvoiceDetail(invoice);
  }

  async updateInvoice(
    businessId: string,
    actorUserId: string,
    invoiceId: string,
    input: UpdateSalesInvoiceInput,
  ): Promise<SerializedSalesInvoiceDetail> {
    const existing = await this.prisma.salesInvoice.findFirst({
      where: { id: invoiceId, businessId },
    });

    if (!existing) {
      throw new NotFoundException('Sales invoice not found');
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('Cannot update a cancelled sales invoice');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.SalesInvoiceUncheckedUpdateInput = {};

      if (input.dueDate !== undefined) {
        data.dueDate = input.dueDate ? new Date(input.dueDate) : null;
      }

      if (input.notes !== undefined) {
        data.notes = input.notes;
      }

      const saved = await tx.salesInvoice.update({
        where: { id: invoiceId },
        data,
        include: INVOICE_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'SALES_INVOICE_UPDATED',
          entityType: 'SalesInvoice',
          entityId: invoiceId,
          payload: {
            invoiceNumber: existing.invoiceNumber,
            updatedFields: Object.keys(input).filter(
              (key) => input[key as keyof UpdateSalesInvoiceInput] !== undefined,
            ),
          },
        },
      });

      return saved;
    });

    return serializeInvoiceDetail(updated);
  }

  async cancelInvoice(
    businessId: string,
    actorUserId: string,
    invoiceId: string,
    input: CancelSalesInvoiceInput,
  ): Promise<SerializedSalesInvoiceDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, businessId },
        include: {
          items: true,
        },
      });

      if (!existing) {
        throw new NotFoundException('Sales invoice not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException('Sales invoice is already cancelled');
      }

      let targetWarehouseId = existing.warehouseId;
      if (!targetWarehouseId) {
        const defaultWarehouse = await tx.warehouse.findFirst({
          where: { businessId, branchId: existing.branchId, isActive: true },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
          select: { id: true },
        });
        targetWarehouseId = defaultWarehouse?.id ?? null;
      }

      const restoreQtyByProduct = new Map<string, Prisma.Decimal>();
      for (const item of existing.items) {
        const prev = restoreQtyByProduct.get(item.productId) ?? ZERO;
        restoreQtyByProduct.set(
          item.productId,
          prev.add(new Prisma.Decimal(item.quantity)),
        );
      }

      if (targetWarehouseId) {
        for (const [productId, restoreQty] of restoreQtyByProduct.entries()) {
          const defaultBatch = await tx.inventoryBalance.findUnique({
            where: {
              warehouseId_productId_batchNumber: {
                warehouseId: targetWarehouseId,
                productId,
                batchNumber: 'DEFAULT',
              },
            },
          });

          if (defaultBatch) {
            await tx.inventoryBalance.update({
              where: { id: defaultBatch.id },
              data: { quantity: { increment: restoreQty } },
            });
          } else {
            const firstExisting = await tx.inventoryBalance.findFirst({
              where: {
                businessId,
                warehouseId: targetWarehouseId,
                productId,
              },
              orderBy: { batchNumber: 'asc' },
            });

            if (firstExisting) {
              await tx.inventoryBalance.update({
                where: { id: firstExisting.id },
                data: { quantity: { increment: restoreQty } },
              });
            } else {
              await tx.inventoryBalance.create({
                data: {
                  businessId,
                  warehouseId: targetWarehouseId,
                  productId,
                  batchNumber: 'DEFAULT',
                  quantity: restoreQty,
                },
              });
            }
          }

          await this.recalculateProductStock(tx, businessId, productId);
        }
      }

      const totalAmount = new Prisma.Decimal(existing.totalAmount);
      const paidAmount = new Prisma.Decimal(existing.paidAmount);
      const unpaidBalanceDue = Prisma.Decimal.max(
        totalAmount.sub(paidAmount),
        ZERO,
      );

      if (unpaidBalanceDue.gt(ZERO)) {
        await tx.party.update({
          where: { id: existing.customerId },
          data: {
            currentBalance: {
              decrement: unpaidBalanceDue,
            },
          },
        });
      }

      if (paidAmount.gt(ZERO)) {
        await tx.paymentTransaction.create({
          data: {
            businessId,
            branchId: existing.branchId,
            partyId: existing.customerId,
            salesInvoiceId: existing.id,
            referenceNumber: `REV-${existing.invoiceNumber}`,
            direction: 'OUT',
            mode: existing.paymentMode,
            amount: paidAmount,
            notes: `Reversal for cancelled invoice ${existing.invoiceNumber}: ${input.reason}`,
            createdByUserId: actorUserId,
          },
        });
      }

      const cancellationNote = `Cancelled: ${input.reason}`;
      const updatedNotes = existing.notes
        ? `${existing.notes}\n${cancellationNote}`
        : cancellationNote;

      const cancelled = await tx.salesInvoice.update({
        where: { id: existing.id },
        data: {
          status: 'CANCELLED',
          notes: updatedNotes,
        },
        include: INVOICE_DETAIL_INCLUDE,
      });

      if (this.loyaltyService) {
        await this.loyaltyService.reversePointsForCancelledInvoiceInTx(tx, {
          businessId,
          branchId: existing.branchId,
          partyId: existing.customerId,
          salesInvoiceId: existing.id,
          reason: input.reason,
          actorUserId,
        });
      }

      if (this.accountingService) {
        await this.accountingService.reverseSalesInvoiceInTx(tx, {
          businessId,
          invoiceId: existing.id,
          invoiceNumber: existing.invoiceNumber,
          actorUserId,
          reason: input.reason,
        });

        if (paidAmount.gt(ZERO)) {
          const invoicePayments = await tx.paymentTransaction.findMany({
            where: {
              businessId,
              salesInvoiceId: existing.id,
              direction: 'IN',
            },
            select: { id: true, referenceNumber: true },
          });
          for (const p of invoicePayments) {
            await this.accountingService.reversePaymentInTx(tx, {
              businessId,
              paymentId: p.id,
              direction: 'IN',
              referenceNumber: p.referenceNumber ?? undefined,
              actorUserId,
              reason: `Invoice ${existing.invoiceNumber} cancelled: ${input.reason}`,
            });
          }
        }
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'SALES_INVOICE_CANCELLED',
          entityType: 'SalesInvoice',
          entityId: existing.id,
          payload: {
            invoiceNumber: existing.invoiceNumber,
            reason: input.reason,
            reversedPaidAmount: formatMoney(paidAmount),
            reversedBalanceDue: formatMoney(unpaidBalanceDue),
          },
        },
      });

      return serializeInvoiceDetail(cancelled);
    });
  }
}
