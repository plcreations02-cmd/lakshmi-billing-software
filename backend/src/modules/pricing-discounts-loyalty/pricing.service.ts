import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  isWithinEffectiveWindow,
  parseEffectiveDateInput,
  resolveProductEffectivePrice,
  ResolvedPriceSource,
} from './pdl.math';
import {
  AssignCustomerTierInput,
  CreatePricingTierInput,
  ResolvePricingInput,
  UpdatePricingTierInput,
  UpsertCustomerProductPricesInput,
  UpsertTierProductPricesInput,
} from './pdl.schemas';

export interface ResolvedPricingItem {
  productId: string;
  basePrice: string;
  effectivePrice: string;
  source: ResolvedPriceSource;
  tierName: string | null;
}

export interface ResolvedPricingResult {
  tier: {
    id: string;
    name: string;
    adjustmentType: string;
    adjustmentValue: string;
  } | null;
  items: ResolvedPricingItem[];
}

function serializeDecimal(val: Prisma.Decimal | string | number | null | undefined): string {
  if (val === null || val === undefined) {
    return '0.00';
  }
  return new Prisma.Decimal(val).toFixed(2);
}

@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async listTiers(businessId: string) {
    const tiers = await this.prisma.pricingTier.findMany({
      where: { businessId },
      include: {
        _count: {
          select: {
            productPrices: true,
            parties: true,
          },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });

    return tiers.map((t) => ({
      ...t,
      adjustmentValue: serializeDecimal(t.adjustmentValue),
    }));
  }

  async getTier(businessId: string, tierId: string) {
    const tier = await this.prisma.pricingTier.findFirst({
      where: { id: tierId, businessId },
      include: {
        productPrices: {
          include: {
            product: {
              select: {
                id: true,
                sku: true,
                name: true,
                salePrice: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        _count: {
          select: {
            parties: true,
          },
        },
      },
    });

    if (!tier) {
      throw new NotFoundException('Pricing tier not found');
    }

    return {
      ...tier,
      adjustmentValue: serializeDecimal(tier.adjustmentValue),
      productPrices: tier.productPrices.map((pp) => ({
        ...pp,
        customPrice: pp.customPrice !== null ? serializeDecimal(pp.customPrice) : null,
        adjustmentValue: serializeDecimal(pp.adjustmentValue),
        product: {
          ...pp.product,
          salePrice: serializeDecimal(pp.product.salePrice),
        },
      })),
    };
  }

  async createTier(
    businessId: string,
    actorUserId: string,
    input: CreatePricingTierInput,
  ) {
    const effectiveFrom = parseEffectiveDateInput(input.effectiveFrom, 'start');
    const effectiveTo = parseEffectiveDateInput(input.effectiveTo, 'end');

    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      throw new BadRequestException(
        'effectiveFrom cannot be after effectiveTo',
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (input.isDefault) {
          await tx.pricingTier.updateMany({
            where: { businessId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const created = await tx.pricingTier.create({
          data: {
            businessId,
            name: input.name,
            description: input.description ?? null,
            adjustmentType: input.adjustmentType,
            adjustmentValue: new Prisma.Decimal(input.adjustmentValue),
            effectiveFrom,
            effectiveTo,
            isActive: input.isActive,
            isDefault: input.isDefault,
          },
        });

        await tx.auditLog.create({
          data: {
            businessId,
            actorUserId,
            action: 'PRICING_TIER_CREATED',
            entityType: 'PricingTier',
            entityId: created.id,
            payload: {
              name: created.name,
              adjustmentType: created.adjustmentType,
              adjustmentValue: serializeDecimal(created.adjustmentValue),
            },
          },
        });

        return {
          ...created,
          adjustmentValue: serializeDecimal(created.adjustmentValue),
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          `Pricing tier with name "${input.name}" already exists`,
        );
      }
      throw error;
    }
  }

  async updateTier(
    businessId: string,
    actorUserId: string,
    tierId: string,
    input: UpdatePricingTierInput,
  ) {
    const existing = await this.prisma.pricingTier.findFirst({
      where: { id: tierId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Pricing tier not found');
    }

    const effectiveFrom =
      input.effectiveFrom !== undefined
        ? parseEffectiveDateInput(input.effectiveFrom, 'start')
        : existing.effectiveFrom;
    const effectiveTo =
      input.effectiveTo !== undefined
        ? parseEffectiveDateInput(input.effectiveTo, 'end')
        : existing.effectiveTo;

    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      throw new BadRequestException(
        'effectiveFrom cannot be after effectiveTo',
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (input.isDefault === true) {
          await tx.pricingTier.updateMany({
            where: { businessId, isDefault: true, id: { not: tierId } },
            data: { isDefault: false },
          });
        }

        const updated = await tx.pricingTier.update({
          where: { id: tierId },
          data: {
            name: input.name,
            description: input.description,
            adjustmentType: input.adjustmentType,
            adjustmentValue:
              input.adjustmentValue !== undefined
                ? new Prisma.Decimal(input.adjustmentValue)
                : undefined,
            effectiveFrom:
              input.effectiveFrom !== undefined ? effectiveFrom : undefined,
            effectiveTo:
              input.effectiveTo !== undefined ? effectiveTo : undefined,
            isActive: input.isActive,
            isDefault: input.isDefault,
          },
        });

        await tx.auditLog.create({
          data: {
            businessId,
            actorUserId,
            action: 'PRICING_TIER_UPDATED',
            entityType: 'PricingTier',
            entityId: updated.id,
            payload: {
              name: updated.name,
              isActive: updated.isActive,
            },
          },
        });

        return {
          ...updated,
          adjustmentValue: serializeDecimal(updated.adjustmentValue),
        };
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          `Pricing tier with name "${input.name}" already exists`,
        );
      }
      throw error;
    }
  }

  async setTierActive(
    businessId: string,
    actorUserId: string,
    tierId: string,
    isActive: boolean,
  ) {
    const existing = await this.prisma.pricingTier.findFirst({
      where: { id: tierId, businessId },
    });
    if (!existing) {
      throw new NotFoundException('Pricing tier not found');
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const tier = await tx.pricingTier.update({
        where: { id: tierId },
        data: { isActive },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: isActive
            ? 'PRICING_TIER_ACTIVATED'
            : 'PRICING_TIER_DEACTIVATED',
          entityType: 'PricingTier',
          entityId: tier.id,
          payload: { name: tier.name, isActive },
        },
      });

      return tier;
    });

    return {
      ...updated,
      adjustmentValue: serializeDecimal(updated.adjustmentValue),
    };
  }

  async upsertTierProductPrices(
    businessId: string,
    actorUserId: string,
    tierId: string,
    input: UpsertTierProductPricesInput,
  ) {
    const tier = await this.prisma.pricingTier.findFirst({
      where: { id: tierId, businessId },
    });
    if (!tier) {
      throw new NotFoundException('Pricing tier not found');
    }

    const productIds = Array.from(
      new Set(input.items.map((item) => item.productId)),
    );
    const products = await this.prisma.product.findMany({
      where: { businessId, id: { in: productIds } },
      select: { id: true },
    });
    if (products.length !== productIds.length) {
      throw new NotFoundException('One or more products were not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const item of input.items) {
        const effectiveFrom = parseEffectiveDateInput(
          item.effectiveFrom,
          'start',
        );
        const effectiveTo = parseEffectiveDateInput(item.effectiveTo, 'end');
        if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
          throw new BadRequestException(
            'effectiveFrom cannot be after effectiveTo',
          );
        }

        const upserted = await tx.tierProductPrice.upsert({
          where: {
            tierId_productId: {
              tierId,
              productId: item.productId,
            },
          },
          create: {
            businessId,
            tierId,
            productId: item.productId,
            adjustmentType: item.adjustmentType,
            customPrice:
              item.customPrice !== null && item.customPrice !== undefined
                ? new Prisma.Decimal(item.customPrice)
                : null,
            adjustmentValue: new Prisma.Decimal(item.adjustmentValue),
            effectiveFrom,
            effectiveTo,
            isActive: item.isActive,
          },
          update: {
            adjustmentType: item.adjustmentType,
            customPrice:
              item.customPrice !== null && item.customPrice !== undefined
                ? new Prisma.Decimal(item.customPrice)
                : null,
            adjustmentValue: new Prisma.Decimal(item.adjustmentValue),
            effectiveFrom,
            effectiveTo,
            isActive: item.isActive,
          },
        });

        results.push({
          ...upserted,
          customPrice:
            upserted.customPrice !== null
              ? serializeDecimal(upserted.customPrice)
              : null,
          adjustmentValue: serializeDecimal(upserted.adjustmentValue),
        });
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'TIER_PRODUCT_PRICES_UPSERTED',
          entityType: 'PricingTier',
          entityId: tierId,
          payload: { count: results.length, productIds },
        },
      });

      return results;
    });
  }

  async assignCustomerTier(
    businessId: string,
    actorUserId: string,
    partyId: string,
    input: AssignCustomerTierInput,
  ) {
    const party = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
    });
    if (!party) {
      throw new NotFoundException('Customer not found');
    }

    if (input.pricingTierId !== null) {
      const tier = await this.prisma.pricingTier.findFirst({
        where: { id: input.pricingTierId, businessId },
      });
      if (!tier) {
        throw new NotFoundException('Pricing tier not found');
      }
      if (!tier.isActive) {
        throw new BadRequestException('Cannot assign an inactive pricing tier');
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const p = await tx.party.update({
        where: { id: partyId },
        data: { pricingTierId: input.pricingTierId },
        include: {
          pricingTier: {
            select: { id: true, name: true, isActive: true },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CUSTOMER_PRICING_TIER_ASSIGNED',
          entityType: 'Party',
          entityId: partyId,
          payload: { pricingTierId: input.pricingTierId },
        },
      });

      return p;
    });

    return updated;
  }

  async upsertCustomerProductPrices(
    businessId: string,
    actorUserId: string,
    partyId: string,
    input: UpsertCustomerProductPricesInput,
  ) {
    const party = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
    });
    if (!party) {
      throw new NotFoundException('Customer not found');
    }

    const productIds = Array.from(
      new Set(input.items.map((item) => item.productId)),
    );
    const products = await this.prisma.product.findMany({
      where: { businessId, id: { in: productIds } },
      select: { id: true },
    });
    if (products.length !== productIds.length) {
      throw new NotFoundException('One or more products were not found');
    }

    return this.prisma.$transaction(async (tx) => {
      const results = [];
      for (const item of input.items) {
        const effectiveFrom = parseEffectiveDateInput(
          item.effectiveFrom,
          'start',
        );
        const effectiveTo = parseEffectiveDateInput(item.effectiveTo, 'end');
        if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
          throw new BadRequestException(
            'effectiveFrom cannot be after effectiveTo',
          );
        }

        const upserted = await tx.customerProductPrice.upsert({
          where: {
            partyId_productId: {
              partyId,
              productId: item.productId,
            },
          },
          create: {
            businessId,
            partyId,
            productId: item.productId,
            customPrice: new Prisma.Decimal(item.customPrice),
            effectiveFrom,
            effectiveTo,
            isActive: item.isActive,
          },
          update: {
            customPrice: new Prisma.Decimal(item.customPrice),
            effectiveFrom,
            effectiveTo,
            isActive: item.isActive,
          },
        });

        results.push({
          ...upserted,
          customPrice: serializeDecimal(upserted.customPrice),
        });
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'CUSTOMER_PRODUCT_PRICES_UPSERTED',
          entityType: 'Party',
          entityId: partyId,
          payload: { count: results.length, productIds },
        },
      });

      return results;
    });
  }

  async resolvePrices(
    businessId: string,
    input: ResolvePricingInput,
  ): Promise<ResolvedPricingResult> {
    return this.resolvePricesInTx(
      this.prisma,
      businessId,
      input.partyId ?? null,
      input.productIds,
    );
  }

  async resolvePricesInTx(
    tx: Prisma.TransactionClient | PrismaService,
    businessId: string,
    partyId: string | null | undefined,
    productIds: string[],
    now: Date = new Date(),
  ): Promise<ResolvedPricingResult> {
    const uniqueProductIds = Array.from(new Set(productIds));
    const products = await tx.product.findMany({
      where: { businessId, id: { in: uniqueProductIds } },
      select: { id: true, salePrice: true },
    });
    if (products.length !== uniqueProductIds.length) {
      throw new NotFoundException('One or more products were not found');
    }
    const productMap = new Map(products.map((p) => [p.id, p]));

    let assignedTier: {
      id: string;
      name: string;
      isActive: boolean;
      effectiveFrom: Date | null;
      effectiveTo: Date | null;
      adjustmentType: Prisma.PricingTierGetPayload<object>['adjustmentType'];
      adjustmentValue: Prisma.Decimal;
    } | null = null;

    if (partyId) {
      const party = await tx.party.findFirst({
        where: { id: partyId, businessId },
        include: { pricingTier: true },
      });
      if (!party) {
        throw new NotFoundException('Customer not found');
      }
      if (party.pricingTier) {
        assignedTier = party.pricingTier;
      }
    }

    if (!assignedTier) {
      const defaultTier = await tx.pricingTier.findFirst({
        where: { businessId, isDefault: true, isActive: true },
      });
      if (defaultTier) {
        assignedTier = defaultTier;
      }
    }

    const activeTier =
      assignedTier &&
      assignedTier.isActive &&
      isWithinEffectiveWindow(
        assignedTier.effectiveFrom,
        assignedTier.effectiveTo,
        now,
      )
        ? assignedTier
        : null;

    const customerPrices = partyId
      ? await tx.customerProductPrice.findMany({
          where: {
            businessId,
            partyId,
            productId: { in: uniqueProductIds },
            isActive: true,
          },
        })
      : [];
    const customerPriceMap = new Map(
      customerPrices.map((cp) => [cp.productId, cp]),
    );

    const tierPrices = activeTier
      ? await tx.tierProductPrice.findMany({
          where: {
            businessId,
            tierId: activeTier.id,
            productId: { in: uniqueProductIds },
            isActive: true,
          },
        })
      : [];
    const tierPriceMap = new Map(tierPrices.map((tp) => [tp.productId, tp]));

    const items: ResolvedPricingItem[] = productIds.map((productId) => {
      const product = productMap.get(productId)!;
      const resolved = resolveProductEffectivePrice({
        basePrice: product.salePrice,
        customerProductPrice: customerPriceMap.get(productId) ?? null,
        tier: activeTier,
        tierProductPrice: tierPriceMap.get(productId) ?? null,
        now,
      });

      return {
        productId,
        basePrice: serializeDecimal(resolved.basePrice),
        effectivePrice: serializeDecimal(resolved.effectivePrice),
        source: resolved.source,
        tierName: resolved.tierName,
      };
    });

    return {
      tier: activeTier
        ? {
            id: activeTier.id,
            name: activeTier.name,
            adjustmentType: activeTier.adjustmentType,
            adjustmentValue: serializeDecimal(activeTier.adjustmentValue),
          }
        : null,
      items,
    };
  }
}
