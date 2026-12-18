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

describe('Purchase Returns & Debit Notes API (DB e2e)', () => {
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

  let intraSupplierId = '';
  let interSupplierId = '';
  let productAId = '';
  let productBId = '';
  let productCId = '';

  let intraBillId = '';
  let intraBillItemAId = '';
  let intraBillItemBId = '';

  let futureIntraBillId = '';

  let interBillId = '';
  let interBillItemId = '';

  let lowStockBillId = '';
  let lowStockBillItemId = '';

  let concurrentBillId = '';
  let concurrentBillItemId = '';

  let firstReturnId = '';
  let firstDebitNoteNumber = '';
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
        businessName: `PReturns Biz A ${runId}`,
        legalName: `PReturns Biz A Pvt Ltd ${runId}`,
        name: 'PReturns Owner A',
        email: `preturns-a-${runId}@lakshmibilling-test.in`,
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
        businessName: `PReturns Biz B ${runId}`,
        legalName: `PReturns Biz B Pvt Ltd ${runId}`,
        name: 'PReturns Owner B',
        email: `preturns-b-${runId}@lakshmibilling-test.in`,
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
          permissions: { purchases: true },
        },
      }),
      prisma.role.create({
        data: {
          businessId: bizAId,
          name: 'BILLING_STAFF',
          permissions: { purchases: true },
        },
      }),
    ]);

    const [managerUser, staffUser] = await Promise.all([
      prisma.user.create({
        data: {
          businessId: bizAId,
          roleId: managerRole.id,
          email: `preturns-mgr-${runId}@lakshmibilling-test.in`,
          passwordHash,
          fullName: 'PReturns Manager',
        },
      }),
      prisma.user.create({
        data: {
          businessId: bizAId,
          roleId: staffRole.id,
          email: `preturns-staff-${runId}@lakshmibilling-test.in`,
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

    // Create Intra-state (29) and Inter-state (27) suppliers
    const intraSupRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        type: 'SUPPLIER',
        name: 'Karnataka Distributor',
        phone: '9876500001',
        stateCode: '29',
      })
      .expect(201);
    intraSupplierId = intraSupRes.body.data.id;

    const interSupRes = await request(app.getHttpServer())
      .post('/api/parties')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        type: 'SUPPLIER',
        name: 'Maharashtra Manufacturer',
        phone: '9876500002',
        stateCode: '27',
      })
      .expect(201);
    interSupplierId = interSupRes.body.data.id;

    // Create 3 products with 0 initial stock (purchases will add stock)
    const prodARes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        sku: `PR-A-${runId}`,
        name: 'Supplier Widget A',
        salePrice: '600.00',
        purchasePrice: '500.00',
        taxRate: '18.00',
        stockQty: '0.000',
        unit: 'PCS',
      })
      .expect(201);
    productAId = prodARes.body.data.id;

    const prodBRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        sku: `PR-B-${runId}`,
        name: 'Supplier Widget B',
        salePrice: '300.00',
        purchasePrice: '200.00',
        taxRate: '12.00',
        stockQty: '0.000',
        unit: 'PCS',
      })
      .expect(201);
    productBId = prodBRes.body.data.id;

    const prodCRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        sku: `PR-C-${runId}`,
        name: 'Low Stock Widget C',
        salePrice: '200.00',
        purchasePrice: '100.00',
        taxRate: '5.00',
        stockQty: '0.000',
        unit: 'PCS',
      })
      .expect(201);
    productCId = prodCRes.body.data.id;

    // Create Intra-state Purchase Bill 1 (Product A qty 4 @ 500 = 2000 + 18% GST = 2360; Product B qty 3 @ 200 = 600 + 12% GST = 672)
    const intraBillRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: intraSupplierId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [
          {
            productId: productAId,
            quantity: '4.000',
            unitCost: '500.00',
            taxRate: '18.00',
            batchNumber: 'BATCH-A1',
          },
          {
            productId: productBId,
            quantity: '3.000',
            unitCost: '200.00',
            taxRate: '12.00',
          },
        ],
      })
      .expect(201);

    intraBillId = intraBillRes.body.data.id;
    intraBillItemAId = intraBillRes.body.data.items.find(
      (i: { productId: string }) => i.productId === productAId,
    ).id;
    intraBillItemBId = intraBillRes.body.data.items.find(
      (i: { productId: string }) => i.productId === productBId,
    ).id;

    // Create Future Intra-state Purchase Bill (for apply-credit test)
    const futureBillRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: intraSupplierId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [
          {
            productId: productAId,
            quantity: '2.000',
            unitCost: '500.00',
            taxRate: '18.00',
          },
        ],
      })
      .expect(201);
    futureIntraBillId = futureBillRes.body.data.id;

    // Create Inter-state Purchase Bill (Product A qty 2 @ 500 = 1000 + 18% IGST = 1180)
    const interBillRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: interSupplierId,
        paymentMode: 'BANK_TRANSFER',
        paidAmount: '1180.00',
        items: [
          {
            productId: productAId,
            quantity: '2.000',
            unitCost: '500.00',
            taxRate: '18.00',
          },
        ],
      })
      .expect(201);

    interBillId = interBillRes.body.data.id;
    interBillItemId = interBillRes.body.data.items[0].id;

    // Create Low-Stock Purchase Bill (Product C qty 3 @ 100) then consume 2 units in warehouse so only 1 remains
    const lowStockBillRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: intraSupplierId,
        paymentMode: 'CASH',
        paidAmount: '315.00',
        items: [
          {
            productId: productCId,
            quantity: '3.000',
            unitCost: '100.00',
            taxRate: '5.00',
          },
        ],
      })
      .expect(201);
    lowStockBillId = lowStockBillRes.body.data.id;
    lowStockBillItemId = lowStockBillRes.body.data.items[0].id;

    await prisma.inventoryBalance.update({
      where: {
        warehouseId_productId_batchNumber: {
          warehouseId: bizAWarehouseId,
          productId: productCId,
          batchNumber: 'DEFAULT',
        },
      },
      data: { quantity: '1.000' },
    });
    await prisma.product.update({
      where: { id: productCId },
      data: { stockQty: '1.000' },
    });

    // Create Concurrent Test Purchase Bill (Product B qty 2)
    const concBillRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: intraSupplierId,
        paymentMode: 'CASH',
        paidAmount: '448.00',
        items: [
          {
            productId: productBId,
            quantity: '2.000',
            unitCost: '200.00',
            taxRate: '12.00',
          },
        ],
      })
      .expect(201);
    concurrentBillId = concBillRes.body.data.id;
    concurrentBillItemId = concBillRes.body.data.items[0].id;
  }, 30000);

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.purchaseReturnCreditApplication.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.purchaseReturnItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.purchaseReturn.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesReturnItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesReturn.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.paymentAllocation.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.paymentTransaction.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.inventoryMovement.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.purchaseBillItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.purchaseBill.deleteMany({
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
      await prisma.documentSequence.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.auditLog.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.idempotencyKey.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.product.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.party.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.warehouse.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.user.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.role.deleteMany({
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
  }, 30000);

  it('creates a PENDING purchase return with CGST/SGST split, enforces RBAC, updates it, and approves it as MANAGER', async () => {
    // Staff cannot autoApprove
    await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({
        originalBillId: intraBillId,
        reason: 'EXCESS_STOCK',
        settlementType: 'SUPPLIER_REFUND',
        refundMode: 'BANK_TRANSFER',
        autoApprove: true,
        items: [
          {
            originalBillItemId: intraBillItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(403);

    const stockBefore = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
      select: { stockQty: true },
    });

    // Staff creates PENDING return (1 unit of Product A SALEABLE + 1 unit of Product B DAMAGED)
    const createRes = await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .set('Idempotency-Key', `idem-create-${runId}`)
      .send({
        originalBillId: intraBillId,
        reason: 'DAMAGED',
        notes: 'Initial supplier return',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalBillItemId: intraBillItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
            reason: 'EXCESS_STOCK',
          },
          {
            originalBillItemId: intraBillItemBId,
            quantity: '1.000',
            condition: 'DAMAGED',
            reason: 'DAMAGED',
          },
        ],
      })
      .expect(201);

    const created = createRes.body.data;
    firstReturnId = created.id;
    firstDebitNoteNumber = created.debitNoteNumber;

    expect(created.status).toBe('PENDING');
    expect(created.debitNoteNumber).toMatch(/^DN-/);
    expect(created.gstType).toBe('INTRA_STATE');
    // 500 + 18% (90) = 590; 200 + 12% (24) = 224 -> total = 814.00, tax = 114.00 (CGST 57, SGST 57)
    expect(created.subtotal).toBe('700.00');
    expect(created.taxAmount).toBe('114.00');
    expect(created.cgstAmount).toBe('57.00');
    expect(created.sgstAmount).toBe('57.00');
    expect(created.igstAmount).toBe('0.00');
    expect(created.totalAmount).toBe('814.00');
    expect(created.remainingCreditAmount).toBe('0.00');

    // Idempotency replay returns same debitNoteNumber
    const replayRes = await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .set('Idempotency-Key', `idem-create-${runId}`)
      .send({
        originalBillId: intraBillId,
        reason: 'DAMAGED',
        notes: 'Initial supplier return',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalBillItemId: intraBillItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
            reason: 'EXCESS_STOCK',
          },
          {
            originalBillItemId: intraBillItemBId,
            quantity: '1.000',
            condition: 'DAMAGED',
            reason: 'DAMAGED',
          },
        ],
      })
      .expect(201);
    expect(replayRes.body.data.id).toBe(firstReturnId);

    // Idempotency conflict (409) with different payload
    await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .set('Idempotency-Key', `idem-create-${runId}`)
      .send({
        originalBillId: intraBillId,
        reason: 'WRONG_ITEM',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalBillItemId: intraBillItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(409);

    // Update PENDING return to SUPPLIER_REFUND via PATCH
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/purchases/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({
        notes: 'Updated to bank refund',
        settlementType: 'SUPPLIER_REFUND',
        refundMode: 'BANK_TRANSFER',
      })
      .expect(200);
    expect(patchRes.body.data.settlementType).toBe('SUPPLIER_REFUND');
    expect(patchRes.body.data.refundAmount).toBe('814.00');
    expect(patchRes.body.data.creditAmount).toBe('0.00');

    // BILLING_STAFF cannot approve (403)
    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .expect(403);

    // MANAGER approves
    const approveRes = await request(app.getHttpServer())
      .post(`/api/purchases/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .expect(201);

    const approved = approveRes.body.data;
    expect(approved.status).toBe('APPROVED');
    expect(approved.paymentTransaction).toBeTruthy();
    expect(approved.paymentTransaction.direction).toBe('IN');
    expect(approved.paymentTransaction.amount).toBe('814.00');
    expect(approved.paymentTransaction.referenceNumber).toBe(
      `PRRF-${firstDebitNoteNumber}`,
    );

    // Product A (SALEABLE) deducted by 1, Product B (DAMAGED) NOT deducted from warehouse
    const stockAfterA = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
      select: { stockQty: true },
    });
    expect(Number(stockAfterA.stockQty)).toBe(Number(stockBefore.stockQty) - 1);

    const movements = approved.inventoryMovements;
    expect(movements).toHaveLength(2);
    expect(
      movements.find(
        (m: { movementType: string }) =>
          m.movementType === 'PURCHASE_RETURN_DEDUCT',
      ),
    ).toBeTruthy();
    expect(
      movements.find(
        (m: { movementType: string }) =>
          m.movementType === 'PURCHASE_RETURN_DAMAGED',
      ),
    ).toBeTruthy();

    // Duplicate approve -> 409
    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .expect(409);
  });

  it('supports multiple partial returns against one bill and rejects excessive return quantity (400)', async () => {
    // Reject > remaining (Product A had 4, 1 returned, so 4 fails)
    await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalBillId: intraBillId,
        reason: 'EXCESS_STOCK',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalBillItemId: intraBillItemAId,
            quantity: '4.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(400);

    // Create and autoApprove a SUPPLIER_CREDIT return for 1 unit of Product A (total 590.00)
    const supplierBefore = await prisma.party.findUniqueOrThrow({
      where: { id: intraSupplierId },
      select: { currentBalance: true },
    });

    const creditRes = await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalBillId: intraBillId,
        reason: 'EXCESS_STOCK',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalBillItemId: intraBillItemAId,
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);

    creditReturnId = creditRes.body.data.id;
    expect(creditRes.body.data.status).toBe('APPROVED');
    expect(creditRes.body.data.creditAmount).toBe('590.00');
    expect(creditRes.body.data.remainingCreditAmount).toBe('590.00');

    const supplierAfter = await prisma.party.findUniqueOrThrow({
      where: { id: intraSupplierId },
      select: { currentBalance: true },
    });
    expect(Number(supplierAfter.currentBalance)).toBe(
      Number(supplierBefore.currentBalance) - 590,
    );

    // Apply 300.00 of supplier credit to futureIntraBillId (BILLING_STAFF blocked 403)
    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${creditReturnId}/apply-credit`)
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({
        purchaseBillId: futureIntraBillId,
        amount: '300.00',
      })
      .expect(403);

    const applyRes = await request(app.getHttpServer())
      .post(`/api/purchases/returns/${creditReturnId}/apply-credit`)
      .set('Authorization', `Bearer ${bizAManagerToken}`)
      .send({
        purchaseBillId: futureIntraBillId,
        amount: '300.00',
        notes: 'Partial credit adjustment',
      })
      .expect(201);

    expect(applyRes.body.data.remainingCreditAmount).toBe('290.00');
    expect(applyRes.body.data.creditApplications).toHaveLength(1);
    expect(applyRes.body.data.creditApplications[0].appliedAmount).toBe(
      '300.00',
    );
    expect(applyRes.body.data.creditApplications[0].purchaseBill.status).toBe(
      'PARTIAL',
    );

    // Cancelling after credit has been applied is blocked (400)
    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${creditReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({ reason: 'Attempt cancel after credit applied' })
      .expect(400);
  });

  it('rejects SALEABLE approval when warehouse stock is insufficient (400)', async () => {
    // lowStockBillId has qty 3 of productC, but warehouse only has 1.000 left
    const createRes = await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalBillId: lowStockBillId,
        reason: 'EXCESS_STOCK',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: false,
        items: [
          {
            originalBillItemId: lowStockBillItemId,
            quantity: '2.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${createRes.body.data.id}/approve`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(400);
  });

  it('computes INTER_STATE IGST and reverses inventory & refund on cancel, blocking duplicate cancel (409)', async () => {
    const stockBefore = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
      select: { stockQty: true },
    });

    const createRes = await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({
        originalBillId: interBillId,
        reason: 'WRONG_ITEM',
        settlementType: 'SUPPLIER_REFUND',
        refundMode: 'UPI',
        autoApprove: true,
        items: [
          {
            originalBillItemId: interBillItemId,
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);

    const interRet = createRes.body.data;
    expect(interRet.gstType).toBe('INTER_STATE');
    expect(interRet.cgstAmount).toBe('0.00');
    expect(interRet.sgstAmount).toBe('0.00');
    expect(interRet.igstAmount).toBe('90.00');
    expect(interRet.totalAmount).toBe('590.00');

    // Stock reduced by 1
    const stockMid = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
      select: { stockQty: true },
    });
    expect(Number(stockMid.stockQty)).toBe(Number(stockBefore.stockQty) - 1);

    // Cancel as BILLING_STAFF -> 403
    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${interRet.id}/cancel`)
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({ reason: 'Unauthorized cancel attempt' })
      .expect(403);

    // Cancel as OWNER -> 201, restores stock and writes OUT reversal payment
    const cancelRes = await request(app.getHttpServer())
      .post(`/api/purchases/returns/${interRet.id}/cancel`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({ reason: 'Supplier replaced item directly' })
      .expect(201);

    expect(cancelRes.body.data.status).toBe('CANCELLED');

    const stockAfter = await prisma.product.findUniqueOrThrow({
      where: { id: productAId },
      select: { stockQty: true },
    });
    expect(Number(stockAfter.stockQty)).toBe(Number(stockBefore.stockQty));

    const revPayment = await prisma.paymentTransaction.findFirst({
      where: {
        businessId: bizAId,
        referenceNumber: `REV-${interRet.debitNoteNumber}`,
      },
    });
    expect(revPayment).toBeTruthy();
    expect(revPayment?.direction).toBe('OUT');
    expect(revPayment?.amount.toFixed(2)).toBe('590.00');

    // Duplicate cancel -> 409
    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${interRet.id}/cancel`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .send({ reason: 'Duplicate cancel' })
      .expect(409);
  });

  it('serializes concurrent return attempts via FOR UPDATE to prevent over-returning', async () => {
    const payload = {
      originalBillId: concurrentBillId,
      reason: 'DEFECTIVE',
      settlementType: 'SUPPLIER_CREDIT',
      autoApprove: false,
      items: [
        {
          originalBillItemId: concurrentBillItemId,
          quantity: '2.000',
          condition: 'SALEABLE',
        },
      ],
    };

    const [res1, res2] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/purchases/returns')
        .set('Authorization', `Bearer ${bizAOwnerToken}`)
        .send(payload),
      request(app.getHttpServer())
        .post('/api/purchases/returns')
        .set('Authorization', `Bearer ${bizAOwnerToken}`)
        .send(payload),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);
  });

  it('lists returns, fetches detail, and computes summary KPIs', async () => {
    const listRes = await request(app.getHttpServer())
      .get('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(200);

    expect(listRes.body.ok).toBe(true);
    expect(listRes.body.data.total).toBeGreaterThanOrEqual(4);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/purchases/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(200);
    expect(detailRes.body.data.id).toBe(firstReturnId);

    const summaryRes = await request(app.getHttpServer())
      .get('/api/purchases/returns/summary')
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(200);
    expect(summaryRes.body.ok).toBe(true);
    expect(summaryRes.body.data.approvedReturnsCount).toBeGreaterThanOrEqual(2);
    expect(summaryRes.body.data.remainingCreditTotal).toBe('290.00');
  });

  it('enforces cross-business isolation (403/404)', async () => {
    await request(app.getHttpServer())
      .get(`/api/purchases/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/purchases/returns/${firstReturnId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ notes: 'Cross-tenant edit' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${firstReturnId}/approve`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${firstReturnId}/cancel`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Cross-tenant cancel' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/purchases/returns/${creditReturnId}/apply-credit`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ purchaseBillId: futureIntraBillId, amount: '10.00' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/purchases/returns?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/purchases/returns/summary?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAOwnerToken}`)
      .expect(403);
  });
});
