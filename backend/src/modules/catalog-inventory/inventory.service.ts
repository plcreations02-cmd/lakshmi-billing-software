import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditLog,
  InventoryBalance,
  Prisma,
  Product,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  AdjustStockInput,
  CreateProductInput,
  ListProductsQuery,
  UpdateProductInput,
} from './inventory.schemas';

const EXPIRING_SOON_DAYS = 30;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

type WarehouseSummary = {
  id: string;
  code: string;
  name: string;
  branchId: string;
  isDefault: boolean;
};

type BalanceWithWarehouse = InventoryBalance & {
  warehouse?: WarehouseSummary;
};

type ProductWithRelations = Product & {
  inventoryBalances?: BalanceWithWarehouse[];
  _count?: {
    salesInvoiceItems: number;
    purchaseBillItems: number;
  };
};

type AuditLogWithActor = AuditLog & {
  actorUser?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
};

export interface SerializedInventoryBalance {
  id: string;
  businessId: string;
  warehouseId: string;
  productId: string;
  batchNumber: string;
  quantity: string;
  expiryDate: Date | null;
  updatedAt: Date;
  warehouse?: WarehouseSummary;
}

export interface SerializedProduct {
  id: string;
  businessId: string;
  sku: string;
  name: string;
  category: string | null;
  hsnCode: string | null;
  unit: string;
  salePrice: string;
  purchasePrice: string;
  taxRate: string;
  stockQty: string;
  reorderLevel: string;
  expiryDate: Date | null;
  isActive: boolean;
  isLowStock: boolean;
  isExpiringSoon: boolean;
  createdAt: Date;
  updatedAt: Date;
  inventoryBalances?: SerializedInventoryBalance[];
  _count?: {
    salesInvoiceItems: number;
    purchaseBillItems: number;
  };
  auditLogs?: AuditLogWithActor[];
}

