import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { setupSwagger } from '../src/swagger';

const ALLOWED_DB_NAME = 'lakshmi_billing_dev';

function loadEnvIfUnset(envPath: string): void {
  if (process.env.DATABASE_URL) {
    return;
  }
  if (!fs.existsSync(envPath)) {
    return;
  }

  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIndex).trim();
    let value = trimmed.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function assertAllowedDatabase(databaseUrl: string | undefined): void {
  if (!databaseUrl) {
    throw new Error(
      `DATABASE_URL is not set; refusing to run DB e2e tests without targeting ${ALLOWED_DB_NAME}.`,
    );
  }

  let dbName: string;
  try {
    const parsed = new URL(databaseUrl);
    dbName = parsed.pathname.replace(/^\//, '');
  } catch {
    throw new Error(
      `Invalid DATABASE_URL; refusing to run DB e2e tests without targeting ${ALLOWED_DB_NAME}.`,
    );
  }

  if (dbName !== ALLOWED_DB_NAME) {
    throw new Error(
      `Refusing to run DB e2e tests against "${dbName}". Only "${ALLOWED_DB_NAME}" is permitted.`,
    );
  }
}

describe('Auth & Business Management (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const ownerAEmail = `owner-a-${runId}@lakshmibilling-test.in`;
  const ownerAPassword = 'StrongPass123!';
  const ownerBEmail = `owner-b-${runId}@lakshmibilling-test.in`;
  const ownerBPassword = 'OtherPass123!';

  let ownerAToken = '';
  let businessAId = '';
  let businessBId = '';

  beforeAll(async () => {
    const envPath = path.resolve(__dirname, '..', '.env');
    loadEnvIfUnset(envPath);
    assertAllowedDatabase(process.env.DATABASE_URL);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    try {
      if (prisma && createdBusinessIds.length > 0) {
        await prisma.auditLog.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.user.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.role.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.warehouse.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.branch.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.business.deleteMany({
          where: { id: { in: createdBusinessIds } },
        });
      }
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('POST /api/auth/register creates Owner A + Business A and persists records in lakshmi_billing_dev', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Aarav Sharma',
        email: ownerAEmail,
        password: ownerAPassword,
        businessName: `Lakshmi Traders ${runId}`,
      })
      .expect(201);

    expect(res.body.ok).toBe(true);
    expect(typeof res.body.data.accessToken).toBe('string');
    expect(res.body.data.business.name).toBe(`Lakshmi Traders ${runId}`);
    expect(res.body.data.branch.code).toBe('MAIN');

    ownerAToken = res.body.data.accessToken as string;
    businessAId = res.body.data.business.id as string;
    createdBusinessIds.push(businessAId);

    const userId = res.body.data.user.id as string;

    const [business, branch, warehouse, role, user, auditLog] =
      await Promise.all([
        prisma.business.findUnique({ where: { id: businessAId } }),
        prisma.branch.findUnique({
          where: {
            businessId_code: { businessId: businessAId, code: 'MAIN' },
          },
        }),
        prisma.warehouse.findUnique({
          where: {
            businessId_code: { businessId: businessAId, code: 'MAIN-WH' },
          },
        }),
        prisma.role.findUnique({
          where: {
            businessId_name: { businessId: businessAId, name: 'OWNER' },
          },
        }),
        prisma.user.findUnique({ where: { id: userId } }),
        prisma.auditLog.findFirst({
          where: {
            businessId: businessAId,
            actorUserId: userId,
            action: 'OWNER_REGISTERED',
          },
        }),
      ]);

    expect(business).not.toBeNull();
    expect(business?.name).toBe(`Lakshmi Traders ${runId}`);

    expect(branch).not.toBeNull();
    expect(branch?.code).toBe('MAIN');
    expect(branch?.isDefault).toBe(true);

    expect(warehouse).not.toBeNull();
    expect(warehouse?.code).toBe('MAIN-WH');
    expect(warehouse?.branchId).toBe(branch?.id);
    expect(warehouse?.isDefault).toBe(true);

    expect(role).not.toBeNull();
    expect(role?.name).toBe('OWNER');
    expect(role?.isSystem).toBe(true);

    expect(user).not.toBeNull();
    expect(user?.email).toBe(ownerAEmail);
    expect(user?.businessId).toBe(businessAId);
    expect(user?.roleId).toBe(role?.id);

    expect(auditLog).not.toBeNull();
    expect(auditLog?.action).toBe('OWNER_REGISTERED');
    expect(auditLog?.entityType).toBe('User');
    expect(auditLog?.entityId).toBe(userId);
  });

  it('POST /api/auth/register rejects duplicate email with 409', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Aarav Duplicate',
        email: ownerAEmail.toUpperCase(),
        password: ownerAPassword,
      })
      .expect(409);
  });

  it('POST /api/auth/login returns 200 with accessToken for valid credentials and 401 for wrong password', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: ownerAEmail,
        password: ownerAPassword,
      })
      .expect(200);

    expect(loginRes.body.ok).toBe(true);
    expect(typeof loginRes.body.data.accessToken).toBe('string');

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({
        email: ownerAEmail,
        password: 'WrongPassword!',
      })
      .expect(401);
  });

  it('GET /api/businesses/me returns 401 without token and 200 with only Business A for Owner A', async () => {
    await request(app.getHttpServer()).get('/api/businesses/me').expect(401);

    const meRes = await request(app.getHttpServer())
      .get('/api/businesses/me')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(meRes.body.ok).toBe(true);
    expect(meRes.body.data).toHaveLength(1);
    expect(meRes.body.data[0].id).toBe(businessAId);
  });

  it('enforces cross-business isolation between Owner A and Business B', async () => {
    const registerBRes = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        name: 'Meera Nair',
        email: ownerBEmail,
        password: ownerBPassword,
        businessName: `Other Enterprises ${runId}`,
      })
      .expect(201);

    businessBId = registerBRes.body.data.business.id as string;
    createdBusinessIds.push(businessBId);
    expect(businessBId).not.toBe(businessAId);

    await request(app.getHttpServer())
      .get(`/api/businesses/${businessBId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(403);

    const ownRes = await request(app.getHttpServer())
      .get(`/api/businesses/${businessAId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(ownRes.body.ok).toBe(true);
    expect(ownRes.body.data.id).toBe(businessAId);
  });
});
