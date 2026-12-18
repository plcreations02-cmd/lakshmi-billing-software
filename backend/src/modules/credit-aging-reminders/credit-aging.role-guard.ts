import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';

export const ALLOWED_CREDIT_ROLE_NAMES = new Set(['OWNER', 'MANAGER', 'ADMIN']);

export function hasCreditManagementPermission(permissions: unknown): boolean {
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
    record.credit === true ||
    record.manageCredit === true ||
    record.aging === true ||
    record.reminders === true
  );
}

export function hasCreditOverridePermission(
  roleName: string | undefined | null,
  permissions: unknown,
): boolean {
  const normalizedRoleName = roleName?.trim().toUpperCase();
  if (normalizedRoleName && ALLOWED_CREDIT_ROLE_NAMES.has(normalizedRoleName)) {
    return true;
  }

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
    record.creditOverride === true ||
    record.credit === true
  );
}

@Injectable()
export class CreditAgingRoleGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException(
        'Insufficient permissions to manage credit, aging, or reminders',
      );
    }

    const normalizedRoleName = user.roleName?.trim().toUpperCase();
    if (normalizedRoleName && ALLOWED_CREDIT_ROLE_NAMES.has(normalizedRoleName)) {
      return true;
    }

    if (user.roleId) {
      const role = await this.prisma.role.findUnique({
        where: { id: user.roleId },
        select: { permissions: true },
      });

      if (role && hasCreditManagementPermission(role.permissions)) {
        return true;
      }
    }

    throw new ForbiddenException(
      'Insufficient permissions to manage credit, aging, or reminders',
    );
  }
}
