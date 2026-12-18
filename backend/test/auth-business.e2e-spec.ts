import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { setupSwagger } from '../src/swagger';

interface StoredBusiness {
  id: string;
  name: string;
  legalName: string;
  gstin: string | null;
  stateCode: string | null;
  currency: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredBranch {
  id: string;
  businessId: string;
  code: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredWarehouse {
  id: string;
  businessId: string;
  branchId: string;
  code: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredRole {
  id: string;
  businessId: string;
  name: string;
  permissions: Record<string, unknown>;
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredUser {
  id: string;
  businessId: string;
  roleId: string;
  email: string;
  passwordHash: string;
  fullName: string;
  isActive: boolean;
  refreshTokenHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function createInMemoryPrismaMock() {
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const businesses: StoredBusiness[] = [];
  const branches: StoredBranch[] = [];
  const warehouses: StoredWarehouse[] = [];
  const roles: StoredRole[] = [];
  const users: StoredUser[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const txClient = {
    business: {
      create: async ({ data }: { data: Partial<StoredBusiness> }) => {
        const now = new Date();
        const record: StoredBusiness = {
          id: nextId('biz'),
          name: data.name ?? '',
          legalName: data.legalName ?? '',
          gstin: data.gstin ?? null,
          stateCode: data.stateCode ?? null,
          currency: data.currency ?? 'INR',
          isActive: data.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };
        businesses.push(record);
        return record;
      },
    },
    branch: {
      create: async ({ data }: { data: Partial<StoredBranch> }) => {
        const now = new Date();
        const record: StoredBranch = {
          id: nextId('branch'),
          businessId: data.businessId ?? '',
          code: data.code ?? '',
          name: data.name ?? '',
          isDefault: data.isDefault ?? false,
          isActive: data.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };
        branches.push(record);
        return record;
      },
    },
    warehouse: {
      create: async ({ data }: { data: Partial<StoredWarehouse> }) => {
        const now = new Date();
        const record: StoredWarehouse = {
          id: nextId('wh'),
          businessId: data.businessId ?? '',
          branchId: data.branchId ?? '',
          code: data.code ?? '',
          name: data.name ?? '',
          isDefault: data.isDefault ?? false,
          isActive: data.isActive ?? true,
          createdAt: now,
          updatedAt: now,
        };
        warehouses.push(record);
        return record;
      },
    },
    role: {
      create: async ({ data }: { data: Partial<StoredRole> }) => {
        const now = new Date();
        const record: StoredRole = {
          id: nextId('role'),
          businessId: data.businessId ?? '',
          name: data.name ?? '',
          permissions: (data.permissions as Record<string, unknown>) ?? {},
          isSystem: data.isSystem ?? false,
          createdAt: now,
          updatedAt: now,
        };
        roles.push(record);
        return record;
      },
    },
    user: {
      create: async ({ data }: { data: Partial<StoredUser> }) => {
        const now = new Date();
        const record: StoredUser = {
          id: nextId('user'),
          businessId: data.businessId ?? '',
          roleId: data.roleId ?? '',
          email: data.email ?? '',
          passwordHash: data.passwordHash ?? '',
          fullName: data.fullName ?? '',
          isActive: data.isActive ?? true,
          refreshTokenHash: null,
          createdAt: now,
          updatedAt: now,
        };
        users.push(record);
        return record;
      },
    },
    auditLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record = { id: nextId('audit'), ...data, createdAt: new Date() };
        auditLogs.push(record);
        return record;
      },
    },
  };

  return {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: async <T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> =>
      fn(txClient),
    user: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { email?: string; id?: string };
        include?: { role?: boolean; business?: { include?: { branches?: boolean } } };
      }) => {
        const found = users.find(
          (u) =>
            (where.email !== undefined && u.email === where.email) ||
            (where.id !== undefined && u.id === where.id),
        );
        if (!found) return null;

        const role = include?.role
          ? roles.find((r) => r.id === found.roleId)
          : undefined;
        const business = include?.business
          ? (() => {
              const biz = businesses.find((b) => b.id === found.businessId);
              if (!biz) return undefined;
              return {
                ...biz,
                ...(include.business?.include?.branches
                  ? { branches: branches.filter((br) => br.businessId === biz.id) }
                  : {}),
              };
            })()
          : undefined;

        return {
          ...found,
          ...(role ? { role } : {}),
          ...(business ? { business } : {}),
        };
      },
    },
    business: {
      findMany: async ({
        where,
      }: {
        where?: { users?: { some?: { id?: string; isActive?: boolean } } };
      }) => {
        const targetUserId = where?.users?.some?.id;
        const matchingBusinesses = businesses.filter((biz) =>
          users.some(
            (u) =>
              u.businessId === biz.id &&
              (targetUserId ? u.id === targetUserId : true) &&
              u.isActive,
          ),
        );

        return matchingBusinesses.map((biz) => ({
          ...biz,
          branches: branches.filter((br) => br.businessId === biz.id),
          users: users
            .filter(
              (u) =>
                u.businessId === biz.id &&
                (targetUserId ? u.id === targetUserId : true) &&
                u.isActive,
            )
            .map((u) => ({
              id: u.id,
              roleId: u.roleId,
              role: roles.find((r) => r.id === u.roleId) ?? null,
            })),
        }));
      },
      findFirst: async ({
        where,
      }: {
        where: {
          id?: string;
          users?: { some?: { id?: string; isActive?: boolean } };
        };
      }) => {
        const targetUserId = where.users?.some?.id;
        const biz = businesses.find(
          (b) =>
            b.id === where.id &&
            users.some(
              (u) =>
                u.businessId === b.id &&
                (targetUserId ? u.id === targetUserId : true) &&
                u.isActive,
            ),
        );
        if (!biz) return null;
        return {
          ...biz,
          branches: branches.filter((br) => br.businessId === biz.id),
          warehouses: warehouses.filter((wh) => wh.businessId === biz.id),
        };
      },
    },
  };
}

describe('Auth & Business Management (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const prismaMock = createInMemoryPrismaMock();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('registers an owner, rejects duplicate email, logs in, enforces business isolation, and exposes Swagger JSON', async () => {
    // 1. Register first owner
    const registerRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Aarav Sharma',
        email: 'aarav@lakshmibilling.in',
        password: 'StrongPass123!',
        businessName: 'Lakshmi Traders',
      })
      .expect(201);

    expect(registerRes.body.ok).toBe(true);
    expect(typeof registerRes.body.data.accessToken).toBe('string');
    expect(registerRes.body.data.business.name).toBe('Lakshmi Traders');
    expect(registerRes.body.data.branch.code).toBe('MAIN');

    const ownerAToken = registerRes.body.data.accessToken as string;
    const ownerABusinessId = registerRes.body.data.business.id as string;

    // 2. Duplicate email returns 409
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Aarav Duplicate',
        email: 'AARAV@lakshmibilling.in',
        password: 'StrongPass123!',
      })
      .expect(409);

    // 3. Register second owner to test cross-business isolation
    const registerOtherRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Meera Nair',
        email: 'meera@otherbiz.in',
        password: 'OtherPass123!',
        businessName: 'Other Enterprises',
      })
      .expect(201);

    const otherBusinessId = registerOtherRes.body.data.business.id as string;
    expect(otherBusinessId).not.toBe(ownerABusinessId);

    // 4. Login returns 200 with valid token, 401 on wrong password
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'aarav@lakshmibilling.in',
        password: 'StrongPass123!',
      })
      .expect(200);

    expect(loginRes.body.ok).toBe(true);
    expect(typeof loginRes.body.data.accessToken).toBe('string');

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: 'aarav@lakshmibilling.in',
        password: 'WrongPassword!',
      })
      .expect(401);

    // 5. GET /api/businesses/me returns 401 without token, 200 with only authenticated user's membership
    await request(app.getHttpServer()).get('/api/businesses/me').expect(401);

    const meRes = await request(app.getHttpServer())
      .get('/api/businesses/me')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(meRes.body.ok).toBe(true);
    expect(meRes.body.data).toHaveLength(1);
    expect(meRes.body.data[0].id).toBe(ownerABusinessId);

    // 6. GET /api/businesses/:otherBusinessId returns 403 (business isolation)
    await request(app.getHttpServer())
      .get(`/api/businesses/${otherBusinessId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(403);

    // Also verify own business succeeds
    const ownBizRes = await request(app.getHttpServer())
      .get(`/api/businesses/${ownerABusinessId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(ownBizRes.body.ok).toBe(true);
    expect(ownBizRes.body.data.id).toBe(ownerABusinessId);

    // 7. GET /api/docs-json returns 200 OpenAPI document
    const docsRes = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    expect(docsRes.body.openapi).toBeDefined();
    expect(docsRes.body.paths['/api/auth/register']).toBeDefined();
    expect(docsRes.body.paths['/api/auth/login']).toBeDefined();
    expect(docsRes.body.paths['/api/businesses/me']).toBeDefined();
  });
});
