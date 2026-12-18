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
  PaymentTransaction,
  Prisma,
  PurchaseBill,
  PurchaseBillItem,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import {
  computePurchaseBillTotals,
  determineGstType,
  getIndianFiscalYear,
  GstType,
  splitGstAmount,
} from './purchases.math';
import {
  CancelPurchaseBillInput,
  CreatePurchaseBillInput,
  ListPurchaseBillsQuery,
  UpdatePurchaseBillInput,
} from './purchases.schemas';

const ZERO = new Prisma.Decimal(0);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const SUPPLIER_INVOICE_PREFIX_REGEX =
  /^\[Supplier Invoice:\s*([^\]]+)\](?:\r?\n)?/;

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
  currentBalance?: Prisma.Decimal;
};

type ProductSummary = {
  id: string;
  sku: string;
  name: string;
  hsnCode: string | null;
  unit: string;
};

type BillListRecord = PurchaseBill & {
  supplier: Pick<
    SupplierSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
  _count: {
    items: number;
  };
};

type BillDetailRecord = PurchaseBill & {
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
  supplier: SupplierSummary;
  items: Array<PurchaseBillItem & { product: ProductSummary }>;
  paymentTransactions: PaymentTransaction[];
};

export interface SerializedPurchaseBillListItem {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  supplierId: string;
  billNumber: string;
  supplierInvoiceNumber: string | null;
  billedAt: Date;
  dueDate: Date | null;
  paymentMode: PurchaseBill['paymentMode'];
  status: PurchaseBill['status'];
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
  supplier: Pick<
    SupplierSummary,
    'id' | 'name' | 'phone' | 'gstin' | 'stateCode'
  >;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
}

export interface SerializedPurchaseBillItem {
  id: string;
  businessId: string;
  billId: string;
  productId: string;
  quantity: string;
  unitCost: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  lineTotal: string;
  batchNumber: string | null;
  expiryDate: Date | null;
  product: ProductSummary;
}

export interface SerializedPurchasePaymentTransaction {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  purchaseBillId: string | null;
  referenceNumber: string;
  direction: PaymentTransaction['direction'];
  mode: PaymentTransaction['mode'];
  amount: string;
  paidAt: Date;
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface SerializedPurchaseBillDetail {
  id: string;
  businessId: string;
  branchId: string;
  warehouseId: string | null;
  supplierId: string;
  billNumber: string;
  supplierInvoiceNumber: string | null;
  billedAt: Date;
  dueDate: Date | null;
  paymentMode: PurchaseBill['paymentMode'];
  status: PurchaseBill['status'];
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
  notes: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  business: BusinessSummary;
  branch: BranchSummary;
  warehouse: WarehouseSummary | null;
  supplier: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance?: string;
  };
  items: SerializedPurchaseBillItem[];
  paymentTransactions: SerializedPurchasePaymentTransaction[];
}

