import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import {
  canUserApproveReturns,
  SalesReturnApprovalGuard,
} from './sales-return-approval.guard';

function createMockContext(user?: AuthenticatedUser): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('SalesReturnApprovalGuard', () => {
  const roleFindUnique = jest.fn();
  const mockPrisma = {
    role: {
      findUnique: roleFindUnique,
    },
  } as unknown as PrismaService;

  let guard: SalesReturnApprovalGuard;

  beforeEach(() => {
    jest.clearAllMocks();
    guard = new SalesReturnApprovalGuard(mockPrisma);
  });

  it.each(['OWNER', 'MANAGER', 'ADMIN', 'manager', 'Owner'])(
    'allows %s role without querying role permissions',
    async (roleName) => {
      const user: AuthenticatedUser = {
        userId: 'u1',
        email: 'user@test.in',
        businessId: 'b1',
        roleId: 'r1',
        roleName,
      };

      await expect(
        guard.canActivate(createMockContext(user)),
      ).resolves.toBe(true);
      expect(roleFindUnique).not.toHaveBeenCalled();
    },
  );

  it('blocks BILLING_STAFF without explicit approval permission', async () => {
    roleFindUnique.mockResolvedValue({
      permissions: { sales: true },
    });

    const user: AuthenticatedUser = {
      userId: 'u2',
      email: 'staff@test.in',
      businessId: 'b1',
      roleId: 'r-staff',
      roleName: 'BILLING_STAFF',
    };

    await expect(guard.canActivate(createMockContext(user))).rejects.toThrow(
      new ForbiddenException(
        'Insufficient permissions to approve or cancel sales returns',
      ),
    );
  });

  it.each([
    { all: true },
    { approveSalesReturns: true },
    { approveRefunds: true },
  ])(
    'allows custom role with permissions %j',
    async (permissions) => {
      roleFindUnique.mockResolvedValue({ permissions });

      const user: AuthenticatedUser = {
        userId: 'u3',
        email: 'lead@test.in',
        businessId: 'b1',
        roleId: 'r-lead',
        roleName: 'CASHIER_LEAD',
      };

      await expect(canUserApproveReturns(mockPrisma, user)).resolves.toBe(true);
      await expect(guard.canActivate(createMockContext(user))).resolves.toBe(
        true,
      );
    },
  );

  it('throws ForbiddenException when user is missing on request', async () => {
    await expect(
      guard.canActivate(createMockContext(undefined)),
    ).rejects.toThrow(
      new ForbiddenException(
        'Insufficient permissions to approve or cancel sales returns',
      ),
    );
  });
});
