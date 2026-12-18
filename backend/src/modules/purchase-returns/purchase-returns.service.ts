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
  PurchaseReturn,
  PurchaseReturnCreditApplication,
  PurchaseReturnItem,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import {
  determineGstType,
  getIndianFiscalYear,
  GstType,
} from '../sales-invoicing/sales.math';
import { canUserApprovePurchaseReturns } from './purchase-return-approval.guard';
import {
  ComputedPurchaseReturnsSummary,
  computePurchaseReturnsSummary,
  computePurchaseReturnTotals,
} from './purchase-returns.math';
import {
  ApplySupplierCreditInput,
  CancelPurchaseReturnInput,
  CreatePurchaseReturnInput,
  ListPurchaseReturnsQuery,
  PurchaseReturnSummaryQuery,
  UpdatePurchaseReturnInput,
} from './purchase-returns.schemas';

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

type SupplierSummary = {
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

type OriginalBillRef = {
  id: string;
  billNumber: string;
  billedAt: Date;
  status: string;
  totalAmount: Prisma.Decimal;
};

type CreditApplicationRecord = PurchaseReturnCreditApplication & {
  purchaseBill: {
    id: string;
    billNumber: string;
    totalAmount: Prisma.Decimal;
    paidAmount: Prisma.Decimal;
    status: string;
  };
  createdByUser: UserSummary | null;
};

type ReturnListRecord = PurchaseReturn & {
  supplier: Pick<
    SupplierSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  originalBill: Pick<OriginalBillRef, 'id' | 'billNumber'>;
  _count: {
    items: number;
  };
};

type ReturnDetailRecord = PurchaseReturn & {
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  supplier: SupplierSummary;
  originalBill: OriginalBillRef;
  createdByUser: UserSummary | null;
  approvedByUser: UserSummary | null;
  items: Array<PurchaseReturnItem & { product: ProductSummary }>;
  creditApplications: CreditApplicationRecord[];
};

export interface SerializedPurchaseReturnListItem {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  originalBillId: string;
  supplierId: string;
  debitNoteNumber: string;
  status: PurchaseReturn['status'];
  reason: PurchaseReturn['reason'];
  notes: string | null;
  settlementType: PurchaseReturn['settlementType'];
  refundMode: PurchaseReturn['refundMode'];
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
  remainingCreditAmount: string;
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
  supplier: Pick<
    SupplierSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary;
  originalBill: Pick<OriginalBillRef, 'id' | 'billNumber'>;
}

export interface SerializedPurchaseReturnItem {
  id: string;
  businessId: string;
  purchaseReturnId: string;
  originalBillItemId: string;
  productId: string;
  quantity: string;
  unitCost: string;
  costPriceSnapshot: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  batchNumber: string | null;
  condition: PurchaseReturnItem['condition'];
  reason: PurchaseReturnItem['reason'];
  deductedFromWarehouse: boolean;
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

export interface SerializedCreditApplication {
  id: string;
  purchaseReturnId: string;
  purchaseBillId: string;
  appliedAmount: string;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  purchaseBill: {
    id: string;
    billNumber: string;
    totalAmount: string;
    paidAmount: string;
    status: string;
  };
  createdByUser: UserSummary | null;
}

export interface SerializedPurchaseReturnDetail {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string;
  originalBillId: string;
  supplierId: string;
  debitNoteNumber: string;
  status: PurchaseReturn['status'];
  reason: PurchaseReturn['reason'];
  notes: string | null;
  settlementType: PurchaseReturn['settlementType'];
  refundMode: PurchaseReturn['refundMode'];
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
  remainingCreditAmount: string;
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
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance: string;
  };
  originalBill: {
    id: string;
    billNumber: string;
    billedAt: Date;
    status: string;
    totalAmount: string;
  };
  createdByUser: UserSummary | null;
  approvedByUser: UserSummary | null;
  items: SerializedPurchaseReturnItem[];
  creditApplications: SerializedCreditApplication[];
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

function computeRequestHash(input: CreatePurchaseReturnInput): string {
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
  supplier: {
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
  originalBill: {
    select: {
      id: true,
      billNumber: true,
      billedAt: true,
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
  creditApplications: {
    include: {
      purchaseBill: {
        select: {
          id: true,
          billNumber: true,
          totalAmount: true,
          paidAmount: true,
          status: true,
        },
      },
      createdByUser: {
        select: {
          id: true,
          fullName: true,
          email: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.PurchaseReturnInclude;

function serializeReturnListItem(
  record: ReturnListRecord,
): SerializedPurchaseReturnListItem {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    warehouseId: record.warehouseId,
    originalBillId: record.originalBillId,
    supplierId: record.supplierId,
    debitNoteNumber: record.debitNoteNumber,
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
    remainingCreditAmount: formatMoney(record.remainingCreditAmount),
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
    supplier: record.supplier,
    branch: record.branch,
    warehouse: record.warehouse,
    originalBill: record.originalBill,
  };
}

function serializeReturnDetail(
  record: ReturnDetailRecord,
  movements: InventoryMovement[],
  paymentTransaction: PaymentTransaction | null,
  auditLogs: AuditLog[],
): SerializedPurchaseReturnDetail {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    warehouseId: record.warehouseId,
    originalBillId: record.originalBillId,
    supplierId: record.supplierId,
    debitNoteNumber: record.debitNoteNumber,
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
    remainingCreditAmount: formatMoney(record.remainingCreditAmount),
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
    supplier: {
      id: record.supplier.id,
      name: record.supplier.name,
      phone: record.supplier.phone,
      email: record.supplier.email,
      gstin: record.supplier.gstin,
      stateCode: record.supplier.stateCode,
      address: record.supplier.address,
      currentBalance: formatMoney(record.supplier.currentBalance),
    },
    originalBill: {
      id: record.originalBill.id,
      billNumber: record.originalBill.billNumber,
      billedAt: record.originalBill.billedAt,
      status: record.originalBill.status,
      totalAmount: formatMoney(record.originalBill.totalAmount),
    },
    createdByUser: record.createdByUser,
    approvedByUser: record.approvedByUser,
    items: record.items.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      purchaseReturnId: item.purchaseReturnId,
      originalBillItemId: item.originalBillItemId,
      productId: item.productId,
      quantity: formatQuantity(item.quantity),
      unitCost: formatMoney(item.unitCost),
      costPriceSnapshot: formatMoney(item.costPriceSnapshot),
      discountAmount: formatMoney(item.discountAmount),
      taxRate: formatMoney(item.taxRate),
      taxAmount: formatMoney(item.taxAmount),
      lineTotal: formatMoney(item.lineTotal),
      batchNumber: item.batchNumber,
      condition: item.condition,
      reason: item.reason,
      deductedFromWarehouse: item.deductedFromWarehouse,
      product: item.product,
    })),
    creditApplications: record.creditApplications.map((app) => ({
      id: app.id,
      purchaseReturnId: app.purchaseReturnId,
      purchaseBillId: app.purchaseBillId,
      appliedAmount: formatMoney(app.appliedAmount),
      notes: app.notes,
      createdByUserId: app.createdByUserId,
      createdAt: app.createdAt,
      purchaseBill: {
        id: app.purchaseBill.id,
        billNumber: app.purchaseBill.billNumber,
        totalAmount: formatMoney(app.purchaseBill.totalAmount),
        paidAmount: formatMoney(app.purchaseBill.paidAmount),
        status: app.purchaseBill.status,
      },
      createdByUser: app.createdByUser,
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
export class PurchaseReturnsService {
  constructor(
    private readonly prisma: PrismaService,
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
  ): Promise<SerializedPurchaseReturnDetail> {
    const record = await client.purchaseReturn.findFirst({
      where: { id: returnId, businessId },
      include: RETURN_DETAIL_INCLUDE,
    });

    if (!record) {
      throw new NotFoundException('Purchase return not found');
    }

    const [movements, paymentTransaction, auditLogs] = await Promise.all([
      client.inventoryMovement.findMany({
        where: {
          businessId,
          referenceType: 'PURCHASE_RETURN',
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
          entityType: 'PurchaseReturn',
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
    const existing = await tx.purchaseReturn.findFirst({
      where: { id: returnId, businessId },
      include: {
        items: {
          include: {
            originalBillItem: {
              select: {
                batchNumber: true,
              },
            },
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
      throw new NotFoundException('Purchase return not found');
    }

    if (existing.status === 'APPROVED') {
      throw new ConflictException('Purchase return is already approved');
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException(
        'Cannot approve a cancelled purchase return',
      );
    }

    if (existing.settlementType === 'SUPPLIER_REFUND' && !existing.refundMode) {
      throw new BadRequestException(
        'Refund mode is required for SUPPLIER_REFUND settlement',
      );
    }

    const approvedAt = new Date();
    const productsToRecalculate = new Set<string>();

    for (const item of existing.items) {
      const qty = new Prisma.Decimal(item.quantity);
      const preferredBatch =
        item.batchNumber?.trim() ||
        item.originalBillItem.batchNumber?.trim() ||
        'DEFAULT';

      if (item.condition === 'SALEABLE') {
        let balance = await tx.inventoryBalance.findUnique({
          where: {
            warehouseId_productId_batchNumber: {
              warehouseId: existing.warehouseId,
              productId: item.productId,
              batchNumber: preferredBatch,
            },
          },
        });

        if (!balance && preferredBatch !== 'DEFAULT') {
          balance = await tx.inventoryBalance.findUnique({
            where: {
              warehouseId_productId_batchNumber: {
                warehouseId: existing.warehouseId,
                productId: item.productId,
                batchNumber: 'DEFAULT',
              },
            },
          });
        }

        const available = balance
          ? new Prisma.Decimal(balance.quantity)
          : ZERO;
        if (!balance || available.lt(qty)) {
          throw new BadRequestException(
            `Insufficient warehouse stock to return ${item.product.name} (${item.product.sku}). Available: ${formatQuantity(available)}, requested: ${formatQuantity(qty)}`,
          );
        }

        const actualBatch = balance.batchNumber;

        await tx.inventoryBalance.update({
          where: { id: balance.id },
          data: {
            quantity: available.sub(qty),
          },
        });

        productsToRecalculate.add(item.productId);

        await tx.purchaseReturnItem.update({
          where: { id: item.id },
          data: {
            deductedFromWarehouse: true,
            batchNumber: actualBatch,
          },
        });

        await tx.inventoryMovement.create({
          data: {
            businessId,
            branchId: existing.branchId,
            warehouseId: existing.warehouseId,
            productId: item.productId,
            batchNumber: actualBatch,
            movementType: 'PURCHASE_RETURN_DEDUCT',
            quantityDelta: qty.neg(),
            isSaleable: true,
            costPriceSnapshot: item.costPriceSnapshot,
            referenceType: 'PURCHASE_RETURN',
            referenceId: existing.id,
            notes: `Saleable stock deducted for debit note ${existing.debitNoteNumber}`,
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
            batchNumber: preferredBatch,
            movementType: 'PURCHASE_RETURN_DAMAGED',
            quantityDelta: qty.neg(),
            isSaleable: false,
            costPriceSnapshot: item.costPriceSnapshot,
            referenceType: 'PURCHASE_RETURN',
            referenceId: existing.id,
            notes: `Damaged purchase return recorded for debit note ${existing.debitNoteNumber}`,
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
    let remainingCreditAmount = ZERO;

    if (
      existing.settlementType === 'SUPPLIER_REFUND' &&
      refundAmount.gt(ZERO)
    ) {
      const payment = await tx.paymentTransaction.create({
        data: {
          businessId,
          branchId: existing.branchId,
          partyId: existing.supplierId,
          purchaseBillId: existing.originalBillId,
          referenceNumber: `PRRF-${existing.debitNoteNumber}`,
          direction: 'IN',
          mode: existing.refundMode!,
          status: 'POSTED',
          amount: refundAmount,
          unallocatedAmount: ZERO,
          paidAt: approvedAt,
          notes: `Supplier refund received for debit note ${existing.debitNoteNumber}`,
          createdByUserId: actorUserId,
        },
      });
      paymentTransactionId = payment.id;
    } else if (
      existing.settlementType === 'SUPPLIER_CREDIT' &&
      creditAmount.gt(ZERO)
    ) {
      await tx.party.update({
        where: { id: existing.supplierId },
        data: {
          currentBalance: {
            decrement: creditAmount,
          },
        },
      });
      remainingCreditAmount = creditAmount;
    }

    await tx.purchaseReturn.update({
      where: { id: existing.id },
      data: {
        status: 'APPROVED',
        approvedAt,
        approvedByUserId: actorUserId,
        paymentTransactionId,
        remainingCreditAmount,
      },
    });

    if (this.accountingService) {
      await this.accountingService.postPurchaseReturnInTx(tx, {
        businessId,
        branchId: existing.branchId,
        purchaseReturnId: existing.id,
        returnNumber: existing.debitNoteNumber,
        entryDate: approvedAt,
        actorUserId,
        totalAmount: existing.totalAmount,
        cgstAmount: existing.cgstAmount,
        sgstAmount: existing.sgstAmount,
        igstAmount: existing.igstAmount,
      });
    }

    await tx.auditLog.create({
      data: {
        businessId,
        actorUserId,
        action: 'PURCHASE_RETURN_APPROVED',
        entityType: 'PurchaseReturn',
        entityId: existing.id,
        payload: {
          debitNoteNumber: existing.debitNoteNumber,
          settlementType: existing.settlementType,
          refundMode: existing.refundMode,
          refundAmount: formatMoney(refundAmount),
          creditAmount: formatMoney(creditAmount),
          remainingCreditAmount: formatMoney(remainingCreditAmount),
          paymentTransactionId,
          deductedProductCount: productsToRecalculate.size,
        },
      },
    });
  }

  async createReturn(
    businessId: string,
    user: AuthenticatedUser,
    input: CreatePurchaseReturnInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedPurchaseReturnDetail> {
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
          return existingKey.responseBody as unknown as SerializedPurchaseReturnDetail;
        }
      }
    }

    if (input.autoApprove) {
      const canApprove = await canUserApprovePurchaseReturns(this.prisma, user);
      if (!canApprove) {
        throw new ForbiddenException(
          'Insufficient permissions to approve or cancel purchase returns',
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
            return existingKey.responseBody as unknown as SerializedPurchaseReturnDetail;
          }
        }
      }

      // Row-level lock on original purchase bill to serialize concurrent return attempts
      await tx.$queryRaw`SELECT id FROM "PurchaseBill" WHERE id = ${input.originalBillId} AND "businessId" = ${businessId} FOR UPDATE`;

      const originalBill = await tx.purchaseBill.findFirst({
        where: { id: input.originalBillId, businessId },
        include: {
          business: {
            select: {
              id: true,
              stateCode: true,
            },
          },
          supplier: {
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

      if (!originalBill) {
        throw new NotFoundException('Original purchase bill not found');
      }

      if (originalBill.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cannot create a purchase return for a cancelled purchase bill',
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
      } else if (originalBill.warehouseId) {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: originalBill.warehouseId, businessId },
          select: { id: true },
        });
        resolvedWarehouseId = warehouse?.id ?? null;
      }

      if (!resolvedWarehouseId) {
        const defaultWarehouse =
          (await tx.warehouse.findFirst({
            where: {
              businessId,
              branchId: originalBill.branchId,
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

      const billItemMap = new Map(
        originalBill.items.map((item) => [item.id, item]),
      );

      const requestedQtyByItem = new Map<string, Prisma.Decimal>();
      for (const reqItem of input.items) {
        const origItem = billItemMap.get(reqItem.originalBillItemId);
        if (!origItem) {
          throw new BadRequestException(
            `Original purchase bill item ${reqItem.originalBillItemId} not found on bill ${originalBill.billNumber}`,
          );
        }
        const prev = requestedQtyByItem.get(origItem.id) ?? ZERO;
        requestedQtyByItem.set(
          origItem.id,
          prev.add(new Prisma.Decimal(reqItem.quantity)),
        );
      }

      const existingReturnItems = await tx.purchaseReturnItem.findMany({
        where: {
          businessId,
          originalBillItemId: {
            in: Array.from(requestedQtyByItem.keys()),
          },
          purchaseReturn: {
            originalBillId: originalBill.id,
            status: { in: ['PENDING', 'APPROVED'] },
          },
        },
        select: {
          originalBillItemId: true,
          quantity: true,
        },
      });

      const previouslyReturnedByItem = new Map<string, Prisma.Decimal>();
      for (const prevItem of existingReturnItems) {
        const prev =
          previouslyReturnedByItem.get(prevItem.originalBillItemId) ?? ZERO;
        previouslyReturnedByItem.set(
          prevItem.originalBillItemId,
          prev.add(new Prisma.Decimal(prevItem.quantity)),
        );
      }

      for (const [itemId, requestedQty] of requestedQtyByItem.entries()) {
        const origItem = billItemMap.get(itemId)!;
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
        originalBill.business.stateCode,
        originalBill.supplier.stateCode,
      );

      const totals = computePurchaseReturnTotals({
        originalBill: {
          subtotal: originalBill.subtotal,
          discountAmount: originalBill.discountAmount,
          taxAmount: originalBill.taxAmount,
          totalAmount: originalBill.totalAmount,
          items: originalBill.items.map((item) => ({
            discountAmount: item.discountAmount,
          })),
        },
        items: input.items.map((reqItem) => {
          const origItem = billItemMap.get(reqItem.originalBillItemId)!;
          return {
            originalItem: {
              id: origItem.id,
              productId: origItem.productId,
              quantity: origItem.quantity,
              unitCost: origItem.unitCost,
              discountAmount: origItem.discountAmount,
              taxRate: origItem.taxRate,
              taxAmount: origItem.taxAmount,
              lineTotal: origItem.lineTotal,
              batchNumber: origItem.batchNumber,
            },
            quantity: reqItem.quantity,
            condition: reqItem.condition,
            reason: reqItem.reason ?? null,
            batchNumber: reqItem.batchNumber ?? null,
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
            docType: 'DEBIT_NOTE',
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: originalBill.branchId,
          docType: 'DEBIT_NOTE',
          prefix: 'DN-',
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const debitNoteNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const createdReturn = await tx.purchaseReturn.create({
        data: {
          businessId,
          branchId: originalBill.branchId,
          warehouseId: resolvedWarehouseId,
          originalBillId: originalBill.id,
          supplierId: originalBill.supplierId,
          debitNoteNumber,
          status: 'PENDING',
          reason: input.reason,
          notes: input.notes ?? null,
          settlementType: input.settlementType,
          refundMode:
            input.settlementType === 'SUPPLIER_REFUND'
              ? (input.refundMode ?? null)
              : null,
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
          remainingCreditAmount: ZERO,
          returnedAt,
          createdByUserId: user.userId,
          items: {
            create: totals.items.map((item) => ({
              businessId,
              originalBillItemId: item.originalBillItemId,
              productId: item.productId,
              quantity: item.quantity,
              unitCost: item.unitCost,
              costPriceSnapshot: item.costPriceSnapshot,
              discountAmount: item.discountAmount,
              taxRate: item.taxRate,
              taxAmount: item.taxAmount,
              lineTotal: item.lineTotal,
              batchNumber: item.batchNumber,
              condition: item.condition,
              reason: (item.reason as PurchaseReturnItem['reason']) ?? null,
              deductedFromWarehouse: false,
            })),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: user.userId,
          action: 'PURCHASE_RETURN_CREATED',
          entityType: 'PurchaseReturn',
          entityId: createdReturn.id,
          payload: {
            debitNoteNumber,
            originalBillId: originalBill.id,
            originalBillNumber: originalBill.billNumber,
            supplierId: originalBill.supplierId,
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
  ): Promise<SerializedPurchaseReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.purchaseReturn.findFirst({
        where: { id: returnId, businessId },
        select: { id: true, originalBillId: true },
      });

      if (!target) {
        throw new NotFoundException('Purchase return not found');
      }

      await tx.$queryRaw`SELECT id FROM "PurchaseBill" WHERE id = ${target.originalBillId} AND "businessId" = ${businessId} FOR UPDATE`;

      await this.executeApprovalInTx(tx, businessId, user.userId, returnId);

      return this.loadReturnDetailInClient(tx, businessId, returnId);
    });
  }

  async applySupplierCredit(
    businessId: string,
    user: AuthenticatedUser,
    returnId: string,
    input: ApplySupplierCreditInput,
  ): Promise<SerializedPurchaseReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "PurchaseReturn" WHERE id = ${returnId} AND "businessId" = ${businessId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM "PurchaseBill" WHERE id = ${input.purchaseBillId} AND "businessId" = ${businessId} FOR UPDATE`;

      const purchaseReturn = await tx.purchaseReturn.findFirst({
        where: { id: returnId, businessId },
      });

      if (!purchaseReturn) {
        throw new NotFoundException('Purchase return not found');
      }

      if (purchaseReturn.status !== 'APPROVED') {
        throw new BadRequestException(
          'Supplier credit can only be applied from an approved purchase return',
        );
      }

      if (purchaseReturn.settlementType !== 'SUPPLIER_CREDIT') {
        throw new BadRequestException(
          'Purchase return settlement type is not SUPPLIER_CREDIT',
        );
      }

      const requestedAmount = new Prisma.Decimal(input.amount).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      const remainingCredit = new Prisma.Decimal(
        purchaseReturn.remainingCreditAmount,
      ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      if (requestedAmount.gt(remainingCredit)) {
        throw new BadRequestException(
          `Requested credit amount (${formatMoney(requestedAmount)}) exceeds remaining credit (${formatMoney(remainingCredit)})`,
        );
      }

      const targetBill = await tx.purchaseBill.findFirst({
        where: { id: input.purchaseBillId, businessId },
      });

      if (!targetBill) {
        throw new NotFoundException('Target purchase bill not found');
      }

      if (targetBill.supplierId !== purchaseReturn.supplierId) {
        throw new BadRequestException(
          'Target purchase bill belongs to a different supplier',
        );
      }

      if (targetBill.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cannot apply supplier credit to a cancelled purchase bill',
        );
      }

      const billTotal = new Prisma.Decimal(targetBill.totalAmount).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      const billPaid = new Prisma.Decimal(targetBill.paidAmount).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      const billOutstanding = billTotal.sub(billPaid);

      if (requestedAmount.gt(billOutstanding)) {
        throw new BadRequestException(
          `Requested credit amount (${formatMoney(requestedAmount)}) exceeds purchase bill outstanding balance (${formatMoney(billOutstanding)})`,
        );
      }

      const nextPaidAmount = billPaid.add(requestedAmount);
      const nextBillStatus = nextPaidAmount.gte(billTotal) ? 'PAID' : 'PARTIAL';
      const nextRemainingCredit = remainingCredit.sub(requestedAmount);

      await tx.purchaseBill.update({
        where: { id: targetBill.id },
        data: {
          paidAmount: nextPaidAmount,
          status: nextBillStatus,
        },
      });

      await tx.purchaseReturn.update({
        where: { id: purchaseReturn.id },
        data: {
          remainingCreditAmount: nextRemainingCredit,
        },
      });

      const application = await tx.purchaseReturnCreditApplication.create({
        data: {
          businessId,
          purchaseReturnId: purchaseReturn.id,
          purchaseBillId: targetBill.id,
          appliedAmount: requestedAmount,
          notes: input.notes ?? null,
          createdByUserId: user.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: user.userId,
          action: 'PURCHASE_RETURN_CREDIT_APPLIED',
          entityType: 'PurchaseReturn',
          entityId: purchaseReturn.id,
          payload: {
            debitNoteNumber: purchaseReturn.debitNoteNumber,
            applicationId: application.id,
            purchaseBillId: targetBill.id,
            purchaseBillNumber: targetBill.billNumber,
            appliedAmount: formatMoney(requestedAmount),
            remainingCreditAmount: formatMoney(nextRemainingCredit),
            nextBillStatus,
          },
        },
      });

      return this.loadReturnDetailInClient(tx, businessId, purchaseReturn.id);
    });
  }

  async cancelReturn(
    businessId: string,
    user: AuthenticatedUser,
    returnId: string,
    input: CancelPurchaseReturnInput,
  ): Promise<SerializedPurchaseReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.purchaseReturn.findFirst({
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
          creditApplications: {
            select: { id: true },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException('Purchase return not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException('Purchase return is already cancelled');
      }

      await tx.$queryRaw`SELECT id FROM "PurchaseBill" WHERE id = ${existing.originalBillId} AND "businessId" = ${businessId} FOR UPDATE`;

      const cancelledAt = new Date();
      let reversalPaymentId: string | null = null;

      if (existing.status === 'APPROVED') {
        const creditAmount = new Prisma.Decimal(existing.creditAmount);
        const remainingCreditAmount = new Prisma.Decimal(
          existing.remainingCreditAmount,
        );

        if (
          existing.creditApplications.length > 0 ||
          (existing.settlementType === 'SUPPLIER_CREDIT' &&
            remainingCreditAmount.lt(creditAmount))
        ) {
          throw new BadRequestException(
            'Cannot cancel purchase return after supplier credit has been applied to purchase bills',
          );
        }

        const productsToRecalculate = new Set<string>();

        for (const item of existing.items) {
          const qty = new Prisma.Decimal(item.quantity);
          const batchNumber = item.batchNumber?.trim() || 'DEFAULT';

          if (item.condition === 'SALEABLE') {
            if (item.deductedFromWarehouse) {
              await tx.inventoryBalance.upsert({
                where: {
                  warehouseId_productId_batchNumber: {
                    warehouseId: existing.warehouseId,
                    productId: item.productId,
                    batchNumber,
                  },
                },
                create: {
                  businessId,
                  warehouseId: existing.warehouseId,
                  productId: item.productId,
                  batchNumber,
                  quantity: qty,
                },
                update: {
                  quantity: { increment: qty },
                },
              });

              productsToRecalculate.add(item.productId);

              await tx.purchaseReturnItem.update({
                where: { id: item.id },
                data: { deductedFromWarehouse: false },
              });
            }

            await tx.inventoryMovement.create({
              data: {
                businessId,
                branchId: existing.branchId,
                warehouseId: existing.warehouseId,
                productId: item.productId,
                batchNumber,
                movementType: 'PURCHASE_RETURN_CANCEL_RESTORE',
                quantityDelta: qty,
                isSaleable: true,
                costPriceSnapshot: item.costPriceSnapshot,
                referenceType: 'PURCHASE_RETURN',
                referenceId: existing.id,
                notes: `Reversal of deducted saleable return ${existing.debitNoteNumber}: ${input.reason}`,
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
                batchNumber,
                movementType: 'PURCHASE_RETURN_DAMAGED_REVERSAL',
                quantityDelta: qty,
                isSaleable: false,
                costPriceSnapshot: item.costPriceSnapshot,
                referenceType: 'PURCHASE_RETURN',
                referenceId: existing.id,
                notes: `Reversal of damaged purchase return ${existing.debitNoteNumber}: ${input.reason}`,
                createdByUserId: user.userId,
              },
            });
          }
        }

        for (const productId of productsToRecalculate) {
          await this.recalculateProductStock(tx, businessId, productId);
        }

        const refundAmount = new Prisma.Decimal(existing.refundAmount);

        if (
          existing.settlementType === 'SUPPLIER_REFUND' &&
          refundAmount.gt(ZERO)
        ) {
          const reversalPayment = await tx.paymentTransaction.create({
            data: {
              businessId,
              branchId: existing.branchId,
              partyId: existing.supplierId,
              purchaseBillId: existing.originalBillId,
              referenceNumber: `REV-${existing.debitNoteNumber}`,
              direction: 'OUT',
              mode: existing.refundMode ?? 'CASH',
              status: 'POSTED',
              amount: refundAmount,
              unallocatedAmount: ZERO,
              paidAt: cancelledAt,
              notes: `Reversal for cancelled purchase return ${existing.debitNoteNumber}: ${input.reason}`,
              createdByUserId: user.userId,
            },
          });
          reversalPaymentId = reversalPayment.id;
        } else if (
          existing.settlementType === 'SUPPLIER_CREDIT' &&
          creditAmount.gt(ZERO)
        ) {
          await tx.party.update({
            where: { id: existing.supplierId },
            data: {
              currentBalance: {
                increment: creditAmount,
              },
            },
          });
        }
      }

      await tx.purchaseReturn.update({
        where: { id: existing.id },
        data: {
          status: 'CANCELLED',
          remainingCreditAmount: ZERO,
          cancelledAt,
          cancellationReason: input.reason,
        },
      });

      if (this.accountingService && existing.status === 'APPROVED') {
        await this.accountingService.reversePurchaseReturnInTx(tx, {
          businessId,
          purchaseReturnId: existing.id,
          returnNumber: existing.debitNoteNumber,
          actorUserId: user.userId,
          reason: input.reason,
          reversalDate: cancelledAt,
        });
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: user.userId,
          action: 'PURCHASE_RETURN_CANCELLED',
          entityType: 'PurchaseReturn',
          entityId: existing.id,
          payload: {
            debitNoteNumber: existing.debitNoteNumber,
            previousStatus: existing.status,
            reason: input.reason,
            reversalPaymentId,
          },
        },
      });

      return this.loadReturnDetailInClient(tx, businessId, existing.id);
    });
  }

  async listReturns(businessId: string, query: ListPurchaseReturnsQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.PurchaseReturnWhereInput = {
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

    if (query.supplierId) {
      where.supplierId = query.supplierId;
    }

    if (query.originalBillId) {
      where.originalBillId = query.originalBillId;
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
          debitNoteNumber: { contains: query.search, mode: 'insensitive' },
        },
        {
          originalBill: {
            billNumber: { contains: query.search, mode: 'insensitive' },
          },
        },
        {
          supplier: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
        {
          supplier: {
            phone: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [rows, total] = await Promise.all([
      this.prisma.purchaseReturn.findMany({
        where,
        skip,
        take: query.limit,
        include: {
          supplier: {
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
          originalBill: {
            select: {
              id: true,
              billNumber: true,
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
      this.prisma.purchaseReturn.count({ where }),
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
  ): Promise<SerializedPurchaseReturnDetail> {
    return this.loadReturnDetailInClient(this.prisma, businessId, returnId);
  }

  async updateReturn(
    businessId: string,
    actorUserId: string,
    returnId: string,
    input: UpdatePurchaseReturnInput,
  ): Promise<SerializedPurchaseReturnDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.purchaseReturn.findFirst({
        where: { id: returnId, businessId },
      });

      if (!existing) {
        throw new NotFoundException('Purchase return not found');
      }

      if (existing.status !== 'PENDING') {
        throw new BadRequestException(
          'Only pending purchase returns can be updated',
        );
      }

      const nextSettlementType =
        input.settlementType ?? existing.settlementType;
      const nextRefundMode =
        nextSettlementType === 'SUPPLIER_CREDIT'
          ? null
          : input.refundMode !== undefined
            ? input.refundMode
            : existing.refundMode;

      if (nextSettlementType === 'SUPPLIER_REFUND' && !nextRefundMode) {
        throw new BadRequestException(
          'refundMode is required when settlementType is SUPPLIER_REFUND',
        );
      }

      const totalAmount = new Prisma.Decimal(existing.totalAmount);
      const nextRefundAmount =
        nextSettlementType === 'SUPPLIER_REFUND' ? totalAmount : ZERO;
      const nextCreditAmount =
        nextSettlementType === 'SUPPLIER_CREDIT' ? totalAmount : ZERO;

      await tx.purchaseReturn.update({
        where: { id: returnId },
        data: {
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          settlementType: nextSettlementType,
          refundMode: nextRefundMode,
          refundAmount: nextRefundAmount,
          creditAmount: nextCreditAmount,
          remainingCreditAmount: ZERO,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PURCHASE_RETURN_UPDATED',
          entityType: 'PurchaseReturn',
          entityId: returnId,
          payload: {
            debitNoteNumber: existing.debitNoteNumber,
            updatedFields: Object.keys(input).filter(
              (key) =>
                input[key as keyof UpdatePurchaseReturnInput] !== undefined,
            ),
          },
        },
      });

      return this.loadReturnDetailInClient(tx, businessId, returnId);
    });
  }

  async getSummary(
    businessId: string,
    query: PurchaseReturnSummaryQuery,
  ): Promise<ComputedPurchaseReturnsSummary> {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.PurchaseReturnWhereInput = {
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

    const returns = await this.prisma.purchaseReturn.findMany({
      where,
      select: {
        status: true,
        reason: true,
        totalAmount: true,
        refundAmount: true,
        creditAmount: true,
        remainingCreditAmount: true,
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

    return computePurchaseReturnsSummary(returns);
  }
}
