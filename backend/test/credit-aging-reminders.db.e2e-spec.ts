import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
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

describe('Credit Limits, Aging & Reminders API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let ownerToken = '';
  let staffToken = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

  let productId = '';
  let customerLimitedId = '';
  let customerUnlimitedId = '';
  let supplierId = '';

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
        businessName: `Credit Biz A ${runId}`,
        legalName: `Credit Biz A Pvt Ltd ${runId}`,
        name: 'Credit Owner A',
        email: `credit-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPassword123!',
        stateCode: '29',
      })
      .expect(201);

    ownerToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const whA = await prisma.warehouse.findFirstOrThrow({
      where: { businessId: bizAId, branchId: bizABranchId },
    });
    bizAWarehouseId = whA.id;

    // Create BILLING_STAFF user in Biz A
    const staffPasswordHash = await hashPassword('StaffPass123!');
    const staffRole = await prisma.role.create({
      data: {
        businessId: bizAId,
        name: 'BILLING_STAFF',
        permissions: { sales: true },
      },
    });
    const staffEmail = `credit-staff-${runId}@lakshmibilling-test.in`;
    await prisma.user.create({
      data: {
        businessId: bizAId,
        roleId: staffRole.id,
        fullName: 'Billing Staff A',
        email: staffEmail,
        passwordHash: staffPasswordHash,
        isActive: true,
      },
    });
    const staffLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: staffEmail, password: 'StaffPass123!' })
      .expect(200);
    staffToken = staffLogin.body.data.accessToken;

    // Register Biz B for cross-business isolation
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Credit Biz B ${runId}`,
        legalName: `Credit Biz B Pvt Ltd ${runId}`,
        name: 'Credit Owner B',
        email: `credit-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPassword123!',
        stateCode: '29',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    // Seed product, customers, and supplier in Biz A
    const prodRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        sku: `CR-SKU-${runId}`,
        name: 'Credit Test Rice 25kg',
        unit: 'BAG',
        salePrice: '1000.00',
        purchasePrice: '800.00',
        taxRate: '0.00',
        stockQty: '100.000',
      })
      .expect(201);
    productId = prodRes.body.data.id;

    const cust1Res = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Limited Credit Customer',
        phone: '9876543210',
      })
      .expect(201);
    customerLimitedId = cust1Res.body.data.id;

    const cust2Res = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Unlimited Credit Customer',
        phone: '9876543211',
        email: 'unlimited@example.com',
      })
      .expect(201);
    customerUnlimitedId = cust2Res.body.data.id;

    const supRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        type: 'SUPPLIER',
        name: 'Wholesale Supplier',
        phone: '9876543212',
      })
      .expect(201);
    supplierId = supRes.body.data.id;
  });

  afterAll(async () => {
    if (createdBusinessIds.length > 0) {
      await prisma.paymentReminder.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.reminderSetting.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.businessCreditSetting.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesReturnItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesReturn.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.inventoryMovement.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.paymentAllocation.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.paymentTransaction.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesInvoice.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.purchaseBill.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    await app.close();
  });

  it('configures business default credit settings, customer limits, unlimited option, and enforces RBAC', async () => {
    // Default settings
    const defaultSettings = await request(app.getHttpServer())
      .get('/api/credit/settings')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(defaultSettings.body.data.defaultUnlimited).toBe(true);
    expect(defaultSettings.body.data.blockOnLimitExceeded).toBe(true);

    // Staff cannot mutate settings -> 403
    await request(app.getHttpServer())
      .patch('/api/credit/settings')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ defaultCreditLimit: '5000.00', defaultUnlimited: false })
      .expect(403);

    // Owner updates business defaults
    const updatedSettings = await request(app.getHttpServer())
      .patch('/api/credit/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        defaultCreditLimit: '3000.00',
        defaultUnlimited: false,
        warningThresholdPercent: '80.00',
        blockOnLimitExceeded: true,
      })
      .expect(200);
    expect(updatedSettings.body.data.defaultCreditLimit).toBe('3000.00');
    expect(updatedSettings.body.data.defaultUnlimited).toBe(false);

    // Staff cannot update customer credit -> 403
    await request(app.getHttpServer())
      .patch(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ creditLimit: '2500.00' })
      .expect(403);

    // Owner sets custom limit on customerLimitedId and unlimited on customerUnlimitedId
    const cust1Update = await request(app.getHttpServer())
      .patch(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        creditLimit: '2500.00',
        isCreditUnlimited: false,
        creditWarningThresholdPercent: '80.00',
        creditBlockEnabled: true,
      })
      .expect(200);
    expect(cust1Update.body.data.effectiveSettings.effectiveLimit).toBe(
      '2500.00',
    );
    expect(cust1Update.body.data.effectiveSettings.effectiveUnlimited).toBe(
      false,
    );

    const cust2Update = await request(app.getHttpServer())
      .patch(`/api/credit/customers/${customerUnlimitedId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isCreditUnlimited: true })
      .expect(200);
    expect(cust2Update.body.data.effectiveSettings.effectiveUnlimited).toBe(
      true,
    );
    expect(cust2Update.body.data.creditStatus.status).toBe('UNLIMITED');

    // Staff can run pre-check on /api/credit/customers/:partyId/check
    const checkRes = await request(app.getHttpServer())
      .post(`/api/credit/customers/${customerLimitedId}/check`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ additionalAmount: '3000.00' })
      .expect(201);
    expect(checkRes.body.data.allowed).toBe(false);
    expect(checkRes.body.data.willExceed).toBe(true);
    expect(checkRes.body.data.canOverride).toBe(false);
  });

  it('blocks sales invoice when credit limit exceeded, allows manager override with AuditLog, and blocks staff override', async () => {
    // Attempt 3000.00 credit invoice on 2500.00 limit without override -> 400
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        customerId: customerLimitedId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CREDIT',
        items: [{ productId, quantity: '3.000' }],
      })
      .expect(400);

    // Staff attempts override -> 403
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        customerId: customerLimitedId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CREDIT',
        creditOverrideReason: 'Staff trying to override',
        items: [{ productId, quantity: '3.000' }],
      })
      .expect(403);

    // Owner overrides with reason -> 201 + AuditLog
    const overrideRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        customerId: customerLimitedId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CREDIT',
        creditOverrideReason: 'Approved by owner for trusted wholesale buyer',
        items: [{ productId, quantity: '3.000' }],
      })
      .expect(201);

    const invoiceId = overrideRes.body.data.id;
    const invoiceItemId = overrideRes.body.data.items[0].id;
    const savedInvoice = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: invoiceId },
    });
    expect(savedInvoice.creditOverrideReason).toBe(
      'Approved by owner for trusted wholesale buyer',
    );
    expect(savedInvoice.creditOverrideByUserId).toBeTruthy();
    expect(savedInvoice.creditOverrideAt).toBeTruthy();

    const overrideAudit = await prisma.auditLog.findFirst({
      where: {
        businessId: bizAId,
        action: 'CREDIT_LIMIT_OVERRIDE',
        entityId: invoiceId,
      },
    });
    expect(overrideAudit).toBeTruthy();

    // Verify exposure is now 3000.00 (EXCEEDED)
    const creditDetail1 = await request(app.getHttpServer())
      .get(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(creditDetail1.body.data.breakdown.currentExposure).toBe('3000.00');
    expect(creditDetail1.body.data.creditStatus.status).toBe('EXCEEDED');

    // Record partial payment of 1000.00 -> exposure drops to 2000.00 (WARNING at 80%)
    await request(app.getHttpServer())
      .post('/api/payments/receipts')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        partyId: customerLimitedId,
        branchId: bizABranchId,
        mode: 'UPI',
        amount: '1000.00',
        allocations: [{ salesInvoiceId: invoiceId, amount: '1000.00' }],
      })
      .expect(201);

    const creditDetail2 = await request(app.getHttpServer())
      .get(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(creditDetail2.body.data.breakdown.currentExposure).toBe('2000.00');
    expect(creditDetail2.body.data.creditStatus.status).toBe('WARNING');

    // Create and approve a SalesReturn for 1000.00 (1 bag) -> exposure drops to 1000.00 (OK)
    const retCreate = await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        originalInvoiceId: invoiceId,
        settlementType: 'CUSTOMER_CREDIT',
        reason: 'DAMAGED',
        items: [
          {
            originalInvoiceItemId: invoiceItemId,
            quantity: '1.000',
            condition: 'DAMAGED',
          },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/sales/returns/${retCreate.body.data.id}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(201);

    const creditDetail3 = await request(app.getHttpServer())
      .get(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(creditDetail3.body.data.breakdown.salesReturnCredits).toBe(
      '1000.00',
    );
    expect(creditDetail3.body.data.breakdown.currentExposure).toBe('1000.00');
    expect(creditDetail3.body.data.creditStatus.status).toBe('OK');

    // Unlimited customer can take large credit invoice without block
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        customerId: customerUnlimitedId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CREDIT',
        items: [{ productId, quantity: '5.000' }],
      })
      .expect(201);
  });

  it('computes AR and AP aging across 5 buckets with asOfDate historical cutoff and reconciliation', async () => {
    // Seed 5 invoices across all 5 buckets relative to 2026-12-18 IST
    const createAgingInvoice = async (
      invoiceNumber: string,
      issuedAt: string,
      dueDate: string,
      amount: string,
    ) => {
      return prisma.salesInvoice.create({
        data: {
          businessId: bizAId,
          branchId: bizABranchId,
          warehouseId: bizAWarehouseId,
          customerId: customerUnlimitedId,
          invoiceNumber,
          issuedAt: new Date(issuedAt),
          dueDate: new Date(dueDate),
          paymentMode: 'CREDIT',
          status: 'UNPAID',
          subtotal: amount,
          totalAmount: amount,
          paidAmount: '0.00',
        },
      });
    };

    // Relative to asOfDate = 2026-12-18:
    // CURRENT: due 2026-12-20
    await createAgingInvoice(
      `AG-CUR-${runId}`,
      '2026-12-15T10:00:00.000Z',
      '2026-12-20T10:00:00.000Z',
      '100.00',
    );
    // DAYS_1_30: due 2026-12-08 (10 days overdue)
    await createAgingInvoice(
      `AG-1-30-${runId}`,
      '2026-11-28T10:00:00.000Z',
      '2026-12-08T10:00:00.000Z',
      '200.00',
    );
    // DAYS_31_60: due 2026-11-05 (43 days overdue)
    await createAgingInvoice(
      `AG-31-60-${runId}`,
      '2026-10-25T10:00:00.000Z',
      '2026-11-05T10:00:00.000Z',
      '300.00',
    );
    // DAYS_61_90: due 2026-10-05 (74 days overdue)
    await createAgingInvoice(
      `AG-61-90-${runId}`,
      '2026-09-25T10:00:00.000Z',
      '2026-10-05T10:00:00.000Z',
      '400.00',
    );
    // DAYS_OVER_90: due 2026-09-01 (108 days overdue)
    await createAgingInvoice(
      `AG-90P-${runId}`,
      '2026-08-15T10:00:00.000Z',
      '2026-09-01T10:00:00.000Z',
      '500.00',
    );

    const arRes = await request(app.getHttpServer())
      .get(
        `/api/aging/receivables?asOfDate=2026-12-18&customerId=${customerUnlimitedId}`,
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);

    const { buckets, totalReceivables, overdueReceivables } =
      arRes.body.data.summary;
    expect(buckets.days1To30).toBe('200.00');
    expect(buckets.days31To60).toBe('300.00');
    expect(buckets.days61To90).toBe('400.00');
    expect(buckets.daysOver90).toBe('500.00');
    // Note: customerUnlimitedId also had the 5000.00 invoice from previous test (issued today, no dueDate -> CURRENT)
    expect(Number(overdueReceivables)).toBe(1400);
    expect(Number(totalReceivables)).toBeGreaterThanOrEqual(1500);

    // Historical asOfDate = 2026-10-10 excludes Nov/Dec invoices
    const histRes = await request(app.getHttpServer())
      .get(
        `/api/aging/receivables?asOfDate=2026-10-10&customerId=${customerUnlimitedId}`,
      )
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(histRes.body.data.summary.totalReceivables).toBe('900.00'); // 400 + 500

    // Seed PurchaseBill for AP aging
    await prisma.purchaseBill.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId,
        billNumber: `AP-BILL-${runId}`,
        billedAt: new Date('2026-11-01T10:00:00.000Z'),
        dueDate: new Date('2026-11-10T10:00:00.000Z'), // 38 days overdue on 2026-12-18
        paymentMode: 'CREDIT',
        status: 'UNPAID',
        subtotal: '750.00',
        totalAmount: '750.00',
        paidAmount: '0.00',
      },
    });

    const apRes = await request(app.getHttpServer())
      .get('/api/aging/payables?asOfDate=2026-12-18')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(apRes.body.data.summary.totalPayables).toBe('750.00');
    expect(apRes.body.data.summary.buckets.days31To60).toBe('750.00');
  });

  it('manages reminder settings, candidates, send, duplicate 409 rejection, and history', async () => {
    // Update reminder settings
    const setRes = await request(app.getHttpServer())
      .patch('/api/reminders/settings')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        upcomingDaysBefore: 5,
        overdueIntervalsDays: [1, 7, 15, 30],
        defaultChannel: 'IN_APP',
        autoRemindersEnabled: true,
      })
      .expect(200);
    expect(setRes.body.data.upcomingDaysBefore).toBe(5);

    // Fetch candidates
    const candRes = await request(app.getHttpServer())
      .get('/api/reminders/candidates?type=OVERDUE')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(candRes.body.data.candidates.length).toBeGreaterThanOrEqual(1);
    const firstCand = candRes.body.data.candidates[0];
    expect(firstCand.alreadySentForPeriod).toBe(false);

    // Send IN_APP reminder -> RECORDED
    const sendRes = await request(app.getHttpServer())
      .post('/api/reminders/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        partyId: firstCand.partyId,
        invoiceId: firstCand.invoiceId,
        channel: 'IN_APP',
        periodKey: firstCand.periodKey,
      })
      .expect(201);
    expect(sendRes.body.data.status).toBe('RECORDED');

    // Duplicate send for same (businessId, invoiceId, periodKey) -> 409
    await request(app.getHttpServer())
      .post('/api/reminders/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        partyId: firstCand.partyId,
        invoiceId: firstCand.invoiceId,
        channel: 'IN_APP',
        periodKey: firstCand.periodKey,
      })
      .expect(409);

    // Send EMAIL for customerLimitedId (no email) -> FAILED with failureReason
    const cust1LimitedInv = await prisma.salesInvoice.findFirstOrThrow({
      where: { businessId: bizAId, customerId: customerLimitedId },
    });
    const failedEmailRes = await request(app.getHttpServer())
      .post('/api/reminders/send')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        partyId: customerLimitedId,
        invoiceId: cust1LimitedInv.id,
        channel: 'EMAIL',
        periodKey: `MANUAL_EMAIL_${runId}`,
      })
      .expect(201);
    expect(failedEmailRes.body.data.status).toBe('FAILED');
    expect(failedEmailRes.body.data.failureReason).toContain('email');

    // Candidates now reflect alreadySentForPeriod = true
    const candResAfter = await request(app.getHttpServer())
      .get('/api/reminders/candidates?type=OVERDUE')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    const updatedCand = candResAfter.body.data.candidates.find(
      (c: { invoiceId: string; periodKey: string }) =>
        c.invoiceId === firstCand.invoiceId &&
        c.periodKey === firstCand.periodKey,
    );
    expect(updatedCand?.alreadySentForPeriod).toBe(true);

    // History returns both records
    const histRes = await request(app.getHttpServer())
      .get('/api/reminders/history')
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(200);
    expect(histRes.body.data.items.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces cross-business isolation (403/404)', async () => {
    await request(app.getHttpServer())
      .get(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/credit/customers/${customerLimitedId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ creditLimit: '9999.00' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/aging/receivables?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/reminders/candidates?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .expect(403);
  });
});
