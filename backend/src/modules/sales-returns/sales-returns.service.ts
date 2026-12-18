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
  AuditLog,
  InventoryMovement,
  PaymentTransaction,
  Prisma,
  SalesReturn,
  SalesReturnItem,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import { LoyaltyService } from '../pricing-discounts-loyalty/loyalty.service';
import {
  determineGstType,
  getIndianFiscalYear,
  GstType,
} from '../sales-invoicing/sales.math';
import { canUserApproveReturns } from './sales-return-approval.guard';
import {
  ComputedSalesReturnsSummary,
  computeSalesReturnsSummary,
  computeSalesReturnTotals,
} from './sales-returns.math';
import {
  CancelSalesReturnInput,
  CreateSalesReturnInput,
  ListSalesReturnsQuery,
  SalesReturnSummaryQuery,
  UpdateSalesReturnInput,
} from './sales-returns.schemas';

const ZERO = new Prisma.Decimal(0);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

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
  currentBalance: Prisma.Decimal;
};

type ProductSummary = {
  id: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  unit: string;
};

type UserSummary = {
  id: string;
  fullName: string;
  email: string;
};

type OriginalInvoiceRef = {
  id: string;
  invoiceNumber: string;
  issuedAt: Date;
  status: string;
  totalAmount: Prisma.Decimal;
};

type ReturnListRecord = SalesReturn & {
  customer: Pick<
    CustomerSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  originalInvoice: Pick<OriginalInvoiceRef, 'id' | 'invoiceNumber'>;
  _count: {
    items: number;
  };
};

type ReturnDetailRecord = SalesReturn & {
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  customer: CustomerSummary;
  originalInvoice: OriginalInvoiceRef;
  createdByUser: UserSummary | null;
  approvedByUser: UserSummary | null;
  items: Array<SalesReturnItem & { product: ProductSummary }>;
};

export interface SerializedSalesReturnListItem {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  originalInvoiceId: string;
  customerId: string;
  creditNoteNumber: string;
  status: SalesReturn['status'];
  reason: SalesReturn['reason'];
  notes: string | null;
  settlementType: SalesReturn['settlementType'];
  refundMode: SalesReturn['refundMode'];
  gstType: string;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  totalAmount: string;
  refundAmount: string;
  creditAmount: string;
  paymentTransactionId: string | null;
  returnedAt: Date;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  itemCount: number;
  customer: Pick<
    CustomerSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  originalInvoice: Pick<OriginalInvoiceRef, 'id' | 'invoiceNumber'>;
}

export interface SerializedSalesReturnItem {
  id: string;
  businessId: string;
  salesReturnId: string;
  originalInvoiceItemId: string;
  productId: string;
  quantity: string;
  unitPrice: string;
  costPriceSnapshot: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  condition: SalesReturnItem['condition'];
  reason: SalesReturnItem['reason'];
  restockedToWarehouse: boolean;
  product: ProductSummary;
}

export interface SerializedInventoryMovement {
  id: string;
  warehouseId: string;
  productId: string;
  batchNumber: string;
  movementType: string;
  quantityDelta: string;
  isSaleable: boolean;
  costPriceSnapshot: string;
  referenceType: string;
  referenceId: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface SerializedLinkedPayment {
  id: string;
  referenceNumber: string;
  direction: PaymentTransaction['direction'];
  mode: PaymentTransaction['mode'];
  status: PaymentTransaction['status'];
  amount: string;
  paidAt: Date;
  notes: string | null;
}

export interface SerializedSalesReturnDetail {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  originalInvoiceId: string;
  customerId: string;
  creditNoteNumber: string;
  status: SalesReturn['status'];
  reason: SalesReturn['reason'];
  notes: string | null;
  settlementType: SalesReturn['settlementType'];
  refundMode: SalesReturn['refundMode'];
  gstType: GstType;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  totalAmount: string;
  refundAmount: string;
  creditAmount: string;
  paymentTransactionId: string | null;
  returnedAt: Date;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  customer: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance: string;
  };
  originalInvoice: {
    id: string;
    invoiceNumber: string;
    issuedAt: Date;
    status: string;
    totalAmount: string;
  };
  createdByUser: UserSummary | null;
  approvedByUser: UserSummary | null;
  items: SerializedSalesReturnItem[];
  inventoryMovements: SerializedInventoryMovement[];
  paymentTransaction: SerializedLinkedPayment | null;
  auditLogs: Array<{
    id: string;
    action: string;
    actorUserId: string | null;
    payload: Prisma.JsonValue;
    createdAt: Date;
  }>;
}

