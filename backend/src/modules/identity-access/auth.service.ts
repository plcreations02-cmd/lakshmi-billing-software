import {
  ConflictException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import { LoginInput, RegisterOwnerInput } from './auth.schemas';
import { getJwtAccessSecret } from './jwt-auth.guard';
import { signAccessToken } from './jwt.util';
import { hashPassword, verifyPassword } from './password.util';

const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 3600;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly accountingService?: AccountingService,
  ) {}

  async registerOwner(input: RegisterOwnerInput) {
    const email = input.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await hashPassword(input.password);
    const businessName = input.businessName ?? `${input.name}'s Business`;
    const legalName = input.legalName ?? input.businessName ?? input.name;

    const created = await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
      const business = await tx.business.create({
        data: {
          name: businessName,
          legalName,
          currency: 'INR',
        },
      });

      const branch = await tx.branch.create({
        data: {
          businessId: business.id,
          code: 'MAIN',
          name: 'Main Branch',
          isDefault: true,
          isActive: true,
        },
      });

      await tx.warehouse.create({
        data: {
          businessId: business.id,
          branchId: branch.id,
          code: 'MAIN-WH',
          name: 'Main Warehouse',
          isDefault: true,
          isActive: true,
        },
      });

      const role = await tx.role.create({
        data: {
          businessId: business.id,
          name: 'OWNER',
          isSystem: true,
          permissions: { all: true },
        },
      });

      const user = await tx.user.create({
        data: {
          fullName: input.name,
          email,
          passwordHash,
          businessId: business.id,
          roleId: role.id,
          isActive: true,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId: business.id,
          actorUserId: user.id,
          action: 'OWNER_REGISTERED',
          entityType: 'User',
          entityId: user.id,
          payload: {
            email: user.email,
            businessName: business.name,
            branchCode: branch.code,
          },
        },
      });

      if (this.accountingService) {
        await this.accountingService.seedDefaultAccountsInTx(tx, business.id);
      }

      return { business, branch, role, user };
    });

    const expiresIn = this.getAccessTokenTtlSeconds();
    const accessToken = signAccessToken(
      {
        userId: created.user.id,
        email: created.user.email,
        businessId: created.business.id,
        roleId: created.role.id,
        roleName: created.role.name,
      },
      getJwtAccessSecret(),
      expiresIn,
    );

    return {
      ok: true,
      data: {
        accessToken,
        tokenType: 'Bearer' as const,
        expiresIn,
        user: {
          id: created.user.id,
          fullName: created.user.fullName,
          email: created.user.email,
          businessId: created.user.businessId,
          roleId: created.role.id,
          roleName: created.role.name,
          isActive: created.user.isActive,
        },
        business: created.business,
        branch: created.branch,
      },
    };
  }

  async login(input: LoginInput) {
    const email = input.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: {
        role: true,
        business: {
          include: {
            branches: true,
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await verifyPassword(
      input.password,
      user.passwordHash,
    );
    if (!passwordMatches || !user.isActive || !user.business.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const expiresIn = this.getAccessTokenTtlSeconds();
    const accessToken = signAccessToken(
      {
        userId: user.id,
        email: user.email,
        businessId: user.businessId,
        roleId: user.roleId,
        roleName: user.role.name,
      },
      getJwtAccessSecret(),
      expiresIn,
    );

    return {
      ok: true,
      data: {
        accessToken,
        tokenType: 'Bearer' as const,
        expiresIn,
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          businessId: user.businessId,
          roleId: user.roleId,
          roleName: user.role.name,
          isActive: user.isActive,
        },
        business: user.business,
      },
    };
  }

  private getAccessTokenTtlSeconds(): number {
    const parsed = Number(process.env.JWT_ACCESS_EXPIRES_IN);
    return Number.isFinite(parsed) && parsed > 0
      ? parsed
      : DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
  }
}
