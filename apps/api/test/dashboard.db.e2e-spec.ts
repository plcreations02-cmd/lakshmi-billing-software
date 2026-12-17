import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  DashboardOverviewSchema,
  DashboardSearchResultSchema,
} from '@pl/shared';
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

describe('Dashboard API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let emptyToken = '';
  let emptyBusinessId = '';

  let bizAToken = '';
  let bizAId = '';
  let bizABranch1Id = '';
  let bizABranch2Id = '';
  let bizAWarehouse1Id = '';
  let bizAWarehouse2Id = '';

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

    // 1. Register Empty Business
    const emptyReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Empty Biz ${runId}`,
        legalName: `Empty Biz Pvt Ltd ${runId}`,
        name: 'Empty Owner',
        email: `empty-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    emptyToken = emptyReg.body.data.accessToken;
    emptyBusinessId = emptyReg.body.data.business.id;
    createdBusinessIds.push(emptyBusinessId);

    // 2. Register Business A (populated across 2 branches)
    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Biz A ${runId}`,
        legalName: `Biz A Pvt Ltd ${runId}`,
        name: 'Owner A',
        email: `owner-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranch1Id = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const wh1 = await prisma.warehouse.findFirstOrThrow({
      where: { businessId: bizAId, branchId: bizABranch1Id },
    });
    bizAWarehouse1Id = wh1.id;

    // Create Branch 2 + Warehouse 2 in Business A
    const branch2 = await prisma.branch.create({
      data: {
        businessId: bizAId,
        code: 'BR2',
        name: 'Branch Two',
        isDefault: false,
        isActive: true,
      },
    });
    bizABranch2Id = branch2.id;

    const wh2 = await prisma.warehouse.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch2Id,
        code: 'WH2',
        name: 'Warehouse Two',
        isDefault: false,
        isActive: true,
      },
    });
    bizAWarehouse2Id = wh2.id;

    // 3. Register Business B (for isolation tests)
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Biz B ${runId}`,
        legalName: `Biz B Pvt Ltd ${runId}`,
        name: 'Owner B',
        email: `owner-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    // Seed Business A data
    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
    const fiveDaysFromNow = new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);

    const customer = await prisma.party.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        type: 'CUSTOMER',
        name: 'Ramesh Kirana',
        phone: '9876543210',
      },
    });

    const supplier = await prisma.party.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        type: 'SUPPLIER',
        name: 'Metro Wholesale',
        phone: '9123456789',
      },
    });

    const prod1 = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `SKU-RICE-${runId}`,
        name: 'Sona Masoori Rice',
        category: 'Grains',
        unit: 'BAG',
        salePrice: 1200,
        purchasePrice: 900,
        stockQty: 5, // <= reorderLevel 10 -> low_stock
        reorderLevel: 10,
      },
    });

    const prod2 = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `SKU-OIL-${runId}`,
        name: 'Sunflower Oil',
        category: 'Oils',
        unit: 'LTR',
        salePrice: 180,
        purchasePrice: 140,
        stockQty: 0, // <= 0 -> out_of_stock
        reorderLevel: 5,
      },
    });

    await prisma.inventoryBalance.create({
      data: {
        businessId: bizAId,
        warehouseId: bizAWarehouse1Id,
        productId: prod1.id,
        batchNumber: 'BATCH-EXP-1',
        quantity: 3,
        expiryDate: fiveDaysFromNow,
      },
    });

    // Branch 1 Invoice (current window, UPI, PAID)
    await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        warehouseId: bizAWarehouse1Id,
        customerId: customer.id,
        invoiceNumber: `INV-B1-1-${runId}`,
        issuedAt: now,
        paymentMode: 'UPI',
        status: 'PAID',
        subtotal: 2400,
        totalAmount: 2400,
        paidAmount: 2400,
        items: {
          create: [
            {
              businessId: bizAId,
              productId: prod1.id,
              quantity: 2,
              unitPrice: 1200,
              costPriceSnapshot: 900,
              lineTotal: 2400,
            },
          ],
        },
      },
    });

    // Branch 1 Invoice (current window, CREDIT, UNPAID, overdue)
    await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        warehouseId: bizAWarehouse1Id,
        customerId: customer.id,
        invoiceNumber: `INV-B1-2-${runId}`,
        issuedAt: now,
        dueDate: tenDaysAgo,
        paymentMode: 'CREDIT',
        status: 'OVERDUE',
        subtotal: 1800,
        totalAmount: 1800,
        paidAmount: 300,
        items: {
          create: [
            {
              businessId: bizAId,
              productId: prod2.id,
              quantity: 10,
              unitPrice: 180,
              costPriceSnapshot: 140,
              lineTotal: 1800,
            },
          ],
        },
      },
    });

    // Branch 1 Purchase Bill
    await prisma.purchaseBill.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        warehouseId: bizAWarehouse1Id,
        supplierId: supplier.id,
        billNumber: `BILL-B1-1-${runId}`,
        billedAt: now,
        paymentMode: 'BANK_TRANSFER',
        status: 'PARTIAL',
        subtotal: 1000,
        totalAmount: 1000,
        paidAmount: 400,
      },
    });

    // Branch 1 Payment & Expense
    await prisma.paymentTransaction.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        partyId: customer.id,
        referenceNumber: `PAY-B1-1-${runId}`,
        direction: 'IN',
        mode: 'CASH',
        amount: 500,
        paidAt: now,
      },
    });

    await prisma.expense.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch1Id,
        category: 'Utilities',
        title: 'Electricity Bill',
        amount: 200,
        paymentMode: 'CASH',
        incurredAt: now,
      },
    });

    // Branch 2 Invoice (should be isolated from Branch 1)
    await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranch2Id,
        warehouseId: bizAWarehouse2Id,
        customerId: customer.id,
        invoiceNumber: `INV-B2-1-${runId}`,
        issuedAt: now,
        paymentMode: 'CASH',
        status: 'PAID',
        subtotal: 900,
        totalAmount: 900,
        paidAmount: 900,
      },
    });
  });

  afterAll(async () => {
    try {
      if (prisma && createdBusinessIds.length > 0) {
        await prisma.paymentTransaction.deleteMany({
          where: { businessId: { in: createdBusinessIds } },
        });
        await prisma.expense.deleteMany({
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
    } finally {
      if (app) {
        await app.close();
      }
    }
  });

  it('returns zeroed KPIs and empty arrays for an empty business', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/dashboard/overview?range=7d')
      .set('Authorization', `Bearer ${emptyToken}`)
      .expect(200);

    expect(res.body.ok).toBe(true);
    const parsed = DashboardOverviewSchema.parse(res.body.data);
    expect(parsed.context.businessId).toBe(emptyBusinessId);
    for (const kpi of parsed.kpis) {
      expect(kpi.amount).toBe('0.00');
    }
    expect(parsed.salesTrend).toHaveLength(7);
    expect(parsed.paymentBreakdown.totalAmount).toBe('0.00');
    expect(parsed.paymentBreakdown.slices).toEqual([]);
    expect(parsed.alerts.lowStock).toEqual([]);
    expect(parsed.alerts.expiringSoon).toEqual([]);
    expect(parsed.alerts.paymentReminders).toEqual([]);
    expect(parsed.topProducts).toEqual([]);
    expect(parsed.recentTransactions).toEqual([]);
  });

  it('returns accurate KPIs, alerts, breakdown, summary, and trend across ranges for Branch 1', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/dashboard/overview?range=7d&branchId=${bizABranch1Id}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const parsed = DashboardOverviewSchema.parse(res.body.data);
    expect(parsed.context.activeBranchId).toBe(bizABranch1Id);
    expect(parsed.context.branches).toHaveLength(2);

    const sales = parsed.kpis.find((k) => k.key === 'sales');
    const purchases = parsed.kpis.find((k) => k.key === 'purchases');
    const grossProfit = parsed.kpis.find((k) => k.key === 'grossProfit');
    const outstanding = parsed.kpis.find((k) => k.key === 'outstanding');

    expect(sales?.amount).toBe('4200.00'); // 2400 + 1800
    expect(purchases?.amount).toBe('1000.00');
    expect(grossProfit?.amount).toBe('1000.00'); // (2400 - 1800) + (1800 - 1400)
    expect(outstanding?.amount).toBe('1500.00'); // 1800 - 300

    expect(parsed.paymentBreakdown.totalAmount).toBe('4200.00');
    expect(parsed.paymentBreakdown.slices).toHaveLength(2);

    expect(parsed.alerts.lowStock).toHaveLength(2);
    expect(parsed.alerts.lowStock[0].severity).toBe('out_of_stock');
    expect(parsed.alerts.expiringSoon).toHaveLength(1);
    expect(parsed.alerts.paymentReminders).toHaveLength(1);
    expect(parsed.alerts.paymentReminders[0].amountDue).toBe('1500.00');

    expect(parsed.topProducts).toHaveLength(2);
    expect(parsed.topProducts[0].revenue).toBe('2400.00');

    expect(parsed.recentTransactions.length).toBeGreaterThanOrEqual(5);
    expect(parsed.businessSummary.totalInvoices).toBe(2);
    expect(parsed.businessSummary.totalPurchases).toBe(1);
    expect(parsed.businessSummary.activeCustomers).toBe(1);
    expect(parsed.businessSummary.activeSuppliers).toBe(1);
    expect(parsed.businessSummary.totalReceivable).toBe('1500.00');
    expect(parsed.businessSummary.totalPayable).toBe('600.00');
    // cashAndBankBalance: 500 (IN) - 0 (OUT) + 2400 (UPI sale) - 200 (expense) = 2700.00
    expect(parsed.businessSummary.cashAndBankBalance).toBe('2700.00');
    // inventoryValue: 5 * 900 + 0 * 140 = 4500.00
    expect(parsed.businessSummary.inventoryValue).toBe('4500.00');

    // Check 30d, month, year ranges
    for (const [range, expectedLen] of [
      ['30d', 30],
      ['year', 12],
    ] as const) {
      const r = await request(app.getHttpServer())
        .get(`/api/dashboard/overview?range=${range}&branchId=${bizABranch1Id}`)
        .set('Authorization', `Bearer ${bizAToken}`)
        .expect(200);
      const p = DashboardOverviewSchema.parse(r.body.data);
      expect(p.salesTrend).toHaveLength(expectedLen);
    }

    const monthRes = await request(app.getHttpServer())
      .get(`/api/dashboard/overview?range=month&branchId=${bizABranch1Id}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    const monthParsed = DashboardOverviewSchema.parse(monthRes.body.data);
    expect(monthParsed.salesTrend.length).toBeGreaterThanOrEqual(28);
  });

  it('isolates Branch 2 metrics from Branch 1', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/dashboard/overview?range=7d&branchId=${bizABranch2Id}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const parsed = DashboardOverviewSchema.parse(res.body.data);
    expect(parsed.context.activeBranchId).toBe(bizABranch2Id);
    const sales = parsed.kpis.find((k) => k.key === 'sales');
    const purchases = parsed.kpis.find((k) => k.key === 'purchases');
    expect(sales?.amount).toBe('900.00');
    expect(purchases?.amount).toBe('0.00');
    expect(parsed.businessSummary.totalInvoices).toBe(1);
    expect(parsed.alerts.expiringSoon).toEqual([]);
  });

  it('searches products, parties, invoices, and purchases scoped to business', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/dashboard/search?q=Rice')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const parsed = DashboardSearchResultSchema.parse(res.body.data);
    expect(parsed.total).toBeGreaterThanOrEqual(1);
    expect(parsed.hits[0].entityType).toBe('PRODUCT');

    const emptySearch = await request(app.getHttpServer())
      .get('/api/dashboard/search?q=Rice')
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(200);
    expect(emptySearch.body.data.total).toBe(0);
  });

  it('enforces business and branch isolation with 403 Forbidden', async () => {
    await request(app.getHttpServer())
      .get('/api/dashboard/overview')
      .set('Authorization', `Bearer ${bizAToken}`)
      .set('x-business-id', bizBId)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/dashboard/overview?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/dashboard/search?q=test&branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);
  });
});
