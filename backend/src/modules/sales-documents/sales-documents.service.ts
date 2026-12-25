import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  DeliveryChallan,
  DeliveryChallanDispatch,
  DeliveryChallanItem,
  Prisma,
  ProformaInvoice,
  ProformaInvoiceItem,
  ProformaStatus,
  Quotation,
  QuotationItem,
  QuotationStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  SalesService,
  SerializedSalesInvoiceDetail,
} from '../sales-invoicing/sales.service';
import {
  computeDocumentTotals,
  determineGstType,
  formatMoney,
  formatQty,
  getIndianFiscalYear,
  GstType,
  isQuotationExpired,
} from './sales-documents.math';
import {
  CancelChallanInput,
  ConvertQuotationInput,
  CreateChallanInput,
  CreateProformaInput,
  CreateQuotationInput,
  ListChallansQuery,
  ListProformasQuery,
  ListQuotationsQuery,
  RecordChallanDeliveryInput,
  UpdateProformaInput,
  UpdateProformaStatusInput,
  UpdateQuotationInput,
  UpdateQuotationStatusInput,
} from './sales-documents.schemas';

const ZERO = new Prisma.Decimal(0);
const WALK_IN_CUSTOMER_NAME = 'Walk-In Customer';

type StatusHistoryEntry = {
  status: string;
  at: string;
  byUserId: string | null;
  reason?: string | null;
  invoiceId?: string;
};

const BUSINESS_SUMMARY_SELECT = {
  id: true,
  name: true,
  legalName: true,
  gstin: true,
  stateCode: true,
  currency: true,
} as const;

const BRANCH_SUMMARY_SELECT = {
  id: true,
  code: true,
  name: true,
} as const;

const WAREHOUSE_SUMMARY_SELECT = {
  id: true,
  code: true,
  name: true,
} as const;

const CUSTOMER_SUMMARY_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  gstin: true,
  stateCode: true,
  address: true,
} as const;

const PRODUCT_SUMMARY_SELECT = {
  id: true,
  sku: true,
  name: true,
  hsnCode: true,
  unit: true,
} as const;

const QUOTATION_DETAIL_INCLUDE = {
  business: { select: BUSINESS_SUMMARY_SELECT },
  branch: { select: BRANCH_SUMMARY_SELECT },
  warehouse: { select: WAREHOUSE_SUMMARY_SELECT },
  customer: { select: CUSTOMER_SUMMARY_SELECT },
  convertedInvoice: {
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
      totalAmount: true,
      issuedAt: true,
    },
  },
  items: {
    include: {
      product: { select: PRODUCT_SUMMARY_SELECT },
    },
  },
} satisfies Prisma.QuotationInclude;

const PROFORMA_DETAIL_INCLUDE = {
  business: { select: BUSINESS_SUMMARY_SELECT },
  branch: { select: BRANCH_SUMMARY_SELECT },
  customer: { select: CUSTOMER_SUMMARY_SELECT },
  quotation: {
    select: {
      id: true,
      quotationNumber: true,
      status: true,
    },
  },
  items: {
    include: {
      product: { select: PRODUCT_SUMMARY_SELECT },
    },
  },
} satisfies Prisma.ProformaInvoiceInclude;

const CHALLAN_DETAIL_INCLUDE = {
  business: { select: BUSINESS_SUMMARY_SELECT },
  branch: { select: BRANCH_SUMMARY_SELECT },
  warehouse: { select: WAREHOUSE_SUMMARY_SELECT },
  customer: { select: CUSTOMER_SUMMARY_SELECT },
  quotation: {
    select: {
      id: true,
      quotationNumber: true,
      status: true,
    },
  },
  salesInvoice: {
    select: {
      id: true,
      invoiceNumber: true,
      status: true,
    },
  },
  items: {
    include: {
      product: { select: PRODUCT_SUMMARY_SELECT },
    },
  },
  dispatches: {
    orderBy: { dispatchedAt: 'asc' as const },
  },
} satisfies Prisma.DeliveryChallanInclude;

type QuotationDetailRecord = Prisma.QuotationGetPayload<{
  include: typeof QUOTATION_DETAIL_INCLUDE;
}>;

type ProformaDetailRecord = Prisma.ProformaInvoiceGetPayload<{
  include: typeof PROFORMA_DETAIL_INCLUDE;
}>;

type ChallanDetailRecord = Prisma.DeliveryChallanGetPayload<{
  include: typeof CHALLAN_DETAIL_INCLUDE;
}>;

function parseToDateFilter(value: string): Date {
  const parsed = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    parsed.setUTCHours(23, 59, 59, 999);
  }
  return parsed;
}

function appendStatusHistory(
  existing: Prisma.JsonValue | null | undefined,
  entry: StatusHistoryEntry,
): Prisma.InputJsonValue {
  const list: StatusHistoryEntry[] = Array.isArray(existing)
    ? (existing as unknown as StatusHistoryEntry[])
    : [];
  return [...list, entry] as unknown as Prisma.InputJsonValue;
}

function serializeQuotationItem(
  item: QuotationItem & {
    product: {
      id: string;
      sku: string;
      name: string;
      hsnCode: string | null;
      unit: string;
    };
  },
) {
  return {
    id: item.id,
    businessId: item.businessId,
    quotationId: item.quotationId,
    productId: item.productId,
    description: item.description,
    quantity: formatQty(item.quantity),
    unitPrice: formatMoney(item.unitPrice),
    discountAmount: formatMoney(item.discountAmount),
    taxRate: formatMoney(item.taxRate),
    taxAmount: formatMoney(item.taxAmount),
    lineTotal: formatMoney(item.lineTotal),
    product: item.product,
  };
}

function serializeQuotationDetail(record: QuotationDetailRecord) {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    warehouseId: record.warehouseId,
    customerId: record.customerId,
    quotationNumber: record.quotationNumber,
    status: record.status,
    issuedAt: record.issuedAt,
    validUntil: record.validUntil,
    gstType: record.gstType as GstType,
    subtotal: formatMoney(record.subtotal),
    itemDiscountTotal: formatMoney(record.itemDiscountTotal),
    invoiceDiscount: formatMoney(record.invoiceDiscount),
    discountAmount: formatMoney(record.discountAmount),
    taxableAmount: formatMoney(record.taxableAmount),
    cgstAmount: formatMoney(record.cgstAmount),
    sgstAmount: formatMoney(record.sgstAmount),
    igstAmount: formatMoney(record.igstAmount),
    taxAmount: formatMoney(record.taxAmount),
    roundOff: formatMoney(record.roundOff),
    totalAmount: formatMoney(record.totalAmount),
    notes: record.notes,
    termsAndConditions: record.termsAndConditions,
    statusHistory: Array.isArray(record.statusHistory)
      ? record.statusHistory
      : [],
    convertedInvoiceId: record.convertedInvoiceId,
    convertedInvoice: record.convertedInvoice
      ? {
          ...record.convertedInvoice,
          totalAmount: formatMoney(record.convertedInvoice.totalAmount),
        }
      : null,
    convertedAt: record.convertedAt,
    convertedByUserId: record.convertedByUserId,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    business: record.business,
    branch: record.branch,
    warehouse: record.warehouse,
    customer: record.customer,
    items: record.items.map(serializeQuotationItem),
  };
}

function serializeProformaItem(
  item: ProformaInvoiceItem & {
    product: {
      id: string;
      sku: string;
      name: string;
      hsnCode: string | null;
      unit: string;
    };
  },
) {
  return {
    id: item.id,
    businessId: item.businessId,
    proformaId: item.proformaId,
    productId: item.productId,
    description: item.description,
    quantity: formatQty(item.quantity),
    unitPrice: formatMoney(item.unitPrice),
    discountAmount: formatMoney(item.discountAmount),
    taxRate: formatMoney(item.taxRate),
    taxAmount: formatMoney(item.taxAmount),
    lineTotal: formatMoney(item.lineTotal),
    product: item.product,
  };
}

function serializeProformaDetail(record: ProformaDetailRecord) {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    customerId: record.customerId,
    quotationId: record.quotationId,
    quotation: record.quotation,
    proformaNumber: record.proformaNumber,
    status: record.status,
    issuedAt: record.issuedAt,
    validUntil: record.validUntil,
    gstType: record.gstType as GstType,
    subtotal: formatMoney(record.subtotal),
    itemDiscountTotal: formatMoney(record.itemDiscountTotal),
    invoiceDiscount: formatMoney(record.invoiceDiscount),
    discountAmount: formatMoney(record.discountAmount),
    taxableAmount: formatMoney(record.taxableAmount),
    cgstAmount: formatMoney(record.cgstAmount),
    sgstAmount: formatMoney(record.sgstAmount),
    igstAmount: formatMoney(record.igstAmount),
    taxAmount: formatMoney(record.taxAmount),
    roundOff: formatMoney(record.roundOff),
    totalAmount: formatMoney(record.totalAmount),
    notes: record.notes,
    termsAndConditions: record.termsAndConditions,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    business: record.business,
    branch: record.branch,
    customer: record.customer,
    items: record.items.map(serializeProformaItem),
  };
}