function formatMoney(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function formatQuantity(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(3);
}

function computeIsLowStock(product: Pick<Product, 'stockQty' | 'reorderLevel'>): boolean {
  return new Prisma.Decimal(product.stockQty).lte(
    new Prisma.Decimal(product.reorderLevel),
  );
}

function computeIsExpiringSoon(
  product: Pick<Product, 'expiryDate'>,
  balances: BalanceWithWarehouse[] | undefined,
  cutoff: Date,
): boolean {
  if (product.expiryDate && product.expiryDate <= cutoff) {
    return true;
  }
  if (!balances || balances.length === 0) {
    return false;
  }
  return balances.some(
    (balance) =>
      balance.expiryDate !== null &&
      new Prisma.Decimal(balance.quantity).gt(0) &&
      balance.expiryDate <= cutoff,
  );
}

function serializeBalance(
  balance: BalanceWithWarehouse,
): SerializedInventoryBalance {
  const serialized: SerializedInventoryBalance = {
    id: balance.id,
    businessId: balance.businessId,
    warehouseId: balance.warehouseId,
    productId: balance.productId,
    batchNumber: balance.batchNumber,
    quantity: formatQuantity(balance.quantity),
    expiryDate: balance.expiryDate,
    updatedAt: balance.updatedAt,
  };

  if (balance.warehouse) {
    serialized.warehouse = balance.warehouse;
  }

  return serialized;
}

function serializeProduct(
  product: ProductWithRelations,
  expiryCutoff: Date,
  auditLogs?: AuditLogWithActor[],
): SerializedProduct {
  const serialized: SerializedProduct = {
    id: product.id,
    businessId: product.businessId,
    sku: product.sku,
    name: product.name,
    category: product.category,
    hsnCode: product.hsnCode,
    unit: product.unit,
    salePrice: formatMoney(product.salePrice),
    purchasePrice: formatMoney(product.purchasePrice),
    taxRate: formatMoney(product.taxRate),
    stockQty: formatQuantity(product.stockQty),
    reorderLevel: formatQuantity(product.reorderLevel),
    expiryDate: product.expiryDate,
    isActive: product.isActive,
    isLowStock: computeIsLowStock(product),
    isExpiringSoon: computeIsExpiringSoon(
      product,
      product.inventoryBalances,
      expiryCutoff,
    ),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };

  if (product.inventoryBalances) {
    serialized.inventoryBalances =
      product.inventoryBalances.map(serializeBalance);
  }

  if (product._count) {
    serialized._count = product._count;
  }

  if (auditLogs) {
    serialized.auditLogs = auditLogs;
  }

  return serialized;
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  private getExpiryCutoff(now = new Date()): Date {
    return new Date(now.getTime() + EXPIRING_SOON_DAYS * MS_PER_DAY);
  }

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

  private async verifyWarehouseOwnership(
    businessId: string,
    warehouseId: string,
    branchId?: string,
  ): Promise<{ id: string; branchId: string }> {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, businessId },
      select: { id: true, branchId: true },
    });

    if (!warehouse) {
      throw new ForbiddenException('Access denied for target warehouse');
    }

    if (branchId && warehouse.branchId !== branchId) {
      throw new ForbiddenException(
        'Target warehouse does not belong to target branch',
      );
    }

    return warehouse;
  }

  private async resolveWarehouseId(
    businessId: string,
    warehouseId?: string | null,
  ): Promise<string> {
    if (warehouseId) {
      const verified = await this.verifyWarehouseOwnership(
        businessId,
        warehouseId,
      );
      return verified.id;
    }

    const defaultWarehouse = await this.prisma.warehouse.findFirst({
      where: { businessId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });

    if (!defaultWarehouse) {
      throw new BadRequestException('No active warehouse found for business');
    }

    return defaultWarehouse.id;
  }

  async listWarehouses(businessId: string, branchId?: string) {
    if (branchId) {
      await this.verifyBranchOwnership(businessId, branchId);
    }

    return this.prisma.warehouse.findMany({
      where: {
        businessId,
        isActive: true,
        ...(branchId ? { branchId } : {}),
      },
      include: {
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  async listProducts(businessId: string, query: ListProductsQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    if (query.warehouseId) {
      await this.verifyWarehouseOwnership(
        businessId,
        query.warehouseId,
        query.branchId,
      );
    }

    const where: Prisma.ProductWhereInput = {
      businessId,
    };

    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    if (query.category) {
      where.category = query.category;
    }

    if (query.search) {
      where.OR = [
        { sku: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
        { category: { contains: query.search, mode: 'insensitive' } },
        { hsnCode: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const balanceWhere: Prisma.InventoryBalanceWhereInput | undefined =
      query.warehouseId
        ? { warehouseId: query.warehouseId }
        : query.branchId
          ? { warehouse: { branchId: query.branchId } }
          : undefined;

    const include: Prisma.ProductInclude = {
      inventoryBalances: {
        ...(balanceWhere ? { where: balanceWhere } : {}),
        include: {
          warehouse: {
            select: {
              id: true,
              code: true,
              name: true,
              branchId: true,
              isDefault: true,
            },
          },
        },
        orderBy: { batchNumber: 'asc' },
      },
    };

    const categoriesPromise = this.prisma.product.findMany({
      where: {
        businessId,
        category: { not: null },
      },
      select: { category: true },
      distinct: ['category'],
      orderBy: { category: 'asc' },
    });

    const expiryCutoff = this.getExpiryCutoff();
    const needsComputedFilter =
      query.lowStock !== undefined || query.expiringSoon !== undefined;

    if (needsComputedFilter) {
      const [allMatching, categoryRows] = await Promise.all([
        this.prisma.product.findMany({
          where,
          include,
          orderBy: [{ name: 'asc' }, { createdAt: 'desc' }],
        }),
        categoriesPromise,
      ]);

      const serialized = allMatching
        .map((product) => serializeProduct(product, expiryCutoff))
        .filter((item) => {
          if (
            query.lowStock !== undefined &&
            item.isLowStock !== query.lowStock
          ) {
            return false;
          }
          if (
            query.expiringSoon !== undefined &&
            item.isExpiringSoon !== query.expiringSoon
          ) {
            return false;
          }
          return true;
        });

      const total = serialized.length;
      const skip = (query.page - 1) * query.limit;
      const items = serialized.slice(skip, skip + query.limit);

      return {
        items,
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
        categories: categoryRows
          .map((row) => row.category)
          .filter((cat): cat is string => Boolean(cat)),
      };
    }

    const skip = (query.page - 1) * query.limit;

    const [rows, total, categoryRows] = await Promise.all([
      this.prisma.product.findMany({
        where,
        skip,
        take: query.limit,
        include,
        orderBy: [{ name: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.product.count({ where }),
      categoriesPromise,
    ]);

    return {
      items: rows.map((product) => serializeProduct(product, expiryCutoff)),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
      categories: categoryRows
        .map((row) => row.category)
        .filter((cat): cat is string => Boolean(cat)),
    };
  }

  async getProduct(
    businessId: string,
    productId: string,
  ): Promise<SerializedProduct> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, businessId },
      include: {
        inventoryBalances: {
          include: {
            warehouse: {
              select: {
                id: true,
                code: true,
                name: true,
                branchId: true,
                isDefault: true,
              },
            },
          },
          orderBy: { batchNumber: 'asc' },
        },
        _count: {
          select: {
            salesInvoiceItems: true,
            purchaseBillItems: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const auditLogs = await this.prisma.auditLog.findMany({
      where: {
        businessId,
        entityType: 'Product',
        entityId: productId,
        action: {
          in: ['PRODUCT_CREATED', 'PRODUCT_UPDATED', 'STOCK_ADJUSTED'],
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: {
        actorUser: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
    });

    return serializeProduct(product, this.getExpiryCutoff(), auditLogs);
  }

  async createProduct(
    businessId: string,
    actorUserId: string,
    input: CreateProductInput,
  ): Promise<SerializedProduct> {
    const existingSku = await this.prisma.product.findFirst({
      where: { businessId, sku: input.sku },
      select: { id: true },
    });

    if (existingSku) {
      throw new ConflictException('A product with this SKU already exists');
    }

    const warehouseId = await this.resolveWarehouseId(
      businessId,
      input.warehouseId,
    );
    const parsedExpiry = input.expiryDate ? new Date(input.expiryDate) : null;

    const created = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          businessId,
          sku: input.sku,
          name: input.name,
          category: input.category ?? null,
          hsnCode: input.hsnCode ?? null,
          unit: input.unit,
          salePrice: input.salePrice,
          purchasePrice: input.purchasePrice,
          taxRate: input.taxRate,
          stockQty: input.stockQty,
          reorderLevel: input.reorderLevel,
          expiryDate: parsedExpiry,
          isActive: input.isActive,
        },
      });

      await tx.inventoryBalance.upsert({
        where: {
          warehouseId_productId_batchNumber: {
            warehouseId,
            productId: product.id,
            batchNumber: input.batchNumber,
          },
        },
        create: {
          businessId,
          warehouseId,
          productId: product.id,
          batchNumber: input.batchNumber,
          quantity: input.stockQty,
          expiryDate: parsedExpiry,
        },
        update: {
          quantity: input.stockQty,
          expiryDate: parsedExpiry,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PRODUCT_CREATED',
          entityType: 'Product',
          entityId: product.id,
          payload: {
            sku: product.sku,
            name: product.name,
            salePrice: formatMoney(product.salePrice),
            stockQty: formatQuantity(product.stockQty),
            warehouseId,
            batchNumber: input.batchNumber,
          },
        },
      });

      return tx.product.findUniqueOrThrow({
        where: { id: product.id },
        include: {
          inventoryBalances: {
            include: {
              warehouse: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  branchId: true,
                  isDefault: true,
                },
              },
            },
            orderBy: { batchNumber: 'asc' },
          },
        },
      });
    });

    return serializeProduct(created, this.getExpiryCutoff());
  }

  async updateProduct(
    businessId: string,
    actorUserId: string,
    productId: string,
    input: UpdateProductInput,
  ): Promise<SerializedProduct> {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, businessId },
    });

    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    if (input.sku !== undefined && input.sku !== existing.sku) {
      const duplicateSku = await this.prisma.product.findFirst({
        where: { businessId, sku: input.sku, id: { not: productId } },
        select: { id: true },
      });

      if (duplicateSku) {
        throw new ConflictException('A product with this SKU already exists');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.ProductUncheckedUpdateInput = {};

      if (input.sku !== undefined) data.sku = input.sku;
      if (input.name !== undefined) data.name = input.name;
      if (input.category !== undefined) data.category = input.category;
      if (input.hsnCode !== undefined) data.hsnCode = input.hsnCode;
      if (input.unit !== undefined) data.unit = input.unit;
      if (input.salePrice !== undefined) data.salePrice = input.salePrice;
      if (input.purchasePrice !== undefined)
        data.purchasePrice = input.purchasePrice;
      if (input.taxRate !== undefined) data.taxRate = input.taxRate;
      if (input.stockQty !== undefined) data.stockQty = input.stockQty;
      if (input.reorderLevel !== undefined)
        data.reorderLevel = input.reorderLevel;
      if (input.expiryDate !== undefined) {
        data.expiryDate = input.expiryDate ? new Date(input.expiryDate) : null;
      }
      if (input.isActive !== undefined) data.isActive = input.isActive;

      const product = await tx.product.update({
        where: { id: productId },
        data,
        include: {
          inventoryBalances: {
            include: {
              warehouse: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  branchId: true,
                  isDefault: true,
                },
              },
            },
            orderBy: { batchNumber: 'asc' },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PRODUCT_UPDATED',
          entityType: 'Product',
          entityId: product.id,
          payload: {
            updatedFields: Object.keys(input).filter(
              (key) => input[key as keyof UpdateProductInput] !== undefined,
            ),
          },
        },
      });

      return product;
    });

    return serializeProduct(updated, this.getExpiryCutoff());
  }

  async deleteProduct(
    businessId: string,
    actorUserId: string,
    productId: string,
  ): Promise<{ id: string; deleted: boolean }> {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, businessId },
      include: {
        _count: {
          select: {
            salesInvoiceItems: true,
            purchaseBillItems: true,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Product not found');
    }

    const totalLineItems =
      existing._count.salesInvoiceItems + existing._count.purchaseBillItems;

    if (totalLineItems > 0) {
      throw new ConflictException(
        'Cannot delete product with existing sales invoice or purchase bill items',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.inventoryBalance.deleteMany({
        where: { productId, businessId },
      });

      await tx.product.delete({
        where: { id: productId },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PRODUCT_DELETED',
          entityType: 'Product',
          entityId: productId,
          payload: {
            sku: existing.sku,
            name: existing.name,
          },
        },
      });
    });

    return { id: productId, deleted: true };
  }

  async adjustStock(
    businessId: string,
    actorUserId: string,
    productId: string,
    input: AdjustStockInput,
  ): Promise<SerializedProduct> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, businessId },
    });

    if (!product) {
      throw new NotFoundException('Product not found');
    }

    const warehouseId = await this.resolveWarehouseId(
      businessId,
      input.warehouseId,
    );

    const updatedProduct = await this.prisma.$transaction(async (tx) => {
      const existingBalance = await tx.inventoryBalance.findUnique({
        where: {
          warehouseId_productId_batchNumber: {
            warehouseId,
            productId,
            batchNumber: input.batchNumber,
          },
        },
      });

      const previousQty = existingBalance
        ? new Prisma.Decimal(existingBalance.quantity)
        : new Prisma.Decimal(0);
      const deltaQty = new Prisma.Decimal(input.quantity);

      let newQty: Prisma.Decimal;
      if (input.adjustmentType === 'INCREASE') {
        newQty = previousQty.plus(deltaQty);
      } else if (input.adjustmentType === 'DECREASE') {
        newQty = previousQty.minus(deltaQty);
      } else {
        newQty = deltaQty;
      }

      if (newQty.lt(0)) {
        throw new BadRequestException('Resulting stock cannot be negative');
      }

      const resolvedExpiry =
        input.expiryDate !== undefined
          ? input.expiryDate
            ? new Date(input.expiryDate)
            : null
          : existingBalance
            ? existingBalance.expiryDate
            : product.expiryDate;

      await tx.inventoryBalance.upsert({
        where: {
          warehouseId_productId_batchNumber: {
            warehouseId,
            productId,
            batchNumber: input.batchNumber,
          },
        },
        create: {
          businessId,
          warehouseId,
          productId,
          batchNumber: input.batchNumber,
          quantity: newQty,
          expiryDate: resolvedExpiry,
        },
        update: {
          quantity: newQty,
          ...(input.expiryDate !== undefined
            ? { expiryDate: resolvedExpiry }
            : {}),
        },
      });

      const aggregate = await tx.inventoryBalance.aggregate({
        where: { businessId, productId },
        _sum: { quantity: true },
      });

      const totalStockQty = aggregate._sum.quantity ?? new Prisma.Decimal(0);

      const savedProduct = await tx.product.update({
        where: { id: productId },
        data: { stockQty: totalStockQty },
        include: {
          inventoryBalances: {
            include: {
              warehouse: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  branchId: true,
                  isDefault: true,
                },
              },
            },
            orderBy: { batchNumber: 'asc' },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'STOCK_ADJUSTED',
          entityType: 'Product',
          entityId: productId,
          payload: {
            warehouseId,
            batchNumber: input.batchNumber,
            adjustmentType: input.adjustmentType,
            previousQty: formatQuantity(previousQty),
            newQty: formatQuantity(newQty),
            reason: input.reason,
          },
        },
      });

      return savedProduct;
    });

    return serializeProduct(updatedProduct, this.getExpiryCutoff());
  }

  async getInventoryAlerts(businessId: string) {
    const now = new Date();
    const expiryCutoff = this.getExpiryCutoff(now);

    const [activeProducts, expiringBalances] = await Promise.all([
      this.prisma.product.findMany({
        where: { businessId, isActive: true },
        orderBy: [{ stockQty: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.inventoryBalance.findMany({
        where: {
          businessId,
          quantity: { gt: 0 },
          expiryDate: { not: null, lte: expiryCutoff },
          product: { isActive: true },
        },
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              unit: true,
              category: true,
            },
          },
          warehouse: {
            select: {
              id: true,
              code: true,
              name: true,
              branchId: true,
              isDefault: true,
            },
          },
        },
        orderBy: { expiryDate: 'asc' },
      }),
    ]);

    const lowStock = activeProducts
      .filter((product) => computeIsLowStock(product))
      .map((product) => {
        const currentQty = new Prisma.Decimal(product.stockQty);
        return {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          category: product.category,
          unit: product.unit,
          stockQty: formatQuantity(product.stockQty),
          reorderLevel: formatQuantity(product.reorderLevel),
          severity: currentQty.lte(0)
            ? ('out_of_stock' as const)
            : ('low_stock' as const),
        };
      });

    const expiringSoon = expiringBalances
      .filter((balance) => balance.expiryDate !== null)
      .map((balance) => {
        const expiryDate = balance.expiryDate!;
        const daysRemaining = Math.ceil(
          (expiryDate.getTime() - now.getTime()) / MS_PER_DAY,
        );
        return {
          balanceId: balance.id,
          productId: balance.productId,
          sku: balance.product.sku,
          name: balance.product.name,
          category: balance.product.category,
          unit: balance.product.unit,
          warehouseId: balance.warehouseId,
          warehouse: balance.warehouse,
          batchNumber: balance.batchNumber,
          quantity: formatQuantity(balance.quantity),
          expiryDate,
          daysRemaining,
        };
      });

    return {
      lowStock,
      expiringSoon,
    };
  }
}
