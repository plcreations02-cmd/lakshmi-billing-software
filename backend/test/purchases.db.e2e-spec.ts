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

describe('Purchases & Supplier Bills API (DB e2e)', () => {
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
  let supplierAId = '';
  let supplierInterStateId = '';
  let customerOnlyId = '';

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
        businessName: `Purchases Biz A ${runId}`,
        legalName: `Purchases Biz A Pvt Ltd ${runId}`,
        name: 'Purchases Owner A',
        email: `purchases-a-${runId}@lakshmibilling-test.in`,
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
        businessName: `Purchases Biz B ${runId}`,
        legalName: `Purchases Biz B Pvt Ltd ${runId}`,
        name: 'Purchases Owner B',
        email: `purchases-b-${runId}@lakshmibilling-test.in`,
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
        sku: `P-RICE-${runId}`,
        name: 'Sona Masoori Rice 25kg',
        category: 'Groceries',
        hsnCode: '100630',
        unit: 'BAG',
        salePrice: '1200.00',
        purchasePrice: '800.00',
        taxRate: '5.00',
        stockQty: '5.000',
        reorderLevel: '2.000',
      })
      .expect(201);
    riceProductId = riceRes.body.data.id;

    const oilRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `P-OIL-${runId}`,
        name: 'Cold Pressed Groundnut Oil 1L',
        category: 'Groceries',
        hsnCode: '150890',
        unit: 'BTL',
        salePrice: '220.00',
        purchasePrice: '150.00',
        taxRate: '18.00',
        stockQty: '0.000',
        reorderLevel: '2.000',
      })
      .expect(201);
    oilProductId = oilRes.body.data.id;

    // Create intra-state supplier in Biz A
    const supARes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'SUPPLIER',
        name: 'Sri Balaji Wholesale',
        phone: '9876543211',
        stateCode: '29',
        openingBalance: '200.00',
      })
      .expect(201);
    supplierAId = supARes.body.data.id;

    // Create inter-state supplier (BOTH) in Biz A
    const supInterRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'BOTH',
        name: 'Maharashtra Agro Mills',
        phone: '9876543222',
        stateCode: '27',
        openingBalance: '0.00',
      })
      .expect(201);
    supplierInterStateId = supInterRes.body.data.id;

    // Create customer-only party in Biz A
    const custRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Retail Customer Only',
        phone: '9876543233',
        stateCode: '29',
      })
      .expect(201);
    customerOnlyId = custRes.body.data.id;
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
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('creates a PAID purchase bill and updates stock, batch/expiry, purchasePrice, PaymentTransaction (OUT), DocumentSequence (PUR-), and AuditLog', async () => {
    const expiryIso = '2027-08-31T00:00:00.000Z';

    const createRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: supplierAId,
        supplierInvoiceNumber: 'SBW-2026-101',
        paymentMode: 'BANK_TRANSFER',
        billDiscount: '0.00',
        notes: 'Initial wholesale restock',
        items: [
          {
            productId: riceProductId,
            quantity: '10.000',
            unitCost: '850.00',
            batchNumber: 'RICE-B1',
            expiryDate: expiryIso,
          },
          {
            productId: oilProductId,
            quantity: '4.000',
            // unitCost omitted -> defaults to 150.00
            batchNumber: 'OIL-B1',
          },
        ],
      })
      .expect(201);

    const bill = createRes.body.data;
    expect(createRes.body.ok).toBe(true);
    expect(bill.billNumber).toMatch(/^PUR-\d{4}-\d{2}-0001$/);
    expect(bill.supplierInvoiceNumber).toBe('SBW-2026-101');
    expect(bill.notes).toBe('Initial wholesale restock');
    expect(bill.status).toBe('PAID');
    expect(bill.taxType).toBe('INTRA_STATE');
    // Rice: 10 * 850 = 8500, tax 5% = 425, lineTotal = 8925
    // Oil: 4 * 150 = 600, tax 18% = 108, lineTotal = 708
    // Subtotal = 9100, tax = 533 (CGST 266.50, SGST 266.50), total = 9633
    expect(bill.subtotal).toBe('9100.00');
    expect(bill.taxAmount).toBe('533.00');
    expect(bill.cgstAmount).toBe('266.50');
    expect(bill.sgstAmount).toBe('266.50');
    expect(bill.igstAmount).toBe('0.00');
    expect(bill.totalAmount).toBe('9633.00');
    expect(bill.paidAmount).toBe('9633.00');
    expect(bill.balanceDue).toBe('0.00');

    const riceItem = bill.items.find(
      (i: { productId: string }) => i.productId === riceProductId,
    );
    expect(riceItem.batchNumber).toBe('RICE-B1');
    expect(riceItem.expiryDate).toBe(expiryIso);

    expect(bill.paymentTransactions).toHaveLength(1);
    expect(bill.paymentTransactions[0].direction).toBe('OUT');
    expect(bill.paymentTransactions[0].amount).toBe('9633.00');
    expect(bill.paymentTransactions[0].referenceNumber).toBe(
      `PAY-${bill.billNumber}`,
    );

    // Verify Product.stockQty (5 + 10 = 15), purchasePrice updated to 850.00, expiryDate updated
    const riceProduct = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });
    expect(riceProduct.stockQty.toFixed(3)).toBe('15.000');
    expect(riceProduct.purchasePrice.toFixed(2)).toBe('850.00');
    expect(riceProduct.expiryDate?.toISOString()).toBe(expiryIso);

    const riceBatchBalance = await prisma.inventoryBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId_batchNumber: {
          warehouseId: bizAWarehouseId,
          productId: riceProductId,
          batchNumber: 'RICE-B1',
        },
      },
    });
    expect(riceBatchBalance.quantity.toFixed(3)).toBe('10.000');
    expect(riceBatchBalance.expiryDate?.toISOString()).toBe(expiryIso);

    const oilProduct = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });
    expect(oilProduct.stockQty.toFixed(3)).toBe('4.000');

    // Verify DocumentSequence incremented
    const seq = await prisma.documentSequence.findFirst({
      where: { businessId: bizAId, docType: 'PURCHASE_BILL' },
    });
    expect(seq).not.toBeNull();
    expect(seq?.prefix).toBe('PUR-');
    expect(seq?.nextNumber).toBe(2);

    // Verify AuditLog
    const auditLog = await prisma.auditLog.findFirst({
      where: {
        businessId: bizAId,
        entityType: 'PurchaseBill',
        entityId: bill.id,
        action: 'PURCHASE_BILL_CREATED',
      },
    });
    expect(auditLog).not.toBeNull();
    expect(auditLog?.actorUserId).toBe(bizAUserId);
  });

  it('creates PARTIAL and UNPAID (CREDIT) bills, computes IGST for inter-state supplier, and increments supplier currentBalance', async () => {
    // PARTIAL bill: 2 bags rice @ 850 = 1700, tax 5% = 85, total = 1785, paid 785 -> balanceDue 1000
    const partialRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: supplierAId,
        paymentMode: 'UPI',
        paidAmount: '785.00',
        items: [
          {
            productId: riceProductId,
            quantity: '2.000',
            batchNumber: 'RICE-B2',
          },
        ],
      })
      .expect(201);

    expect(partialRes.body.data.status).toBe('PARTIAL');
    expect(partialRes.body.data.paidAmount).toBe('785.00');
    expect(partialRes.body.data.balanceDue).toBe('1000.00');
    expect(partialRes.body.data.paymentTransactions).toHaveLength(1);
    expect(partialRes.body.data.paymentTransactions[0].direction).toBe('OUT');

    let supplierA = await prisma.party.findUniqueOrThrow({
      where: { id: supplierAId },
    });
    // Opening 200.00 + 1000.00 = 1200.00
    expect(supplierA.currentBalance.toFixed(2)).toBe('1200.00');

    // UNPAID CREDIT inter-state bill: 2 bottles oil @ 160 = 320, tax 18% = 57.60 (IGST), total = 377.60
    const creditRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: supplierInterStateId,
        paymentMode: 'CREDIT',
        items: [
          {
            productId: oilProductId,
            quantity: '2.000',
            unitCost: '160.00',
            batchNumber: 'OIL-INTER-1',
          },
        ],
      })
      .expect(201);

    expect(creditRes.body.data.status).toBe('UNPAID');
    expect(creditRes.body.data.taxType).toBe('INTER_STATE');
    expect(creditRes.body.data.igstAmount).toBe('57.60');
    expect(creditRes.body.data.cgstAmount).toBe('0.00');
    expect(creditRes.body.data.sgstAmount).toBe('0.00');
    expect(creditRes.body.data.paidAmount).toBe('0.00');
    expect(creditRes.body.data.balanceDue).toBe('377.60');
    expect(creditRes.body.data.paymentTransactions).toHaveLength(0);

    const supplierInter = await prisma.party.findUniqueOrThrow({
      where: { id: supplierInterStateId },
    });
    expect(supplierInter.currentBalance.toFixed(2)).toBe('377.60');

    // Rejects customer-only party as supplier
    await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: customerOnlyId,
        paymentMode: 'CASH',
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(400);
  });

  it('deduplicates repeated requests with Idempotency-Key without double-increasing stock, and rejects conflicting payload with 409', async () => {
    const beforeProduct = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });

    const payload = {
      supplierId: supplierAId,
      paymentMode: 'CASH',
      items: [
        {
          productId: riceProductId,
          quantity: '3.000',
          unitCost: '860.00',
          batchNumber: 'RICE-IDEM',
        },
      ],
    };
    const idemKey = `purchase-idem-${runId}`;

    const firstRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    const secondRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    expect(secondRes.body.data.id).toBe(firstRes.body.data.id);
    expect(secondRes.body.data.billNumber).toBe(firstRes.body.data.billNumber);

    const afterProduct = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });
    // Only increased once by 3.000
    expect(afterProduct.stockQty.toFixed(3)).toBe(
      beforeProduct.stockQty.add(3).toFixed(3),
    );

    // Same key with different payload -> 409
    await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('Idempotency-Key', idemKey)
      .send({
        supplierId: supplierAId,
        paymentMode: 'CASH',
        items: [
          {
            productId: riceProductId,
            quantity: '5.000',
            unitCost: '860.00',
            batchNumber: 'RICE-IDEM',
          },
        ],
      })
      .expect(409);
  });

  it('cancels a purchase bill when stock is sufficient, restoring stock & supplier balance and recording IN reversal payment', async () => {
    const stockBefore = (
      await prisma.product.findUniqueOrThrow({ where: { id: riceProductId } })
    ).stockQty;
    const balanceBefore = (
      await prisma.party.findUniqueOrThrow({ where: { id: supplierAId } })
    ).currentBalance;

    // Create partial-paid bill: 4 bags @ 850 = 3400, 5% tax = 170, total = 3570, paid 1570, balanceDue = 2000
    const createRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: supplierAId,
        supplierInvoiceNumber: 'SBW-CANCEL-01',
        paymentMode: 'BANK_TRANSFER',
        paidAmount: '1570.00',
        notes: 'To be cancelled',
        items: [
          {
            productId: riceProductId,
            quantity: '4.000',
            unitCost: '850.00',
            batchNumber: 'RICE-CANCEL-BATCH',
          },
        ],
      })
      .expect(201);

    const billId = createRes.body.data.id;
    const billNumber = createRes.body.data.billNumber;

    // Update non-financial metadata preserves supplierInvoiceNumber
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/purchases/bills/${billId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ notes: 'Updated follow-up note' })
      .expect(200);
    expect(patchRes.body.data.notes).toBe('Updated follow-up note');
    expect(patchRes.body.data.supplierInvoiceNumber).toBe('SBW-CANCEL-01');

    // Cancel bill
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/purchases/bills/${billId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Entered against wrong supplier' })
      .expect(201);

    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.data.balanceDue).toBe('0.00');
    expect(cancelRes.body.data.supplierInvoiceNumber).toBe('SBW-CANCEL-01');
    expect(cancelRes.body.data.paymentTransactions).toHaveLength(2);

    const reversalTxn = cancelRes.body.data.paymentTransactions.find(
      (t: { direction: string }) => t.direction === 'IN',
    );
    expect(reversalTxn).toBeDefined();
    expect(reversalTxn.amount).toBe('1570.00');
    expect(reversalTxn.referenceNumber).toBe(`REV-${billNumber}`);

    const stockAfter = (
      await prisma.product.findUniqueOrThrow({ where: { id: riceProductId } })
    ).stockQty;
    const balanceAfter = (
      await prisma.party.findUniqueOrThrow({ where: { id: supplierAId } })
    ).currentBalance;

    expect(stockAfter.toFixed(3)).toBe(stockBefore.toFixed(3));
    expect(balanceAfter.toFixed(2)).toBe(balanceBefore.toFixed(2));

    // Re-cancelling -> 409, updating cancelled -> 400
    await request(app.getHttpServer())
      .post(`/api/purchases/bills/${billId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Second cancel attempt' })
      .expect(409);

    await request(app.getHttpServer())
      .patch(`/api/purchases/bills/${billId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ notes: 'Should not update cancelled bill' })
      .expect(400);
  });

  it('blocks cancellation with 400 when purchased stock has already been consumed below reversal quantity', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: supplierAId,
        paymentMode: 'CASH',
        items: [
          {
            productId: oilProductId,
            quantity: '5.000',
            unitCost: '155.00',
            batchNumber: 'OIL-CONSUMED-BATCH',
          },
        ],
      })
      .expect(201);

    const billId = createRes.body.data.id;

    // Simulate consuming 2 units from OIL-CONSUMED-BATCH via stock adjustment
    await prisma.inventoryBalance.update({
      where: {
        warehouseId_productId_batchNumber: {
          warehouseId: bizAWarehouseId,
          productId: oilProductId,
          batchNumber: 'OIL-CONSUMED-BATCH',
        },
      },
      data: { quantity: { decrement: 2 } },
    });

    const cancelRes = await request(app.getHttpServer())
      .post(`/api/purchases/bills/${billId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Trying to cancel consumed batch' })
      .expect(400);

    expect(cancelRes.body.message).toContain(
      'Cannot cancel purchase bill: purchased stock has already been consumed',
    );
  });

  it('enforces cross-business isolation (403/404) and supports list search/filters', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/purchases/bills?search=SBW-2026-101&page=1&limit=10')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(listRes.body.ok).toBe(true);
    expect(listRes.body.data.items.length).toBeGreaterThanOrEqual(1);
    expect(listRes.body.data.items[0].supplierInvoiceNumber).toBe(
      'SBW-2026-101',
    );
    const bizABillId = listRes.body.data.items[0].id;

    // Cross-business GET/PATCH/CANCEL -> 404
    await request(app.getHttpServer())
      .get(`/api/purchases/bills/${bizABillId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/purchases/bills/${bizABillId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ notes: 'Cross-tenant hijack' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/purchases/bills/${bizABillId}/cancel`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Cross-tenant cancel attempt' })
      .expect(404);

    // Cross-business branchId filter -> 403
    await request(app.getHttpServer())
      .get(`/api/purchases/bills?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    // Cross-business branchId on create -> 403
    await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        supplierId: supplierAId,
        branchId: bizBBranchId,
        paymentMode: 'CASH',
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(403);

    // Cross-business supplier on create -> 404
    await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({
        supplierId: supplierAId,
        paymentMode: 'CASH',
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(404);

    // Biz A branchId & supplierId filters work
    const branchFiltered = await request(app.getHttpServer())
      .get(
        `/api/purchases/bills?branchId=${bizABranchId}&supplierId=${supplierAId}`,
      )
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(branchFiltered.body.data.items.length).toBeGreaterThanOrEqual(1);
  });
});
