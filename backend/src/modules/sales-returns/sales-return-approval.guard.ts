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
  'Insufficient permissions to approve or cancel sales returns';

function hasReturnApprovalPermission(permissions: unknown): boolean {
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
    record.approveSalesReturns === true ||
    record.approveRefunds === true
  );
}

export async function canUserApproveReturns(
  prisma: Pick<PrismaService, 'role'>,
  user: AuthenticatedUser | undefined | null,
): Promise<boolean> {
  if (!user) {
    return false;
  }

  const normalizedRoleName = user.roleName?.trim().toUpperCase();
  if (normalizedRoleName && ALLOWED_ROLE_NAMES.has(normalizedRoleName)) {
    return true;
  }

  if (user.roleId) {
    const role = await prisma.role.findUnique({
      where: { id: user.roleId },
      select: { permissions: true },
    });

    if (role && hasReturnApprovalPermission(role.permissions)) {
      return true;
    }
  }

  return false;
}

@Injectable()
export class SalesReturnApprovalGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();

    const allowed = await canUserApproveReturns(this.prisma, request.user);
    if (!allowed) {
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    return true;
  }
}
