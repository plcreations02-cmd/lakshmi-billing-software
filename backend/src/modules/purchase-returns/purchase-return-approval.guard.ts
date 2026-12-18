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
  'Insufficient permissions to approve or cancel purchase returns';

function hasPurchaseReturnApprovalPermission(permissions: unknown): boolean {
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
    record.approvePurchaseReturns === true ||
    record.approveRefunds === true
  );
}

export async function canUserApprovePurchaseReturns(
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

    if (role && hasPurchaseReturnApprovalPermission(role.permissions)) {
      return true;
    }
  }

  return false;
}

@Injectable()
export class PurchaseReturnApprovalGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();

    const allowed = await canUserApprovePurchaseReturns(
      this.prisma,
      request.user,
    );
    if (!allowed) {
      throw new ForbiddenException(FORBIDDEN_MESSAGE);
    }

    return true;
  }
}
