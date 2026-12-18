import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthService } from './auth.service';
import { hashPassword } from './password.util';

describe('AuthService', () => {
  const mockBusiness = {
    id: 'biz-1',
    name: 'Lakshmi Traders',
    legalName: 'Lakshmi Traders Pvt Ltd',
    gstin: null,
    stateCode: null,
    currency: 'INR',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockBranch = {
    id: 'branch-1',
    businessId: 'biz-1',
    code: 'MAIN',
    name: 'Main Branch',
    isDefault: true,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockRole = {
    id: 'role-1',
    businessId: 'biz-1',
    name: 'OWNER',
    permissions: { all: true },
    isSystem: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  it('registers an owner, business, default branch, warehouse, role, and audit log', async () => {
    const tx = {
      business: { create: jest.fn().mockResolvedValue(mockBusiness) },
      branch: { create: jest.fn().mockResolvedValue(mockBranch) },
      warehouse: { create: jest.fn().mockResolvedValue({ id: 'wh-1' }) },
      role: { create: jest.fn().mockResolvedValue(mockRole) },
      user: {
        create: jest.fn().mockImplementation(async ({ data }) => ({
          id: 'user-1',
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
      },
      auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-1' }) },
    };

    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest
        .fn()
        .mockImplementation(async (fn: (client: typeof tx) => unknown) => fn(tx)),
    } as unknown as PrismaService;

    const service = new AuthService(prisma);
    const result = await service.registerOwner({
      name: 'Aarav Sharma',
      email: 'aarav@lakshmibilling.in',
      password: 'StrongPass123!',
      businessName: 'Lakshmi Traders',
      legalName: 'Lakshmi Traders Pvt Ltd',
    });

    expect(result.ok).toBe(true);
    expect(result.data.tokenType).toBe('Bearer');
    expect(typeof result.data.accessToken).toBe('string');
    expect(result.data.user).toEqual(
      expect.objectContaining({
        id: 'user-1',
        email: 'aarav@lakshmibilling.in',
        roleName: 'OWNER',
      }),
    );
    expect(tx.warehouse.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ code: 'MAIN-WH', isDefault: true }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'OWNER_REGISTERED',
          entityType: 'User',
          entityId: 'user-1',
        }),
      }),
    );
  });

  it('throws ConflictException when email is already registered', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'existing' }) },
    } as unknown as PrismaService;

    const service = new AuthService(prisma);

    await expect(
      service.registerOwner({
        name: 'Aarav Sharma',
        email: 'aarav@lakshmibilling.in',
        password: 'StrongPass123!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('logs in a valid active user and returns access token', async () => {
    const passwordHash = await hashPassword('StrongPass123!');
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          fullName: 'Aarav Sharma',
          email: 'aarav@lakshmibilling.in',
          passwordHash,
          businessId: 'biz-1',
          roleId: 'role-1',
          isActive: true,
          role: mockRole,
          business: {
            ...mockBusiness,
            branches: [mockBranch],
          },
        }),
      },
    } as unknown as PrismaService;

    const service = new AuthService(prisma);
    const result = await service.login({
      email: 'aarav@lakshmibilling.in',
      password: 'StrongPass123!',
    });

    expect(result.ok).toBe(true);
    expect(result.data.tokenType).toBe('Bearer');
    expect(typeof result.data.accessToken).toBe('string');
    expect(result.data.user.email).toBe('aarav@lakshmibilling.in');
  });

  it('throws UnauthorizedException on wrong password', async () => {
    const passwordHash = await hashPassword('StrongPass123!');
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'user-1',
          fullName: 'Aarav Sharma',
          email: 'aarav@lakshmibilling.in',
          passwordHash,
          businessId: 'biz-1',
          roleId: 'role-1',
          isActive: true,
          role: mockRole,
          business: {
            ...mockBusiness,
            branches: [mockBranch],
          },
        }),
      },
    } as unknown as PrismaService;

    const service = new AuthService(prisma);

    await expect(
      service.login({
        email: 'aarav@lakshmibilling.in',
        password: 'WrongPassword!',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