function formatMoney(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function formatQuantity(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(3);
}

function buildStoredNotes(
  supplierInvoiceNumber?: string | null,
  notes?: string | null,
): string | null {
  const trimmedInv = supplierInvoiceNumber?.trim();
  const trimmedNotes = notes?.trim();

  if (trimmedInv && trimmedNotes) {
    return `[Supplier Invoice: ${trimmedInv}]\n${trimmedNotes}`;
  }
  if (trimmedInv) {
    return `[Supplier Invoice: ${trimmedInv}]`;
  }
  return trimmedNotes ? trimmedNotes : null;
}

function extractSupplierInvoiceAndNotes(rawNotes: string | null): {
  supplierInvoiceNumber: string | null;
  notes: string | null;
} {
  if (!rawNotes) {
    return { supplierInvoiceNumber: null, notes: null };
  }

  const match = rawNotes.match(SUPPLIER_INVOICE_PREFIX_REGEX);
  if (!match) {
    return { supplierInvoiceNumber: null, notes: rawNotes };
  }

  const supplierInvoiceNumber = match[1].trim() || null;
  const remainder = rawNotes.slice(match[0].length).trim();

  return {
    supplierInvoiceNumber,
    notes: remainder.length > 0 ? remainder : null,
  };
}

function computeBalanceDue(
  status: PurchaseBill['status'],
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

function computeRequestHash(input: CreatePurchaseBillInput): string {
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

function serializeBillListItem(
  bill: BillListRecord,
): SerializedPurchaseBillListItem {
  const balanceDue = computeBalanceDue(
    bill.status,
    bill.totalAmount,
    bill.paidAmount,
  );
  const parsedNotes = extractSupplierInvoiceAndNotes(bill.notes);

  return {
    id: bill.id,
    businessId: bill.businessId,
    branchId: bill.branchId,
    warehouseId: bill.warehouseId,
    supplierId: bill.supplierId,
    billNumber: bill.billNumber,
    supplierInvoiceNumber: parsedNotes.supplierInvoiceNumber,
    billedAt: bill.billedAt,
    dueDate: bill.dueDate,
    paymentMode: bill.paymentMode,
    status: bill.status,
    subtotal: formatMoney(bill.subtotal),
    discountAmount: formatMoney(bill.discountAmount),
    taxAmount: formatMoney(bill.taxAmount),
    totalAmount: formatMoney(bill.totalAmount),
    paidAmount: formatMoney(bill.paidAmount),
    balanceDue: formatMoney(balanceDue),
    notes: parsedNotes.notes,
    createdByUserId: bill.createdByUserId,
    createdAt: bill.createdAt,
    updatedAt: bill.updatedAt,
    itemCount: bill._count.items,
    supplier: bill.supplier,
    branch: bill.branch,
    warehouse: bill.warehouse,
  };
}

function serializeBillDetail(
  bill: BillDetailRecord,
  options?: {
    taxTypeOverride?: GstType;
  },
): SerializedPurchaseBillDetail {
  const taxType = determineGstType(
    bill.business.stateCode,
    bill.supplier.stateCode,
    options?.taxTypeOverride,
  );
  const gst = splitGstAmount(bill.taxAmount, taxType);
  const balanceDue = computeBalanceDue(
    bill.status,
    bill.totalAmount,
    bill.paidAmount,
  );
  const parsedNotes = extractSupplierInvoiceAndNotes(bill.notes);

  return {
    id: bill.id,
    businessId: bill.businessId,
    branchId: bill.branchId,
    warehouseId: bill.warehouseId,
    supplierId: bill.supplierId,
    billNumber: bill.billNumber,
    supplierInvoiceNumber: parsedNotes.supplierInvoiceNumber,
    billedAt: bill.billedAt,
    dueDate: bill.dueDate,
    paymentMode: bill.paymentMode,
    status: bill.status,
    taxType,
    subtotal: formatMoney(bill.subtotal),
    discountAmount: formatMoney(bill.discountAmount),
    taxAmount: formatMoney(bill.taxAmount),
    cgstAmount: formatMoney(gst.cgstAmount),
    sgstAmount: formatMoney(gst.sgstAmount),
    igstAmount: formatMoney(gst.igstAmount),
    totalAmount: formatMoney(bill.totalAmount),
    paidAmount: formatMoney(bill.paidAmount),
    balanceDue: formatMoney(balanceDue),
    notes: parsedNotes.notes,
    createdByUserId: bill.createdByUserId,
    createdAt: bill.createdAt,
    updatedAt: bill.updatedAt,
    business: bill.business,
    branch: bill.branch,
    warehouse: bill.warehouse,
    supplier: {
      id: bill.supplier.id,
      name: bill.supplier.name,
      phone: bill.supplier.phone,
      email: bill.supplier.email,
      gstin: bill.supplier.gstin,
      stateCode: bill.supplier.stateCode,
      address: bill.supplier.address,
      ...(bill.supplier.currentBalance !== undefined
        ? { currentBalance: formatMoney(bill.supplier.currentBalance) }
        : {}),
    },
    items: bill.items.map((item) => ({
      id: item.id,
      businessId: item.businessId,
      billId: item.billId,
      productId: item.productId,
      quantity: formatQuantity(item.quantity),
      unitCost: formatMoney(item.unitCost),
      discountAmount: formatMoney(item.discountAmount),
      taxRate: formatMoney(item.taxRate),
      taxAmount: formatMoney(item.taxAmount),
      lineTotal: formatMoney(item.lineTotal),
      batchNumber: item.batchNumber,
      expiryDate: item.expiryDate,
      product: item.product,
    })),
    paymentTransactions: bill.paymentTransactions.map((txn) => ({
      id: txn.id,
      businessId: txn.businessId,
      branchId: txn.branchId,
      partyId: txn.partyId,
      purchaseBillId: txn.purchaseBillId,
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
}

const BILL_DETAIL_INCLUDE = {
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
} satisfies Prisma.PurchaseBillInclude;

@Injectable()
export class PurchasesService {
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

  async createBill(
    businessId: string,
    actorUserId: string,
    input: CreatePurchaseBillInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedPurchaseBillDetail> {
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
          return existingKey.responseBody as unknown as SerializedPurchaseBillDetail;
        }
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
            return existingKey.responseBody as unknown as SerializedPurchaseBillDetail;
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

      const supplier = await tx.party.findFirst({
        where: { id: input.supplierId, businessId },
      });

      if (!supplier) {
        throw new NotFoundException('Supplier not found');
      }

      if (supplier.type !== 'SUPPLIER' && supplier.type !== 'BOTH') {
        throw new BadRequestException('Selected party is not a supplier');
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
        supplier.stateCode,
        input.gstType,
      );

      const totals = computePurchaseBillTotals({
        items: input.items.map((item) => {
          const product = productMap.get(item.productId)!;
          return {
            quantity: item.quantity,
            unitCost: item.unitCost ?? product.purchasePrice,
            discountAmount: item.discountAmount ?? '0.00',
            taxRate: item.taxRate ?? product.taxRate,
          };
        }),
        billDiscount: input.billDiscount ?? '0.00',
        taxType,
        paymentMode: input.paymentMode,
        paidAmount: input.paidAmount,
      });

      const billedAt = input.billedAt ? new Date(input.billedAt) : new Date();
      const fiscalYear = getIndianFiscalYear(billedAt);

      const sequence = await tx.documentSequence.upsert({
        where: {
          businessId_docType_fiscalYear: {
            businessId,
            docType: 'PURCHASE_BILL',
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: branch.id,
          docType: 'PURCHASE_BILL',
          prefix: 'PUR-',
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const billNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const parsedDueDate = input.dueDate ? new Date(input.dueDate) : null;
      const storedNotes = buildStoredNotes(
        input.supplierInvoiceNumber,
        input.notes,
      );

      const normalizedItems = input.items.map((item, idx) => ({
        productId: item.productId,
        batchNumber: item.batchNumber?.trim() || 'DEFAULT',
        expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
        computed: totals.items[idx],
      }));

      const createdBill = await tx.purchaseBill.create({
        data: {
          businessId,
          branchId: branch.id,
          warehouseId: warehouse.id,
          supplierId: supplier.id,
          billNumber,
          billedAt,
          dueDate: parsedDueDate,
          paymentMode: input.paymentMode,
          status: totals.status,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.grandTotal,
          paidAmount: totals.effectivePaid,
          notes: storedNotes,
          createdByUserId: actorUserId,
          items: {
            create: normalizedItems.map((item) => ({
              businessId,
              productId: item.productId,
              quantity: item.computed.quantity,
              unitCost: item.computed.unitCost,
              discountAmount: item.computed.totalLineDiscount,
              taxRate: item.computed.taxRate,
              taxAmount: item.computed.taxAmount,
              lineTotal: item.computed.lineTotal,
              batchNumber: item.batchNumber,
              expiryDate: item.expiryDate,
            })),
          },
        },
      });

      // Seed DEFAULT inventory balance if product had pre-existing stockQty with no balances yet
      for (const productId of uniqueProductIds) {
        const product = productMap.get(productId)!;
        const existingStock = new Prisma.Decimal(product.stockQty);
        if (existingStock.gt(ZERO)) {
          const existingBalanceCount = await tx.inventoryBalance.count({
            where: { businessId, productId },
          });
          if (existingBalanceCount === 0) {
            await tx.inventoryBalance.create({
              data: {
                businessId,
                warehouseId: warehouse.id,
                productId,
                batchNumber: 'DEFAULT',
                quantity: existingStock,
                expiryDate: product.expiryDate,
              },
            });
          }
        }
      }

      const latestUnitCostByProduct = new Map<string, Prisma.Decimal>();
      const earliestExpiryByProduct = new Map<string, Date>();

      for (const item of normalizedItems) {
        await tx.inventoryBalance.upsert({
          where: {
            warehouseId_productId_batchNumber: {
              warehouseId: warehouse.id,
              productId: item.productId,
              batchNumber: item.batchNumber,
            },
          },
          create: {
            businessId,
            warehouseId: warehouse.id,
            productId: item.productId,
            batchNumber: item.batchNumber,
            quantity: item.computed.quantity,
            expiryDate: item.expiryDate,
          },
          update: {
            quantity: { increment: item.computed.quantity },
            ...(item.expiryDate ? { expiryDate: item.expiryDate } : {}),
          },
        });

        latestUnitCostByProduct.set(item.productId, item.computed.unitCost);

        if (item.expiryDate) {
          const prevEarliest = earliestExpiryByProduct.get(item.productId);
          if (!prevEarliest || item.expiryDate < prevEarliest) {
            earliestExpiryByProduct.set(item.productId, item.expiryDate);
          }
        }
      }

      for (const productId of uniqueProductIds) {
        const product = productMap.get(productId)!;
        const aggregate = await tx.inventoryBalance.aggregate({
          where: { businessId, productId },
          _sum: { quantity: true },
        });
        const totalStockQty = aggregate._sum.quantity ?? ZERO;

        const updateData: Prisma.ProductUncheckedUpdateInput = {
          stockQty: totalStockQty,
          purchasePrice: latestUnitCostByProduct.get(productId)!,
        };

        const newEarliestExpiry = earliestExpiryByProduct.get(productId);
        if (
          newEarliestExpiry &&
          (!product.expiryDate || newEarliestExpiry < product.expiryDate)
        ) {
          updateData.expiryDate = newEarliestExpiry;
        }

        await tx.product.update({
          where: { id: productId },
          data: updateData,
        });
      }

      let createdBillPaymentId: string | null = null;
      if (totals.effectivePaid.gt(ZERO)) {
        const createdPayment = await tx.paymentTransaction.create({
          data: {
            businessId,
            branchId: branch.id,
            partyId: supplier.id,
            purchaseBillId: createdBill.id,
            referenceNumber: `PAY-${billNumber}`,
            direction: 'OUT',
            mode: input.paymentMode,
            amount: totals.effectivePaid,
            paidAt: billedAt,
            notes: `Payment made for purchase bill ${billNumber}`,
            createdByUserId: actorUserId,
          },
        });
        createdBillPaymentId = createdPayment.id;
      }

      if (this.accountingService) {
        const gstSplit = splitGstAmount(totals.taxAmount, taxType);
        await this.accountingService.postPurchaseBillInTx(tx, {
          businessId,
          branchId: branch.id,
          billId: createdBill.id,
          billNumber,
          entryDate: billedAt,
          actorUserId,
          supplierName: supplier.name,
          totalAmount: totals.grandTotal,
          cgstAmount: gstSplit.cgstAmount,
          sgstAmount: gstSplit.sgstAmount,
          igstAmount: gstSplit.igstAmount,
        });

        if (createdBillPaymentId && totals.effectivePaid.gt(ZERO)) {
          await this.accountingService.postPaymentInTx(tx, {
            businessId,
            branchId: branch.id,
            paymentId: createdBillPaymentId,
            referenceNumber: `PAY-${billNumber}`,
            direction: 'OUT',
            mode: input.paymentMode,
            amount: totals.effectivePaid,
            entryDate: billedAt,
            actorUserId,
            partyName: supplier.name,
          });
        }
      }

      if (totals.balanceDue.gt(ZERO)) {
        await tx.party.update({
          where: { id: supplier.id },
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
          action: 'PURCHASE_BILL_CREATED',
          entityType: 'PurchaseBill',
          entityId: createdBill.id,
          payload: {
            billNumber,
            supplierInvoiceNumber: input.supplierInvoiceNumber ?? null,
            supplierId: supplier.id,
            branchId: branch.id,
            warehouseId: warehouse.id,
            paymentMode: input.paymentMode,
            status: totals.status,
            totalAmount: formatMoney(totals.grandTotal),
            paidAmount: formatMoney(totals.effectivePaid),
            balanceDue: formatMoney(totals.balanceDue),
            itemCount: input.items.length,
          },
        },
      });

      const fullBill = await tx.purchaseBill.findUniqueOrThrow({
        where: { id: createdBill.id },
        include: BILL_DETAIL_INCLUDE,
      });

      const serialized = serializeBillDetail(fullBill, {
        taxTypeOverride: taxType,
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
  }

  async listBills(businessId: string, query: ListPurchaseBillsQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.PurchaseBillWhereInput = {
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

    if (query.supplierId) {
      where.supplierId = query.supplierId;
    }

    if (query.fromDate || query.toDate) {
      where.billedAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    if (query.search) {
      where.OR = [
        { billNumber: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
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
      this.prisma.purchaseBill.findMany({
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
          _count: {
            select: {
              items: true,
            },
          },
        },
        orderBy: [{ billedAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.purchaseBill.count({ where }),
    ]);

    return {
      items: rows.map(serializeBillListItem),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    };
  }

  async getBill(
    businessId: string,
    billId: string,
  ): Promise<SerializedPurchaseBillDetail> {
    const bill = await this.prisma.purchaseBill.findFirst({
      where: { id: billId, businessId },
      include: BILL_DETAIL_INCLUDE,
    });

    if (!bill) {
      throw new NotFoundException('Purchase bill not found');
    }

    return serializeBillDetail(bill);
  }

  async updateBill(
    businessId: string,
    actorUserId: string,
    billId: string,
    input: UpdatePurchaseBillInput,
  ): Promise<SerializedPurchaseBillDetail> {
    const existing = await this.prisma.purchaseBill.findFirst({
      where: { id: billId, businessId },
    });

    if (!existing) {
      throw new NotFoundException('Purchase bill not found');
    }

    if (existing.status === 'CANCELLED') {
      throw new BadRequestException('Cannot update a cancelled purchase bill');
    }

    const parsedExisting = extractSupplierInvoiceAndNotes(existing.notes);

    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.PurchaseBillUncheckedUpdateInput = {};

      if (input.dueDate !== undefined) {
        data.dueDate = input.dueDate ? new Date(input.dueDate) : null;
      }

      if (input.notes !== undefined) {
        data.notes = buildStoredNotes(
          parsedExisting.supplierInvoiceNumber,
          input.notes,
        );
      }

      const saved = await tx.purchaseBill.update({
        where: { id: billId },
        data,
        include: BILL_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PURCHASE_BILL_UPDATED',
          entityType: 'PurchaseBill',
          entityId: billId,
          payload: {
            billNumber: existing.billNumber,
            updatedFields: Object.keys(input).filter(
              (key) => input[key as keyof UpdatePurchaseBillInput] !== undefined,
            ),
          },
        },
      });

      return saved;
    });

    return serializeBillDetail(updated);
  }

  async cancelBill(
    businessId: string,
    actorUserId: string,
    billId: string,
    input: CancelPurchaseBillInput,
  ): Promise<SerializedPurchaseBillDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.purchaseBill.findFirst({
        where: { id: billId, businessId },
        include: {
          items: true,
        },
      });

      if (!existing) {
        throw new NotFoundException('Purchase bill not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException('Purchase bill is already cancelled');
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

      const reverseByBatch = new Map<
        string,
        { productId: string; batchNumber: string; quantity: Prisma.Decimal }
      >();
      const reverseByProduct = new Map<string, Prisma.Decimal>();

      for (const item of existing.items) {
        const batchNumber = item.batchNumber?.trim() || 'DEFAULT';
        const batchKey = `${item.productId}::${batchNumber}`;
        const itemQty = new Prisma.Decimal(item.quantity);

        const prevBatch = reverseByBatch.get(batchKey);
        if (prevBatch) {
          prevBatch.quantity = prevBatch.quantity.add(itemQty);
        } else {
          reverseByBatch.set(batchKey, {
            productId: item.productId,
            batchNumber,
            quantity: itemQty,
          });
        }

        const prevProdQty = reverseByProduct.get(item.productId) ?? ZERO;
        reverseByProduct.set(item.productId, prevProdQty.add(itemQty));
      }

      const affectedProductIds = Array.from(reverseByProduct.keys());

      if (affectedProductIds.length > 0) {
        if (!targetWarehouseId) {
          throw new BadRequestException(
            'Cannot cancel purchase bill: purchased stock has already been consumed',
          );
        }

        const products = await tx.product.findMany({
          where: { businessId, id: { in: affectedProductIds } },
          select: { id: true, stockQty: true },
        });
        const productStockMap = new Map(
          products.map((p) => [p.id, new Prisma.Decimal(p.stockQty)]),
        );

        for (const [productId, requiredQty] of reverseByProduct.entries()) {
          const currentProductStock = productStockMap.get(productId) ?? ZERO;
          if (currentProductStock.lt(requiredQty)) {
            throw new BadRequestException(
              'Cannot cancel purchase bill: purchased stock has already been consumed',
            );
          }
        }

        const balanceIdsToDecrement: Array<{
          balanceId: string;
          quantity: Prisma.Decimal;
        }> = [];

        for (const entry of reverseByBatch.values()) {
          const balance = await tx.inventoryBalance.findUnique({
            where: {
              warehouseId_productId_batchNumber: {
                warehouseId: targetWarehouseId,
                productId: entry.productId,
                batchNumber: entry.batchNumber,
              },
            },
          });

          if (
            !balance ||
            new Prisma.Decimal(balance.quantity).lt(entry.quantity)
          ) {
            throw new BadRequestException(
              'Cannot cancel purchase bill: purchased stock has already been consumed',
            );
          }

          balanceIdsToDecrement.push({
            balanceId: balance.id,
            quantity: entry.quantity,
          });
        }

        for (const dec of balanceIdsToDecrement) {
          await tx.inventoryBalance.update({
            where: { id: dec.balanceId },
            data: { quantity: { decrement: dec.quantity } },
          });
        }

        for (const productId of affectedProductIds) {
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
          where: { id: existing.supplierId },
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
            partyId: existing.supplierId,
            purchaseBillId: existing.id,
            referenceNumber: `REV-${existing.billNumber}`,
            direction: 'IN',
            mode: existing.paymentMode,
            amount: paidAmount,
            notes: `Reversal for cancelled purchase bill ${existing.billNumber}: ${input.reason}`,
            createdByUserId: actorUserId,
          },
        });
      }

      const parsedExisting = extractSupplierInvoiceAndNotes(existing.notes);
      const cancellationNote = `Cancelled: ${input.reason}`;
      const updatedUserNotes = parsedExisting.notes
        ? `${parsedExisting.notes}\n${cancellationNote}`
        : cancellationNote;
      const updatedNotes = buildStoredNotes(
        parsedExisting.supplierInvoiceNumber,
        updatedUserNotes,
      );

      const cancelled = await tx.purchaseBill.update({
        where: { id: existing.id },
        data: {
          status: 'CANCELLED',
          notes: updatedNotes,
        },
        include: BILL_DETAIL_INCLUDE,
      });

      if (this.accountingService) {
        await this.accountingService.reversePurchaseBillInTx(tx, {
          businessId,
          billId: existing.id,
          billNumber: existing.billNumber,
          actorUserId,
          reason: input.reason,
        });

        if (paidAmount.gt(ZERO)) {
          const billPayments = await tx.paymentTransaction.findMany({
            where: {
              businessId,
              purchaseBillId: existing.id,
              direction: 'OUT',
            },
            select: { id: true, referenceNumber: true },
          });
          for (const p of billPayments) {
            await this.accountingService.reversePaymentInTx(tx, {
              businessId,
              paymentId: p.id,
              direction: 'OUT',
              referenceNumber: p.referenceNumber ?? undefined,
              actorUserId,
              reason: `Bill ${existing.billNumber} cancelled: ${input.reason}`,
            });
          }
        }
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PURCHASE_BILL_CANCELLED',
          entityType: 'PurchaseBill',
          entityId: existing.id,
          payload: {
            billNumber: existing.billNumber,
            reason: input.reason,
            reversedPaidAmount: formatMoney(paidAmount),
            reversedBalanceDue: formatMoney(unpaidBalanceDue),
          },
        },
      });

      return serializeBillDetail(cancelled);
    });
  }
}
