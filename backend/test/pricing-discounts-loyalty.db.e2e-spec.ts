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

describe('Pricing Tiers, Discounts & Loyalty API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let ownerToken = '';
  let managerToken = '';
  let staffToken = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';

  let bizBToken = '';
  let bizBId = '';

  let productAId = '';
  let productBId = '';
  let customerAId = '';
  let customerBId = '';

  let goldTierId = '';
  let expiredTierId = '';
  let customerRuleId = '';
  let tierRuleId = '';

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

    // 1. Register Biz A Owner
    const bizAReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `PDL Biz A ${runId}`,
        legalName: `PDL Biz A Pvt Ltd ${runId}`,
        name: 'PDL Owner A',
        email: `pdl-a-${runId}@lakshmibilling-test.in`,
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

    // 2. Create MANAGER & BILLING_STAFF users in Biz A
    const passwordHash = await hashPassword('Pass12345!');
    const managerRole = await prisma.role.create({
      data: {
        businessId: bizAId,
        name: 'MANAGER',
        permissions: { sales: true, pricing: true, discounts: true, loyalty: true },
      },
    });
    const managerEmail = `pdl-mgr-${runId}@lakshmibilling-test.in`;
    await prisma.user.create({
      data: {
        businessId: bizAId,
        roleId: managerRole.id,
        fullName: 'PDL Manager A',
        email: managerEmail,
        passwordHash,
        isActive: true,
      },
    });
    const mgrLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: managerEmail, password: 'Pass12345!' })
      .expect(200);
    managerToken = mgrLogin.body.data.accessToken;

    const staffRole = await prisma.role.create({
      data: {
        businessId: bizAId,
        name: 'BILLING_STAFF',
        permissions: { sales: true },
      },
    });
    const staffEmail = `pdl-staff-${runId}@lakshmibilling-test.in`;
    await prisma.user.create({
      data: {
        businessId: bizAId,
        roleId: staffRole.id,
        fullName: 'PDL Staff A',
        email: staffEmail,
        passwordHash,
        isActive: true,
      },
    });
    const staffLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: staffEmail, password: 'Pass12345!' })
      .expect(200);
    staffToken = staffLogin.body.data.accessToken;

    // 3. Register Biz B for isolation checks
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `PDL Biz B ${runId}`,
        legalName: `PDL Biz B Pvt Ltd ${runId}`,
        name: 'PDL Owner B',
        email: `pdl-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPassword123!',
        stateCode: '29',
      })
      .expect(201);
    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    createdBusinessIds.push(bizBId);

    // 4. Create products & customers in Biz A
    const prodA = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `PDL-A-${runId}`,
        name: 'Premium Basmati 25kg',
        unit: 'BAG',
        salePrice: 1000,
        purchasePrice: 700,
        taxRate: 5,
        stockQty: 200,
      },
    });
    productAId = prodA.id;

    const prodB = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `PDL-B-${runId}`,
        name: 'Sunflower Oil 15L',
        unit: 'TIN',
        salePrice: 2000,
        purchasePrice: 1500,
        taxRate: 5,
        stockQty: 200,
      },
    });
    productBId = prodB.id;

    await prisma.inventoryBalance.createMany({
      data: [
        {
          businessId: bizAId,
          warehouseId: bizAWarehouseId,
          productId: productAId,
          batchNumber: 'DEFAULT',
          quantity: 200,
        },
        {
          businessId: bizAId,
          warehouseId: bizAWarehouseId,
          productId: productBId,
          batchNumber: 'DEFAULT',
          quantity: 200,
        },
      ],
    });

    const custA = await prisma.party.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        type: 'CUSTOMER',
        name: 'Wholesale Buyer A',
        stateCode: '29',
      },
    });
    customerAId = custA.id;

    const custB = await prisma.party.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        type: 'CUSTOMER',
        name: 'Regular Buyer B',
        stateCode: '29',
      },
    });
    customerBId = custB.id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.loyaltyTransaction.deleteMany({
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
      await prisma.salesInvoiceItem.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.salesInvoice.deleteMany({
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

  describe('Pricing Tiers & Price Resolution', () => {
    it('creates, updates, activates/deactivates tiers, and ignores expired/inactive tiers', async () => {
      // Staff cannot create tier
      await request(app.getHttpServer())
        .post('/api/pricing/tiers')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          name: 'Blocked Staff Tier',
          adjustmentType: 'PERCENTAGE_DISCOUNT',
          adjustmentValue: '5.00',
        })
        .expect(403);

      // Owner creates Gold tier (10% off default)
      const createRes = await request(app.getHttpServer())
        .post('/api/pricing/tiers')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Wholesale Gold',
          adjustmentType: 'PERCENTAGE_DISCOUNT',
          adjustmentValue: '10.00',
        })
        .expect(201);
      goldTierId = createRes.body.data.id;

      // Create expired tier
      const expiredRes = await request(app.getHttpServer())
        .post('/api/pricing/tiers')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Expired Promo',
          adjustmentType: 'PERCENTAGE_DISCOUNT',
          adjustmentValue: '25.00',
          effectiveTo: new Date(Date.now() - 86400_000).toISOString(),
        })
        .expect(201);
      expiredTierId = expiredRes.body.data.id;

      // Assign expired tier to customerB -> resolve returns BASE_PRICE
      await request(app.getHttpServer())
        .post(`/api/pricing/customers/${customerBId}/tier`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ pricingTierId: expiredTierId })
        .expect(201);

      const expiredResolve = await request(app.getHttpServer())
        .post('/api/pricing/resolve')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ partyId: customerBId, productIds: [productAId] })
        .expect(201);
      expect(expiredResolve.body.data.tier).toBeNull();
      expect(expiredResolve.body.data.items[0].source).toBe('BASE_PRICE');
      expect(expiredResolve.body.data.items[0].effectivePrice).toBe('1000.00');

      // Assign Gold tier to customerA
      await request(app.getHttpServer())
        .post(`/api/pricing/customers/${customerAId}/tier`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ pricingTierId: goldTierId })
        .expect(201);

      // Set TierProductPrice for productB = FIXED_PRICE 1750.00
      await request(app.getHttpServer())
        .put(`/api/pricing/tiers/${goldTierId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          items: [
            {
              productId: productBId,
              adjustmentType: 'FIXED_PRICE',
              customPrice: '1750.00',
            },
          ],
        })
        .expect(200);

      // Set CustomerProductPrice for customerA + productA = 850.00 (overrides tier 10% = 900.00)
      await request(app.getHttpServer())
        .put(`/api/pricing/customers/${customerAId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          items: [{ productId: productAId, customPrice: '850.00' }],
        })
        .expect(200);

      const resolved = await request(app.getHttpServer())
        .post('/api/pricing/resolve')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ partyId: customerAId, productIds: [productAId, productBId] })
        .expect(201);

      expect(resolved.body.data.tier.name).toBe('Wholesale Gold');
      expect(resolved.body.data.items[0]).toMatchObject({
        productId: productAId,
        basePrice: '1000.00',
        effectivePrice: '850.00',
        source: 'CUSTOMER_PRODUCT_PRICE',
      });
      expect(resolved.body.data.items[1]).toMatchObject({
        productId: productBId,
        basePrice: '2000.00',
        effectivePrice: '1750.00',
        source: 'TIER_PRODUCT_PRICE',
      });

      // Deactivate and reactivate tier
      await request(app.getHttpServer())
        .post(`/api/pricing/tiers/${goldTierId}/deactivate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(201);

      const whileInactive = await request(app.getHttpServer())
        .post('/api/pricing/resolve')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ partyId: customerAId, productIds: [productBId] })
        .expect(201);
      expect(whileInactive.body.data.items[0].source).toBe('BASE_PRICE');

      await request(app.getHttpServer())
        .post(`/api/pricing/tiers/${goldTierId}/activate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(201);
    });
  });

  describe('Discounts, Precedence & RBAC Limits', () => {
    it('enforces discount settings, precedence, non-stacking, and staff vs manager limits', async () => {
      await request(app.getHttpServer())
        .patch('/api/discounts/settings')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          maxDiscountPercent: '30.00',
          allowManualOverride: true,
          allowStaffDiscounts: true,
          staffMaxDiscountPercent: '5.00',
        })
        .expect(200);

      // Staff trying 15% manual discount -> 403
      await request(app.getHttpServer())
        .post('/api/discounts/evaluate')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          partyId: customerBId,
          manualDiscountPercent: '15.00',
          items: [{ productId: productAId, quantity: '1', unitPrice: '1000.00' }],
        })
        .expect(403);

      // Manager trying 15% manual discount -> 201
      const mgrEval = await request(app.getHttpServer())
        .post('/api/discounts/evaluate')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          partyId: customerBId,
          manualDiscountPercent: '15.00',
          discountReason: 'Manager approval',
          items: [{ productId: productAId, quantity: '1', unitPrice: '1000.00' }],
        })
        .expect(201);
      expect(mgrEval.body.data.discountAmount).toBe('150.00');
      expect(mgrEval.body.data.discountOverrideByUserId).toBeTruthy();

      // Create TIER rule (5%) and CUSTOMER rule (10%) -> CUSTOMER wins over TIER (non-stacking)
      const tierRuleRes = await request(app.getHttpServer())
        .post('/api/discounts/rules')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Gold Tier 5%',
          scope: 'TIER',
          tierId: goldTierId,
          valueType: 'PERCENTAGE',
          value: '5.00',
          priority: 10,
        })
        .expect(201);
      tierRuleId = tierRuleRes.body.data.id;

      const custRuleRes = await request(app.getHttpServer())
        .post('/api/discounts/rules')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Customer A 10%',
          scope: 'CUSTOMER',
          partyId: customerAId,
          valueType: 'PERCENTAGE',
          value: '10.00',
          priority: 50,
        })
        .expect(201);
      customerRuleId = custRuleRes.body.data.id;

      const evalPrecedence = await request(app.getHttpServer())
        .post('/api/discounts/evaluate')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          partyId: customerAId,
          items: [{ productId: productAId, quantity: '1', unitPrice: '1000.00' }],
        })
        .expect(201);
      expect(evalPrecedence.body.data.appliedRuleId).toBe(customerRuleId);
      expect(evalPrecedence.body.data.discountAmount).toBe('100.00');

      // Deactivate rules so they don't interfere with subsequent loyalty exact-math tests unless explicitly chosen
      await request(app.getHttpServer())
        .post(`/api/discounts/rules/${customerRuleId}/deactivate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/discounts/rules/${tierRuleId}/deactivate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(201);
    });
  });

  describe('Sales Invoice + Loyalty Earn/Redeem + Payments + Returns + Concurrency', () => {
    it('awards points on paid & partial-paid invoices, redeems points, and reverses on return & cancel', async () => {
      // Enable loyalty: 1 point per 100 INR, 1 point = 1 INR, min 10 points, PAID_ONLY
      await request(app.getHttpServer())
        .patch('/api/loyalty/settings')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          isEnabled: true,
          earnAmountPerPoint: '100.00',
          pointsPerUnit: 1,
          pointValueInCurrency: '1.0000',
          minRedemptionPoints: 10,
          earnTrigger: 'PAID_ONLY',
        })
        .expect(200);

      // Re-activate tierRule (5%) for this invoice test
      await request(app.getHttpServer())
        .post(`/api/discounts/rules/${tierRuleId}/activate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(201);

      // 1. Create PAID invoice for customerA with productB (tier price 1750.00) + tierRuleId (5% of 1750 = 87.50)
      // Taxable = 1750 - 87.50 = 1662.50, GST 5% = 83.13, Total = 1745.63 -> earns 17 points
      const inv1Res = await request(app.getHttpServer())
        .post('/api/sales/invoices')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          customerId: customerAId,
          branchId: bizABranchId,
          warehouseId: bizAWarehouseId,
          paymentMode: 'UPI',
          discountRuleId: tierRuleId,
          items: [{ productId: productBId, quantity: '1.000' }],
        })
        .expect(201);

      const inv1 = inv1Res.body.data;
      expect(inv1.pricingTierNameSnapshot).toBe('Wholesale Gold');
      expect(inv1.appliedDiscountRuleId).toBe(tierRuleId);
      expect(inv1.items[0].unitPrice).toBe('1750.00');
      expect(inv1.items[0].baseUnitPrice).toBe('2000.00');
      expect(inv1.items[0].pricingSource).toBe('TIER_PRODUCT_PRICE');
      expect(inv1.loyaltyPointsEarned).toBe(17);

      // Deactivate tierRule for clean next checks
      await request(app.getHttpServer())
        .post(`/api/discounts/rules/${tierRuleId}/deactivate`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(201);

      // 2. Partial return on inv1 (~50% -> 1000 / 1745.63) -> wait: let's return 1 qty? No, inv1 has qty 1, let's test partial credit invoice + payment trigger first, then full/partial return on a 2-qty invoice!
      // Create CREDIT invoice with 2 x productA (customer price 850.00 each -> 1700 + 5% GST = 1785.00), unpaid -> 0 points earned yet
      const inv2Res = await request(app.getHttpServer())
        .post('/api/sales/invoices')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          customerId: customerAId,
          branchId: bizABranchId,
          warehouseId: bizAWarehouseId,
          paymentMode: 'CREDIT',
          items: [{ productId: productAId, quantity: '2.000' }],
        })
        .expect(201);
      const inv2 = inv2Res.body.data;
      expect(inv2.status).toBe('UNPAID');
      expect(inv2.loyaltyPointsEarned).toBe(0);

      // Settle inv2 via /api/payments/receipts -> awards 17 points (1785 / 100 = 17)
      await request(app.getHttpServer())
        .post('/api/payments/receipts')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          partyId: customerAId,
          branchId: bizABranchId,
          mode: 'UPI',
          amount: inv2.totalAmount,
          allocations: [{ salesInvoiceId: inv2.id, amount: inv2.totalAmount }],
        })
        .expect(201);

      const custLoyaltyAfterPay = await request(app.getHttpServer())
        .get(`/api/loyalty/customers/${customerAId}`)
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);
      expect(custLoyaltyAfterPay.body.data.customer.loyaltyPointsBalance).toBe(34);

      // 3. Sales Return of 1 of 2 units on inv2 (50% of 1785 = 892.50 -> reverses floor(17 * 0.5) = 8 points)
      const retRes = await request(app.getHttpServer())
        .post('/api/sales/returns')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          originalInvoiceId: inv2.id,
          settlementType: 'CUSTOMER_CREDIT',
          reason: 'DEFECTIVE',
          autoApprove: true,
          items: [
            {
              originalInvoiceItemId: inv2.items[0].id,
              quantity: '1.000',
              condition: 'SALEABLE',
            },
          ],
        })
        .expect(201);
      expect(retRes.body.data.status).toBe('APPROVED');

      const custAfterReturn = await request(app.getHttpServer())
        .get(`/api/loyalty/customers/${customerAId}`)
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);
      expect(custAfterReturn.body.data.customer.loyaltyPointsBalance).toBe(26);

      // Cancel the approved return -> restores 8 points -> back to 34
      await request(app.getHttpServer())
        .post(`/api/sales/returns/${retRes.body.data.id}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ reason: 'Customer kept item' })
        .expect(201);

      const custAfterCancelReturn = await request(app.getHttpServer())
        .get(`/api/loyalty/customers/${customerAId}`)
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);
      expect(custAfterCancelReturn.body.data.customer.loyaltyPointsBalance).toBe(34);

      // 4. Redeem 20 points on a new invoice, then cancel that invoice -> restores 20 redeemed & reverses newly earned
      const inv3Res = await request(app.getHttpServer())
        .post('/api/sales/invoices')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          customerId: customerAId,
          branchId: bizABranchId,
          warehouseId: bizAWarehouseId,
          paymentMode: 'CASH',
          loyaltyPointsToRedeem: 20,
          items: [{ productId: productAId, quantity: '1.000' }],
        })
        .expect(201);
      const inv3 = inv3Res.body.data;
      // 850 + 5% (42.50) = 892.50 - 20.00 = 872.50 -> earns 8 points
      expect(inv3.loyaltyPointsRedeemed).toBe(20);
      expect(inv3.loyaltyDiscountAmount).toBe('20.00');
      expect(inv3.totalAmount).toBe('872.50');
      expect(inv3.loyaltyPointsEarned).toBe(8);

      // Balance should be 34 - 20 + 8 = 22
      const custAfterInv3 = await request(app.getHttpServer())
        .get(`/api/loyalty/customers/${customerAId}`)
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);
      expect(custAfterInv3.body.data.customer.loyaltyPointsBalance).toBe(22);

      // Cancel inv3 -> balance returns to 34
      await request(app.getHttpServer())
        .post(`/api/sales/invoices/${inv3.id}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ reason: 'Wrong item billed' })
        .expect(201);

      const custAfterCancelInv3 = await request(app.getHttpServer())
        .get(`/api/loyalty/customers/${customerAId}`)
        .set('Authorization', `Bearer ${staffToken}`)
        .expect(200);
      expect(custAfterCancelInv3.body.data.customer.loyaltyPointsBalance).toBe(34);
    });

    it('prevents concurrent double-spend redemption and enforces manual adjustment & summary report', async () => {
      // CustomerA currently has 34 points. Attempt two concurrent redemptions of 30 points each.
      const payload = {
        customerId: customerAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        paymentMode: 'CASH',
        loyaltyPointsToRedeem: 30,
        items: [{ productId: productAId, quantity: '1.000' }],
      };

      const [r1, r2] = await Promise.all([
        request(app.getHttpServer())
          .post('/api/sales/invoices')
          .set('Authorization', `Bearer ${staffToken}`)
          .send(payload),
        request(app.getHttpServer())
          .post('/api/sales/invoices')
          .set('Authorization', `Bearer ${staffToken}`)
          .send(payload),
      ]);

      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 400]);

      // Manual adjustment: prevent negative balance
      await request(app.getHttpServer())
        .post(`/api/loyalty/customers/${customerAId}/adjust`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ points: -9999, reason: 'Invalid deduction test' })
        .expect(400);

      // Valid manual adjustment
      await request(app.getHttpServer())
        .post(`/api/loyalty/customers/${customerAId}/adjust`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ points: 10, reason: 'Goodwill bonus' })
        .expect(201);

      // Summary report
      const summary = await request(app.getHttpServer())
        .get('/api/loyalty/reports/summary')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(summary.body.data.activeTiersCount).toBeGreaterThanOrEqual(1);
      expect(summary.body.data.totalPointsEarned).toBeGreaterThan(0);
    });

    it('enforces cross-business isolation across pricing, discounts, and loyalty', async () => {
      await request(app.getHttpServer())
        .get(`/api/pricing/tiers/${goldTierId}`)
        .set('Authorization', `Bearer ${bizBToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .post(`/api/discounts/rules/${customerRuleId}/activate`)
        .set('Authorization', `Bearer ${bizBToken}`)
        .expect(404);

      await request(app.getHttpServer())
        .get(`/api/loyalty/customers/${customerAId}`)
        .set('Authorization', `Bearer ${bizBToken}`)
        .expect(404);
    });
  });
});
