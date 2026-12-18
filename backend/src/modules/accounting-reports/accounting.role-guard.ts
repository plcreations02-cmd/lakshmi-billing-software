import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';

const ALLOWED_ROLE_NAMES = new Set(['OWNER', 'MANAGER', 'ADMIN']);

export function hasAccountingMutationPermission(permissions: unknown): boolean {
  if (
    permissions === null ||
    typeof permissions !== 'object' ||
    Array.isArray(permissions)
  ) {
    return false;
  }

  const record = permissions as Record<string, unknown>;
  return (
    record.all === true ||
    record.accounting === true ||
    record.manageAccounting === true ||
    record.journals === true
  );
}

@Injectable()
export class AccountingRoleGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException(
        'Insufficient permissions to modify accounting records',
      );
    }

    const normalizedRoleName = user.roleName?.trim().toUpperCase();
    if (normalizedRoleName && ALLOWED_ROLE_NAMES.has(normalizedRoleName)) {
      return true;
    }

    if (user.roleId) {
      const role = await this.prisma.role.findUnique({
        where: { id: user.roleId },
        select: { permissions: true },
      });

      if (role && hasAccountingMutationPermission(role.permissions)) {
        return true;
      }
    }

    throw new ForbiddenException(
      'Insufficient permissions to modify accounting records',
    );
  }
}
