import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';

const ALLOWED_ROLE_NAMES = new Set(['OWNER', 'MANAGER', 'ADMIN']);
const FORBIDDEN_MESSAGE =
  'Insufficient permissions to manage pricing, discounts, or loyalty settings';

export function isPdlManagerRole(roleName: string | null | undefined): boolean {
  const normalized = roleName?.trim().toUpperCase();
  return Boolean(normalized && ALLOWED_ROLE_NAMES.has(normalized));
}

export function hasPdlPermission(
  roleName: string | null | undefined,
  permissions: unknown,
): boolean {
  if (isPdlManagerRole(roleName)) {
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
    record.pricing === true ||
    record.discounts === true ||
    record.loyalty === true
  );
}

export async function canUserManagePdl(
  prisma: Pick<PrismaService, 'role'>,
  user: AuthenticatedUser | undefined | null,
): Promise<boolean> {
  if (!user) {
    return false;
  }

  if (isPdlManagerRole(user.roleName)) {
    return true;
  }

  if (user.roleId) {
    const role = await prisma.role.findUnique({
      where: { id: user.roleId },
      select: { permissions: true },
    });

    if (role && hasPdlPermission(user.roleName, role.permissions)) {
      return true;
    }
  }

  return false;
}

@Injectable()
export class PdlRoleGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();

    const allowed = await canUserManagePdl(this.prisma, request.user);
    if (!allowed) {
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    return true;
  }
}
