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

describe('Payments, Receipts & Settlements API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizABranchId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

  let productId = '';
  let customerId = '';
  let supplierId = '';

  let invoice1Id = '';
  let invoice2Id = '';
  let bill1Id = '';
  let bill2Id = '';

  let multiReceiptId = '';
  let multiPayoutId = '';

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
        businessName: `Payments Biz A ${runId}`,
        legalName: `Payments Biz A Pvt Ltd ${runId}`,
        name: 'Payments Owner A',
        email: `payments-a-${runId}@lakshmibilling-test.in`,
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
        businessName: `Payments Biz B ${runId}`,
        legalName: `Payments Biz B Pvt Ltd ${runId}`,
        name: 'Payments Owner B',
        email: `payments-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    // Create a product with generous stock
    const prodRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `PAY-PROD-${runId}`,
        name: 'Filter Coffee Powder 1kg',
        category: 'Groceries',
        hsnCode: '090121',
        unit: 'PKT',
        salePrice: '500.00',
        purchasePrice: '300.00',
        taxRate: '0.00',
        stockQty: '100.000',
        reorderLevel: '5.000',
      })
      .expect(201);
    productId = prodRes.body.data.id;

    // Create customer (openingBalance 0)
    const custRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Kaveri Provision Store',
        phone: '9845011223',
        stateCode: '29',
        openingBalance: '0.00',
      })
      .expect(201);
    customerId = custRes.body.data.id;

    // Create supplier (openingBalance 0)
    const supRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'SUPPLIER',
        name: 'Malnad Coffee Roasters',
        phone: '9845099887',
        stateCode: '29',
        openingBalance: '0.00',
      })
      .expect(201);
    supplierId = supRes.body.data.id;

    // Create 2 unpaid credit sales invoices for customer:
    // Invoice 1: 2 * 500 = 1000.00 (UNPAID)
    // Invoice 2: 3 * 500 = 1500.00 (UNPAID)
    // Customer balance becomes 2500.00
    const inv1Res = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '2.000', unitPrice: '500.00', taxRate: '0.00' }],
      })
      .expect(201);
    invoice1Id = inv1Res.body.data.id;

    const inv2Res = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '3.000', unitPrice: '500.00', taxRate: '0.00' }],
      })
      .expect(201);
    invoice2Id = inv2Res.body.data.id;

    // Create 2 unpaid credit purchase bills for supplier:
    // Bill 1: 4 * 300 = 1200.00 (UNPAID)
    // Bill 2: 5 * 300 = 1500.00 (UNPAID)
    // Supplier balance becomes 2700.00
    const bill1Res = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '4.000', unitCost: '300.00', taxRate: '0.00' }],
      })
      .expect(201);
    bill1Id = bill1Res.body.data.id;

    const bill2Res = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '5.000', unitCost: '300.00', taxRate: '0.00' }],
      })
      .expect(201);
    bill2Id = bill2Res.body.data.id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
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
      await prisma.purchaseBillItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.purchaseBill.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.idempotencyKey.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.documentSequence.deleteMany({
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

    if (app) {
      await app.close();
    }
  });

  it('creates a multi-invoice customer receipt (1 full + 1 partial + advance remainder) and updates balances, sequence, allocations, and audit log', async () => {
    const idemKey = `rcpt-multi-${runId}`;

    const res = await request(app.getHttpServer())
      .post('/api/payments/receipts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', idemKey)
      .send({
        partyId: customerId,
        branchId: bizABranchId,
        mode: 'UPI',
        amount: '2000.00',
        notes: 'Settling INV-1 full, INV-2 partial, plus advance',
        allocations: [
          { salesInvoiceId: invoice1Id, amount: '1000.00' },
          { salesInvoiceId: invoice2Id, amount: '700.00' },
        ],
      })
      .expect(201);

    expect(res.body.ok).toBe(true);
    const data = res.body.data;
    multiReceiptId = data.id;

    expect(data.direction).toBe('IN');
    expect(data.status).toBe('POSTED');
    expect(data.referenceNumber).toMatch(/^RCPT-\d{4}-\d{2}-0001$/);
    expect(data.amount).toBe('2000.00');
    expect(data.allocatedAmount).toBe('1700.00');
    expect(data.unallocatedAmount).toBe('300.00');
    expect(data.salesInvoiceId).toBeNull();
    expect(data.allocations).toHaveLength(2);

    // Verify invoices updated in DB
    const [inv1, inv2, customer, auditLog, seq] = await Promise.all([
      prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice1Id } }),
      prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice2Id } }),
      prisma.party.findUniqueOrThrow({ where: { id: customerId } }),
      prisma.auditLog.findFirst({
        where: {
          businessId: bizAId,
          action: 'PAYMENT_RECEIPT_CREATED',
          entityId: multiReceiptId,
        },
      }),
      prisma.documentSequence.findFirst({
        where: { businessId: bizAId, docType: 'PAYMENT_RECEIPT' },
      }),
    ]);

    expect(inv1.paidAmount.toFixed(2)).toBe('1000.00');
    expect(inv1.status).toBe('PAID');
    expect(inv2.paidAmount.toFixed(2)).toBe('700.00');
    expect(inv2.status).toBe('PARTIAL');
    // Customer balance was 2500.00 - 2000.00 = 500.00
    expect(customer.currentBalance.toFixed(2)).toBe('500.00');
    expect(auditLog).not.toBeNull();
    expect(seq?.prefix).toBe('RCPT-');
    expect(seq?.nextNumber).toBe(2);

    // Replay with same Idempotency-Key returns same receipt without double-updating balance
    const replayRes = await request(app.getHttpServer())
      .post('/api/payments/receipts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', idemKey)
      .send({
        partyId: customerId,
        branchId: bizABranchId,
        mode: 'UPI',
        amount: '2000.00',
        notes: 'Settling INV-1 full, INV-2 partial, plus advance',
        allocations: [
          { salesInvoiceId: invoice1Id, amount: '1000.00' },
          { salesInvoiceId: invoice2Id, amount: '700.00' },
        ],
      })
      .expect(201);

    expect(replayRes.body.data.id).toBe(multiReceiptId);
    const customerAfterReplay = await prisma.party.findUniqueOrThrow({
      where: { id: customerId },
    });
    expect(customerAfterReplay.currentBalance.toFixed(2)).toBe('500.00');

    // Reusing same Idempotency-Key with a different payload throws 409 Conflict
    await request(app.getHttpServer())
      .post('/api/payments/receipts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', idemKey)
      .send({
        partyId: customerId,
        branchId: bizABranchId,
        mode: 'CASH',
        amount: '100.00',
        allocations: [],
      })
      .expect(409);
  });

  it('rejects excessive allocation above invoice outstanding balance with 400', async () => {
    // Invoice 2 currently has 800.00 outstanding (1500 - 700)
    await request(app.getHttpServer())
      .post('/api/payments/receipts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        partyId: customerId,
        mode: 'CASH',
        amount: '1000.00',
        allocations: [{ salesInvoiceId: invoice2Id, amount: '900.00' }],
      })
      .expect(400);
  });

  it('creates a supplier payout settling 2 purchase bills and updates bills, supplier balance, and sequence', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/payments/payouts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        partyId: supplierId,
        mode: 'BANK_TRANSFER',
        amount: '2200.00',
        notes: 'NEFT supplier settlement',
        allocations: [
          { purchaseBillId: bill1Id, amount: '1200.00' },
          { purchaseBillId: bill2Id, amount: '1000.00' },
        ],
      })
      .expect(201);

    expect(res.body.ok).toBe(true);
    const data = res.body.data;
    multiPayoutId = data.id;

    expect(data.direction).toBe('OUT');
    expect(data.status).toBe('POSTED');
    expect(data.referenceNumber).toMatch(/^PYMT-\d{4}-\d{2}-0001$/);
    expect(data.amount).toBe('2200.00');
    expect(data.allocatedAmount).toBe('2200.00');
    expect(data.unallocatedAmount).toBe('0.00');
    expect(data.allocations).toHaveLength(2);

    const [b1, b2, supplier, seq] = await Promise.all([
      prisma.purchaseBill.findUniqueOrThrow({ where: { id: bill1Id } }),
      prisma.purchaseBill.findUniqueOrThrow({ where: { id: bill2Id } }),
      prisma.party.findUniqueOrThrow({ where: { id: supplierId } }),
      prisma.documentSequence.findFirst({
        where: { businessId: bizAId, docType: 'PAYMENT_PAYOUT' },
      }),
    ]);

    expect(b1.paidAmount.toFixed(2)).toBe('1200.00');
    expect(b1.status).toBe('PAID');
    expect(b2.paidAmount.toFixed(2)).toBe('1000.00');
    expect(b2.status).toBe('PARTIAL');
    // Supplier balance was 2700.00 - 2200.00 = 500.00
    expect(supplier.currentBalance.toFixed(2)).toBe('500.00');
    expect(seq?.prefix).toBe('PYMT-');
    expect(seq?.nextNumber).toBe(2);
  });

  it('lists payments with summary totals, fetches payment detail, and fetches party payments', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/payments')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(listRes.body.ok).toBe(true);
    expect(listRes.body.data.total).toBe(2);
    expect(listRes.body.data.summary.totalReceipts).toBe('2000.00');
    expect(listRes.body.data.summary.totalPayouts).toBe('2200.00');

    const partyRes = await request(app.getHttpServer())
      .get(`/api/payments/party/${customerId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(partyRes.body.ok).toBe(true);
    expect(partyRes.body.data.party.id).toBe(customerId);
    expect(partyRes.body.data.total).toBe(1);
    expect(partyRes.body.data.items[0].id).toBe(multiReceiptId);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/payments/${multiReceiptId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(detailRes.body.ok).toBe(true);
    expect(detailRes.body.data.id).toBe(multiReceiptId);
    expect(detailRes.body.data.allocations).toHaveLength(2);
    expect(detailRes.body.data.allocations[0].salesInvoice).not.toBeNull();
  });

  it('cancels a receipt, reverses allocations and customer balance while preserving history, and rejects duplicate cancellation with 409', async () => {
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/payments/${multiReceiptId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Cheque / UPI transaction bounced' })
      .expect(201);

    expect(cancelRes.body.ok).toBe(true);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.data.cancellationReason).toBe(
      'Cheque / UPI transaction bounced',
    );
    expect(cancelRes.body.data.cancelledAt).not.toBeNull();
    // Allocations preserved for audit trail
    expect(cancelRes.body.data.allocations).toHaveLength(2);

    const [inv1, inv2, customer, allocCount, auditLog] = await Promise.all([
      prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice1Id } }),
      prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice2Id } }),
      prisma.party.findUniqueOrThrow({ where: { id: customerId } }),
      prisma.paymentAllocation.count({ where: { paymentId: multiReceiptId } }),
      prisma.auditLog.findFirst({
        where: {
          businessId: bizAId,
          action: 'PAYMENT_CANCELLED',
          entityId: multiReceiptId,
        },
      }),
    ]);

    expect(inv1.paidAmount.toFixed(2)).toBe('0.00');
    expect(inv1.status).toBe('UNPAID');
    expect(inv2.paidAmount.toFixed(2)).toBe('0.00');
    expect(inv2.status).toBe('UNPAID');
    // Customer balance restored from 500.00 back to 2500.00
    expect(customer.currentBalance.toFixed(2)).toBe('2500.00');
    expect(allocCount).toBe(2);
    expect(auditLog).not.toBeNull();

    // Duplicate cancellation returns 409 Conflict
    await request(app.getHttpServer())
      .post(`/api/payments/${multiReceiptId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Trying to cancel again' })
      .expect(409);
  });

  it('enforces cross-business isolation (403/404)', async () => {
    await request(app.getHttpServer())
      .get(`/api/payments/${multiPayoutId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/payments/party/${customerId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/payments/${multiPayoutId}/cancel`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Unauthorized cross-tenant cancel' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/payments?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);
  });
});