function serializeChallanItem(
  item: DeliveryChallanItem & {
    product: {
      id: string;
      sku: string;
      name: string;
      hsnCode: string | null;
      unit: string;
    };
  },
) {
  const remaining = Prisma.Decimal.max(
    new Prisma.Decimal(item.orderedQuantity).sub(
      new Prisma.Decimal(item.deliveredQuantity),
    ),
    ZERO,
  );
  return {
    id: item.id,
    businessId: item.businessId,
    challanId: item.challanId,
    productId: item.productId,
    description: item.description,
    orderedQuantity: formatQty(item.orderedQuantity),
    deliveredQuantity: formatQty(item.deliveredQuantity),
    remainingQuantity: formatQty(remaining),
    unitPrice: formatMoney(item.unitPrice),
    taxRate: formatMoney(item.taxRate),
    lineTotal: formatMoney(item.lineTotal),
    product: item.product,
  };
}

function serializeChallanDispatch(dispatch: DeliveryChallanDispatch) {
  return {
    id: dispatch.id,
    businessId: dispatch.businessId,
    challanId: dispatch.challanId,
    idempotencyKey: dispatch.idempotencyKey,
    dispatchedAt: dispatch.dispatchedAt,
    itemsSnapshot: dispatch.itemsSnapshot,
    notes: dispatch.notes,
    dispatchedByUserId: dispatch.dispatchedByUserId,
    createdAt: dispatch.createdAt,
  };
}

function serializeChallanDetail(record: ChallanDetailRecord) {
  return {
    id: record.id,
    businessId: record.businessId,
    branchId: record.branchId,
    warehouseId: record.warehouseId,
    customerId: record.customerId,
    quotationId: record.quotationId,
    quotation: record.quotation,
    salesInvoiceId: record.salesInvoiceId,
    salesInvoice: record.salesInvoice,
    challanNumber: record.challanNumber,
    status: record.status,
    reason: record.reason,
    challanDate: record.challanDate,
    deliveryAddress: record.deliveryAddress,
    transportMode: record.transportMode,
    vehicleNumber: record.vehicleNumber,
    transporterName: record.transporterName,
    lrNumber: record.lrNumber,
    affectInventory: record.affectInventory,
    notes: record.notes,
    termsAndConditions: record.termsAndConditions,
    cancelledAt: record.cancelledAt,
    cancellationReason: record.cancellationReason,
    createdByUserId: record.createdByUserId,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    business: record.business,
    branch: record.branch,
    warehouse: record.warehouse,
    customer: record.customer,
    items: record.items.map(serializeChallanItem),
    dispatches: record.dispatches.map(serializeChallanDispatch),
  };
}

const ALLOWED_QUOTATION_TRANSITIONS: Record<QuotationStatus, QuotationStatus[]> =
  {
    DRAFT: ['SENT', 'ACCEPTED', 'REJECTED', 'CANCELLED'],
    SENT: ['ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED'],
    ACCEPTED: ['CANCELLED'],
    REJECTED: [],
    EXPIRED: [],
    CONVERTED: [],
    CANCELLED: [],
  };

