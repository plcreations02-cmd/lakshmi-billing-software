import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { hashPassword } from '../src/modules/identity-access/password.util';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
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

describe('M23 Notifications, Transactional Outbox & Free Email API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let notificationsService: NotificationsService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let ownerAToken = '';
  let ownerAUserId = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';

  let staffAToken = '';
  let staffAUserId = '';

  let ownerBToken = '';
  let bizBId = '';

  let productAId = '';
  let customerAId = '';

  let bizANotificationId = '';
  let bizATemplateId = '';
  let bizAOutboxId = '';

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
    notificationsService = app.get(NotificationsService);

    // 1. Register Business A (OWNER)
    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `M23 Notify Biz A ${runId}`,
        legalName: `M23 Notify Biz A Pvt Ltd ${runId}`,
        name: 'Notify Owner A',
        email: `m23-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    ownerAToken = bizAReg.body.data.accessToken;
    ownerAUserId = bizAReg.body.data.user.id;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const whA = await prisma.warehouse.findFirstOrThrow({
      where: { businessId: bizAId },
    });
    bizAWarehouseId = whA.id;

    // 2. Create BILLING_STAFF in Business A
    const staffRole = await prisma.role.create({
      data: {
        businessId: bizAId,
        name: 'BILLING_STAFF',
        permissions: { sales: true },
      },
    });
    const staffEmail = `m23-staff-${runId}@lakshmibilling-test.in`;
    const staffPasswordHash = await hashPassword('StaffPass123!');
    const staffUser = await prisma.user.create({
      data: {
        businessId: bizAId,
        roleId: staffRole.id,
        fullName: 'Notify Billing Staff A',
        email: staffEmail,
        passwordHash: staffPasswordHash,
        isActive: true,
      },
    });
    staffAUserId = staffUser.id;

    const staffLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: staffEmail, password: 'StaffPass123!' })
      .expect(200);
    staffAToken = staffLogin.body.data.accessToken;

    // 3. Register Business B for cross-business isolation
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `M23 Notify Biz B ${runId}`,
        legalName: `M23 Notify Biz B Pvt Ltd ${runId}`,
        name: 'Notify Owner B',
        email: `m23-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    ownerBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    createdBusinessIds.push(bizBId);

    // 4. Create product + customer for sales invoice event integration
    const prodRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        sku: `M23-ITEM-${runId}`,
        name: 'M23 Test Tea Pack',
        category: 'Groceries',
        hsnCode: '0902',
        unit: 'PCS',
        purchasePrice: '100.00',
        salePrice: '150.00',
        taxRate: '5.00',
        stockQty: '50.000',
        reorderLevel: '5.000',
      })
      .expect(201);
    productAId = prodRes.body.data.id;

    const custRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'M23 Event Customer',
        phone: '9876543210',
        stateCode: '29',
        openingBalance: '0.00',
      })
      .expect(201);
    customerAId = custRes.body.data.id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.notificationAttempt.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.notificationOutbox.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.notification.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.notificationPreference.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.notificationTemplate.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.businessEmailConfig.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.journalEntryLine.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.journalEntry.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.paymentTransaction.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.salesInvoiceItem.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.salesInvoice.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.inventoryMovement.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.inventoryBalance.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.idempotencyKey.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.documentSequence.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.auditLog.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.product.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.party.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.business.deleteMany({
          where: { id: { in: createdBusinessIds } },
        });
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('1. handles in-app notifications list, unread count, mark read, mark-all-read, archive, and user preferences', async () => {
    // Send two test in-app notifications to Owner A
    await request(app.getHttpServer())
      .post('/api/notifications/test')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        channel: 'IN_APP',
        title: 'First Alert',
        body: 'First alert body',
      })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/notifications/test')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        channel: 'IN_APP',
        title: 'Second Alert',
        body: 'Second alert body',
      })
      .expect(200);

    const listRes = await request(app.getHttpServer())
      .get('/api/notifications')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    expect(listRes.body.ok).toBe(true);
    expect(listRes.body.data.items.length).toBeGreaterThanOrEqual(2);
    expect(listRes.body.data.unreadCount).toBe(2);

    const firstId = listRes.body.data.items[0].id as string;
    const secondId = listRes.body.data.items[1].id as string;
    bizANotificationId = firstId;

    // Mark first as read
    const readRes = await request(app.getHttpServer())
      .patch(`/api/notifications/${firstId}/read`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ isRead: true })
      .expect(200);
    expect(readRes.body.data.isRead).toBe(true);
    expect(readRes.body.data.readAt).toBeTruthy();

    // Unread count is now 1
    const unreadRes = await request(app.getHttpServer())
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(unreadRes.body.data.unreadCount).toBe(1);

    // Mark all read
    const readAllRes = await request(app.getHttpServer())
      .post('/api/notifications/read-all')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(readAllRes.body.data.updatedCount).toBe(1);

    const unreadAfterRes = await request(app.getHttpServer())
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(unreadAfterRes.body.data.unreadCount).toBe(0);

    // Archive second notification
    const archiveRes = await request(app.getHttpServer())
      .patch(`/api/notifications/${secondId}/archive`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ isArchived: true })
      .expect(200);
    expect(archiveRes.body.data.isArchived).toBe(true);

    // Preferences get & update
    const prefDefault = await request(app.getHttpServer())
      .get('/api/notifications/preferences')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(prefDefault.body.data.inAppEnabled).toBe(true);
    expect(prefDefault.body.data.emailEnabled).toBe(false);

    const prefUpdated = await request(app.getHttpServer())
      .patch('/api/notifications/preferences')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        inAppEnabled: true,
        emailEnabled: true,
        categorySettings: { SALES: { inApp: true, email: false } },
      })
      .expect(200);
    expect(prefUpdated.body.data.emailEnabled).toBe(true);
    expect(prefUpdated.body.data.categorySettings.SALES.email).toBe(false);
  });

  it('2. seeds default templates, creates/updates custom templates, validates variables, and rejects OTP templates', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/notifications/templates')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    const codes = (listRes.body.data as Array<{ code: string }>).map(
      (t) => t.code,
    );
    expect(codes).toContain('INVOICE_CREATED');
    expect(codes).toContain('GST_FILING_UPDATED');
    expect(codes.some((c) => /OTP/i.test(c))).toBe(false);

    // Reject OTP template creation
    await request(app.getHttpServer())
      .post('/api/notifications/templates')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        code: 'LOGIN_OTP_CODE',
        name: 'OTP Verification',
        channel: 'EMAIL',
        category: 'SECURITY',
        subjectTemplate: 'Your OTP code',
        bodyTemplate: 'Code is {{code}}',
        allowedVariables: ['code'],
      })
      .expect(400);

    // Reject unknown placeholder variable
    await request(app.getHttpServer())
      .post('/api/notifications/templates')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        code: 'BAD_VAR_TEMPLATE',
        name: 'Bad Var Template',
        channel: 'IN_APP',
        category: 'SALES',
        subjectTemplate: 'Hello {{unknownVar}}',
        bodyTemplate: 'Body text',
        allowedVariables: ['customerName'],
      })
      .expect(400);

    // Create valid custom template
    const createRes = await request(app.getHttpServer())
      .post('/api/notifications/templates')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        code: 'CUSTOM_DISPATCH_ALERT',
        name: 'Custom Dispatch Alert',
        channel: 'BOTH',
        category: 'SALES',
        subjectTemplate: 'Order {{orderNo}} dispatched',
        bodyTemplate: 'Hello {{customerName}}, order {{orderNo}} is on the way.',
        allowedVariables: ['orderNo', 'customerName'],
      })
      .expect(201);

    bizATemplateId = createRes.body.data.id;
    expect(createRes.body.data.code).toBe('CUSTOM_DISPATCH_ALERT');

    // Update template
    const updateRes = await request(app.getHttpServer())
      .patch(`/api/notifications/templates/${bizATemplateId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        name: 'Custom Dispatch Alert v2',
        isActive: true,
      })
      .expect(200);
    expect(updateRes.body.data.name).toBe('Custom Dispatch Alert v2');
  });

  it('3. verifies transactional outbox idempotency, SAFE_TEST email, failure -> retry -> DEAD_LETTER -> manual retry, and stale lock recovery', async () => {
    // Enable SAFE_TEST email config
    const cfgRes = await request(app.getHttpServer())
      .patch('/api/notifications/email-config')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        enabled: true,
        provider: 'SAFE_TEST',
        fromName: 'Lakshmi Billing Test',
        fromEmail: 'noreply@lakshmibilling.local',
        dailyLimit: 50,
      })
      .expect(200);

    expect(cfgRes.body.data.healthStatus).toBe('READY_SAFE_TEST');
    expect(cfgRes.body.data.hasProviderCredential).toBe(true);
    // Ensure no secret API key field is exposed
    expect(cfgRes.body.data.apiKey).toBeUndefined();

    // Test SAFE_TEST email send -> SIMULATED_TEST
    const testEmailRes = await request(app.getHttpServer())
      .post('/api/notifications/test')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        channel: 'EMAIL',
        recipientEmail: 'customer@example.com',
        title: 'Safe Test Email',
        body: 'Testing safe test mode email delivery.',
      })
      .expect(200);

    const sentEntry = testEmailRes.body.data.outboxEntries[0];
    expect(sentEntry.status).toBe('SENT');
    expect(sentEntry.deliveryState).toBe('SIMULATED_TEST');
    expect(sentEntry.providerMessageId).toMatch(/^safe-test-/);
    bizAOutboxId = sentEntry.id;

    // Idempotent duplicate prevention
    const idemKey = `idem-test-${runId}`;
    const firstEnqueue = await notificationsService.enqueueEvent({
      businessId: bizAId,
      recipientUserId: ownerAUserId,
      channel: 'IN_APP',
      eventType: 'IDEMPOTENCY_TEST',
      subject: 'Idempotent Subject',
      body: 'Idempotent Body',
      idempotencyKey: idemKey,
      bypassPreferences: true,
    });
    const secondEnqueue = await notificationsService.enqueueEvent({
      businessId: bizAId,
      recipientUserId: ownerAUserId,
      channel: 'IN_APP',
      eventType: 'IDEMPOTENCY_TEST',
      subject: 'Idempotent Subject',
      body: 'Idempotent Body',
      idempotencyKey: idemKey,
      bypassPreferences: true,
    });
    expect(firstEnqueue[0].id).toBe(secondEnqueue[0].id);

    // Simulated failure (*@fail.test) -> FAILED with backoff -> DEAD_LETTER -> manual retry
    const failEnqueued = await notificationsService.enqueueEvent({
      businessId: bizAId,
      recipientEmail: 'bounce@fail.test',
      channel: 'EMAIL',
      eventType: 'FAILURE_RETRY_TEST',
      subject: 'Should Fail',
      body: 'Testing retry and dead-letter transition',
      idempotencyKey: `fail-test-${runId}`,
      bypassPreferences: true,
    });
    const failId = failEnqueued[0].id;

    // Set maxAttempts = 2 for quick dead-letter verification
    await prisma.notificationOutbox.update({
      where: { id: failId },
      data: { maxAttempts: 2 },
    });

    // Attempt 1 -> FAILED with nextRetryAt set
    await request(app.getHttpServer())
      .post('/api/notifications/outbox/process')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ limit: 25 })
      .expect(200);

    const afterAttempt1 = await request(app.getHttpServer())
      .get(`/api/notifications/outbox/${failId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(afterAttempt1.body.data.status).toBe('FAILED');
    expect(afterAttempt1.body.data.deliveryState).toBe('FAILED');
    expect(afterAttempt1.body.data.attempts).toBe(1);
    expect(afterAttempt1.body.data.nextRetryAt).toBeTruthy();

    // Fast-forward nextRetryAt so attempt 2 runs now -> DEAD_LETTER
    await prisma.notificationOutbox.update({
      where: { id: failId },
      data: { nextRetryAt: new Date(Date.now() - 1000) },
    });

    await request(app.getHttpServer())
      .post('/api/notifications/outbox/process')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ limit: 25 })
      .expect(200);

    const afterAttempt2 = await request(app.getHttpServer())
      .get(`/api/notifications/outbox/${failId}`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(afterAttempt2.body.data.status).toBe('DEAD_LETTER');
    expect(afterAttempt2.body.data.deliveryState).toBe('DEAD_LETTER');
    expect(afterAttempt2.body.data.attempts).toBe(2);

    // Fix recipientEmail to valid address and trigger manual retry -> SENT
    await prisma.notificationOutbox.update({
      where: { id: failId },
      data: { recipientEmail: 'recovered@example.com' },
    });

    const retriedRes = await request(app.getHttpServer())
      .post(`/api/notifications/outbox/${failId}/retry`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);
    expect(retriedRes.body.data.status).toBe('SENT');
    expect(retriedRes.body.data.deliveryState).toBe('SIMULATED_TEST');
    expect(retriedRes.body.data.attempts).toBe(3);

    // Stale PROCESSING lock recovery
    const staleEntry = await prisma.notificationOutbox.create({
      data: {
        businessId: bizAId,
        recipientUserId: ownerAUserId,
        channel: 'IN_APP',
        eventType: 'STALE_LOCK_TEST',
        subject: 'Stale Lock Subject',
        body: 'Recovered from crash',
        idempotencyKey: `stale-lock-${runId}`,
        status: 'PROCESSING',
        lockedAt: new Date(Date.now() - 15 * 60 * 1000),
        lockedBy: 'crashed-worker',
      },
    });

    const recoverRes = await request(app.getHttpServer())
      .post('/api/notifications/outbox/process')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({ limit: 25, recoverStaleMinutes: 5 })
      .expect(200);
    expect(recoverRes.body.data.recoveredStale).toBeGreaterThanOrEqual(1);

    const recoveredRow = await prisma.notificationOutbox.findUniqueOrThrow({
      where: { id: staleEntry.id },
    });
    expect(recoveredRow.status).toBe('SENT');
  });

  it('4. automatically produces an INVOICE_CREATED outbox and in-app notification on sales invoice creation', async () => {
    const invRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        customerId: customerAId,
        paymentMode: 'CASH',
        paidAmount: '315.00',
        items: [
          {
            productId: productAId,
            quantity: '2.000',
            unitPrice: '150.00',
            taxRate: '5.00',
          },
        ],
      })
      .expect(201);

    const invoiceId = invRes.body.data.id as string;
    const invoiceNumber = invRes.body.data.invoiceNumber as string;

    const outboxRes = await request(app.getHttpServer())
      .get('/api/notifications/outbox?eventType=INVOICE_CREATED')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    const matchingOutbox = (
      outboxRes.body.data.items as Array<{
        entityId: string;
        eventType: string;
        status: string;
        subject: string;
      }>
    ).find((row) => row.entityId === invoiceId);

    expect(matchingOutbox).toBeDefined();
    expect(matchingOutbox?.eventType).toBe('INVOICE_CREATED');
    expect(matchingOutbox?.status).toBe('SENT');
    expect(matchingOutbox?.subject).toContain(invoiceNumber);

    const notifRes = await request(app.getHttpServer())
      .get('/api/notifications?category=SALES')
      .set('Authorization', `Bearer ${ownerAToken}`)
      .expect(200);

    const matchingNotif = (
      notifRes.body.data.items as Array<{ entityId: string; title: string }>
    ).find((n) => n.entityId === invoiceId);
    expect(matchingNotif).toBeDefined();
    expect(matchingNotif?.title).toContain(invoiceNumber);
  });

  it('5. enforces RBAC (BILLING_STAFF 403 on admin endpoints, 200 on own notification centre) and cross-business isolation (404)', async () => {
    // BILLING_STAFF can access own notification centre & preferences (200)
    await request(app.getHttpServer())
      .get('/api/notifications')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/notifications/unread-count')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/api/notifications/preferences')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(200);

    // BILLING_STAFF gets 403 on admin endpoints
    await request(app.getHttpServer())
      .get('/api/notifications/templates')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/notifications/outbox')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/notifications/email-config')
      .set('Authorization', `Bearer ${staffAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/notifications/test')
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ channel: 'IN_APP', title: 'Forbidden' })
      .expect(403);

    // Cross-user isolation inside Business A: staff cannot mark Owner A's notification as read
    expect(staffAUserId).not.toBe(ownerAUserId);
    await request(app.getHttpServer())
      .patch(`/api/notifications/${bizANotificationId}/read`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ isRead: true })
      .expect(404);

    // Cross-business isolation: Business B gets 404 on Business A notification, template, and outbox
    await request(app.getHttpServer())
      .patch(`/api/notifications/${bizANotificationId}/read`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ isRead: true })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/notifications/templates/${bizATemplateId}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .send({ name: 'Hijack Attempt' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/notifications/outbox/${bizAOutboxId}`)
      .set('Authorization', `Bearer ${ownerBToken}`)
      .expect(404);
  });
});
