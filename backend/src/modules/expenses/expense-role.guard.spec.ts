import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthenticatedUser } from '../identity-access/current-user.decorator';
import { ExpenseRoleGuard } from './expense-role.guard';

function createContext(user?: AuthenticatedUser): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('ExpenseRoleGuard', () => {
  const createGuard = () => {
    const prismaMock = {
      role: {
        findUnique: jest.fn(),
      },
    };
    const guard = new ExpenseRoleGuard(prismaMock as unknown as PrismaService);
    return { guard, prismaMock };
  };

  it.each(['OWNER', 'owner', 'MANAGER', 'Manager', 'ADMIN', 'admin'])(
    'allows %s without querying database permissions',
    async (roleName) => {
      const { guard, prismaMock } = createGuard();
      const allowed = await guard.canActivate(
        createContext({
          userId: 'user-1',
          email: 'owner@test.in',
          businessId: 'biz-1',
          roleId: 'role-1',
          roleName,
        }),
      );

      expect(allowed).toBe(true);
      expect(prismaMock.role.findUnique).not.toHaveBeenCalled();
    },
  );

  it('rejects missing user with ForbiddenException', async () => {
    const { guard } = createGuard();
    await expect(guard.canActivate(createContext(undefined))).rejects.toThrow(
      new ForbiddenException('Insufficient permissions to access expenses'),
    );
  });

  it('rejects BILLING_STAFF without expense permissions', async () => {
    const { guard, prismaMock } = createGuard();
    prismaMock.role.findUnique.mockResolvedValue({
      permissions: { sales: true, billing: true },
    });

    await expect(
      guard.canActivate(
        createContext({
          userId: 'user-2',
          email: 'staff@test.in',
          businessId: 'biz-1',
          roleId: 'role-staff',
          roleName: 'BILLING_STAFF',
        }),
      ),
    ).rejects.toThrow(
      new ForbiddenException('Insufficient permissions to access expenses'),
    );
  });

  it.each([
    { all: true },
    { expenses: true },
    { manageExpenses: true },
  ])('allows custom role when permissions contain %p', async (permissions) => {
    const { guard, prismaMock } = createGuard();
    prismaMock.role.findUnique.mockResolvedValue({ permissions });

    const allowed = await guard.canActivate(
      createContext({
        userId: 'user-3',
        email: 'accountant@test.in',
        businessId: 'biz-1',
        roleId: 'role-custom',
        roleName: 'ACCOUNTANT',
      }),
    );

    expect(allowed).toBe(true);
    expect(prismaMock.role.findUnique).toHaveBeenCalledWith({
      where: { id: 'role-custom' },
      select: { permissions: true },
    });
  });
});
