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

describe('Sales Returns & Credit Notes API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAOwnerToken = '';
  let bizAManagerToken = '';
  let bizAStaffToken = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

  let intraCustomerId = '';
  let interCustomerId = '';
  let productAId = '';
  let productBId = '';

  let intraInvoiceId = '';
  let intraInvoiceItemAId = '';
  let intraInvoiceItemBId = '';

  let interInvoiceId = '';
  let interInvoiceItemId = '';

  let concurrentInvoiceId = '';
  let concurrentInvoiceItemId = '';

  let firstReturnId = '';
  let firstCreditNoteNumber = '';
  let creditReturnId = '';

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

    // Register Business A (Karnataka stateCode: 29)
    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Returns Biz A ${runId}`,
        legalName: `Returns Biz A Pvt Ltd ${runId}`,
        name: 'Returns Owner A',
        email: `returns-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAOwnerToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const defaultWarehouse = await prisma.warehouse.findFirstOrThrow({
      where: { businessId: bizAId },
    });
    bizAWarehouseId = defaultWarehouse.id;

    await prisma.business.update({
      where: { id: bizAId },
      data: { stateCode: '29' },
    });

    // Register Business B (for tenant isolation)
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Returns Biz B ${runId}`,
        legalName: `Returns Biz B Pvt Ltd ${runId}`,
        name: 'Returns Owner B',
        email: `returns-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    // Create MANAGER and BILLING_STAFF users in Business A
    const passwordHash = await hashPassword('StrongPass123!');
    const [managerRole, staffRole] = await Promise.all([
      prisma.role.create({
        data: {
          businessId: bizAId,
          name: 'MANAGER',
          permissions: { sales: true },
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
          email: `returns-mgr-${runId}@lakshmibilling-test.in`,
          passwordHash,
          fullName: 'Returns Manager',
        },
      }),
      prisma.user.create({
        data: {
          businessId: bizAId,
          roleId: staffRole.id,
          email: `returns-staff-${runId}@lakshmibilling-test.in`,
          passwordHash,
          fullName: 'Billing Staff',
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

    // Create Intra-state (29) and Inter-state (27) customers
    const intraCustRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Karnataka Retail Buyer',
        phone: '9876543210',
        stateCode: '29',
      })
      .expect(201);
    intraCustomerId = intraCustRes.body.data.id;

    const interCustRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Maharashtra Wholesale Buyer',
        phone: '9876543211',
        stateCode: '27',
      })
      .expect(201);
    interCustomerId = interCustRes.body.data.id;

    // Create 2 products with initial stock
    const prodARes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        sku: `RET-A-${runId}`,
        name: 'Sona Masoori Rice 25kg',
        unit: 'BAG',
        salePrice: '1000.00',
        purchasePrice: '750.00',
        taxRate: '18.00',
        stockQty: '20.000',
      })
      .expect(201);
    productAId = prodARes.body.data.id;

    const prodBRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        sku: `RET-B-${runId}`,
        name: 'Cold Pressed Oil 5L',
        unit: 'CAN',
        salePrice: '500.00',
        purchasePrice: '350.00',
        taxRate: '12.00',
        stockQty: '20.000',
      })
      .expect(201);
    productBId = prodBRes.body.data.id;

    // Invoice 1: Intra-state paid invoice with 4x Product A and 2x Product B
    const intraInvRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        customerId: intraCustomerId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'UPI',
        items: [
          {
            productId: productAId,
            quantity: '4.000',
            unitPrice: '1000.00',
            discountAmount: '200.00',
            taxRate: '18.00',
          },
          {
            productId: productBId,
            quantity: '2.000',
            unitPrice: '500.00',
            discountAmount: '0.00',
            taxRate: '12.00',
          },
        ],
      })
      .expect(201);

    intraInvoiceId = intraInvRes.body.data.id;
    intraInvoiceItemAId = intraInvRes.body.data.items.find(
      (i: { productId: string }) => i.productId === productAId,
    ).id;
    intraInvoiceItemBId = intraInvRes.body.data.items.find(
      (i: { productId: string }) => i.productId === productBId,
    ).id;

    // Invoice 2: Inter-state credit invoice (customer balance increases)
    const interInvRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        customerId: interCustomerId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CREDIT',
        items: [
          {
            productId: productAId,
            quantity: '2.000',
            unitPrice: '1000.00',
            discountAmount: '0.00',
            taxRate: '18.00',
          },
        ],
      })
      .expect(201);

    interInvoiceId = interInvRes.body.data.id;
    interInvoiceItemId = interInvRes.body.data.items[0].id;

    // Invoice 3: For concurrency test (qty 1.000)
    const concInvRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        customerId: intraCustomerId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CASH',
        items: [
          {
            productId: productBId,
            quantity: '1.000',
            unitPrice: '500.00',
            discountAmount: '0.00',
            taxRate: '12.00',
          },
        ],
      })
      .expect(201);

    concurrentInvoiceId = concInvRes.body.data.id;
    concurrentInvoiceItemId = concInvRes.body.data.items[0].id;
  }, 30000);

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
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
      await prisma.salesInvoiceItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesInvoice.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.inventoryBalance.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.product.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.party.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.idempotencyKey.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.documentSequence.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    if (app) {
      await app.close();
    }
  }, 30000);

  it('allows BILLING_STAFF to create PENDING return, blocks autoApprove and approve with 403', async () => {
    // autoApprove: true must be blocked for BILLING_STAFF
    await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({
        originalInvoiceId: intraInvoiceId,
        reason: 'DEFECTIVE',
        settlementType: 'REFUND',
        refundMode: 'UPI',
        autoApprove: true,
        items: [
          {
            originalInvoiceItemId: intraInvoiceItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(403);

    // Creating PENDING return succeeds for BILLING_STAFF
    const createRes = await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .set('idempotency-key', `ret-idem-1-${runId}`)
      .send({
        originalInvoiceId: intraInvoiceId,
        reason: 'DEFECTIVE',
        notes: 'Counter partial return - 1 saleable + 1 damaged',
        settlementType: 'REFUND',
        refundMode: 'UPI',
        items: [
          {
            originalInvoiceItemId: intraInvoiceItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
            reason: 'UNOPENED',
          },
          {
            originalInvoiceItemId: intraInvoiceItemBId,
            quantity: '1.000',
            condition: 'DAMAGED',
            reason: 'DAMAGED',
          },
        ],
      })
      .expect(201);

    const ret = createRes.body.data;
    firstReturnId = ret.id;
    firstCreditNoteNumber = ret.creditNoteNumber;

    expect(ret.status).toBe('PENDING');
    expect(ret.creditNoteNumber).toMatch(/^CN-\d{4}-\d{2}-\d{4}$/);
    expect(ret.gstType).toBe('INTRA_STATE');
    // Item A: 1 of 4 => subtotal 1000, pro-rata disc 50, taxable 950, tax 18% = 171, lineTotal = 1121
    // Item B: 1 of 2 => subtotal 500, disc 0, taxable 500, tax 12% = 60, lineTotal = 560
    // Combined: subtotal 1500, discount 50, tax 231 (CGST 115.50, SGST 115.50, IGST 0), total 1681
    expect(ret.subtotal).toBe('1500.00');
    expect(ret.discountAmount).toBe('50.00');
    expect(ret.taxAmount).toBe('231.00');
    expect(ret.cgstAmount).toBe('115.50');
    expect(ret.sgstAmount).toBe('115.50');
    expect(ret.igstAmount).toBe('0.00');
    expect(ret.totalAmount).toBe('1681.00');
    expect(ret.refundAmount).toBe('1681.00');
    expect(ret.creditAmount).toBe('0.00');

    // BILLING_STAFF cannot approve
    await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .expect(403);

    // BILLING_STAFF cannot cancel
    await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({ reason: 'Unauthorized cancel' })
      .expect(403);
  });

  it('replays identical idempotency key and returns 409 on payload mismatch', async () => {
    const replayRes = await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .set('idempotency-key', `ret-idem-1-${runId}`)
      .send({
        originalInvoiceId: intraInvoiceId,
        reason: 'DEFECTIVE',
        notes: 'Counter partial return - 1 saleable + 1 damaged',
        settlementType: 'REFUND',
        refundMode: 'UPI',
        items: [
          {
            originalInvoiceItemId: intraInvoiceItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
            reason: 'UNOPENED',
          },
          {
            originalInvoiceItemId: intraInvoiceItemBId,
            quantity: '1.000',
            condition: 'DAMAGED',
            reason: 'DAMAGED',
          },
        ],
      })
      .expect(201);

    expect(replayRes.body.data.id).toBe(firstReturnId);

    await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .set('idempotency-key', `ret-idem-1-${runId}`)
      .send({
        originalInvoiceId: intraInvoiceId,
        reason: 'EXPIRED',
        settlementType: 'REFUND',
        refundMode: 'CASH',
        items: [
          {
            originalInvoiceItemId: intraInvoiceItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(409);
  });

  it('updates PENDING return metadata, then approves via MANAGER (restocks SALEABLE only, logs DAMAGED movement, creates OUT refund payment)', async () => {
    const prodABefore = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
    });
    const prodBBefore = await prisma.product.findUniqueOrThrow({
      where: { id: productBId },
    });

    const patchRes = await request(app.getHttpServer())
      .patch(`/api/sales/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .send({
        notes: 'Manager verified condition',
        refundMode: 'CASH',
      })
      .expect(200);
    expect(patchRes.body.data.refundMode).toBe('CASH');

    const approveRes = await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .expect(201);

    const approved = approveRes.body.data;
    expect(approved.status).toBe('APPROVED');
    expect(approved.approvedAt).toBeTruthy();
    expect(approved.paymentTransaction).toBeTruthy();
    expect(approved.paymentTransaction.direction).toBe('OUT');
    expect(approved.paymentTransaction.mode).toBe('CASH');
    expect(approved.paymentTransaction.referenceNumber).toBe(
      `RFND-${firstCreditNoteNumber}`,
    );
    expect(approved.paymentTransaction.amount).toBe('1681.00');

    // Duplicate approve returns 409
    await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .expect(409);

    // Product A (SALEABLE) stock incremented by 1.000; Product B (DAMAGED) unchanged
    const prodAAfter = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
    });
    const prodBAfter = await prisma.product.findUniqueOrThrow({
      where: { id: productBId },
    });

    expect(Number(prodAAfter.stockQty) - Number(prodABefore.stockQty)).toBe(1);
    expect(Number(prodBAfter.stockQty) - Number(prodBBefore.stockQty)).toBe(0);

    // InventoryMovement records created for both SALEABLE and DAMAGED
    expect(approved.inventoryMovements).toHaveLength(2);
    const restockMove = approved.inventoryMovements.find(
      (m: { movementType: string }) => m.movementType === 'SALES_RETURN_RESTOCK',
    );
    const damagedMove = approved.inventoryMovements.find(
      (m: { movementType: string }) => m.movementType === 'SALES_RETURN_DAMAGED',
    );
    expect(restockMove).toBeTruthy();
    expect(restockMove.isSaleable).toBe(true);
    expect(restockMove.quantityDelta).toBe('1.000');
    expect(damagedMove).toBeTruthy();
    expect(damagedMove.isSaleable).toBe(false);
    expect(damagedMove.quantityDelta).toBe('1.000');

    // Original invoice remains unmodified
    const originalInv = await prisma.salesInvoice.findUniqueOrThrow({
      where: { id: intraInvoiceId },
    });
    expect(originalInv.status).toBe('PAID');
  });

  it('supports multiple partial returns against one invoice and rejects excessive quantities (400)', async () => {
    // Already returned 1 of 4 for Product A; returning 2 more should succeed
    const secondRes = await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalInvoiceId: intraInvoiceId,
        reason: 'UNOPENED',
        settlementType: 'CUSTOMER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalInvoiceItemId: intraInvoiceItemAId,
            quantity: '2.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);
    expect(secondRes.body.data.status).toBe('APPROVED');

    // Remaining returnable qty for Product A is now 1.000; requesting 2.000 must fail 400
    await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalInvoiceId: intraInvoiceId,
        reason: 'OTHER',
        settlementType: 'CUSTOMER_CREDIT',
        items: [
          {
            originalInvoiceItemId: intraInvoiceItemAId,
            quantity: '2.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(400);
  });

  it('handles full INTER_STATE IGST return with CUSTOMER_CREDIT and decrements Party.currentBalance, then reverses on cancel', async () => {
    const custBefore = await prisma.party.findUniqueOrThrow({
      where: { id: interCustomerId },
    });
    // Credit invoice was 2 * 1000 + 18% IGST = 2360.00
    expect(Number(custBefore.currentBalance)).toBe(2360);

    const createRes = await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalInvoiceId: interInvoiceId,
        reason: 'EXPIRED',
        settlementType: 'CUSTOMER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalInvoiceItemId: interInvoiceItemId,
            quantity: '2.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);

    const ret = createRes.body.data;
    creditReturnId = ret.id;
    expect(ret.status).toBe('APPROVED');
    expect(ret.gstType).toBe('INTER_STATE');
    expect(ret.cgstAmount).toBe('0.00');
    expect(ret.sgstAmount).toBe('0.00');
    expect(ret.igstAmount).toBe('360.00');
    expect(ret.totalAmount).toBe('2360.00');
    expect(ret.creditAmount).toBe('2360.00');
    expect(ret.refundAmount).toBe('0.00');

    const custAfterApprove = await prisma.party.findUniqueOrThrow({
      where: { id: interCustomerId },
    });
    expect(Number(custAfterApprove.currentBalance)).toBe(0);

    // Cancel the approved customer credit return -> balance restored to 2360
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/sales/returns/${creditReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({ reason: 'Customer decided to keep shipment' })
      .expect(201);

    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.data.cancellationReason).toBe(
      'Customer decided to keep shipment',
    );
    const reversalMove = cancelRes.body.data.inventoryMovements.find(
      (m: { movementType: string }) =>
        m.movementType === 'SALES_RETURN_CANCEL_REVERSAL',
    );
    expect(reversalMove).toBeTruthy();
    expect(reversalMove.quantityDelta).toBe('-2.000');

    const custAfterCancel = await prisma.party.findUniqueOrThrow({
      where: { id: interCustomerId },
    });
    expect(Number(custAfterCancel.currentBalance)).toBe(2360);

    // Duplicate cancel returns 409
    await request(app.getHttpServer())
      .post(`/api/sales/returns/${creditReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({ reason: 'Duplicate cancel attempt' })
      .expect(409);
  });

  it('reverses REFUND settlement with IN PaymentTransaction on cancel of approved refund return', async () => {
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({ reason: 'Wrong return recorded at counter' })
      .expect(201);

    expect(cancelRes.body.data.status).toBe('CANCELLED');

    const revPayment = await prisma.paymentTransaction.findFirst({
      where: {
        businessId: bizAId,
        referenceNumber: `REV-${firstCreditNoteNumber}`,
      },
    });
    expect(revPayment).toBeTruthy();
    expect(revPayment!.direction).toBe('IN');
    expect(Number(revPayment!.amount)).toBe(1681);

    const damagedReversal = cancelRes.body.data.inventoryMovements.find(
      (m: { movementType: string }) =>
        m.movementType === 'SALES_RETURN_DAMAGED_REVERSAL',
    );
    expect(damagedReversal).toBeTruthy();
    expect(damagedReversal.quantityDelta).toBe('-1.000');
  });

  it('serializes concurrent return attempts via FOR UPDATE lock (one 201, one 400)', async () => {
    const payload = {
      originalInvoiceId: concurrentInvoiceId,
      reason: 'DAMAGED',
      settlementType: 'REFUND',
      refundMode: 'CASH',
      items: [
        {
          originalInvoiceItemId: concurrentInvoiceItemId,
          quantity: '1.000',
          condition: 'DAMAGED',
        },
      ],
    };

    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/sales/returns')
        .set('Authorization', `Bearer ${bizAOwnerToken}`)
        .send(payload),
      request(app.getHttpServer())
        .post('/api/sales/returns')
        .set('Authorization', `Bearer ${bizAOwnerToken}`)
        .send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);
  });

  it('lists returns, fetches detail, and computes summary KPIs', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(200);

    expect(listRes.body.ok).toBe(true);
    expect(listRes.body.data.total).toBeGreaterThanOrEqual(4);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/sales/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(200);
    expect(detailRes.body.data.id).toBe(firstReturnId);

    const summaryRes = await request(app.getHttpServer())
      .get('/api/sales/returns/summary')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(200);
    expect(summaryRes.body.ok).toBe(true);
    expect(summaryRes.body.data.approvedReturnsCount).toBeGreaterThanOrEqual(1);
    expect(summaryRes.body.data.cancelledReturnsCount).toBeGreaterThanOrEqual(2);
  });

  it('enforces cross-business isolation (403/404)', async () => {
    await request(app.getHttpServer())
      .get(`/api/sales/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/sales/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ notes: 'Cross-tenant edit' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/sales/returns/${firstReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Cross-tenant cancel' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/sales/returns?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/sales/returns/summary?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(403);
  });
});