function formatMoney(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function formatQuantity(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(3);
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

function computeRequestHash(input: CreateSalesReturnInput): string {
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

const RETURN_DETAIL_INCLUDE = {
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
  originalInvoice: {
    select: {
      id: true,
      invoiceNumber: true,
      issuedAt: true,
      status: true,
      totalAmount: true,
    },
  },
  createdByUser: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
  approvedByUser: {
    select: {
      id: true,
      fullName: true,
      email: true,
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
} satisfies Prisma.SalesReturnInclude;

function serializeReturnListItem(
  record: ReturnListRecord,
): SerializedSalesReturnListItem {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    warehouseId: record.warehouseId,
    originalInvoiceId: record.originalInvoiceId,
    customerId: record.customerId,
    creditNoteNumber: record.creditNoteNumber,
    status: record.status,
    reason: record.reason,
    notes: record.notes,
    settlementType: record.settlementType,
    refundMode: record.refundMode,
    gstType: record.gstType,
    subtotal: formatMoney(record.subtotal),
    discountAmount: formatMoney(record.discountAmount),
    cgstAmount: formatMoney(record.cgstAmount),
    sgstAmount: formatMoney(record.sgstAmount),
    igstAmount: formatMoney(record.igstAmount),
    taxAmount: formatMoney(record.taxAmount),
    totalAmount: formatMoney(record.totalAmount),
    refundAmount: formatMoney(record.refundAmount),
    creditAmount: formatMoney(record.creditAmount),
    paymentTransactionId: record.paymentTransactionId,
    returnedAt: record.returnedAt,
    approvedAt: record.approvedAt,
    approvedByUserId: record.approvedByUserId,
    cancelledAt: record.cancelledAt,
    cancellationReason: record.cancellationReason,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    itemCount: record._count.items,
    customer: record.customer,
    branch: record.branch,
    warehouse: record.warehouse,
    originalInvoice: record.originalInvoice,
  };
}

function serializeReturnDetail(
  record: ReturnDetailRecord,
  movements: InventoryMovement[],
  paymentTransaction: PaymentTransaction | null,
  auditLogs: AuditLog[],
): SerializedSalesReturnDetail {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    warehouseId: record.warehouseId,
    originalInvoiceId: record.originalInvoiceId,
    customerId: record.customerId,
    creditNoteNumber: record.creditNoteNumber,
    status: record.status,
    reason: record.reason,
    notes: record.notes,
    settlementType: record.settlementType,
    refundMode: record.refundMode,
    gstType: (record.gstType === 'INTER_STATE'
      ? 'INTER_STATE'
      : 'INTRA_STATE') as GstType,
    subtotal: formatMoney(record.subtotal),
    discountAmount: formatMoney(record.discountAmount),
    cgstAmount: formatMoney(record.cgstAmount),
    sgstAmount: formatMoney(record.sgstAmount),
    igstAmount: formatMoney(record.igstAmount),
    taxAmount: formatMoney(record.taxAmount),
    totalAmount: formatMoney(record.totalAmount),
    refundAmount: formatMoney(record.refundAmount),
    creditAmount: formatMoney(record.creditAmount),
    paymentTransactionId: record.paymentTransactionId,
    returnedAt: record.returnedAt,
    approvedAt: record.approvedAt,
    approvedByUserId: record.approvedByUserId,
    cancelledAt: record.cancelledAt,
    cancellationReason: record.cancellationReason,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    business: record.business,
    branch: record.branch,
    warehouse: record.warehouse,
    customer: {
      id: record.customer.id,
      name: record.customer.name,
      phone: record.customer.phone,
      email: record.customer.email,
      gstin: record.customer.gstin,
      stateCode: record.customer.stateCode,
      address: record.customer.address,
      currentBalance: formatMoney(record.customer.currentBalance),
    },
    originalInvoice: {
      id: record.originalInvoice.id,
      invoiceNumber: record.originalInvoice.invoiceNumber,
      issuedAt: record.originalInvoice.issuedAt,
      status: record.originalInvoice.status,
      totalAmount: formatMoney(record.originalInvoice.totalAmount),
    },
    createdByUser: record.createdByUser,
    approvedByUser: record.approvedByUser,
    items: record.items.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      salesReturnId: item.salesReturnId,
      originalInvoiceItemId: item.originalInvoiceItemId,
      productId: item.productId,
      quantity: formatQuantity(item.quantity),
      unitPrice: formatMoney(item.unitPrice),
      costPriceSnapshot: formatMoney(item.costPriceSnapshot),
      discountAmount: formatMoney(item.discountAmount),
      taxRate: formatMoney(item.taxRate),
      taxAmount: formatMoney(item.taxAmount),
      lineTotal: formatMoney(item.lineTotal),
      condition: item.condition,
      reason: item.reason,
      restockedToWarehouse: item.restockedToWarehouse,
      product: item.product,
    })),
    inventoryMovements: movements.map((m) => ({
      id: m.id,
      warehouseId: m.warehouseId,
      productId: m.productId,
      batchNumber: m.batchNumber,
      movementType: m.movementType,
      quantityDelta: formatQuantity(m.quantityDelta),
      isSaleable: m.isSaleable,
      costPriceSnapshot: formatMoney(m.costPriceSnapshot),
      referenceType: m.referenceType,
      referenceId: m.referenceId,
      notes: m.notes,
      createdByUserId: m.createdByUserId,
      createdAt: m.createdAt,
    })),
    paymentTransaction: paymentTransaction
      ? {
          id: paymentTransaction.id,
          referenceNumber: paymentTransaction.referenceNumber,
          direction: paymentTransaction.direction,
          mode: paymentTransaction.mode,
          status: paymentTransaction.status,
          amount: formatMoney(paymentTransaction.amount),
          paidAt: paymentTransaction.paidAt,
          notes: paymentTransaction.notes,
        }
      : null,
    auditLogs: auditLogs.map((log) => ({
      id: log.id,
      action: log.action,
      actorUserId: log.actorUserId,
      payload: log.payload,
      createdAt: log.createdAt,
    })),
  };
}

