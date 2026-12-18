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
jest.setTimeout(60000);

function loadEnvIfUnset(envPath: string): void {
  if (process.env.DATABASE_URL || !fs.existsSync(envPath)) {
    return;
  }
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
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
  const parsed = new URL(databaseUrl);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (dbName !== ALLOWED_DB_NAME) {
    throw new Error(
      `Refusing to run DB e2e tests against "${dbName}". Only "${ALLOWED_DB_NAME}" is permitted.`,
    );
  }
}

describe('Accounting Ledger, Trial Balance & P&L API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';
  let bizAStaffToken = '';

  let bizBToken = '';
  let bizBId = '';

  let cashAccountId = '';
  let bankAccountId = '';
  let ownerCapitalAccountId = '';
  let operatingExpAccountId = '';
  let customAccountId = '';
  let customAccountWithLinesId = '';

  let supplierId = '';
  let customerId = '';
  let productId = '';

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

    // Register Biz A
    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Accounting Biz A ${runId}`,
        legalName: `Accounting Biz A Pvt Ltd ${runId}`,
        name: 'Accounting Owner A',
        email: `acct-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    await prisma.business.update({
      where: { id: bizAId },
      data: { stateCode: '29', gstin: '29ABCDE1234F1Z5' },
    });

    const wh = await prisma.warehouse.findFirstOrThrow({
      where: { businessId: bizAId, isDefault: true },
    });
    bizAWarehouseId = wh.id;

    // Create a non-privileged STAFF user for RBAC tests
    const staffRole = await prisma.role.create({
      data: {
        businessId: bizAId,
        name: 'CASHIER',
        isSystem: false,
        permissions: { sales: true },
      },
    });
    const staffUser = await prisma.user.create({
      data: {
        businessId: bizAId,
        roleId: staffRole.id,
        fullName: 'Cashier Staff',
        email: `acct-staff-${runId}@lakshmibilling-test.in`,
        passwordHash: await hashPassword('StrongPass123!'),
        isActive: true,
      },
    });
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

    // Register Biz B for cross-business isolation tests
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Accounting Biz B ${runId}`,
        legalName: `Accounting Biz B Pvt Ltd ${runId}`,
        name: 'Accounting Owner B',
        email: `acct-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    createdBusinessIds.push(bizBId);

    // Seed Party (Supplier & Customer) and Product for Biz A
    const sup = await prisma.party.create({
      data: {
        businessId: bizAId,
        type: 'SUPPLIER',
        name: 'Acme Distributors',
        stateCode: '29',
      },
    });
    supplierId = sup.id;

    const cust = await prisma.party.create({
      data: {
        businessId: bizAId,
        type: 'CUSTOMER',
        name: 'Rohan Enterprises',
        stateCode: '29',
      },
    });
    customerId = cust.id;

    const prod = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `SKU-ACCT-${runId}`,
        name: 'Widget Pro',
        unit: 'PCS',
        purchasePrice: '100.00',
        salePrice: '200.00',
        taxRate: '18.00',
        stockQty: '0.000',
      },
    });
    productId = prod.id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('seeds default Chart of Accounts on registration and supports custom account CRUD', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/accounting/accounts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const accounts = res.body.data as Array<{
      id: string;
      code: string;
      systemCode: string | null;
      isSystem: boolean;
    }>;

    expect(accounts.length).toBeGreaterThanOrEqual(26);
    cashAccountId = accounts.find((a) => a.systemCode === 'CASH')!.id;
    bankAccountId = accounts.find((a) => a.systemCode === 'BANK')!.id;
    ownerCapitalAccountId = accounts.find(
      (a) => a.systemCode === 'OWNER_CAPITAL',
    )!.id;
    operatingExpAccountId = accounts.find(
      (a) => a.systemCode === 'OPERATING_EXPENSES',
    )!.id;

    // Block deleting system account
    await request(app.getHttpServer())
      .delete(`/api/accounting/accounts/${cashAccountId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(400);

    // Create custom account & delete it when unused
    const createRes = await request(app.getHttpServer())
      .post('/api/accounting/accounts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        code: '5999',
        name: 'Temp Custom Expense',
        category: 'EXPENSE',
        subType: 'OPERATING_EXPENSE',
      })
      .expect(201);
    customAccountId = createRes.body.data.id;

    await request(app.getHttpServer())
      .patch(`/api/accounting/accounts/${customAccountId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ name: 'Renamed Custom Expense' })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/api/accounting/accounts/${customAccountId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    // Create another custom account that will have journal lines
    const createUsedRes = await request(app.getHttpServer())
      .post('/api/accounting/accounts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        code: '5150',
        name: 'Courier & Logistics',
        category: 'EXPENSE',
        subType: 'OPERATING_EXPENSE',
      })
      .expect(201);
    customAccountWithLinesId = createUsedRes.body.data.id;
  });

  it('enforces RBAC 403 on mutations while allowing reads, and isolates businesses', async () => {
    // Staff can read
    await request(app.getHttpServer())
      .get('/api/accounting/accounts')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .expect(200);

    // Staff cannot mutate
    await request(app.getHttpServer())
      .post('/api/accounting/accounts')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({
        code: '5888',
        name: 'Unauthorized Account',
        category: 'EXPENSE',
      })
      .expect(403);

    // Biz B cannot modify Biz A's account
    await request(app.getHttpServer())
      .patch(`/api/accounting/accounts/${customAccountWithLinesId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ name: 'Hijacked' })
      .expect(404);
  });

  it('posts opening balances and rejects duplicate active opening balances', async () => {
    const obRes = await request(app.getHttpServer())
      .post('/api/accounting/opening-balances')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        description: 'Initial Capital & Cash',
        lines: [
          { accountId: cashAccountId, debit: '5000.00', credit: '0.00' },
          { accountId: bankAccountId, debit: '15000.00', credit: '0.00' },
          {
            accountId: ownerCapitalAccountId,
            debit: '0.00',
            credit: '20000.00',
          },
        ],
      })
      .expect(201);

    expect(obRes.body.data.sourceType).toBe('OPENING_BALANCE');
    expect(obRes.body.data.status).toBe('POSTED');

    // Duplicate opening balance rejected with 409
    await request(app.getHttpServer())
      .post('/api/accounting/opening-balances')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        lines: [
          { accountId: cashAccountId, debit: '100.00', credit: '0.00' },
          {
            accountId: ownerCapitalAccountId,
            debit: '0.00',
            credit: '100.00',
          },
        ],
      })
      .expect(409);
  });

  it('validates manual journals (rejects unbalanced 400, posts draft, reverses posted, blocks deleting used account)', async () => {
    // Unbalanced rejected 400
    await request(app.getHttpServer())
      .post('/api/accounting/journals')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        description: 'Unbalanced entry',
        lines: [
          {
            accountId: customAccountWithLinesId,
            debit: '500.00',
            credit: '0.00',
          },
          { accountId: cashAccountId, debit: '0.00', credit: '400.00' },
        ],
      })
      .expect(400);

    // Create draft, then post
    const draftRes = await request(app.getHttpServer())
      .post('/api/accounting/journals')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        description: 'Courier expense accrual',
        postImmediately: false,
        lines: [
          {
            accountId: customAccountWithLinesId,
            debit: '250.00',
            credit: '0.00',
          },
          { accountId: cashAccountId, debit: '0.00', credit: '250.00' },
        ],
      })
      .expect(201);

    const journalId = draftRes.body.data.id;
    expect(draftRes.body.data.status).toBe('DRAFT');

    const postedRes = await request(app.getHttpServer())
      .post(`/api/accounting/journals/${journalId}/post`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(201);
    expect(postedRes.body.data.status).toBe('POSTED');

    // Cannot delete account that now has journal lines
    await request(app.getHttpServer())
      .delete(`/api/accounting/accounts/${customAccountWithLinesId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(400);

    // Reverse the posted journal
    const revRes = await request(app.getHttpServer())
      .post(`/api/accounting/journals/${journalId}/reverse`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Entered by mistake' })
      .expect(201);
    expect(revRes.body.data.reversedEntryId).toBe(journalId);
  });

  it('auto-posts from Purchase Bill, Sales Invoice, Payment, Expense, Sales Return, Purchase Return and Cancellations, and keeps Trial Balance & Balance Sheet balanced', async () => {
    // 1. Purchase Bill: 10 units @ 100 + 18% GST = 1000 + 180 = 1180 (unpaid -> AP 1180)
    const billRes = await request(app.getHttpServer())
      .post('/api/purchases/bills')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId,
        paymentMode: 'BANK_TRANSFER',
        paidAmount: '0.00',
        items: [
          {
            productId,
            quantity: '10',
            unitCost: '100.00',
            taxRate: '18.00',
          },
        ],
      })
      .expect(201);
    const billId = billRes.body.data.id;
    const billItemId = billRes.body.data.items[0].id;

    // 2. Payment Payout to supplier: 1180 via BANK_TRANSFER
    const payoutRes = await request(app.getHttpServer())
      .post('/api/payments/payouts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizABranchId,
        partyId: supplierId,
        mode: 'BANK_TRANSFER',
        amount: '1180.00',
        allocations: [{ purchaseBillId: billId, amount: '1180.00' }],
      })
      .expect(201);
    expect(payoutRes.body.data.id).toBeDefined();

    // 3. Sales Invoice: 4 units @ 200 + 18% GST = 800 + 144 = 944 (unpaid -> AR 944)
    const invRes = await request(app.getHttpServer())
      .post('/api/sales/invoices')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        customerId,
        paymentMode: 'CASH',
        paidAmount: '0.00',
        items: [
          {
            productId,
            quantity: '4',
            unitPrice: '200.00',
            taxRate: '18.00',
          },
        ],
      })
      .expect(201);
    const invoiceId = invRes.body.data.id;
    const invoiceItemId = invRes.body.data.items[0].id;

    // 4. Payment Receipt from customer: 500 via CASH
    const receiptRes = await request(app.getHttpServer())
      .post('/api/payments/receipts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizABranchId,
        partyId: customerId,
        mode: 'CASH',
        amount: '500.00',
        allocations: [{ salesInvoiceId: invoiceId, amount: '500.00' }],
      })
      .expect(201);
    const receiptId = receiptRes.body.data.id;

    // Cancel and re-check receipt cancellation works
    await request(app.getHttpServer())
      .post(`/api/payments/${receiptId}/cancel`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Test receipt reversal' })
      .expect(201);

    // 5. Expense: 300 Rent via BANK_TRANSFER
    const expRes = await request(app.getHttpServer())
      .post('/api/expenses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        branchId: bizABranchId,
        category: 'RENT',
        title: 'Shop Monthly Rent',
        amount: '300.00',
        paymentMode: 'BANK_TRANSFER',
        isPettyCash: false,
      })
      .expect(201);
    expect(expRes.body.data.id).toBeDefined();

    // 6. Sales Return: 1 unit @ 200 + 18% GST = 236 (auto-approved for OWNER)
    const srRes = await request(app.getHttpServer())
      .post('/api/sales/returns')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        originalInvoiceId: invoiceId,
        reason: 'DEFECTIVE',
        settlementType: 'CUSTOMER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalInvoiceItemId: invoiceItemId,
            quantity: '1',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);
    expect(srRes.body.data.status).toBe('APPROVED');

    // 7. Purchase Return: 1 unit @ 100 + 18% GST = 118 (auto-approved for OWNER)
    const prRes = await request(app.getHttpServer())
      .post('/api/purchases/returns')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        originalBillId: billId,
        reason: 'EXCESS_STOCK',
        settlementType: 'SUPPLIER_CREDIT',
        autoApprove: true,
        items: [
          {
            originalBillItemId: billItemId,
            quantity: '1',
            condition: 'SALEABLE',
          },
        ],
      })
      .expect(201);
    expect(prRes.body.data.status).toBe('APPROVED');

    // Check Trial Balance -> must be balanced!
    const tbRes = await request(app.getHttpServer())
      .get('/api/accounting/trial-balance')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(tbRes.body.data.isBalanced).toBe(true);
    expect(tbRes.body.data.difference).toBe('0.00');
    expect(tbRes.body.data.totals.closingDebit).toBe(
      tbRes.body.data.totals.closingCredit,
    );

    // Check Profit & Loss -> GST excluded!
    // Sales Revenue = 800.00, Sales Returns = 200.00 -> Net Revenue = 600.00
    // COGS = 4 * 100 - 1 * 100 = 300.00 -> Gross Profit = 300.00
    // Rent Expense = 300.00 -> Net Profit = 0.00
    const pnlRes = await request(app.getHttpServer())
      .get('/api/accounting/profit-loss')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(pnlRes.body.data.income.grossSales).toBe('800.00');
    expect(pnlRes.body.data.income.salesReturns).toBe('200.00');
    expect(pnlRes.body.data.income.netRevenue).toBe('600.00');
    expect(pnlRes.body.data.costOfGoodsSold.total).toBe('300.00');
    expect(pnlRes.body.data.grossProfit).toBe('300.00');
    expect(pnlRes.body.data.expenses.operatingExpenses).toBe('300.00');
    expect(pnlRes.body.data.netProfit).toBe('0.00');

    // Check Balance Sheet -> Assets = Liabilities + Equity!
    const bsRes = await request(app.getHttpServer())
      .get('/api/accounting/balance-sheet')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(bsRes.body.data.isBalanced).toBe(true);
    expect(bsRes.body.data.difference).toBe('0.00');
    expect(bsRes.body.data.assets.total).toBe(
      bsRes.body.data.totalLiabilitiesAndEquity,
    );

    // Check General Ledger for Bank account
    const ledgerRes = await request(app.getHttpServer())
      .get(`/api/accounting/ledger?accountId=${bankAccountId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(ledgerRes.body.data.entries.length).toBeGreaterThanOrEqual(3);
    // Bank: +15000 (opening) - 1180 (payout) - 300 (rent) = 13520.00
    expect(ledgerRes.body.data.closingBalance).toBe('13520.00');

    // Check Summary endpoint
    const summaryRes = await request(app.getHttpServer())
      .get('/api/accounting/summary')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);
    expect(summaryRes.body.data.isTrialBalanceBalanced).toBe(true);
    expect(summaryRes.body.data.netRevenue).toBe('600.00');
  });
});
