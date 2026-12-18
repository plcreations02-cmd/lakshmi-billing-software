import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { getJwtAccessSecret } from '../src/modules/identity-access/jwt-auth.guard';
import { signAccessToken } from '../src/modules/identity-access/jwt.util';
import { hashPassword } from '../src/modules/identity-access/password.util';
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

describe('Expenses & Petty Cash API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizABranchId = '';

  let bizAManagerToken = '';
  let bizAStaffToken = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

  let regularExpenseId = '';
  let regularExpenseRef = '';
  let pettyCashExpenseId = '';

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
        businessName: `Expenses Biz A ${runId}`,
        legalName: `Expenses Biz A Pvt Ltd ${runId}`,
        name: 'Expenses Owner A',
        email: `expenses-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Expenses Biz B ${runId}`,
        legalName: `Expenses Biz B Pvt Ltd ${runId}`,
        name: 'Expenses Owner B',
        email: `expenses-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    const passwordHash = await hashPassword('StrongPass123!');

    const [managerRole, staffRole] = await Promise.all([
      prisma.role.create({
        data: {
          businessId: bizAId,
          name: 'MANAGER',
          permissions: { sales: true, expenses: true },
        },
      }),
      prisma.role.create({
        data: {
          businessId: bizAId,
          name: 'BILLING_STAFF',
          permissions: { sales: true },
        },
      }),
    ]);

    const [managerUser, staffUser] = await Promise.all([
      prisma.user.create({
        data: {
          businessId: bizAId,
          roleId: managerRole.id,
          email: `expenses-manager-${runId}@lakshmibilling-test.in`,
          passwordHash,
          fullName: 'Expenses Manager',
        },
      }),
      prisma.user.create({
        data: {
          businessId: bizAId,
          roleId: staffRole.id,
          email: `expenses-staff-${runId}@lakshmibilling-test.in`,
          passwordHash,
          fullName: 'Billing Staff User',
        },
      }),
    ]);

    bizAManagerToken = signAccessToken(
      {
        userId: managerUser.id,
        email: managerUser.email,
        businessId: bizAId,
        roleId: managerRole.id,
        roleName: managerRole.name,
      },
      getJwtAccessSecret(),
      3600,
    );

    bizAStaffToken = signAccessToken(
      {
        userId: staffUser.id,
        email: staffUser.email,
        businessId: bizAId,
        roleId: staffRole.id,
        roleName: staffRole.name,
      },
      getJwtAccessSecret(),
      3600,
    );
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.expense.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.paymentTransaction.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.documentSequence.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.idempotencyKey.deleteMany({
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

  it('creates a regular expense with receipt attachment, OUT PaymentTransaction, DocumentSequence, and AuditLog', async () => {
    const incurredAt = new Date().toISOString();
    const res = await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        category: 'Electricity',
        title: 'Shop Electricity Bill',
        payeeName: 'BESCOM',
        amount: '3450.50',
        paymentMode: 'UPI',
        branchId: bizABranchId,
        isPettyCash: false,
        incurredAt,
        notes: 'Paid via business UPI',
        receiptAttachment: {
          fileName: 'bescom-bill.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 124000,
          storageKey: 'receipts/bescom-bill.pdf',
        },
      })
      .expect(201);

    expect(res.body.ok).toBe(true);
    const data = res.body.data;
    regularExpenseId = data.id;
    regularExpenseRef = data.referenceNumber;

    expect(data.referenceNumber).toMatch(/^EXP-\d{4}-\d{2}-0001$/);
    expect(data.amount).toBe('3450.50');
    expect(data.status).toBe('POSTED');
    expect(data.isPettyCash).toBe(false);
    expect(data.receiptAttachment).toEqual({
      fileName: 'bescom-bill.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 124000,
      storageKey: 'receipts/bescom-bill.pdf',
    });
    expect(data.paymentTransaction).toMatchObject({
      direction: 'OUT',
      mode: 'UPI',
      status: 'POSTED',
      amount: '3450.50',
      referenceNumber: `PAY-${regularExpenseRef}`,
    });

    const [seq, auditLog] = await Promise.all([
      prisma.documentSequence.findFirst({
        where: { businessId: bizAId, docType: 'EXPENSE' },
      }),
      prisma.auditLog.findFirst({
        where: {
          businessId: bizAId,
          action: 'EXPENSE_CREATED',
          entityId: regularExpenseId,
        },
      }),
    ]);

    expect(seq).not.toBeNull();
    expect(seq?.nextNumber).toBe(2);
    expect(auditLog).not.toBeNull();
  });

  it('creates a petty cash expense with custom category and PC- sequence', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .send({
        category: 'Staff Refreshments',
        title: 'Tea and Biscuits',
        payeeName: 'Corner Tea Stall',
        amount: '249.50',
        paymentMode: 'CASH',
        isPettyCash: true,
        notes: 'Afternoon snacks for counter staff',
      })
      .expect(201);

    const data = res.body.data;
    pettyCashExpenseId = data.id;

    expect(data.referenceNumber).toMatch(/^PC-\d{4}-\d{2}-0001$/);
    expect(data.isPettyCash).toBe(true);
    expect(data.category).toBe('Staff Refreshments');
    expect(data.paymentTransaction.direction).toBe('OUT');
    expect(data.paymentTransaction.referenceNumber).toBe(
      `PAY-${data.referenceNumber}`,
    );
  });

  it('edits permitted metadata while preserving authoritative amount and paymentMode, and returns categories & summary', async () => {
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/expenses/${regularExpenseId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        title: 'Shop Electricity Bill (Revised)',
        payeeName: 'BESCOM Bangalore',
        notes: 'Verified receipt',
        amount: '99999.00',
        paymentMode: 'CASH',
      })
      .expect(200);

    expect(patchRes.body.data.title).toBe('Shop Electricity Bill (Revised)');
    expect(patchRes.body.data.payeeName).toBe('BESCOM Bangalore');
    expect(patchRes.body.data.amount).toBe('3450.50');
    expect(patchRes.body.data.paymentMode).toBe('UPI');
    expect(
      patchRes.body.data.auditLogs.some(
        (log: { action: string }) => log.action === 'EXPENSE_UPDATED',
      ),
    ).toBe(true);

    const categoriesRes = await request(app.getHttpServer())
      .get('/api/expenses/categories')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(categoriesRes.body.data.defaults).toContain('Electricity');
    expect(categoriesRes.body.data.custom).toContain('Staff Refreshments');
    expect(categoriesRes.body.data.all).toContain('Staff Refreshments');

    const summaryRes = await request(app.getHttpServer())
      .get('/api/expenses/summary')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(summaryRes.body.data.totalExpenses).toBe('3700.00');
    expect(summaryRes.body.data.pettyCashTotal).toBe('249.50');
    expect(summaryRes.body.data.regularExpensesTotal).toBe('3450.50');
    expect(summaryRes.body.data.expenseCount).toBe(2);
    expect(summaryRes.body.data.categoryBreakdown).toHaveLength(2);
    expect(summaryRes.body.data.monthlyBreakdown.length).toBeGreaterThanOrEqual(
      1,
    );

    const listRes = await request(app.getHttpServer())
      .get('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(listRes.body.data.total).toBe(2);
    expect(listRes.body.data.summary).toEqual({
      totalAmount: '3700.00',
      pettyCashAmount: '249.50',
    });
  });

  it('supports Idempotency-Key replay, rejects mismatched payload with 409, and rejects invalid amount with 400', async () => {
    const idemKey = `exp-idem-${runId}`;
    const payload = {
      category: 'Internet',
      title: 'Fiber Broadband Bill',
      amount: '1180.00',
      paymentMode: 'UPI',
      isPettyCash: false,
    };

    const first = await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', idemKey)
      .send(payload)
      .expect(201);

    const replay = await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', idemKey)
      .send(payload)
      .expect(201);

    expect(replay.body.data.id).toBe(first.body.data.id);
    expect(replay.body.data.referenceNumber).toBe(
      first.body.data.referenceNumber,
    );

    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', idemKey)
      .send({ ...payload, amount: '1200.00' })
      .expect(409);

    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ ...payload, amount: '0.00' })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ ...payload, amount: '-50.00' })
      .expect(400);
  });

  it('cancels an expense with IN reversal PaymentTransaction, rejects duplicate cancel (409) and edit (400)', async () => {
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/expenses/${regularExpenseId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Entered against wrong billing cycle' })
      .expect(201);

    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.data.cancellationReason).toBe(
      'Entered against wrong billing cycle',
    );
    expect(cancelRes.body.data.cancelledAt).not.toBeNull();

    const [reversalTx, cancelAudit] = await Promise.all([
      prisma.paymentTransaction.findFirst({
        where: {
          businessId: bizAId,
          referenceNumber: `REV-${regularExpenseRef}`,
        },
      }),
      prisma.auditLog.findFirst({
        where: {
          businessId: bizAId,
          action: 'EXPENSE_CANCELLED',
          entityId: regularExpenseId,
        },
      }),
    ]);

    expect(reversalTx).not.toBeNull();
    expect(reversalTx?.direction).toBe('IN');
    expect(reversalTx?.mode).toBe('UPI');
    expect(reversalTx?.amount.toFixed(2)).toBe('3450.50');
    expect(cancelAudit).not.toBeNull();

    await request(app.getHttpServer())
      .post(`/api/expenses/${regularExpenseId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Duplicate cancel' })
      .expect(409);

    await request(app.getHttpServer())
      .patch(`/api/expenses/${regularExpenseId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ title: 'Should fail on cancelled expense' })
      .expect(400);

    const summaryAfterCancel = await request(app.getHttpServer())
      .get('/api/expenses/summary')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    // Remaining posted expenses: 249.50 (petty cash) + 1180.00 (internet) = 1429.50
    expect(summaryAfterCancel.body.data.totalExpenses).toBe('1429.50');
    expect(summaryAfterCancel.body.data.pettyCashTotal).toBe('249.50');
    expect(summaryAfterCancel.body.data.regularExpensesTotal).toBe('1180.00');
  });

  it('enforces RBAC: BILLING_STAFF gets 403 while OWNER and MANAGER succeed', async () => {
    await request(app.getHttpServer())
      .get('/api/expenses')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({
        category: 'Transport',
        title: 'Unauthorized Auto Fare',
        amount: '100.00',
        paymentMode: 'CASH',
      })
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/expenses')
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .expect(200);
  });

  it('enforces cross-business isolation (403/404)', async () => {
    await request(app.getHttpServer())
      .get(`/api/expenses/${pettyCashExpenseId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/expenses/${pettyCashExpenseId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ title: 'Cross-tenant hijack' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/expenses/${pettyCashExpenseId}/cancel`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Cross-tenant cancel' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/expenses?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);
  });
});
