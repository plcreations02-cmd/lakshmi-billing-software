import { ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

interface BusinessMembershipRecord {
  id: string;
  name: string;
  legalName: string;
  gstin: string | null;
  stateCode: string | null;
  currency: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  branches: unknown[];
  users: Array<{
    id: string;
    roleId: string;
    role: {
      id: string;
      name: string;
      permissions: unknown;
    } | null;
  }>;
}

@Injectable()
export class BusinessService {
  constructor(private readonly prisma: PrismaService) {}

  async getMyBusinesses(userId: string) {
    const businesses = (await this.prisma.business.findMany({
      where: {
        users: {
          some: {
            id: userId,
            isActive: true,
          },
        },
      },
      include: {
        branches: true,
        users: {
          where: {
            id: userId,
            isActive: true,
          },
          select: {
            id: true,
            roleId: true,
            role: {
              select: {
                id: true,
                name: true,
                permissions: true,
              },
            },
          },
        },
      },
    })) as BusinessMembershipRecord[];

    return businesses.map((business: BusinessMembershipRecord) => {
      const membership = business.users[0];
      return {
        id: business.id,
        name: business.name,
        legalName: business.legalName,
        gstin: business.gstin,
        stateCode: business.stateCode,
        currency: business.currency,
        isActive: business.isActive,
        createdAt: business.createdAt,
        updatedAt: business.updatedAt,
        branches: business.branches,
        role: membership?.role ?? null,
      };
    });
  }

  async getBusinessById(userId: string, businessId: string) {
    const business = await this.prisma.business.findFirst({
      where: {
        id: businessId,
        users: {
          some: {
            id: userId,
            isActive: true,
          },
        },
      },
      include: {
        branches: true,
        warehouses: true,
      },
    });

    if (!business) {
      throw new ForbiddenException('Access denied for target business');
    }

    return business;
  }
}