@Injectable()
export class SalesReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly loyaltyService?: LoyaltyService,
    @Optional() private readonly accountingService?: AccountingService,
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

  private async loadReturnDetailInClient(
    client: Prisma.TransactionClient | PrismaService,
    businessId: string,
    returnId: string,
  ): Promise<SerializedSalesReturnDetail> {
    const record = await client.salesReturn.findFirst({
      where: { id: returnId, businessId },
      include: RETURN_DETAIL_INCLUDE,
    });

    if (!record) {
      throw new NotFoundException('Sales return not found');
    }

    const [movements, paymentTransaction, auditLogs] = await Promise.all([
      client.inventoryMovement.findMany({
        where: {
          businessId,
          referenceType: 'SALES_RETURN',
          referenceId: returnId,
        },
        orderBy: { createdAt: 'asc' },
      }),
      record.paymentTransactionId
        ? client.paymentTransaction.findFirst({
            where: { id: record.paymentTransactionId, businessId },
          })
        : Promise.resolve(null),
      client.auditLog.findMany({
        where: {
          businessId,
          entityType: 'SalesReturn',
          entityId: returnId,
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    return serializeReturnDetail(record, movements, paymentTransaction, auditLogs);
  }

  private async executeApprovalInTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
    returnId: string,
  ): Promise<void> {
    const existing = await tx.salesReturn.findFirst({
      where: { id: returnId, businessId },
      include: {
        items: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('Sales return not found');
    }

    if (existing.status === 'APPROVED') {
      throw new ConflictException('Sales return is already approved');
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('Cannot approve a cancelled sales return');
    }

    if (existing.settlementType === 'REFUND' && !existing.refundMode) {
      throw new BadRequestException(
        'Refund mode is required for REFUND settlement',
      );
    }

    const approvedAt = new Date();
    const productsToRecalculate = new Set<string>();

    for (const item of existing.items) {
      const qty = new Prisma.Decimal(item.quantity);

      if (item.condition === 'SALEABLE') {
        await tx.inventoryBalance.upsert({
          where: {
            warehouseId_productId_batchNumber: {
              warehouseId: existing.warehouseId,
              productId: item.productId,
              batchNumber: 'DEFAULT',
            },
          },
          create: {
            businessId,
            warehouseId: existing.warehouseId,
            productId: item.productId,
            batchNumber: 'DEFAULT',
            quantity: qty,
          },
          update: {
            quantity: { increment: qty },
          },
        });

        productsToRecalculate.add(item.productId);

        await tx.salesReturnItem.update({
          where: { id: item.id },
          data: { restockedToWarehouse: true },
        });

        await tx.inventoryMovement.create({
          data: {
            businessId,
            branchId: existing.branchId,
            warehouseId: existing.warehouseId,
            productId: item.productId,
            batchNumber: 'DEFAULT',
            movementType: 'SALES_RETURN_RESTOCK',
            quantityDelta: qty,
            isSaleable: true,
            costPriceSnapshot: item.costPriceSnapshot,
            referenceType: 'SALES_RETURN',
            referenceId: existing.id,
            notes: `Saleable restock for credit note ${existing.creditNoteNumber}`,
            createdByUserId: actorUserId,
          },
        });
      } else {
        await tx.inventoryMovement.create({
          data: {
            businessId,
            branchId: existing.branchId,
            warehouseId: existing.warehouseId,
            productId: item.productId,
            batchNumber: 'DEFAULT',
            movementType: 'SALES_RETURN_DAMAGED',
            quantityDelta: qty,
            isSaleable: false,
            costPriceSnapshot: item.costPriceSnapshot,
            referenceType: 'SALES_RETURN',
            referenceId: existing.id,
            notes: `Damaged return recorded for credit note ${existing.creditNoteNumber}`,
            createdByUserId: actorUserId,
          },
        });
      }
    }

    for (const productId of productsToRecalculate) {
      await this.recalculateProductStock(tx, businessId, productId);
    }

    let paymentTransactionId: string | null = null;
    const refundAmount = new Prisma.Decimal(existing.refundAmount);
    const creditAmount = new Prisma.Decimal(existing.creditAmount);

    if (existing.settlementType === 'REFUND' && refundAmount.gt(ZERO)) {
      const payment = await tx.paymentTransaction.create({
        data: {
          businessId,
          branchId: existing.branchId,
          partyId: existing.customerId,
          salesInvoiceId: existing.originalInvoiceId,
          referenceNumber: `RFND-${existing.creditNoteNumber}`,
          direction: 'OUT',
          mode: existing.refundMode!,
          status: 'POSTED',
          amount: refundAmount,
          unallocatedAmount: ZERO,
          paidAt: approvedAt,
          notes: `Refund issued for credit note ${existing.creditNoteNumber}`,
          createdByUserId: actorUserId,
        },
      });
      paymentTransactionId = payment.id;
    } else if (
      existing.settlementType === 'CUSTOMER_CREDIT' &&
      creditAmount.gt(ZERO)
    ) {
      await tx.party.update({
        where: { id: existing.customerId },
        data: {
          currentBalance: {
            decrement: creditAmount,
          },
        },
      });
    }

    await tx.salesReturn.update({
      where: { id: existing.id },
      data: {
        status: 'APPROVED',
        approvedAt,
        approvedByUserId: actorUserId,
        paymentTransactionId,
      },
    });

    if (this.loyaltyService) {
      await this.loyaltyService.reversePointsForApprovedReturnInTx(tx, {
        businessId,
        branchId: existing.branchId,
        partyId: existing.customerId,
        salesInvoiceId: existing.originalInvoiceId,
        salesReturnId: existing.id,
        returnTotalAmount: existing.totalAmount,
        actorUserId,
      });
    }

    if (this.accountingService) {
      const restockCostAmount = existing.items.reduce((acc, item) => {
        if (item.condition === 'SALEABLE') {
          return acc.add(
            new Prisma.Decimal(item.costPriceSnapshot ?? 0).mul(item.quantity),
          );
        }
        return acc;
      }, ZERO);

      await this.accountingService.postSalesReturnInTx(tx, {
        businessId,
        branchId: existing.branchId,
        salesReturnId: existing.id,
        returnNumber: existing.creditNoteNumber,
        entryDate: approvedAt,
        actorUserId,
        totalAmount: existing.totalAmount,
        cgstAmount: existing.cgstAmount,
        sgstAmount: existing.sgstAmount,
        igstAmount: existing.igstAmount,
        restockCostAmount,
      });
    }

    await tx.auditLog.create({
      data: {
        businessId,
        actorUserId,
        action: 'SALES_RETURN_APPROVED',
        entityType: 'SalesReturn',
        entityId: existing.id,
        payload: {
          creditNoteNumber: existing.creditNoteNumber,
          settlementType: existing.settlementType,
          refundMode: existing.refundMode,
          refundAmount: formatMoney(refundAmount),
          creditAmount: formatMoney(creditAmount),
          paymentTransactionId,
          restockedProductCount: productsToRecalculate.size,
        },
      },
    });
  }

  async createReturn(
    businessId: string,
    user: AuthenticatedUser,
    input: CreateSalesReturnInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedSalesReturnDetail> {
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
          return existingKey.responseBody as unknown as SerializedSalesReturnDetail;
        }
      }
    }

    if (input.autoApprove) {
      const canApprove = await canUserApproveReturns(this.prisma, user);
      if (!canApprove) {
        throw new ForbiddenException(
          'Insufficient permissions to approve or cancel sales returns',
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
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
            return existingKey.responseBody as unknown as SerializedSalesReturnDetail;
          }
        }
      }

      // Row-level lock on original invoice to serialize concurrent return attempts
      await tx.$queryRaw`SELECT id FROM "SalesInvoice" WHERE id = ${input.originalInvoiceId} AND "businessId" = ${businessId} FOR UPDATE`;

      const originalInvoice = await tx.salesInvoice.findFirst({
        where: { id: input.originalInvoiceId, businessId },
        include: {
          business: {
            select: {
              id: true,
              stateCode: true,
            },
          },
          customer: {
            select: {
              id: true,
              stateCode: true,
            },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                },
              },
            },
          },
        },
      });

      if (!originalInvoice) {
        throw new NotFoundException('Original sales invoice not found');
      }

      if (originalInvoice.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cannot create a sales return for a cancelled sales invoice',
        );
      }

      let resolvedWarehouseId: string | null = null;
      if (input.warehouseId) {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: input.warehouseId, businessId },
          select: { id: true },
        });
        if (!warehouse) {
          throw new ForbiddenException('Access denied for target warehouse');
        }
        resolvedWarehouseId = warehouse.id;
      } else if (originalInvoice.warehouseId) {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: originalInvoice.warehouseId, businessId },
          select: { id: true },
        });
        resolvedWarehouseId = warehouse?.id ?? null;
      }

      if (!resolvedWarehouseId) {
        const defaultWarehouse =
          (await tx.warehouse.findFirst({
            where: {
              businessId,
              branchId: originalInvoice.branchId,
              isActive: true,
            },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            select: { id: true },
          })) ??
          (await tx.warehouse.findFirst({
            where: { businessId, isActive: true },
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            select: { id: true },
          }));

        if (!defaultWarehouse) {
          throw new BadRequestException(
            'No active warehouse found for business',
          );
        }
        resolvedWarehouseId = defaultWarehouse.id;
      }

      const invoiceItemMap = new Map(
        originalInvoice.items.map((item) => [item.id, item]),
      );

      const requestedQtyByItem = new Map<string, Prisma.Decimal>();
      for (const reqItem of input.items) {
        const origItem = invoiceItemMap.get(reqItem.originalInvoiceItemId);
        if (!origItem) {
          throw new BadRequestException(
            `Original invoice item ${reqItem.originalInvoiceItemId} not found on invoice ${originalInvoice.invoiceNumber}`,
          );
        }
        const prev = requestedQtyByItem.get(origItem.id) ?? ZERO;
        requestedQtyByItem.set(
          origItem.id,
          prev.add(new Prisma.Decimal(reqItem.quantity)),
        );
      }

      const existingReturnItems = await tx.salesReturnItem.findMany({
        where: {
          businessId,
          originalInvoiceItemId: {
            in: Array.from(requestedQtyByItem.keys()),
          },
          salesReturn: {
            originalInvoiceId: originalInvoice.id,
            status: { in: ['PENDING', 'APPROVED'] },
          },
        },
        select: {
          originalInvoiceItemId: true,
          quantity: true,
        },
      });

      const previouslyReturnedByItem = new Map<string, Prisma.Decimal>();
      for (const prevItem of existingReturnItems) {
        const prev =
          previouslyReturnedByItem.get(prevItem.originalInvoiceItemId) ?? ZERO;
        previouslyReturnedByItem.set(
          prevItem.originalInvoiceItemId,
          prev.add(new Prisma.Decimal(prevItem.quantity)),
        );
      }

      for (const [itemId, requestedQty] of requestedQtyByItem.entries()) {
        const origItem = invoiceItemMap.get(itemId)!;
        const originalQty = new Prisma.Decimal(origItem.quantity);
        const alreadyReturned = previouslyReturnedByItem.get(itemId) ?? ZERO;
        const remainingQty = originalQty.sub(alreadyReturned);

        if (requestedQty.gt(remainingQty)) {
          throw new BadRequestException(
            `Requested return quantity (${formatQuantity(requestedQty)}) exceeds remaining returnable quantity (${formatQuantity(remainingQty)}) for ${origItem.product.name}`,
          );
        }
      }

      const gstType = determineGstType(
        originalInvoice.business.stateCode,
        originalInvoice.customer.stateCode,
      );

      const totals = computeSalesReturnTotals({
        originalInvoice: {
          subtotal: originalInvoice.subtotal,
          discountAmount: originalInvoice.discountAmount,
          taxAmount: originalInvoice.taxAmount,
          totalAmount: originalInvoice.totalAmount,
          items: originalInvoice.items.map((item) => ({
            discountAmount: item.discountAmount,
          })),
        },
        items: input.items.map((reqItem) => {
          const origItem = invoiceItemMap.get(reqItem.originalInvoiceItemId)!;
          return {
            originalItem: {
              id: origItem.id,
              productId: origItem.productId,
              quantity: origItem.quantity,
              unitPrice: origItem.unitPrice,
              discountAmount: origItem.discountAmount,
              taxRate: origItem.taxRate,
              taxAmount: origItem.taxAmount,
              lineTotal: origItem.lineTotal,
              costPriceSnapshot: origItem.costPriceSnapshot,
            },
            quantity: reqItem.quantity,
            condition: reqItem.condition,
            reason: reqItem.reason ?? null,
          };
        }),
        gstType,
        settlementType: input.settlementType,
      });

      const returnedAt = input.returnedAt
        ? new Date(input.returnedAt)
        : new Date();
      const fiscalYear = getIndianFiscalYear(returnedAt);

      const sequence = await tx.documentSequence.upsert({
        where: {
          businessId_docType_fiscalYear: {
            businessId,
            docType: 'CREDIT_NOTE',
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: originalInvoice.branchId,
          docType: 'CREDIT_NOTE',
          prefix: 'CN-',
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const creditNoteNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const createdReturn = await tx.salesReturn.create({
        data: {
          businessId,
          branchId: originalInvoice.branchId,
          warehouseId: resolvedWarehouseId,
          originalInvoiceId: originalInvoice.id,
          customerId: originalInvoice.customerId,
          creditNoteNumber,
          status: 'PENDING',
          reason: input.reason,
          notes: input.notes ?? null,
          settlementType: input.settlementType,
          refundMode:
            input.settlementType === 'REFUND' ? (input.refundMode ?? null) : null,
          gstType,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          cgstAmount: totals.cgstAmount,
          sgstAmount: totals.sgstAmount,
          igstAmount: totals.igstAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          refundAmount: totals.refundAmount,
          creditAmount: totals.creditAmount,
          returnedAt,
          createdByUserId: user.userId,
          items: {
            create: totals.items.map((item) => ({
              businessId,
              originalInvoiceItemId: item.originalInvoiceItemId,
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              costPriceSnapshot: item.costPriceSnapshot,
              discountAmount: item.discountAmount,
              taxRate: item.taxRate,
              taxAmount: item.taxAmount,
              lineTotal: item.lineTotal,
              condition: item.condition,
              reason: (item.reason as SalesReturnItem['reason']) ?? null,
              restockedToWarehouse: false,
            })),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: user.userId,
          action: 'SALES_RETURN_CREATED',
          entityType: 'SalesReturn',
          entityId: createdReturn.id,
          payload: {
            creditNoteNumber,
            originalInvoiceId: originalInvoice.id,
            originalInvoiceNumber: originalInvoice.invoiceNumber,
            customerId: originalInvoice.customerId,
            warehouseId: resolvedWarehouseId,
            reason: input.reason,
            settlementType: input.settlementType,
            totalAmount: formatMoney(totals.totalAmount),
            autoApprove: input.autoApprove,
            itemCount: totals.items.length,
          },
        },
      });

      if (input.autoApprove) {
        await this.executeApprovalInTx(
          tx,
          businessId,
          user.userId,
          createdReturn.id,
        );
      }

      const serialized = await this.loadReturnDetailInClient(
        tx,
        businessId,
        createdReturn.id,
      );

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
  }

  async approveReturn(
    businessId: string,
    user: AuthenticatedUser,
    returnId: string,
  ): Promise<SerializedSalesReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        select: { id: true, originalInvoiceId: true },
      });

      if (!target) {
        throw new NotFoundException('Sales return not found');
      }

      await tx.$queryRaw`SELECT id FROM "SalesInvoice" WHERE id = ${target.originalInvoiceId} AND "businessId" = ${businessId} FOR UPDATE`;

      await this.executeApprovalInTx(tx, businessId, user.userId, returnId);

      return this.loadReturnDetailInClient(tx, businessId, returnId);
    });
  }

  async cancelReturn(
    businessId: string,
    user: AuthenticatedUser,
    returnId: string,
    input: CancelSalesReturnInput,
  ): Promise<SerializedSalesReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  sku: true,
                },
              },
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException('Sales return not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException('Sales return is already cancelled');
      }

      await tx.$queryRaw`SELECT id FROM "SalesInvoice" WHERE id = ${existing.originalInvoiceId} AND "businessId" = ${businessId} FOR UPDATE`;

      const cancelledAt = new Date();
      let reversalPaymentId: string | null = null;

      if (existing.status === 'APPROVED') {
        const saleableQtyByProduct = new Map<
          string,
          { qty: Prisma.Decimal; name: string; sku: string }
        >();

        for (const item of existing.items) {
          if (item.condition === 'SALEABLE' && item.restockedToWarehouse) {
            const existingEntry = saleableQtyByProduct.get(item.productId);
            const qty = new Prisma.Decimal(item.quantity);
            if (existingEntry) {
              existingEntry.qty = existingEntry.qty.add(qty);
            } else {
              saleableQtyByProduct.set(item.productId, {
                qty,
                name: item.product.name,
                sku: item.product.sku,
              });
            }
          }
        }

        const productIdsToReverse = Array.from(saleableQtyByProduct.keys());
        const balancesByProduct = new Map<
          string,
          Array<{ id: string; batchNumber: string; quantity: Prisma.Decimal }>
        >();

        if (productIdsToReverse.length > 0) {
          const balances = await tx.inventoryBalance.findMany({
            where: {
              businessId,
              warehouseId: existing.warehouseId,
              productId: { in: productIdsToReverse },
            },
            orderBy: { batchNumber: 'asc' },
          });

          for (const bal of balances) {
            const list = balancesByProduct.get(bal.productId) ?? [];
            list.push({
              id: bal.id,
              batchNumber: bal.batchNumber,
              quantity: new Prisma.Decimal(bal.quantity),
            });
            balancesByProduct.set(bal.productId, list);
          }

          for (const [productId, req] of saleableQtyByProduct.entries()) {
            const list = balancesByProduct.get(productId) ?? [];
            const available = list.reduce(
              (sum, b) => sum.add(b.quantity),
              ZERO,
            );
            if (available.lt(req.qty)) {
              throw new BadRequestException(
                `Cannot cancel approved return: insufficient warehouse stock for ${req.name} (${req.sku}). Available: ${formatQuantity(available)}, required reversal: ${formatQuantity(req.qty)}`,
              );
            }
          }

          for (const [productId, req] of saleableQtyByProduct.entries()) {
            const ordered = [...(balancesByProduct.get(productId) ?? [])].sort(
              (a, b) => {
                if (a.batchNumber === 'DEFAULT') return -1;
                if (b.batchNumber === 'DEFAULT') return 1;
                return a.batchNumber.localeCompare(b.batchNumber);
              },
            );

            let remaining = req.qty;
            for (const bal of ordered) {
              if (remaining.lte(ZERO)) break;
              if (bal.quantity.lte(ZERO)) continue;
              const deduction = Prisma.Decimal.min(bal.quantity, remaining);
              await tx.inventoryBalance.update({
                where: { id: bal.id },
                data: { quantity: bal.quantity.sub(deduction) },
              });
              remaining = remaining.sub(deduction);
            }

            await this.recalculateProductStock(tx, businessId, productId);
          }
        }

        for (const item of existing.items) {
          const qty = new Prisma.Decimal(item.quantity);
          if (item.condition === 'SALEABLE') {
            if (item.restockedToWarehouse) {
              await tx.salesReturnItem.update({
                where: { id: item.id },
                data: { restockedToWarehouse: false },
              });
            }

            await tx.inventoryMovement.create({
              data: {
                businessId,
                branchId: existing.branchId,
                warehouseId: existing.warehouseId,
                productId: item.productId,
                batchNumber: 'DEFAULT',
                movementType: 'SALES_RETURN_CANCEL_REVERSAL',
                quantityDelta: qty.neg(),
                isSaleable: true,
                costPriceSnapshot: item.costPriceSnapshot,
                referenceType: 'SALES_RETURN',
                referenceId: existing.id,
                notes: `Reversal of restocked saleable return ${existing.creditNoteNumber}: ${input.reason}`,
                createdByUserId: user.userId,
              },
            });
          } else {
            await tx.inventoryMovement.create({
              data: {
                businessId,
                branchId: existing.branchId,
                warehouseId: existing.warehouseId,
                productId: item.productId,
                batchNumber: 'DEFAULT',
                movementType: 'SALES_RETURN_DAMAGED_REVERSAL',
                quantityDelta: qty.neg(),
                isSaleable: false,
                costPriceSnapshot: item.costPriceSnapshot,
                referenceType: 'SALES_RETURN',
                referenceId: existing.id,
                notes: `Reversal of damaged return ${existing.creditNoteNumber}: ${input.reason}`,
                createdByUserId: user.userId,
              },
            });
          }
        }

        const refundAmount = new Prisma.Decimal(existing.refundAmount);
        const creditAmount = new Prisma.Decimal(existing.creditAmount);

        if (existing.settlementType === 'REFUND' && refundAmount.gt(ZERO)) {
          const reversalPayment = await tx.paymentTransaction.create({
            data: {
              businessId,
              branchId: existing.branchId,
              partyId: existing.customerId,
              salesInvoiceId: existing.originalInvoiceId,
              referenceNumber: `REV-${existing.creditNoteNumber}`,
              direction: 'IN',
              mode: existing.refundMode ?? 'CASH',
              status: 'POSTED',
              amount: refundAmount,
              unallocatedAmount: ZERO,
              paidAt: cancelledAt,
              notes: `Reversal for cancelled sales return ${existing.creditNoteNumber}: ${input.reason}`,
              createdByUserId: user.userId,
            },
          });
          reversalPaymentId = reversalPayment.id;
        } else if (
          existing.settlementType === 'CUSTOMER_CREDIT' &&
          creditAmount.gt(ZERO)
        ) {
          await tx.party.update({
            where: { id: existing.customerId },
            data: {
              currentBalance: {
                increment: creditAmount,
              },
            },
          });
        }
      }

      await tx.salesReturn.update({
        where: { id: existing.id },
        data: {
          status: 'CANCELLED',
          cancelledAt,
          cancellationReason: input.reason,
        },
      });

      if (this.accountingService && existing.status === 'APPROVED') {
        await this.accountingService.reverseSalesReturnInTx(tx, {
          businessId,
          salesReturnId: existing.id,
          returnNumber: existing.creditNoteNumber,
          actorUserId: user.userId,
          reason: input.reason,
          reversalDate: cancelledAt,
        });
      }

      if (this.loyaltyService && existing.status === 'APPROVED') {
        await this.loyaltyService.restorePointsForCancelledReturnInTx(tx, {
          businessId,
          branchId: existing.branchId,
          partyId: existing.customerId,
          salesInvoiceId: existing.originalInvoiceId,
          salesReturnId: existing.id,
          reason: input.reason,
          actorUserId: user.userId,
        });
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: user.userId,
          action: 'SALES_RETURN_CANCELLED',
          entityType: 'SalesReturn',
          entityId: existing.id,
          payload: {
            creditNoteNumber: existing.creditNoteNumber,
            previousStatus: existing.status,
            reason: input.reason,
            reversalPaymentId,
          },
        },
      });

      return this.loadReturnDetailInClient(tx, businessId, existing.id);
    });
  }

  async listReturns(businessId: string, query: ListSalesReturnsQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.SalesReturnWhereInput = {
      businessId,
    };

    if (query.status) {
      where.status = query.status;
    }

    if (query.reason) {
      where.reason = query.reason;
    }

    if (query.settlementType) {
      where.settlementType = query.settlementType;
    }

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.originalInvoiceId) {
      where.originalInvoiceId = query.originalInvoiceId;
    }

    if (query.fromDate || query.toDate) {
      where.returnedAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    if (query.search) {
      where.OR = [
        {
          creditNoteNumber: { contains: query.search, mode: 'insensitive' },
        },
        {
          originalInvoice: {
            invoiceNumber: { contains: query.search, mode: 'insensitive' },
          },
        },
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
      this.prisma.salesReturn.findMany({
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
          originalInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
            },
          },
          _count: {
            select: {
              items: true,
            },
          },
        },
        orderBy: [{ returnedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.salesReturn.count({ where }),
    ]);

    return {
      items: rows.map(serializeReturnListItem),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async getReturn(
    businessId: string,
    returnId: string,
  ): Promise<SerializedSalesReturnDetail> {
    return this.loadReturnDetailInClient(this.prisma, businessId, returnId);
  }

  async updateReturn(
    businessId: string,
    actorUserId: string,
    returnId: string,
    input: UpdateSalesReturnInput,
  ): Promise<SerializedSalesReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesReturn.findFirst({
        where: { id: returnId, businessId },
      });

      if (!existing) {
        throw new NotFoundException('Sales return not found');
      }

      if (existing.status !== 'PENDING') {
        throw new BadRequestException(
          'Only pending sales returns can be updated',
        );
      }

      const nextSettlementType =
        input.settlementType ?? existing.settlementType;
      const nextRefundMode =
        nextSettlementType === 'CUSTOMER_CREDIT'
          ? null
          : input.refundMode !== undefined
            ? input.refundMode
            : existing.refundMode;

      if (nextSettlementType === 'REFUND' && !nextRefundMode) {
        throw new BadRequestException(
          'refundMode is required when settlementType is REFUND',
        );
      }

      const totalAmount = new Prisma.Decimal(existing.totalAmount);
      const nextRefundAmount =
        nextSettlementType === 'REFUND' ? totalAmount : ZERO;
      const nextCreditAmount =
        nextSettlementType === 'CUSTOMER_CREDIT' ? totalAmount : ZERO;

      await tx.salesReturn.update({
        where: { id: returnId },
        data: {
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          settlementType: nextSettlementType,
          refundMode: nextRefundMode,
          refundAmount: nextRefundAmount,
          creditAmount: nextCreditAmount,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'SALES_RETURN_UPDATED',
          entityType: 'SalesReturn',
          entityId: returnId,
          payload: {
            creditNoteNumber: existing.creditNoteNumber,
            updatedFields: Object.keys(input).filter(
              (key) => input[key as keyof UpdateSalesReturnInput] !== undefined,
            ),
          },
        },
      });

      return this.loadReturnDetailInClient(tx, businessId, returnId);
    });
  }

  async getSummary(
    businessId: string,
    query: SalesReturnSummaryQuery,
  ): Promise<ComputedSalesReturnsSummary> {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.SalesReturnWhereInput = {
      businessId,
    };

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.fromDate || query.toDate) {
      where.returnedAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    const returns = await this.prisma.salesReturn.findMany({
      where,
      select: {
        status: true,
        reason: true,
        totalAmount: true,
        refundAmount: true,
        creditAmount: true,
        taxAmount: true,
        returnedAt: true,
        items: {
          select: {
            quantity: true,
            condition: true,
          },
        },
      },
    });

    return computeSalesReturnsSummary(returns);
  }
}
