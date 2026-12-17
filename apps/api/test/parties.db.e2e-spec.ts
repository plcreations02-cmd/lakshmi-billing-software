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

describe('Parties API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizAUserId = '';
  let bizABranchId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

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

    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Parties Biz A ${runId}`,
        legalName: `Parties Biz A Pvt Ltd ${runId}`,
        name: 'Parties Owner A',
        email: `parties-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizAUserId = bizAReg.body.data.user.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Parties Biz B ${runId}`,
        legalName: `Parties Biz B Pvt Ltd ${runId}`,
        name: 'Parties Owner B',
        email: `parties-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.salesInvoice.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.party.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('creates CUSTOMER, SUPPLIER, and BOTH parties with decimal preservation and AuditLog', async () => {
    const customerRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Alpha Retailers',
        phone: '9876543210',
        email: '',
        gstin: '29ABCDE1234F1Z5',
        stateCode: '29',
        address: 'Bengaluru',
        branchId: bizABranchId,
        openingBalance: '1250.50',
        creditLimit: '25000.00',
      })
      .expect(201);

    expect(customerRes.body.ok).toBe(true);
    expect(customerRes.body.data.email).toBeNull();
    expect(customerRes.body.data.openingBalance).toBe('1250.50');
    expect(customerRes.body.data.currentBalance).toBe('1250.50');
    expect(customerRes.body.data.creditLimit).toBe('25000.00');

    const supplierRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'SUPPLIER',
        name: 'Beta Distributors',
        phone: '9988776655',
        openingBalance: '500.00',
      })
      .expect(201);

    expect(supplierRes.body.data.type).toBe('SUPPLIER');

    const bothRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'BOTH',
        name: 'Gamma Wholesale',
        email: 'gamma@example.com',
        openingBalance: '0.00',
        isActive: false,
      })
      .expect(201);

    expect(bothRes.body.data.type).toBe('BOTH');
    expect(bothRes.body.data.isActive).toBe(false);

    const logs = await prisma.auditLog.findMany({
      where: {
        businessId: bizAId,
        entityType: 'Party',
        action: 'PARTY_CREATED',
      },
    });
    expect(logs.length).toBeGreaterThanOrEqual(3);
  });

  it('supports type filtering (CUSTOMER includes BOTH), search, and pagination', async () => {
    const customerList = await request(app.getHttpServer())
      .get('/api/parties?type=CUSTOMER&page=1&limit=2')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(customerList.body.ok).toBe(true);
    expect(customerList.body.data.total).toBe(2);
    expect(customerList.body.data.limit).toBe(2);
    expect(customerList.body.data.totalPages).toBe(1);
    expect(
      customerList.body.data.items.map((p: { type: string }) => p.type).sort(),
    ).toEqual(['BOTH', 'CUSTOMER']);

    const searchRes = await request(app.getHttpServer())
      .get('/api/parties?search=beta')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(searchRes.body.data.total).toBe(1);
    expect(searchRes.body.data.items[0].name).toBe('Beta Distributors');

    const activeFilter = await request(app.getHttpServer())
      .get('/api/parties?isActive=false')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(activeFilter.body.data.total).toBe(1);
    expect(activeFilter.body.data.items[0].name).toBe('Gamma Wholesale');
  });

  it('gets, updates (adjusting currentBalance on openingBalance change), and deletes party with AuditLog', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Delta Mart',
        openingBalance: '100.00',
      })
      .expect(201);

    const partyId = created.body.data.id as string;

    const fetched = await request(app.getHttpServer())
      .get(`/api/parties/${partyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(fetched.body.data._count).toEqual({
      salesInvoices: 0,
      purchaseBills: 0,
      paymentTransactions: 0,
    });

    const updated = await request(app.getHttpServer())
      .patch(`/api/parties/${partyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        name: 'Delta Supermart',
        openingBalance: '250.25',
      })
      .expect(200);

    expect(updated.body.data.name).toBe('Delta Supermart');
    expect(updated.body.data.openingBalance).toBe('250.25');
    expect(updated.body.data.currentBalance).toBe('250.25');

    await request(app.getHttpServer())
      .delete(`/api/parties/${partyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(`/api/parties/${partyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(404);

    const deleteLog = await prisma.auditLog.findFirst({
      where: {
        businessId: bizAId,
        entityType: 'Party',
        entityId: partyId,
        action: 'PARTY_DELETED',
      },
    });
    expect(deleteLog).not.toBeNull();
  });

  it('returns 409 Conflict when deleting a party that has an invoice', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Invoiced Customer',
      })
      .expect(201);

    const partyId = created.body.data.id as string;

    await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        customerId: partyId,
        invoiceNumber: `INV-PARTY-${runId}`,
        paymentMode: 'CASH',
        status: 'PAID',
        subtotal: '100.00',
        taxAmount: '18.00',
        totalAmount: '118.00',
        paidAmount: '118.00',
        createdByUserId: bizAUserId,
      },
    });

    await request(app.getHttpServer())
      .delete(`/api/parties/${partyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(409);
  });

  it('enforces cross-business isolation (403 on foreign business/branch, 404 on foreign party)', async () => {
    const bizBParty = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Biz B Only Party',
      })
      .expect(201);

    const bizBPartyId = bizBParty.body.data.id as string;

    await request(app.getHttpServer())
      .get('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('x-business-id', bizBId)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/parties?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/parties/${bizBPartyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/parties/${bizBPartyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ name: 'Hijack Attempt' })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/parties/${bizBPartyId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(404);
  });
});
