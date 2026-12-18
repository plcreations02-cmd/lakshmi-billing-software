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

describe('Sales Invoicing API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizAUserId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

  let riceProductId = '';
  let oilProductId = '';
  let customerAId = '';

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
        businessName: `Sales Biz A ${runId}`,
        legalName: `Sales Biz A Pvt Ltd ${runId}`,
        name: 'Sales Owner A',
        email: `sales-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizAUserId = bizAReg.body.data.user.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    await prisma.business.update({
      where: { id: bizAId },
      data: { stateCode: '29', gstin: '29ABCDE1234F1Z5' },
    });

    const warehousesARes = await request(app.getHttpServer())
      .get('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    bizAWarehouseId = warehousesARes.body.data[0].id;

    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Sales Biz B ${runId}`,
        legalName: `Sales Biz B Pvt Ltd ${runId}`,
        name: 'Sales Owner B',
        email: `sales-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    // Create products in Biz A
    const riceRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `S-RICE-${runId}`,
        name: 'Sona Masoori Rice 25kg',
        category: 'Groceries',
        hsnCode: '100630',
        unit: 'BAG',
        salePrice: '1000.00',
        purchasePrice: '820.00',
        taxRate: '5.00',
        stockQty: '20.000',
        reorderLevel: '3.000',
      })
      .expect(201);
    riceProductId = riceRes.body.data.id;

    const oilRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `S-OIL-${runId}`,
        name: 'Cold Pressed Groundnut Oil 1L',
        category: 'Groceries',
        hsnCode: '150890',
        unit: 'BTL',
        salePrice: '200.00',
        purchasePrice: '150.00',
        taxRate: '18.00',
        stockQty: '10.000',
        reorderLevel: '2.000',
      })
      .expect(201);
    oilProductId = oilRes.body.data.id;

    // Create customer in Biz A
    const custRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Ramesh Traders',
        phone: '9876543210',
        stateCode: '29',
        openingBalance: '100.00',
      })
      .expect(201);
    customerAId = custRes.body.data.id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.paymentTransaction.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesInvoiceItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesInvoice.deleteMany({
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
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('creates a full paid invoice and updates stock, costPriceSnapshot, PaymentTransaction, DocumentSequence, and AuditLog', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        paymentMode: 'UPI',
        invoiceDiscount: '0.00',
        notes: 'Counter UPI sale',
        items: [
          {
            productId: riceProductId,
            quantity: '2.000',
          },
          {
            productId: oilProductId,
            quantity: '1.000',
          },
        ],
      })
      .expect(201);

    const invoice = createRes.body.data;
    expect(createRes.body.ok).toBe(true);
    expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{2}-0001$/);
    expect(invoice.status).toBe('PAID');
    expect(invoice.taxType).toBe('INTRA_STATE');
    // Rice: 2 * 1000 = 2000, tax 5% = 100, lineTotal = 2100
    // Oil: 1 * 200 = 200, tax 18% = 36, lineTotal = 236
    // Subtotal = 2200, tax = 136 (CGST 68, SGST 68), total = 2336
    expect(invoice.subtotal).toBe('2200.00');
    expect(invoice.taxAmount).toBe('136.00');
    expect(invoice.cgstAmount).toBe('68.00');
    expect(invoice.sgstAmount).toBe('68.00');
    expect(invoice.igstAmount).toBe('0.00');
    expect(invoice.totalAmount).toBe('2336.00');
    expect(invoice.paidAmount).toBe('2336.00');
    expect(invoice.balanceDue).toBe('0.00');

    const riceItem = invoice.items.find(
      (i: { productId: string }) => i.productId === riceProductId,
    );
    expect(riceItem.costPriceSnapshot).toBe('820.00');

    expect(invoice.paymentTransactions).toHaveLength(1);
    expect(invoice.paymentTransactions[0].direction).toBe('IN');
    expect(invoice.paymentTransactions[0].amount).toBe('2336.00');
    expect(invoice.paymentTransactions[0].referenceNumber).toBe(
      `PAY-${invoice.invoiceNumber}`,
    );

    // Verify DB InventoryBalance & Product.stockQty deduction
    const riceProduct = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });
    expect(riceProduct.stockQty.toFixed(3)).toBe('18.000');

    const riceBalance = await prisma.inventoryBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId_batchNumber: {
          warehouseId: bizAWarehouseId,
          productId: riceProductId,
          batchNumber: 'DEFAULT',
        },
      },
    });
    expect(riceBalance.quantity.toFixed(3)).toBe('18.000');

    // Verify DocumentSequence incremented
    const seq = await prisma.documentSequence.findFirst({
      where: { businessId: bizAId, docType: 'SALES_INVOICE' },
    });
    expect(seq).not.toBeNull();
    expect(seq?.nextNumber).toBe(2);

    // Verify AuditLog
    const auditLog = await prisma.auditLog.findFirst({
      where: {
        businessId: bizAId,
        entityType: 'SalesInvoice',
        entityId: invoice.id,
        action: 'SALES_INVOICE_CREATED',
      },
    });
    expect(auditLog).not.toBeNull();
    expect(auditLog?.actorUserId).toBe(bizAUserId);
  });

  it('creates partial and unpaid CREDIT invoices and increments Party.currentBalance', async () => {
    // Partial payment: 1 bag rice = 1050.00, paid 400.00 -> balanceDue 650.00
    const partialRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        paymentMode: 'CASH',
        paidAmount: '400.00',
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(201);

    expect(partialRes.body.data.status).toBe('PARTIAL');
    expect(partialRes.body.data.paidAmount).toBe('400.00');
    expect(partialRes.body.data.balanceDue).toBe('650.00');

    let customer = await prisma.party.findUniqueOrThrow({
      where: { id: customerAId },
    });
    // Opening 100.00 + 650.00 = 750.00
    expect(customer.currentBalance.toFixed(2)).toBe('750.00');

    // Unpaid CREDIT invoice: 1 oil = 236.00, paid omitted -> effectivePaid 0, balanceDue 236.00
    const creditRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        paymentMode: 'CREDIT',
        items: [{ productId: oilProductId, quantity: '1.000' }],
      })
      .expect(201);

    expect(creditRes.body.data.status).toBe('UNPAID');
    expect(creditRes.body.data.paidAmount).toBe('0.00');
    expect(creditRes.body.data.balanceDue).toBe('236.00');
    expect(creditRes.body.data.paymentTransactions).toHaveLength(0);

    customer = await prisma.party.findUniqueOrThrow({
      where: { id: customerAId },
    });
    // 750.00 + 236.00 = 986.00
    expect(customer.currentBalance.toFixed(2)).toBe('986.00');
  });

  it('rejects insufficient stock with 400 without deducting stock', async () => {
    const beforeProduct = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });

    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        paymentMode: 'CASH',
        items: [{ productId: oilProductId, quantity: '999.000' }],
      })
      .expect(400);

    const afterProduct = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });
    expect(afterProduct.stockQty.toFixed(3)).toBe(
      beforeProduct.stockQty.toFixed(3),
    );
  });

  it('deduplicates repeated requests with Idempotency-Key without double-deducting stock, and rejects conflicting payload with 409', async () => {
    const beforeProduct = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });

    const payload = {
      paymentMode: 'UPI',
      items: [{ productId: riceProductId, quantity: '2.000' }],
    };
    const idemKey = `sales-idem-${runId}`;

    const firstRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    const secondRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    expect(secondRes.body.data.id).toBe(firstRes.body.data.id);
    expect(secondRes.body.data.invoiceNumber).toBe(
      firstRes.body.data.invoiceNumber,
    );

    const afterProduct = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });
    // Only deducted once (2.000)
    expect(afterProduct.stockQty.toFixed(3)).toBe(
      beforeProduct.stockQty.sub(2).toFixed(3),
    );

    // Same key with different payload -> 409
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', idemKey)
      .send({
        paymentMode: 'UPI',
        items: [{ productId: riceProductId, quantity: '3.000' }],
      })
      .expect(409);
  });

  it('cancels an invoice, restores stock, reverses unpaid balance, records reversing payment, and preserves history', async () => {
    const stockBefore = (
      await prisma.product.findUniqueOrThrow({ where: { id: riceProductId } })
    ).stockQty;
    const balanceBefore = (
      await prisma.party.findUniqueOrThrow({ where: { id: customerAId } })
    ).currentBalance;

    // Create a partial-paid invoice: 2 bags rice = 2100.00, paid 1000.00, balanceDue 1100.00
    const createRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        paymentMode: 'CARD',
        paidAmount: '1000.00',
        notes: 'Original invoice note',
        items: [{ productId: riceProductId, quantity: '2.000' }],
      })
      .expect(201);

    const invoiceId = createRes.body.data.id;
    const invoiceNumber = createRes.body.data.invoiceNumber;

    // Update non-financial metadata
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/sales/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ notes: 'Updated follow-up note' })
      .expect(200);
    expect(patchRes.body.data.notes).toBe('Updated follow-up note');

    // Cancel invoice
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/sales/invoices/${invoiceId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Customer cancelled order at counter' })
      .expect(201);

    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.data.balanceDue).toBe('0.00');
    expect(cancelRes.body.data.paymentTransactions).toHaveLength(2);

    const reversalTxn = cancelRes.body.data.paymentTransactions.find(
      (t: { direction: string }) => t.direction === 'OUT',
    );
    expect(reversalTxn).toBeDefined();
    expect(reversalTxn.amount).toBe('1000.00');
    expect(reversalTxn.referenceNumber).toBe(`REV-${invoiceNumber}`);

    // Stock and customer balance fully restored
    const stockAfter = (
      await prisma.product.findUniqueOrThrow({ where: { id: riceProductId } })
    ).stockQty;
    const balanceAfter = (
      await prisma.party.findUniqueOrThrow({ where: { id: customerAId } })
    ).currentBalance;

    expect(stockAfter.toFixed(3)).toBe(stockBefore.toFixed(3));
    expect(balanceAfter.toFixed(2)).toBe(balanceBefore.toFixed(2));

    // Re-cancelling -> 409, updating cancelled -> 400
    await request(app.getHttpServer())
      .post(`/api/sales/invoices/${invoiceId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Second cancel attempt' })
      .expect(409);

    await request(app.getHttpServer())
      .patch(`/api/sales/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ notes: 'Should not update cancelled invoice' })
      .expect(400);

    // Invoice history preserved in list & get
    const getRes = await request(app.getHttpServer())
      .get(`/api/sales/invoices/${invoiceId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(getRes.body.data.status).toBe('CANCELLED');
  });

  it('enforces cross-business isolation (403/404) and supports list search/filters', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/sales/invoices?search=Ramesh&page=1&limit=10')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(listRes.body.ok).toBe(true);
    expect(listRes.body.data.items.length).toBeGreaterThanOrEqual(1);
    const bizAInvoiceId = listRes.body.data.items[0].id;

    // Cross-business GET/PATCH/CANCEL -> 404
    await request(app.getHttpServer())
      .get(`/api/sales/invoices/${bizAInvoiceId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/sales/invoices/${bizAInvoiceId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ notes: 'Cross-tenant hijack' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/sales/invoices/${bizAInvoiceId}/cancel`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Cross-tenant cancel attempt' })
      .expect(404);

    // Cross-business branchId filter -> 403
    await request(app.getHttpServer())
      .get(`/api/sales/invoices?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    // Cross-business branchId on create -> 403
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizBBranchId,
        paymentMode: 'CASH',
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(403);

    // Cross-business product on create -> 404
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({
        paymentMode: 'CASH',
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(404);

    // Biz A branchId filter works
    const branchFiltered = await request(app.getHttpServer())
      .get(`/api/sales/invoices?branchId=${bizABranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(branchFiltered.body.data.items.length).toBeGreaterThanOrEqual(1);
  });

  it('supports split/multiple payment modes (CASH + UPI) and rejects non-cash overpayment', async () => {
    // 1. Non-cash split exceeding total -> 400
    await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        paymentMode: 'UPI',
        payments: [
          { mode: 'UPI', amount: '5000.00', referenceNumber: 'UTR-OVER' },
        ],
        items: [{ productId: riceProductId, quantity: '1.000', unitPrice: '1000.00', taxRate: '5.00' }],
      })
      .expect(400);

    // 2. Valid CASH + UPI split payment on 1.000 Rice (1000 + 5% = 1050.00)
    const splitRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', `split-pos-${Date.now()}`)
      .send({
        customerId: customerAId,
        paymentMode: 'UPI',
        payments: [
          { mode: 'UPI', amount: '600.00', referenceNumber: 'UTR-SPLIT-01' },
          { mode: 'CASH', amount: '500.00' },
        ],
        items: [{ productId: riceProductId, quantity: '1.000', unitPrice: '1000.00', taxRate: '5.00' }],
      })
      .expect(201);

    const splitInv = splitRes.body.data;
    expect(splitInv.status).toBe('PAID');
    expect(splitInv.totalAmount).toBe('1050.00');
    expect(splitInv.paidAmount).toBe('1050.00');
    expect(splitInv.changeAmount).toBe('50.00');
    expect(splitInv.paymentTransactions.length).toBe(2);
    expect(
      splitInv.paymentTransactions.map((p: { mode: string; amount: string }) => ({
        mode: p.mode,
        amount: p.amount,
      })),
    ).toEqual([
      { mode: 'UPI', amount: '600.00' },
      { mode: 'CASH', amount: '450.00' },
    ]);
  });
});