@Injectable()
export class SalesDocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salesService: SalesService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  // -------------------------------------------------------------------------
  // Shared Helpers
  // -------------------------------------------------------------------------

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

  private async resolveBranchAndWarehouse(
    tx: Prisma.TransactionClient,
    businessId: string,
    branchId?: string | null,
    warehouseId?: string | null,
    requireWarehouse = false,
  ): Promise<{
    branch: { id: string; code: string; name: string };
    warehouse: { id: string; code: string; name: string; branchId: string } | null;
  }> {
    let branch: { id: string; code: string; name: string } | null = null;
    let warehouse: {
      id: string;
      code: string;
      name: string;
      branchId: string;
    } | null = null;

    if (branchId) {
      branch = await tx.branch.findFirst({
        where: { id: branchId, businessId },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new ForbiddenException('Access denied for target branch');
      }
    }

    if (warehouseId) {
      warehouse = await tx.warehouse.findFirst({
        where: { id: warehouseId, businessId },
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

      if (requireWarehouse && !warehouse) {
        throw new BadRequestException(
          'No active warehouse found for business',
        );
      }
    }

    return { branch, warehouse };
  }

  private async resolveCustomer(
    tx: Prisma.TransactionClient,
    businessId: string,
    branchId: string,
    customerId?: string | null,
  ) {
    if (customerId) {
      const customer = await tx.party.findFirst({
        where: { id: customerId, businessId },
      });
      if (!customer) {
        throw new NotFoundException('Customer not found');
      }
      return customer;
    }

    const walkIn = await tx.party.findFirst({
      where: {
        businessId,
        name: WALK_IN_CUSTOMER_NAME,
        type: { in: ['CUSTOMER', 'BOTH'] },
      },
    });
    if (walkIn) {
      return walkIn;
    }

    return tx.party.create({
      data: {
        businessId,
        branchId,
        type: 'CUSTOMER',
        name: WALK_IN_CUSTOMER_NAME,
        isActive: true,
      },
    });
  }

  private async resolveProducts(
    tx: Prisma.TransactionClient,
    businessId: string,
    productIds: string[],
  ) {
    const uniqueIds = Array.from(new Set(productIds));
    const products = await tx.product.findMany({
      where: {
        businessId,
        id: { in: uniqueIds },
      },
    });
    if (products.length !== uniqueIds.length) {
      throw new NotFoundException('One or more products were not found');
    }
    return new Map(products.map((p) => [p.id, p]));
  }

  private async nextDocumentNumber(
    tx: Prisma.TransactionClient,
    businessId: string,
    branchId: string,
    docType: 'QTN' | 'PI' | 'DC',
    date: Date,
  ): Promise<string> {
    const fiscalYear = getIndianFiscalYear(date);
    const prefix = `${docType}-`;
    const sequence = await tx.documentSequence.upsert({
      where: {
        businessId_docType_fiscalYear: {
          businessId,
          docType,
          fiscalYear,
        },
      },
      create: {
        businessId,
        branchId,
        docType,
        prefix,
        nextNumber: 2,
        fiscalYear,
      },
      update: {
        nextNumber: { increment: 1 },
      },
    });

    const assignedSeqNumber = sequence.nextNumber - 1;
    return `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;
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

  private async syncExpiredQuotations(businessId: string): Promise<void> {
    const now = new Date();
    await this.prisma.quotation.updateMany({
      where: {
        businessId,
        status: { in: ['DRAFT', 'SENT'] },
        validUntil: { lt: now },
      },
      data: {
        status: 'EXPIRED',
      },
    });
  }

  // =========================================================================
  // QUOTATIONS
  // =========================================================================

  async createQuotation(
    businessId: string,
    actorUserId: string,
    input: CreateQuotationInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: BUSINESS_SUMMARY_SELECT,
      });
      if (!business) {
        throw new NotFoundException('Business not found');
      }

      const { branch, warehouse } = await this.resolveBranchAndWarehouse(
        tx,
        businessId,
        input.branchId,
        input.warehouseId,
        false,
      );
      const customer = await this.resolveCustomer(
        tx,
        businessId,
        branch.id,
        input.customerId,
      );
      const productMap = await this.resolveProducts(
        tx,
        businessId,
        input.items.map((i) => i.productId),
      );

      const taxType = determineGstType(
        business.stateCode,
        customer.stateCode,
        input.gstType,
      );

      const totals = computeDocumentTotals({
        items: input.items.map((item) => {
          const product = productMap.get(item.productId)!;
          return {
            quantity: item.quantity,
            unitPrice: item.unitPrice ?? product.salePrice,
            discountAmount: item.discountAmount,
            taxRate: item.taxRate ?? product.taxRate,
          };
        }),
        invoiceDiscount: input.invoiceDiscount,
        taxType,
        applyRoundOff: input.applyRoundOff,
      });

      const now = new Date();
      const issuedAt = input.issuedAt ? new Date(input.issuedAt) : now;
      const validUntil = input.validUntil ? new Date(input.validUntil) : null;
      const quotationNumber = await this.nextDocumentNumber(
        tx,
        businessId,
        branch.id,
        'QTN',
        issuedAt,
      );

      const initialStatus: QuotationStatus = input.status ?? 'DRAFT';
      const statusHistory = appendStatusHistory(null, {
        status: initialStatus,
        at: now.toISOString(),
        byUserId: actorUserId,
        reason: 'Created',
      });

      const created = await tx.quotation.create({
        data: {
          businessId,
          branchId: branch.id,
          warehouseId: warehouse?.id ?? null,
          customerId: customer.id,
          quotationNumber,
          status: initialStatus,
          issuedAt,
          validUntil,
          gstType: totals.taxType,
          subtotal: totals.subtotal,
          itemDiscountTotal: totals.itemDiscountTotal,
          invoiceDiscount: totals.invoiceDiscount,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          cgstAmount: totals.cgstAmount,
          sgstAmount: totals.sgstAmount,
          igstAmount: totals.igstAmount,
          taxAmount: totals.taxAmount,
          roundOff: totals.roundOff,
          totalAmount: totals.grandTotal,
          notes: input.notes ?? null,
          termsAndConditions: input.termsAndConditions ?? null,
          statusHistory,
          createdByUserId: actorUserId,
          items: {
            create: input.items.map((item, idx) => {
              const product = productMap.get(item.productId)!;
              const computed = totals.items[idx];
              return {
                businessId,
                productId: product.id,
                description: item.description ?? product.name,
                quantity: computed.quantity,
                unitPrice: computed.unitPrice,
                discountAmount: computed.lineDiscount,
                taxRate: computed.taxRate,
                taxAmount: computed.taxAmount,
                lineTotal: computed.lineTotal,
              };
            }),
          },
        },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'QUOTATION_CREATED',
          entityType: 'Quotation',
          entityId: created.id,
          payload: {
            quotationNumber: created.quotationNumber,
            status: created.status,
            customerId: customer.id,
            totalAmount: formatMoney(created.totalAmount),
          },
        },
      });

      return serializeQuotationDetail(created);
    });
  }

  async listQuotations(businessId: string, query: ListQuotationsQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    await this.syncExpiredQuotations(businessId);

    const where: Prisma.QuotationWhereInput = {
      businessId,
    };

    if (query.status) {
      where.status = query.status;
    }
    if (query.branchId) {
      where.branchId = query.branchId;
    }
    if (query.customerId) {
      where.customerId = query.customerId;
    }
    if (query.fromDate || query.toDate) {
      where.issuedAt = {};
      if (query.fromDate) {
        where.issuedAt.gte = new Date(query.fromDate);
      }
      if (query.toDate) {
        where.issuedAt.lte = parseToDateFilter(query.toDate);
      }
    }
    if (query.search) {
      where.OR = [
        { quotationNumber: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
        {
          customer: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, records] = await Promise.all([
      this.prisma.quotation.count({ where }),
      this.prisma.quotation.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          branch: { select: BRANCH_SUMMARY_SELECT },
          warehouse: { select: WAREHOUSE_SUMMARY_SELECT },
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
            },
          },
          convertedInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
              status: true,
            },
          },
          _count: {
            select: { items: true },
          },
        },
      }),
    ]);

    return {
      items: records.map((q) => ({
        id: q.id,
        businessId: q.businessId,
        branchId: q.branchId,
        warehouseId: q.warehouseId,
        customerId: q.customerId,
        quotationNumber: q.quotationNumber,
        status: q.status,
        issuedAt: q.issuedAt,
        validUntil: q.validUntil,
        gstType: q.gstType as GstType,
        subtotal: formatMoney(q.subtotal),
        discountAmount: formatMoney(q.discountAmount),
        taxAmount: formatMoney(q.taxAmount),
        roundOff: formatMoney(q.roundOff),
        totalAmount: formatMoney(q.totalAmount),
        convertedInvoiceId: q.convertedInvoiceId,
        convertedInvoice: q.convertedInvoice,
        notes: q.notes,
        itemCount: q._count.items,
        customer: q.customer,
        branch: q.branch,
        warehouse: q.warehouse,
        createdAt: q.createdAt,
        updatedAt: q.updatedAt,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getQuotation(businessId: string, id: string) {
    let record = await this.prisma.quotation.findFirst({
      where: { id, businessId },
      include: QUOTATION_DETAIL_INCLUDE,
    });

    if (!record) {
      throw new NotFoundException('Quotation not found');
    }

    const now = new Date();
    if (
      (record.status === 'DRAFT' || record.status === 'SENT') &&
      isQuotationExpired(record.validUntil, now)
    ) {
      record = await this.prisma.quotation.update({
        where: { id: record.id },
        data: {
          status: 'EXPIRED',
          statusHistory: appendStatusHistory(record.statusHistory, {
            status: 'EXPIRED',
            at: now.toISOString(),
            byUserId: null,
            reason: 'Validity date passed',
          }),
        },
        include: QUOTATION_DETAIL_INCLUDE,
      });
    }

    return serializeQuotationDetail(record);
  }

  async updateQuotation(
    businessId: string,
    actorUserId: string,
    id: string,
    input: UpdateQuotationInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.quotation.findFirst({
        where: { id, businessId },
        include: {
          business: { select: BUSINESS_SUMMARY_SELECT },
          items: true,
        },
      });

      if (!existing) {
        throw new NotFoundException('Quotation not found');
      }

      const now = new Date();
      if (
        (existing.status === 'DRAFT' || existing.status === 'SENT') &&
        isQuotationExpired(existing.validUntil, now)
      ) {
        throw new BadRequestException(
          'Expired quotation cannot be edited; duplicate it to create a new revision',
        );
      }

      if (existing.status !== 'DRAFT' && existing.status !== 'SENT') {
        throw new BadRequestException(
          `Quotation in status ${existing.status} cannot be edited`,
        );
      }

      const targetBranchId = input.branchId ?? existing.branchId;
      const targetWarehouseId =
        input.warehouseId !== undefined
          ? input.warehouseId
          : existing.warehouseId;

      const { branch, warehouse } = await this.resolveBranchAndWarehouse(
        tx,
        businessId,
        targetBranchId,
        targetWarehouseId,
        false,
      );

      const customer =
        input.customerId !== undefined
          ? await this.resolveCustomer(
              tx,
              businessId,
              branch.id,
              input.customerId,
            )
          : await tx.party.findUniqueOrThrow({
              where: { id: existing.customerId },
            });

      const effectiveItemsInput = input.items
        ? input.items
        : existing.items.map((item) => ({
            productId: item.productId,
            quantity: formatQty(item.quantity),
            unitPrice: formatMoney(item.unitPrice),
            discountAmount: formatMoney(item.discountAmount),
            taxRate: formatMoney(item.taxRate),
            description: item.description,
          }));

      const productMap = await this.resolveProducts(
        tx,
        businessId,
        effectiveItemsInput.map((i) => i.productId),
      );

      const taxType = determineGstType(
        existing.business.stateCode,
        customer.stateCode,
        input.gstType ?? (existing.gstType as GstType),
      );

      const applyRoundOff =
        input.applyRoundOff !== undefined
          ? input.applyRoundOff
          : !new Prisma.Decimal(existing.roundOff).eq(ZERO);

      const totals = computeDocumentTotals({
        items: effectiveItemsInput.map((item) => {
          const product = productMap.get(item.productId)!;
          return {
            quantity: item.quantity,
            unitPrice: item.unitPrice ?? product.salePrice,
            discountAmount: item.discountAmount,
            taxRate: item.taxRate ?? product.taxRate,
          };
        }),
        invoiceDiscount:
          input.invoiceDiscount !== undefined
            ? input.invoiceDiscount
            : existing.invoiceDiscount,
        taxType,
        applyRoundOff,
      });

      if (input.items) {
        await tx.quotationItem.deleteMany({
          where: { quotationId: existing.id, businessId },
        });
      }

      const updated = await tx.quotation.update({
        where: { id: existing.id },
        data: {
          branchId: branch.id,
          warehouseId: warehouse?.id ?? null,
          customerId: customer.id,
          validUntil:
            input.validUntil !== undefined
              ? input.validUntil
                ? new Date(input.validUntil)
                : null
              : existing.validUntil,
          gstType: totals.taxType,
          subtotal: totals.subtotal,
          itemDiscountTotal: totals.itemDiscountTotal,
          invoiceDiscount: totals.invoiceDiscount,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          cgstAmount: totals.cgstAmount,
          sgstAmount: totals.sgstAmount,
          igstAmount: totals.igstAmount,
          taxAmount: totals.taxAmount,
          roundOff: totals.roundOff,
          totalAmount: totals.grandTotal,
          notes: input.notes !== undefined ? input.notes : existing.notes,
          termsAndConditions:
            input.termsAndConditions !== undefined
              ? input.termsAndConditions
              : existing.termsAndConditions,
          ...(input.items
            ? {
                items: {
                  create: effectiveItemsInput.map((item, idx) => {
                    const product = productMap.get(item.productId)!;
                    const computed = totals.items[idx];
                    return {
                      businessId,
                      productId: product.id,
                      description: item.description ?? product.name,
                      quantity: computed.quantity,
                      unitPrice: computed.unitPrice,
                      discountAmount: computed.lineDiscount,
                      taxRate: computed.taxRate,
                      taxAmount: computed.taxAmount,
                      lineTotal: computed.lineTotal,
                    };
                  }),
                },
              }
            : {}),
        },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'QUOTATION_UPDATED',
          entityType: 'Quotation',
          entityId: updated.id,
          payload: {
            quotationNumber: updated.quotationNumber,
            totalAmount: formatMoney(updated.totalAmount),
          },
        },
      });

      return serializeQuotationDetail(updated);
    });
  }

  async duplicateQuotation(
    businessId: string,
    actorUserId: string,
    id: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const source = await tx.quotation.findFirst({
        where: { id, businessId },
        include: { items: true },
      });

      if (!source) {
        throw new NotFoundException('Quotation not found');
      }

      const now = new Date();
      const quotationNumber = await this.nextDocumentNumber(
        tx,
        businessId,
        source.branchId,
        'QTN',
        now,
      );

      const statusHistory = appendStatusHistory(null, {
        status: 'DRAFT',
        at: now.toISOString(),
        byUserId: actorUserId,
        reason: `Duplicated from ${source.quotationNumber}`,
      });

      const created = await tx.quotation.create({
        data: {
          businessId,
          branchId: source.branchId,
          warehouseId: source.warehouseId,
          customerId: source.customerId,
          quotationNumber,
          status: 'DRAFT',
          issuedAt: now,
          validUntil: source.validUntil,
          gstType: source.gstType,
          subtotal: source.subtotal,
          itemDiscountTotal: source.itemDiscountTotal,
          invoiceDiscount: source.invoiceDiscount,
          discountAmount: source.discountAmount,
          taxableAmount: source.taxableAmount,
          cgstAmount: source.cgstAmount,
          sgstAmount: source.sgstAmount,
          igstAmount: source.igstAmount,
          taxAmount: source.taxAmount,
          roundOff: source.roundOff,
          totalAmount: source.totalAmount,
          notes: source.notes,
          termsAndConditions: source.termsAndConditions,
          statusHistory,
          createdByUserId: actorUserId,
          items: {
            create: source.items.map((item) => ({
              businessId,
              productId: item.productId,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountAmount: item.discountAmount,
              taxRate: item.taxRate,
              taxAmount: item.taxAmount,
              lineTotal: item.lineTotal,
            })),
          },
        },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'QUOTATION_DUPLICATED',
          entityType: 'Quotation',
          entityId: created.id,
          payload: {
            sourceQuotationId: source.id,
            sourceQuotationNumber: source.quotationNumber,
            quotationNumber: created.quotationNumber,
          },
        },
      });

      return serializeQuotationDetail(created);
    });
  }

  async updateQuotationStatus(
    businessId: string,
    actorUserId: string,
    id: string,
    input: UpdateQuotationStatusInput,
  ) {
    const serialized = await this.prisma.$transaction(async (tx) => {
      const quotation = await tx.quotation.findFirst({
        where: { id, businessId },
      });

      if (!quotation) {
        throw new NotFoundException('Quotation not found');
      }

      if (
        quotation.status === 'CONVERTED' ||
        quotation.status === 'CANCELLED'
      ) {
        throw new BadRequestException(
          `Cannot change status of a ${quotation.status} quotation`,
        );
      }

      if (input.status === 'CONVERTED') {
        throw new BadRequestException(
          'Use the convert endpoint to convert a quotation into a sales invoice',
        );
      }

      const now = new Date();
      if (
        input.status === 'ACCEPTED' &&
        isQuotationExpired(quotation.validUntil, now)
      ) {
        throw new BadRequestException('Cannot accept an expired quotation');
      }

      const allowed = ALLOWED_QUOTATION_TRANSITIONS[quotation.status] ?? [];
      if (!allowed.includes(input.status)) {
        throw new BadRequestException(
          `Invalid quotation status transition from ${quotation.status} to ${input.status}`,
        );
      }

      if (input.status === 'CANCELLED' && quotation.convertedInvoiceId) {
        throw new ConflictException(
          'Cannot cancel a quotation that has already been converted',
        );
      }

      const updated = await tx.quotation.update({
        where: { id: quotation.id },
        data: {
          status: input.status,
          statusHistory: appendStatusHistory(quotation.statusHistory, {
            status: input.status,
            at: now.toISOString(),
            byUserId: actorUserId,
            reason: input.reason ?? null,
          }),
        },
        include: QUOTATION_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'QUOTATION_STATUS_UPDATED',
          entityType: 'Quotation',
          entityId: quotation.id,
          payload: {
            quotationNumber: quotation.quotationNumber,
            previousStatus: quotation.status,
            newStatus: input.status,
            reason: input.reason ?? null,
          },
        },
      });

      return serializeQuotationDetail(updated);
    });

    if (this.notificationsService && input.status === 'ACCEPTED') {
      try {
        await this.notificationsService.enqueueEvent({
          businessId,
          branchId: serialized.branchId,
          recipientUserId: actorUserId,
          channel: 'IN_APP',
          eventType: 'QUOTATION_ACCEPTED',
          templateCode: 'QUOTATION_ACCEPTED',
          notificationType: 'SUCCESS',
          category: 'SALES_DOCUMENTS',
          subject: `Quotation ${serialized.quotationNumber} accepted`,
          body: `Quotation ${serialized.quotationNumber} for ${serialized.customer.name} totaling ${serialized.totalAmount} has been accepted and is ready for invoicing.`,
          variables: {
            quotationNumber: serialized.quotationNumber,
            customerName: serialized.customer.name,
            totalAmount: serialized.totalAmount,
          },
          actionUrl: `/sales/quotations/${serialized.id}`,
          entityType: 'Quotation',
          entityId: serialized.id,
          idempotencyKey: `quotation-accepted-${serialized.id}`,
          createdByUserId: actorUserId,
        });
        await this.notificationsService.processPendingOutbox({
          businessId,
          limit: 5,
        });
      } catch {
        // Non-blocking
      }
    }

    return serialized;
  }

  async convertQuotationToInvoice(
    businessId: string,
    actorUserId: string,
    id: string,
    input: ConvertQuotationInput,
  ): Promise<{
    quotation: ReturnType<typeof serializeQuotationDetail>;
    invoice: SerializedSalesInvoiceDetail;
  }> {
    return this.prisma.$transaction(
      async (tx) => {
        const lockedRows = await tx.$queryRaw<
          Array<{
            id: string;
            status: QuotationStatus;
            convertedInvoiceId: string | null;
            validUntil: Date | null;
          }>
        >`SELECT id, status, "convertedInvoiceId", "validUntil" FROM "Quotation" WHERE id = ${id} AND "businessId" = ${businessId} FOR UPDATE`;

        if (lockedRows.length === 0) {
          throw new NotFoundException('Quotation not found');
        }

        const locked = lockedRows[0];
        if (
          locked.status === 'CONVERTED' ||
          locked.convertedInvoiceId !== null
        ) {
          throw new ConflictException(
            'Quotation has already been converted to a sales invoice',
          );
        }

        const now = new Date();
        if (isQuotationExpired(locked.validUntil, now)) {
          throw new BadRequestException(
            'Expired quotation cannot be converted to a sales invoice',
          );
        }

        if (locked.status !== 'ACCEPTED') {
          throw new BadRequestException(
            `Only ACCEPTED quotations can be converted to a sales invoice (current status: ${locked.status})`,
          );
        }

        const quotation = await tx.quotation.findFirst({
          where: { id, businessId },
          include: { items: true },
        });
        if (!quotation) {
          throw new NotFoundException('Quotation not found');
        }

        const invoice = await this.salesService.createInvoice(
          businessId,
          actorUserId,
          {
            customerId: quotation.customerId,
            branchId: input.branchId ?? quotation.branchId,
            warehouseId: input.warehouseId ?? quotation.warehouseId ?? undefined,
            paymentMode: input.paymentMode,
            paidAmount: input.paidAmount ?? undefined,
            payments: input.payments,
            invoiceDiscount: formatMoney(quotation.invoiceDiscount),
            gstType: (input.gstType ?? quotation.gstType) as GstType,
            dueDate: input.dueDate ?? undefined,
            notes:
              input.notes ??
              quotation.notes ??
              `Converted from quotation ${quotation.quotationNumber}`,
            creditOverrideReason: input.creditOverrideReason ?? undefined,
            items: quotation.items.map((item) => ({
              productId: item.productId,
              quantity: formatQty(item.quantity),
              unitPrice: formatMoney(item.unitPrice),
              discountAmount: formatMoney(item.discountAmount),
              taxRate: formatMoney(item.taxRate),
              description: item.description ?? undefined,
            })),
          },
          `qtn-conv-${quotation.id}`,
        );

        const updatedQuotation = await tx.quotation.update({
          where: { id: quotation.id },
          data: {
            status: 'CONVERTED',
            convertedInvoiceId: invoice.id,
            convertedAt: now,
            convertedByUserId: actorUserId,
            statusHistory: appendStatusHistory(quotation.statusHistory, {
              status: 'CONVERTED',
              at: now.toISOString(),
              byUserId: actorUserId,
              reason: `Converted to invoice ${invoice.invoiceNumber}`,
              invoiceId: invoice.id,
            }),
          },
          include: QUOTATION_DETAIL_INCLUDE,
        });

        await tx.auditLog.create({
          data: {
            businessId,
            actorUserId,
            action: 'QUOTATION_CONVERTED',
            entityType: 'Quotation',
            entityId: quotation.id,
            payload: {
              quotationNumber: quotation.quotationNumber,
              invoiceId: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              totalAmount: invoice.totalAmount,
            },
          },
        });

        return {
          quotation: serializeQuotationDetail(updatedQuotation),
          invoice,
        };
      },
      { timeout: 15000 },
    );
  }

  // =========================================================================
  // PROFORMA INVOICES (Strictly Non-Accounting / Non-Inventory)
  // =========================================================================

  async createProforma(
    businessId: string,
    actorUserId: string,
    input: CreateProformaInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: BUSINESS_SUMMARY_SELECT,
      });
      if (!business) {
        throw new NotFoundException('Business not found');
      }

      let sourceQuotation: (Quotation & { items: QuotationItem[] }) | null =
        null;

      if (input.quotationId) {
        sourceQuotation = await tx.quotation.findFirst({
          where: { id: input.quotationId, businessId },
          include: { items: true },
        });
        if (!sourceQuotation) {
          throw new NotFoundException('Source quotation not found');
        }
        if (
          sourceQuotation.status === 'CANCELLED' ||
          sourceQuotation.status === 'REJECTED'
        ) {
          throw new BadRequestException(
            `Cannot create proforma invoice from a ${sourceQuotation.status} quotation`,
          );
        }
      }

      const { branch } = await this.resolveBranchAndWarehouse(
        tx,
        businessId,
        input.branchId ?? sourceQuotation?.branchId,
        null,
        false,
      );

      const customer = await this.resolveCustomer(
        tx,
        businessId,
        branch.id,
        input.customerId ?? sourceQuotation?.customerId,
      );

      const effectiveItems =
        input.items && input.items.length > 0
          ? input.items
          : (sourceQuotation?.items ?? []).map((item) => ({
              productId: item.productId,
              quantity: formatQty(item.quantity),
              unitPrice: formatMoney(item.unitPrice),
              discountAmount: formatMoney(item.discountAmount),
              taxRate: formatMoney(item.taxRate),
              description: item.description,
            }));

      if (effectiveItems.length === 0) {
        throw new BadRequestException(
          'At least one proforma item is required',
        );
      }

      const productMap = await this.resolveProducts(
        tx,
        businessId,
        effectiveItems.map((i) => i.productId),
      );

      const taxType = determineGstType(
        business.stateCode,
        customer.stateCode,
        input.gstType ??
          (sourceQuotation ? (sourceQuotation.gstType as GstType) : undefined),
      );

      const effectiveInvoiceDiscount =
        input.invoiceDiscount !== undefined
          ? input.invoiceDiscount
          : sourceQuotation
            ? sourceQuotation.invoiceDiscount
            : '0.00';

      const totals = computeDocumentTotals({
        items: effectiveItems.map((item) => {
          const product = productMap.get(item.productId)!;
          return {
            quantity: item.quantity,
            unitPrice: item.unitPrice ?? product.salePrice,
            discountAmount: item.discountAmount,
            taxRate: item.taxRate ?? product.taxRate,
          };
        }),
        invoiceDiscount: effectiveInvoiceDiscount,
        taxType,
        applyRoundOff: input.applyRoundOff,
      });

      const now = new Date();
      const issuedAt = input.issuedAt ? new Date(input.issuedAt) : now;
      const validUntil =
        input.validUntil !== undefined
          ? input.validUntil
            ? new Date(input.validUntil)
            : null
          : sourceQuotation?.validUntil ?? null;

      const proformaNumber = await this.nextDocumentNumber(
        tx,
        businessId,
        branch.id,
        'PI',
        issuedAt,
      );

      const created = await tx.proformaInvoice.create({
        data: {
          businessId,
          branchId: branch.id,
          customerId: customer.id,
          quotationId: sourceQuotation?.id ?? null,
          proformaNumber,
          status: input.status ?? 'ISSUED',
          issuedAt,
          validUntil,
          gstType: totals.taxType,
          subtotal: totals.subtotal,
          itemDiscountTotal: totals.itemDiscountTotal,
          invoiceDiscount: totals.invoiceDiscount,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          cgstAmount: totals.cgstAmount,
          sgstAmount: totals.sgstAmount,
          igstAmount: totals.igstAmount,
          taxAmount: totals.taxAmount,
          roundOff: totals.roundOff,
          totalAmount: totals.grandTotal,
          notes:
            input.notes !== undefined
              ? input.notes
              : sourceQuotation?.notes ?? null,
          termsAndConditions:
            input.termsAndConditions !== undefined
              ? input.termsAndConditions
              : sourceQuotation?.termsAndConditions ?? null,
          createdByUserId: actorUserId,
          items: {
            create: effectiveItems.map((item, idx) => {
              const product = productMap.get(item.productId)!;
              const computed = totals.items[idx];
              return {
                businessId,
                productId: product.id,
                description: item.description ?? product.name,
                quantity: computed.quantity,
                unitPrice: computed.unitPrice,
                discountAmount: computed.lineDiscount,
                taxRate: computed.taxRate,
                taxAmount: computed.taxAmount,
                lineTotal: computed.lineTotal,
              };
            }),
          },
        },
        include: PROFORMA_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PROFORMA_CREATED',
          entityType: 'ProformaInvoice',
          entityId: created.id,
          payload: {
            proformaNumber: created.proformaNumber,
            quotationId: created.quotationId,
            status: created.status,
            totalAmount: formatMoney(created.totalAmount),
          },
        },
      });

      return serializeProformaDetail(created);
    });
  }

  async listProformas(businessId: string, query: ListProformasQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.ProformaInvoiceWhereInput = {
      businessId,
    };

    if (query.status) {
      where.status = query.status;
    }
    if (query.branchId) {
      where.branchId = query.branchId;
    }
    if (query.customerId) {
      where.customerId = query.customerId;
    }
    if (query.quotationId) {
      where.quotationId = query.quotationId;
    }
    if (query.fromDate || query.toDate) {
      where.issuedAt = {};
      if (query.fromDate) {
        where.issuedAt.gte = new Date(query.fromDate);
      }
      if (query.toDate) {
        where.issuedAt.lte = parseToDateFilter(query.toDate);
      }
    }
    if (query.search) {
      where.OR = [
        { proformaNumber: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
        {
          customer: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, records] = await Promise.all([
      this.prisma.proformaInvoice.count({ where }),
      this.prisma.proformaInvoice.findMany({
        where,
        orderBy: [{ issuedAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          branch: { select: BRANCH_SUMMARY_SELECT },
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
            },
          },
          quotation: {
            select: {
              id: true,
              quotationNumber: true,
              status: true,
            },
          },
          _count: {
            select: { items: true },
          },
        },
      }),
    ]);

    return {
      items: records.map((p) => ({
        id: p.id,
        businessId: p.businessId,
        branchId: p.branchId,
        customerId: p.customerId,
        quotationId: p.quotationId,
        quotation: p.quotation,
        proformaNumber: p.proformaNumber,
        status: p.status,
        issuedAt: p.issuedAt,
        validUntil: p.validUntil,
        gstType: p.gstType as GstType,
        subtotal: formatMoney(p.subtotal),
        discountAmount: formatMoney(p.discountAmount),
        taxAmount: formatMoney(p.taxAmount),
        roundOff: formatMoney(p.roundOff),
        totalAmount: formatMoney(p.totalAmount),
        notes: p.notes,
        itemCount: p._count.items,
        customer: p.customer,
        branch: p.branch,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getProforma(businessId: string, id: string) {
    const record = await this.prisma.proformaInvoice.findFirst({
      where: { id, businessId },
      include: PROFORMA_DETAIL_INCLUDE,
    });
    if (!record) {
      throw new NotFoundException('Proforma invoice not found');
    }
    return serializeProformaDetail(record);
  }

  async updateProforma(
    businessId: string,
    actorUserId: string,
    id: string,
    input: UpdateProformaInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.proformaInvoice.findFirst({
        where: { id, businessId },
        include: {
          business: { select: BUSINESS_SUMMARY_SELECT },
          items: true,
        },
      });

      if (!existing) {
        throw new NotFoundException('Proforma invoice not found');
      }
      if (existing.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cancelled proforma invoice cannot be edited',
        );
      }

      const { branch } = await this.resolveBranchAndWarehouse(
        tx,
        businessId,
        input.branchId ?? existing.branchId,
        null,
        false,
      );

      const customer =
        input.customerId !== undefined
          ? await this.resolveCustomer(
              tx,
              businessId,
              branch.id,
              input.customerId,
            )
          : await tx.party.findUniqueOrThrow({
              where: { id: existing.customerId },
            });

      const effectiveItems = input.items
        ? input.items
        : existing.items.map((item) => ({
            productId: item.productId,
            quantity: formatQty(item.quantity),
            unitPrice: formatMoney(item.unitPrice),
            discountAmount: formatMoney(item.discountAmount),
            taxRate: formatMoney(item.taxRate),
            description: item.description,
          }));

      const productMap = await this.resolveProducts(
        tx,
        businessId,
        effectiveItems.map((i) => i.productId),
      );

      const taxType = determineGstType(
        existing.business.stateCode,
        customer.stateCode,
        input.gstType ?? (existing.gstType as GstType),
      );

      const applyRoundOff =
        input.applyRoundOff !== undefined
          ? input.applyRoundOff
          : !new Prisma.Decimal(existing.roundOff).eq(ZERO);

      const totals = computeDocumentTotals({
        items: effectiveItems.map((item) => {
          const product = productMap.get(item.productId)!;
          return {
            quantity: item.quantity,
            unitPrice: item.unitPrice ?? product.salePrice,
            discountAmount: item.discountAmount,
            taxRate: item.taxRate ?? product.taxRate,
          };
        }),
        invoiceDiscount:
          input.invoiceDiscount !== undefined
            ? input.invoiceDiscount
            : existing.invoiceDiscount,
        taxType,
        applyRoundOff,
      });

      if (input.items) {
        await tx.proformaInvoiceItem.deleteMany({
          where: { proformaId: existing.id, businessId },
        });
      }

      const updated = await tx.proformaInvoice.update({
        where: { id: existing.id },
        data: {
          branchId: branch.id,
          customerId: customer.id,
          validUntil:
            input.validUntil !== undefined
              ? input.validUntil
                ? new Date(input.validUntil)
                : null
              : existing.validUntil,
          gstType: totals.taxType,
          subtotal: totals.subtotal,
          itemDiscountTotal: totals.itemDiscountTotal,
          invoiceDiscount: totals.invoiceDiscount,
          discountAmount: totals.discountAmount,
          taxableAmount: totals.taxableAmount,
          cgstAmount: totals.cgstAmount,
          sgstAmount: totals.sgstAmount,
          igstAmount: totals.igstAmount,
          taxAmount: totals.taxAmount,
          roundOff: totals.roundOff,
          totalAmount: totals.grandTotal,
          notes: input.notes !== undefined ? input.notes : existing.notes,
          termsAndConditions:
            input.termsAndConditions !== undefined
              ? input.termsAndConditions
              : existing.termsAndConditions,
          ...(input.items
            ? {
                items: {
                  create: effectiveItems.map((item, idx) => {
                    const product = productMap.get(item.productId)!;
                    const computed = totals.items[idx];
                    return {
                      businessId,
                      productId: product.id,
                      description: item.description ?? product.name,
                      quantity: computed.quantity,
                      unitPrice: computed.unitPrice,
                      discountAmount: computed.lineDiscount,
                      taxRate: computed.taxRate,
                      taxAmount: computed.taxAmount,
                      lineTotal: computed.lineTotal,
                    };
                  }),
                },
              }
            : {}),
        },
        include: PROFORMA_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PROFORMA_UPDATED',
          entityType: 'ProformaInvoice',
          entityId: updated.id,
          payload: {
            proformaNumber: updated.proformaNumber,
            totalAmount: formatMoney(updated.totalAmount),
          },
        },
      });

      return serializeProformaDetail(updated);
    });
  }

  async updateProformaStatus(
    businessId: string,
    actorUserId: string,
    id: string,
    input: UpdateProformaStatusInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.proformaInvoice.findFirst({
        where: { id, businessId },
      });
      if (!existing) {
        throw new NotFoundException('Proforma invoice not found');
      }
      if (existing.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cannot change status of a cancelled proforma invoice',
        );
      }

      const nextStatus: ProformaStatus = input.status;
      const updated = await tx.proformaInvoice.update({
        where: { id: existing.id },
        data: { status: nextStatus },
        include: PROFORMA_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PROFORMA_STATUS_UPDATED',
          entityType: 'ProformaInvoice',
          entityId: existing.id,
          payload: {
            proformaNumber: existing.proformaNumber,
            previousStatus: existing.status,
            newStatus: nextStatus,
          },
        },
      });

      return serializeProformaDetail(updated);
    });
  }

  // =========================================================================
  // DELIVERY CHALLANS
  // =========================================================================

  async createChallan(
    businessId: string,
    actorUserId: string,
    input: CreateChallanInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      let sourceQuotation: (Quotation & { items: QuotationItem[] }) | null =
        null;
      let sourceInvoice: {
        id: string;
        branchId: string;
        warehouseId: string | null;
        customerId: string;
        status: string;
        items: Array<{
          productId: string;
          description: string | null;
          quantity: Prisma.Decimal;
          unitPrice: Prisma.Decimal;
          taxRate: Prisma.Decimal;
        }>;
      } | null = null;

      if (input.quotationId) {
        sourceQuotation = await tx.quotation.findFirst({
          where: { id: input.quotationId, businessId },
          include: { items: true },
        });
        if (!sourceQuotation) {
          throw new NotFoundException('Source quotation not found');
        }
        if (
          sourceQuotation.status !== 'ACCEPTED' &&
          sourceQuotation.status !== 'CONVERTED'
        ) {
          throw new BadRequestException(
            `Delivery challan can only be created from an ACCEPTED or CONVERTED quotation (current status: ${sourceQuotation.status})`,
          );
        }
      }

      if (input.salesInvoiceId) {
        sourceInvoice = await tx.salesInvoice.findFirst({
          where: { id: input.salesInvoiceId, businessId },
          select: {
            id: true,
            branchId: true,
            warehouseId: true,
            customerId: true,
            status: true,
            items: {
              select: {
                productId: true,
                description: true,
                quantity: true,
                unitPrice: true,
                taxRate: true,
              },
            },
          },
        });
        if (!sourceInvoice) {
          throw new NotFoundException('Source sales invoice not found');
        }
        if (sourceInvoice.status === 'CANCELLED') {
          throw new BadRequestException(
            'Cannot create delivery challan from a cancelled sales invoice',
          );
        }
      }

      const { branch, warehouse } = await this.resolveBranchAndWarehouse(
        tx,
        businessId,
        input.branchId ?? sourceQuotation?.branchId ?? sourceInvoice?.branchId,
        input.warehouseId ??
          sourceQuotation?.warehouseId ??
          sourceInvoice?.warehouseId,
        input.affectInventory,
      );

      const customer = await this.resolveCustomer(
        tx,
        businessId,
        branch.id,
        input.customerId ??
          sourceQuotation?.customerId ??
          sourceInvoice?.customerId,
      );

      const rawItems =
        input.items && input.items.length > 0
          ? input.items
          : sourceQuotation
            ? sourceQuotation.items.map((i) => ({
                productId: i.productId,
                orderedQuantity: formatQty(i.quantity),
                unitPrice: formatMoney(i.unitPrice),
                taxRate: formatMoney(i.taxRate),
                description: i.description,
              }))
            : (sourceInvoice?.items ?? []).map((i) => ({
                productId: i.productId,
                orderedQuantity: formatQty(i.quantity),
                unitPrice: formatMoney(i.unitPrice),
                taxRate: formatMoney(i.taxRate),
                description: i.description,
              }));

      if (rawItems.length === 0) {
        throw new BadRequestException('At least one challan item is required');
      }

      const productMap = await this.resolveProducts(
        tx,
        businessId,
        rawItems.map((i) => i.productId),
      );

      const now = new Date();
      const challanDate = input.challanDate ? new Date(input.challanDate) : now;
      const challanNumber = await this.nextDocumentNumber(
        tx,
        businessId,
        branch.id,
        'DC',
        challanDate,
      );

      const created = await tx.deliveryChallan.create({
        data: {
          businessId,
          branchId: branch.id,
          warehouseId: warehouse?.id ?? null,
          customerId: customer.id,
          quotationId: sourceQuotation?.id ?? null,
          salesInvoiceId: sourceInvoice?.id ?? null,
          challanNumber,
          status: 'PENDING',
          reason: input.reason ?? 'SALES_DELIVERY',
          challanDate,
          deliveryAddress: input.deliveryAddress ?? customer.address ?? null,
          transportMode: input.transportMode ?? null,
          vehicleNumber: input.vehicleNumber ?? null,
          transporterName: input.transporterName ?? null,
          lrNumber: input.lrNumber ?? null,
          affectInventory: input.affectInventory ?? false,
          notes: input.notes ?? null,
          termsAndConditions: input.termsAndConditions ?? null,
          createdByUserId: actorUserId,
          items: {
            create: rawItems.map((item) => {
              const product = productMap.get(item.productId)!;
              const qty = new Prisma.Decimal(item.orderedQuantity).toDecimalPlaces(
                3,
                Prisma.Decimal.ROUND_HALF_UP,
              );
              const unitPrice = new Prisma.Decimal(
                item.unitPrice ?? product.salePrice,
              ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              const taxRate = new Prisma.Decimal(
                item.taxRate ?? product.taxRate,
              ).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              const base = qty
                .mul(unitPrice)
                .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              const tax = base
                .mul(taxRate)
                .div(100)
                .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
              const lineTotal = base
                .add(tax)
                .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

              return {
                businessId,
                productId: product.id,
                description: item.description ?? product.name,
                orderedQuantity: qty,
                deliveredQuantity: ZERO,
                unitPrice,
                taxRate,
                lineTotal,
              };
            }),
          },
        },
        include: CHALLAN_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CHALLAN_CREATED',
          entityType: 'DeliveryChallan',
          entityId: created.id,
          payload: {
            challanNumber: created.challanNumber,
            reason: created.reason,
            affectInventory: created.affectInventory,
            quotationId: created.quotationId,
            salesInvoiceId: created.salesInvoiceId,
          },
        },
      });

      return serializeChallanDetail(created);
    });
  }

  async listChallans(businessId: string, query: ListChallansQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.DeliveryChallanWhereInput = {
      businessId,
    };

    if (query.status) {
      where.status = query.status;
    }
    if (query.reason) {
      where.reason = query.reason;
    }
    if (query.branchId) {
      where.branchId = query.branchId;
    }
    if (query.customerId) {
      where.customerId = query.customerId;
    }
    if (query.quotationId) {
      where.quotationId = query.quotationId;
    }
    if (query.salesInvoiceId) {
      where.salesInvoiceId = query.salesInvoiceId;
    }
    if (query.fromDate || query.toDate) {
      where.challanDate = {};
      if (query.fromDate) {
        where.challanDate.gte = new Date(query.fromDate);
      }
      if (query.toDate) {
        where.challanDate.lte = parseToDateFilter(query.toDate);
      }
    }
    if (query.search) {
      where.OR = [
        { challanNumber: { contains: query.search, mode: 'insensitive' } },
        { vehicleNumber: { contains: query.search, mode: 'insensitive' } },
        { transporterName: { contains: query.search, mode: 'insensitive' } },
        { lrNumber: { contains: query.search, mode: 'insensitive' } },
        {
          customer: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [total, records] = await Promise.all([
      this.prisma.deliveryChallan.count({ where }),
      this.prisma.deliveryChallan.findMany({
        where,
        orderBy: [{ challanDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          branch: { select: BRANCH_SUMMARY_SELECT },
          warehouse: { select: WAREHOUSE_SUMMARY_SELECT },
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
            },
          },
          quotation: {
            select: {
              id: true,
              quotationNumber: true,
              status: true,
            },
          },
          salesInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
              status: true,
            },
          },
          _count: {
            select: { items: true, dispatches: true },
          },
        },
      }),
    ]);

    return {
      items: records.map((c) => ({
        id: c.id,
        businessId: c.businessId,
        branchId: c.branchId,
        warehouseId: c.warehouseId,
        customerId: c.customerId,
        quotationId: c.quotationId,
        quotation: c.quotation,
        salesInvoiceId: c.salesInvoiceId,
        salesInvoice: c.salesInvoice,
        challanNumber: c.challanNumber,
        status: c.status,
        reason: c.reason,
        challanDate: c.challanDate,
        vehicleNumber: c.vehicleNumber,
        transporterName: c.transporterName,
        lrNumber: c.lrNumber,
        affectInventory: c.affectInventory,
        itemCount: c._count.items,
        dispatchCount: c._count.dispatches,
        customer: c.customer,
        branch: c.branch,
        warehouse: c.warehouse,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getChallan(businessId: string, id: string) {
    const record = await this.prisma.deliveryChallan.findFirst({
      where: { id, businessId },
      include: CHALLAN_DETAIL_INCLUDE,
    });
    if (!record) {
      throw new NotFoundException('Delivery challan not found');
    }
    return serializeChallanDetail(record);
  }

  async recordChallanDelivery(
    businessId: string,
    actorUserId: string,
    id: string,
    input: RecordChallanDeliveryInput,
    headerIdempotencyKey?: string,
  ) {
    const resolvedIdempotencyKey =
      headerIdempotencyKey?.trim() || input.idempotencyKey?.trim() || null;

    const serialized = await this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "DeliveryChallan"
        WHERE id = ${id} AND "businessId" = ${businessId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Delivery challan not found');
      }

      const challan = await tx.deliveryChallan.findFirst({
        where: { id, businessId },
        include: CHALLAN_DETAIL_INCLUDE,
      });

      if (!challan) {
        throw new NotFoundException('Delivery challan not found');
      }

      if (resolvedIdempotencyKey) {
        const existingDispatch = await tx.deliveryChallanDispatch.findUnique({
          where: {
            challanId_idempotencyKey: {
              challanId: challan.id,
              idempotencyKey: resolvedIdempotencyKey,
            },
          },
        });
        if (existingDispatch) {
          return serializeChallanDetail(challan);
        }
      }

      if (challan.status === 'CANCELLED') {
        throw new BadRequestException(
          'Cannot record delivery on a cancelled delivery challan',
        );
      }

      if (challan.status === 'DELIVERED') {
        throw new BadRequestException(
          'Delivery challan is already fully delivered',
        );
      }

      const itemById = new Map(challan.items.map((i) => [i.id, i]));
      const requestedByItemId = new Map<string, Prisma.Decimal>();

      for (const line of input.items) {
        if (!itemById.has(line.challanItemId)) {
          throw new BadRequestException(
            `Challan item ${line.challanItemId} does not belong to this challan`,
          );
        }
        const qty = new Prisma.Decimal(line.quantity).toDecimalPlaces(
          3,
          Prisma.Decimal.ROUND_HALF_UP,
        );
        if (qty.lte(ZERO)) {
          throw new BadRequestException(
            'Delivery quantity must be greater than zero',
          );
        }
        const prev = requestedByItemId.get(line.challanItemId) ?? ZERO;
        requestedByItemId.set(line.challanItemId, prev.add(qty));
      }

      // Validate no over-delivery
      for (const [challanItemId, qty] of requestedByItemId.entries()) {
        const item = itemById.get(challanItemId)!;
        const ordered = new Prisma.Decimal(item.orderedQuantity);
        const alreadyDelivered = new Prisma.Decimal(item.deliveredQuantity);
        const nextDelivered = alreadyDelivered.add(qty);
        if (nextDelivered.gt(ordered)) {
          throw new BadRequestException(
            `Over-delivery rejected for ${item.product.name} (${item.product.sku}). Ordered: ${formatQty(ordered)}, already delivered: ${formatQty(alreadyDelivered)}, requested: ${formatQty(qty)}`,
          );
        }
      }

      // If affectInventory is enabled, validate & deduct stock
      if (challan.affectInventory) {
        const { warehouse } = await this.resolveBranchAndWarehouse(
          tx,
          businessId,
          challan.branchId,
          challan.warehouseId,
          true,
        );
        const targetWarehouseId = warehouse!.id;

        const negativeStockFlag = await tx.featureFlag.findUnique({
          where: {
            businessId_key: {
              businessId,
              key: 'allow_negative_stock',
            },
          },
        });
        const allowNegativeStock = Boolean(negativeStockFlag?.enabled);

        const requestedByProduct = new Map<string, Prisma.Decimal>();
        for (const [challanItemId, qty] of requestedByItemId.entries()) {
          const item = itemById.get(challanItemId)!;
          const prev = requestedByProduct.get(item.productId) ?? ZERO;
          requestedByProduct.set(item.productId, prev.add(qty));
        }

        const productIds = Array.from(requestedByProduct.keys());
        const products = await tx.product.findMany({
          where: { businessId, id: { in: productIds } },
        });
        const productMap = new Map(products.map((p) => [p.id, p]));

        const warehouseBalances = await tx.inventoryBalance.findMany({
          where: {
            businessId,
            warehouseId: targetWarehouseId,
            productId: { in: productIds },
          },
          orderBy: { batchNumber: 'asc' },
        });

        const balancesByProduct = new Map<string, typeof warehouseBalances>();
        for (const bal of warehouseBalances) {
          const list = balancesByProduct.get(bal.productId) ?? [];
          list.push(bal);
          balancesByProduct.set(bal.productId, list);
        }

        const seedFromProductStock = new Map<string, Prisma.Decimal>();

        for (const [productId, requestedQty] of requestedByProduct.entries()) {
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
              `Insufficient stock for ${product.name} (${product.sku}). Available: ${formatQty(availableStock)}, requested: ${formatQty(requestedQty)}`,
            );
          }
        }

        for (const [productId, requestedQty] of requestedByProduct.entries()) {
          const product = productMap.get(productId)!;
          const balances = balancesByProduct.get(productId) ?? [];

          if (balances.length === 0) {
            const initialQty = seedFromProductStock.get(productId) ?? ZERO;
            const nextQty = initialQty.sub(requestedQty);
            await tx.inventoryBalance.upsert({
              where: {
                warehouseId_productId_batchNumber: {
                  warehouseId: targetWarehouseId,
                  productId,
                  batchNumber: 'DEFAULT',
                },
              },
              create: {
                businessId,
                warehouseId: targetWarehouseId,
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
              const deduction = balQty.gt(ZERO)
                ? Prisma.Decimal.min(balQty, remaining)
                : ZERO;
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
                data: { quantity: { decrement: remaining } },
              });
            }
          }

          await tx.inventoryMovement.create({
            data: {
              businessId,
              branchId: challan.branchId,
              warehouseId: targetWarehouseId,
              productId,
              batchNumber: 'DEFAULT',
              movementType: 'OUT',
              quantityDelta: requestedQty.neg(),
              isSaleable: true,
              costPriceSnapshot: product.purchasePrice,
              referenceType: 'DELIVERY_CHALLAN',
              referenceId: challan.id,
              notes: `Delivery challan dispatch ${challan.challanNumber}`,
              createdByUserId: actorUserId,
            },
          });

          await this.recalculateProductStock(tx, businessId, productId);
        }
      }

      // Update deliveredQuantity on each affected item
      const dispatchSnapshot: Array<{
        challanItemId: string;
        productId: string;
        productName: string;
        quantity: string;
      }> = [];

      for (const [challanItemId, qty] of requestedByItemId.entries()) {
        const item = itemById.get(challanItemId)!;
        await tx.deliveryChallanItem.update({
          where: { id: challanItemId },
          data: {
            deliveredQuantity: { increment: qty },
          },
        });
        dispatchSnapshot.push({
          challanItemId,
          productId: item.productId,
          productName: item.product.name,
          quantity: formatQty(qty),
        });
      }

      const now = new Date();
      const dispatchedAt = input.dispatchedAt
        ? new Date(input.dispatchedAt)
        : now;

      await tx.deliveryChallanDispatch.create({
        data: {
          businessId,
          challanId: challan.id,
          idempotencyKey: resolvedIdempotencyKey,
          dispatchedAt,
          itemsSnapshot: dispatchSnapshot as unknown as Prisma.InputJsonValue,
          notes: input.notes ?? null,
          dispatchedByUserId: actorUserId,
        },
      });

      const allDelivered = challan.items.every((item) => {
        const added = requestedByItemId.get(item.id) ?? ZERO;
        const nextDelivered = new Prisma.Decimal(item.deliveredQuantity).add(
          added,
        );
        return nextDelivered.gte(new Prisma.Decimal(item.orderedQuantity));
      });

      const nextStatus: DeliveryChallan['status'] = allDelivered
        ? 'DELIVERED'
        : 'PARTIALLY_DELIVERED';

      const updated = await tx.deliveryChallan.update({
        where: { id: challan.id },
        data: { status: nextStatus },
        include: CHALLAN_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CHALLAN_DELIVERY_RECORDED',
          entityType: 'DeliveryChallan',
          entityId: challan.id,
          payload: {
            challanNumber: challan.challanNumber,
            status: nextStatus,
            affectInventory: challan.affectInventory,
            idempotencyKey: resolvedIdempotencyKey,
            items: dispatchSnapshot,
          },
        },
      });

      return serializeChallanDetail(updated);
    });

    if (this.notificationsService) {
      try {
        await this.notificationsService.enqueueEvent({
          businessId,
          branchId: serialized.branchId,
          recipientUserId: actorUserId,
          channel: 'IN_APP',
          eventType: 'CHALLAN_UPDATED',
          templateCode: 'CHALLAN_UPDATED',
          notificationType: 'INFO',
          category: 'SALES_DOCUMENTS',
          subject: `Delivery Challan ${serialized.challanNumber} is ${serialized.status}`,
          body: `Delivery challan ${serialized.challanNumber} for ${serialized.customer.name} has been updated to status ${serialized.status}.`,
          variables: {
            challanNumber: serialized.challanNumber,
            customerName: serialized.customer.name,
            status: serialized.status,
          },
          actionUrl: `/sales/challans/${serialized.id}`,
          entityType: 'DeliveryChallan',
          entityId: serialized.id,
          idempotencyKey: `challan-updated-${serialized.id}-${serialized.status}-${serialized.dispatches.length}`,
          createdByUserId: actorUserId,
        });
        await this.notificationsService.processPendingOutbox({
          businessId,
          limit: 5,
        });
      } catch {
        // Non-blocking
      }
    }

    return serialized;
  }

  async cancelChallan(
    businessId: string,
    actorUserId: string,
    id: string,
    input: CancelChallanInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "DeliveryChallan"
        WHERE id = ${id} AND "businessId" = ${businessId}
        FOR UPDATE
      `;

      if (lockedRows.length === 0) {
        throw new NotFoundException('Delivery challan not found');
      }

      const challan = await tx.deliveryChallan.findFirst({
        where: { id, businessId },
        include: {
          items: {
            include: { product: true },
          },
        },
      });

      if (!challan) {
        throw new NotFoundException('Delivery challan not found');
      }

      if (challan.status === 'CANCELLED') {
        throw new ConflictException('Delivery challan is already cancelled');
      }

      if (challan.affectInventory) {
        const deliveredByProduct = new Map<
          string,
          { qty: Prisma.Decimal; costPrice: Prisma.Decimal }
        >();
        for (const item of challan.items) {
          const deliveredQty = new Prisma.Decimal(item.deliveredQuantity);
          if (deliveredQty.gt(ZERO)) {
            const prev = deliveredByProduct.get(item.productId);
            deliveredByProduct.set(item.productId, {
              qty: (prev?.qty ?? ZERO).add(deliveredQty),
              costPrice: new Prisma.Decimal(item.product.purchasePrice),
            });
          }
        }

        if (deliveredByProduct.size > 0) {
          const { warehouse } = await this.resolveBranchAndWarehouse(
            tx,
            businessId,
            challan.branchId,
            challan.warehouseId,
            true,
          );
          const targetWarehouseId = warehouse!.id;

          for (const [productId, info] of deliveredByProduct.entries()) {
            await tx.inventoryBalance.upsert({
              where: {
                warehouseId_productId_batchNumber: {
                  warehouseId: targetWarehouseId,
                  productId,
                  batchNumber: 'DEFAULT',
                },
              },
              create: {
                businessId,
                warehouseId: targetWarehouseId,
                productId,
                batchNumber: 'DEFAULT',
                quantity: info.qty,
              },
              update: {
                quantity: { increment: info.qty },
              },
            });

            await tx.inventoryMovement.create({
              data: {
                businessId,
                branchId: challan.branchId,
                warehouseId: targetWarehouseId,
                productId,
                batchNumber: 'DEFAULT',
                movementType: 'IN',
                quantityDelta: info.qty,
                isSaleable: true,
                costPriceSnapshot: info.costPrice,
                referenceType: 'DELIVERY_CHALLAN',
                referenceId: challan.id,
                notes: `Delivery challan cancellation reversal (${challan.challanNumber}): ${input.reason}`,
                createdByUserId: actorUserId,
              },
            });

            await this.recalculateProductStock(tx, businessId, productId);
          }
        }
      }

      const now = new Date();
      const updated = await tx.deliveryChallan.update({
        where: { id: challan.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancellationReason: input.reason,
        },
        include: CHALLAN_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CHALLAN_CANCELLED',
          entityType: 'DeliveryChallan',
          entityId: challan.id,
          payload: {
            challanNumber: challan.challanNumber,
            previousStatus: challan.status,
            affectInventory: challan.affectInventory,
            reason: input.reason,
          },
        },
      });

      return serializeChallanDetail(updated);
    });
  }
}
