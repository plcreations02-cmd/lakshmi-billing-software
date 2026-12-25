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

describe('M12 Sales Documents API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';

  let riceProductId = '';
  let oilProductId = '';
  let customerAId = '';

  let acceptedQuotationId = '';
  let proformaId = '';
  let challanId = '';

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

    // Register Business A
    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `M12 Docs Biz A ${runId}`,
        legalName: `M12 Docs Biz A Pvt Ltd ${runId}`,
        name: 'Docs Owner A',
        email: `m12-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const whA = await prisma.warehouse.findFirst({
      where: { businessId: bizAId },
    });
    bizAWarehouseId = whA!.id;

    // Register Business B
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `M12 Docs Biz B ${runId}`,
        legalName: `M12 Docs Biz B Pvt Ltd ${runId}`,
        name: 'Docs Owner B',
        email: `m12-b-${runId}@lakshmibilling-test.in`,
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
        sku: `M12-RICE-${runId}`,
        name: 'Basmati Rice 10kg',
        category: 'Groceries',
        hsnCode: '100630',
        unit: 'BAG',
        salePrice: '1000.00',
        purchasePrice: '750.00',
        taxRate: '5.00',
        stockQty: '50.000',
        reorderLevel: '5.000',
      })
      .expect(201);
    riceProductId = riceRes.body.data.id;

    const oilRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `M12-OIL-${runId}`,
        name: 'Mustard Oil 1L',
        category: 'Groceries',
        hsnCode: '151499',
        unit: 'BTL',
        salePrice: '200.00',
        purchasePrice: '140.00',
        taxRate: '18.00',
        stockQty: '30.000',
        reorderLevel: '5.000',
      })
      .expect(201);
    oilProductId = oilRes.body.data.id;

    // Create customer in Biz A
    const custRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        type: 'CUSTOMER',
        name: 'Suresh Wholesale',
        phone: '9876500112',
        stateCode: '29',
        address: '42 Market Road, Bengaluru',
        openingBalance: '0.00',
      })
      .expect(201);
    customerAId = custRes.body.data.id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.$transaction(async (tx) => {
        await tx.deliveryChallanDispatch.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.deliveryChallanItem.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.deliveryChallan.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.proformaInvoiceItem.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.proformaInvoice.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.quotationItem.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await tx.quotation.deleteMany({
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

  it('1. creates, edits, duplicates, expires, and transitions quotations (DRAFT -> SENT -> ACCEPTED)', async () => {
    const futureValidUntil = new Date(
      Date.now() + 14 * 24 * 60 * 60 * 1000,
    ).toISOString();

    // Create DRAFT quotation
    const createRes = await request(app.getHttpServer())
      .post('/api/sales/quotations')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        validUntil: futureValidUntil,
        invoiceDiscount: '50.00',
        notes: 'Initial bulk quote',
        termsAndConditions: 'Valid for 14 days',
        items: [
          {
            productId: riceProductId,
            quantity: '2.000',
            unitPrice: '1000.00',
            discountAmount: '0.00',
            taxRate: '5.00',
          },
        ],
      })
      .expect(201);

    const qtn = createRes.body.data;
    expect(qtn.quotationNumber).toMatch(/^QTN-\d{4}-\d{2}-\d{4}$/);
    expect(qtn.status).toBe('DRAFT');
    expect(qtn.subtotal).toBe('2000.00');
    expect(qtn.invoiceDiscount).toBe('50.00');
    expect(qtn.taxableAmount).toBe('1950.00');
    expect(qtn.taxAmount).toBe('97.50');
    expect(qtn.totalAmount).toBe('2047.50');
    acceptedQuotationId = qtn.id;

    // Edit quotation while DRAFT
    const editRes = await request(app.getHttpServer())
      .patch(`/api/sales/quotations/${acceptedQuotationId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        invoiceDiscount: '0.00',
        notes: 'Revised quote with oil added',
        items: [
          {
            productId: riceProductId,
            quantity: '3.000',
            unitPrice: '1000.00',
            discountAmount: '0.00',
            taxRate: '5.00',
          },
          {
            productId: oilProductId,
            quantity: '2.000',
            unitPrice: '200.00',
            discountAmount: '0.00',
            taxRate: '18.00',
          },
        ],
      })
      .expect(200);

    // 3*1000 + 5% (150) = 3150; 2*200 + 18% (72) = 472; total = 3622.00
    expect(editRes.body.data.subtotal).toBe('3400.00');
    expect(editRes.body.data.taxAmount).toBe('222.00');
    expect(editRes.body.data.totalAmount).toBe('3622.00');

    // Duplicate quotation
    const dupRes = await request(app.getHttpServer())
      .post(`/api/sales/quotations/${acceptedQuotationId}/duplicate`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(201);

    expect(dupRes.body.data.id).not.toBe(acceptedQuotationId);
    expect(dupRes.body.data.quotationNumber).not.toBe(qtn.quotationNumber);
    expect(dupRes.body.data.status).toBe('DRAFT');
    expect(dupRes.body.data.totalAmount).toBe('3622.00');

    // Expiry check: create a quotation with past validUntil and fetch it
    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const expiredCreate = await request(app.getHttpServer())
      .post('/api/sales/quotations')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        validUntil: pastDate,
        items: [{ productId: oilProductId, quantity: '1.000' }],
      })
      .expect(201);

    const expiredGet = await request(app.getHttpServer())
      .get(`/api/sales/quotations/${expiredCreate.body.data.id}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(expiredGet.body.data.status).toBe('EXPIRED');

    // Status transitions: DRAFT -> SENT -> ACCEPTED
    const sentRes = await request(app.getHttpServer())
      .patch(`/api/sales/quotations/${acceptedQuotationId}/status`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ status: 'SENT', reason: 'Emailed to customer' })
      .expect(200);
    expect(sentRes.body.data.status).toBe('SENT');

    const acceptedRes = await request(app.getHttpServer())
      .patch(`/api/sales/quotations/${acceptedQuotationId}/status`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ status: 'ACCEPTED', reason: 'PO received' })
      .expect(200);
    expect(acceptedRes.body.data.status).toBe('ACCEPTED');
    expect(acceptedRes.body.data.statusHistory.length).toBeGreaterThanOrEqual(3);
  });

  it('2. creates proforma invoice from quotation with ZERO accounting, payment, or inventory impact', async () => {
    const [journalBefore, paymentBefore, movementBefore] = await Promise.all([
      prisma.journalEntry.count({ where: { businessId: bizAId } }),
      prisma.paymentTransaction.count({ where: { businessId: bizAId } }),
      prisma.inventoryMovement.count({ where: { businessId: bizAId } }),
    ]);

    const res = await request(app.getHttpServer())
      .post('/api/sales/proformas')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        quotationId: acceptedQuotationId,
        notes: 'Proforma for advance NEFT',
      })
      .expect(201);

    const pi = res.body.data;
    proformaId = pi.id;
    expect(pi.proformaNumber).toMatch(/^PI-\d{4}-\d{2}-\d{4}$/);
    expect(pi.quotationId).toBe(acceptedQuotationId);
    expect(pi.status).toBe('ISSUED');
    expect(pi.totalAmount).toBe('3622.00');

    const [journalAfter, paymentAfter, movementAfter] = await Promise.all([
      prisma.journalEntry.count({ where: { businessId: bizAId } }),
      prisma.paymentTransaction.count({ where: { businessId: bizAId } }),
      prisma.inventoryMovement.count({ where: { businessId: bizAId } }),
    ]);

    expect(journalAfter).toBe(journalBefore);
    expect(paymentAfter).toBe(paymentBefore);
    expect(movementAfter).toBe(movementBefore);
  });

  it('3. creates delivery challan from accepted quotation, handles partial/idempotent/over-delivery/full delivery, and reverses stock on inventory-affecting cancel', async () => {
    // A. Non-inventory challan from accepted quotation
    const createChallanRes = await request(app.getHttpServer())
      .post('/api/sales/challans')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        quotationId: acceptedQuotationId,
        reason: 'SALES_DELIVERY',
        transportMode: 'Road',
        vehicleNumber: 'KA-01-XY-9999',
        transporterName: 'SafeExpress',
        lrNumber: 'LR-1001',
        affectInventory: false,
      })
      .expect(201);

    const challan = createChallanRes.body.data;
    challanId = challan.id;
    expect(challan.challanNumber).toMatch(/^DC-\d{4}-\d{2}-\d{4}$/);
    expect(challan.status).toBe('PENDING');
    expect(challan.items).toHaveLength(2);

    const riceChallanItem = challan.items.find(
      (i: { productId: string }) => i.productId === riceProductId,
    );
    const oilChallanItem = challan.items.find(
      (i: { productId: string }) => i.productId === oilProductId,
    );

    // Partial delivery (1 of 3 rice) with idempotency key
    const partialRes = await request(app.getHttpServer())
      .post(`/api/sales/challans/${challanId}/deliver`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', 'dc-partial-1')
      .send({
        items: [{ challanItemId: riceChallanItem.id, quantity: '1.000' }],
        notes: 'Batch 1',
      })
      .expect(201);

    expect(partialRes.body.data.status).toBe('PARTIALLY_DELIVERED');
    expect(partialRes.body.data.dispatches).toHaveLength(1);
    const updatedRiceItem = partialRes.body.data.items.find(
      (i: { id: string }) => i.id === riceChallanItem.id,
    );
    expect(updatedRiceItem.deliveredQuantity).toBe('1.000');
    expect(updatedRiceItem.remainingQuantity).toBe('2.000');

    // Duplicate delivery replay with same idempotency key -> no double delivery
    const replayRes = await request(app.getHttpServer())
      .post(`/api/sales/challans/${challanId}/deliver`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', 'dc-partial-1')
      .send({
        items: [{ challanItemId: riceChallanItem.id, quantity: '1.000' }],
        notes: 'Batch 1 retry',
      })
      .expect(201);

    expect(replayRes.body.data.dispatches).toHaveLength(1);
    const replayRiceItem = replayRes.body.data.items.find(
      (i: { id: string }) => i.id === riceChallanItem.id,
    );
    expect(replayRiceItem.deliveredQuantity).toBe('1.000');

    // Over-delivery rejected with 400
    await request(app.getHttpServer())
      .post(`/api/sales/challans/${challanId}/deliver`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        items: [{ challanItemId: riceChallanItem.id, quantity: '5.000' }],
      })
      .expect(400);

    // Remaining delivery -> status becomes DELIVERED
    const fullRes = await request(app.getHttpServer())
      .post(`/api/sales/challans/${challanId}/deliver`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('idempotency-key', 'dc-final-2')
      .send({
        items: [
          { challanItemId: riceChallanItem.id, quantity: '2.000' },
          { challanItemId: oilChallanItem.id, quantity: '2.000' },
        ],
        notes: 'Final dispatch',
      })
      .expect(201);

    expect(fullRes.body.data.status).toBe('DELIVERED');
    expect(fullRes.body.data.dispatches).toHaveLength(2);

    // B. Inventory-affecting challan: deliver deducts stock, cancel restores stock
    const productBefore = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });
    const stockBefore = Number(productBefore.stockQty);

    const invChallanRes = await request(app.getHttpServer())
      .post('/api/sales/challans')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        customerId: customerAId,
        warehouseId: bizAWarehouseId,
        reason: 'SUPPLY_ON_APPROVAL',
        affectInventory: true,
        items: [{ productId: oilProductId, orderedQuantity: '4.000' }],
      })
      .expect(201);

    const invChallanId = invChallanRes.body.data.id;
    const invItemId = invChallanRes.body.data.items[0].id;

    // Deliver 4 bottles -> stock decreases by 4
    await request(app.getHttpServer())
      .post(`/api/sales/challans/${invChallanId}/deliver`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        items: [{ challanItemId: invItemId, quantity: '4.000' }],
      })
      .expect(201);

    const productAfterDeliver = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });
    expect(Number(productAfterDeliver.stockQty)).toBe(stockBefore - 4);

    // Cancel challan -> stock restored to stockBefore
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/sales/challans/${invChallanId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Customer returned approval goods' })
      .expect(201);
    expect(cancelRes.body.data.status).toBe('CANCELLED');

    const productAfterCancel = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });
    expect(Number(productAfterCancel.stockQty)).toBe(stockBefore);

    // Second cancel rejected with 409
    await request(app.getHttpServer())
      .post(`/api/sales/challans/${invChallanId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Duplicate cancel' })
      .expect(409);
  });

  it('4. converts ACCEPTED quotation to SalesInvoice via SalesService and rejects duplicate conversion with 409', async () => {
    const riceBefore = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });
    const oilBefore = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });

    const convertRes = await request(app.getHttpServer())
      .post(`/api/sales/quotations/${acceptedQuotationId}/convert`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        paymentMode: 'UPI',
        notes: 'Converted from accepted quotation',
      })
      .expect(201);

    const { quotation, invoice } = convertRes.body.data;
    expect(quotation.status).toBe('CONVERTED');
    expect(quotation.convertedInvoiceId).toBe(invoice.id);
    expect(invoice.invoiceNumber).toMatch(/^INV-/);
    expect(invoice.totalAmount).toBe('3622.00');
    expect(invoice.status).toBe('PAID');

    // Verify stock deducted
    const riceAfter = await prisma.product.findUniqueOrThrow({
      where: { id: riceProductId },
    });
    const oilAfter = await prisma.product.findUniqueOrThrow({
      where: { id: oilProductId },
    });
    expect(Number(riceAfter.stockQty)).toBe(Number(riceBefore.stockQty) - 3);
    expect(Number(oilAfter.stockQty)).toBe(Number(oilBefore.stockQty) - 2);

    // Verify payment & accounting journal entry created
    const [paymentCount, journalCount] = await Promise.all([
      prisma.paymentTransaction.count({
        where: { businessId: bizAId, salesInvoiceId: invoice.id },
      }),
      prisma.journalEntry.count({
        where: { businessId: bizAId, sourceId: invoice.id },
      }),
    ]);
    expect(paymentCount).toBeGreaterThanOrEqual(1);
    expect(journalCount).toBeGreaterThanOrEqual(1);

    // Duplicate conversion rejected with 409 Conflict
    await request(app.getHttpServer())
      .post(`/api/sales/quotations/${acceptedQuotationId}/convert`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ paymentMode: 'UPI' })
      .expect(409);
  });

  it('5. enforces strict cross-business isolation (403/404)', async () => {
    // Business B cannot read Business A quotation, proforma, or challan (404)
    await request(app.getHttpServer())
      .get(`/api/sales/quotations/${acceptedQuotationId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/sales/proformas/${proformaId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/sales/challans/${challanId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    // Business A cannot query or create with Business B branch (403)
    await request(app.getHttpServer())
      .get(`/api/sales/quotations?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/sales/quotations')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizBBranchId,
        items: [{ productId: riceProductId, quantity: '1.000' }],
      })
      .expect(403);
  });
});
