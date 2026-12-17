import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessService } from './business.service';

describe('BusinessService', () => {
  it('returns only businesses where the authenticated user has an active membership', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'biz-1',
        name: 'Lakshmi Traders',
        legalName: 'Lakshmi Traders Pvt Ltd',
        gstin: null,
        stateCode: null,
        currency: 'INR',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        branches: [{ id: 'branch-1', code: 'MAIN', name: 'Main Branch' }],
        users: [
          {
            id: 'user-1',
            roleId: 'role-1',
            role: { id: 'role-1', name: 'OWNER', permissions: { all: true } },
          },
        ],
      },
    ]);

    const prisma = { business: { findMany } } as unknown as PrismaService;
    const service = new BusinessService(prisma);

    const result = await service.getMyBusinesses('user-1');

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          users: {
            some: {
              id: 'user-1',
              isActive: true,
            },
          },
        },
      }),
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual(
      expect.objectContaining({
        id: 'biz-1',
        name: 'Lakshmi Traders',
        role: { id: 'role-1', name: 'OWNER', permissions: { all: true } },
      }),
    );
  });

  it('returns business details when user belongs to the target business', async () => {
    const findFirst = jest.fn().mockResolvedValue({
      id: 'biz-1',
      name: 'Lakshmi Traders',
      branches: [],
      warehouses: [],
    });

    const prisma = { business: { findFirst } } as unknown as PrismaService;
    const service = new BusinessService(prisma);

    const result = await service.getBusinessById('user-1', 'biz-1');
    expect(result.id).toBe('biz-1');
  });

  it('throws ForbiddenException when user does not belong to target business', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const prisma = { business: { findFirst } } as unknown as PrismaService;
    const service = new BusinessService(prisma);

    await expect(service.getBusinessById('user-1', 'biz-other')).rejects.toThrow(
      ForbiddenException,
    );
  });
});
