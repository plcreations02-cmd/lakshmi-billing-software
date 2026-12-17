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

describe('Inventory API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  let bizAToken = '';
  let bizAId = '';
  let bizAUserId = '';
  let bizABranchId = '';
  let bizADefaultWarehouseId = '';
  let bizASecondWarehouseId = '';

  let bizBToken = '';
  let bizBId = '';
  let bizBBranchId = '';
  let bizBWarehouseId = '';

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
        businessName: `Inventory Biz A ${runId}`,
        legalName: `Inventory Biz A Pvt Ltd ${runId}`,
        name: 'Inventory Owner A',
        email: `inv-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizAUserId = bizAReg.body.data.user.id;
    bizABranchId = bizAReg.body.data.branch.id;
    createdBusinessIds.push(bizAId);

    const warehousesARes = await request(app.getHttpServer())
      .get('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    bizADefaultWarehouseId = warehousesARes.body.data[0].id;

    const secondWh = await prisma.warehouse.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        code: `WH2-${runId.slice(0, 6)}`,
        name: 'Secondary Godown',
        isDefault: false,
        isActive: true,
      },
    });
    bizASecondWarehouseId = secondWh.id;

    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `Inventory Biz B ${runId}`,
        legalName: `Inventory Biz B Pvt Ltd ${runId}`,
        name: 'Inventory Owner B',
        email: `inv-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    bizBBranchId = bizBReg.body.data.branch.id;
    createdBusinessIds.push(bizBId);

    const warehousesBRes = await request(app.getHttpServer())
      .get('/api/inventory/warehouses')
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(200);

    bizBWarehouseId = warehousesBRes.body.data[0].id;
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      await prisma.inventoryBalance.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.product.deleteMany({
        where: { businessId: { in: createdBusinessIds } },
      });
      await prisma.warehouse.deleteMany({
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

  it('creates product with InventoryBalance and AuditLog, and rejects duplicate SKU with 409', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `RICE-${runId}`,
        name: 'Sona Masoori Rice 25kg',
        category: 'Groceries',
        hsnCode: '100630',
        unit: 'BAG',
        salePrice: '1450.50',
        purchasePrice: '1280.00',
        taxRate: '5.00',
        stockQty: '25.000',
        reorderLevel: '5.000',
        warehouseId: bizADefaultWarehouseId,
        batchNumber: 'BATCH-A1',
      })
      .expect(201);

    const product = createRes.body.data;
    expect(createRes.body.ok).toBe(true);
    expect(product.salePrice).toBe('1450.50');
    expect(product.stockQty).toBe('25.000');
    expect(product.isLowStock).toBe(false);
    expect(product.inventoryBalances).toHaveLength(1);
    expect(product.inventoryBalances[0].batchNumber).toBe('BATCH-A1');
    expect(product.inventoryBalances[0].quantity).toBe('25.000');

    const auditLog = await prisma.auditLog.findFirst({
      where: {
        businessId: bizAId,
        entityType: 'Product',
        entityId: product.id,
        action: 'PRODUCT_CREATED',
      },
    });
    expect(auditLog).not.toBeNull();
    expect(auditLog?.actorUserId).toBe(bizAUserId);

    await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `RICE-${runId}`,
        name: 'Duplicate SKU Rice',
        salePrice: '1000.00',
      })
      .expect(409);
  });

  it('adjusts stock (INCREASE, DECREASE, SET), rejects negative stock (400), and syncs Product.stockQty', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `OIL-${runId}`,
        name: 'Sunflower Oil 1L',
        category: 'Groceries',
        unit: 'BTL',
        salePrice: '165.00',
        purchasePrice: '140.00',
        stockQty: '10.000',
        reorderLevel: '4.000',
      })
      .expect(201);

    const productId = createRes.body.data.id;

    const incRes = await request(app.getHttpServer())
      .post(`/api/inventory/products/${productId}/adjust-stock`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        warehouseId: bizASecondWarehouseId,
        batchNumber: 'BATCH-WH2',
        adjustmentType: 'INCREASE',
        quantity: '15.500',
        reason: 'Transferred to secondary godown',
      })
      .expect(201);

    expect(incRes.body.data.stockQty).toBe('25.500');
    expect(incRes.body.data.inventoryBalances).toHaveLength(2);

    const decRes = await request(app.getHttpServer())
      .post(`/api/inventory/products/${productId}/adjust-stock`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        warehouseId: bizADefaultWarehouseId,
        batchNumber: 'DEFAULT',
        adjustmentType: 'DECREASE',
        quantity: '2.500',
        reason: 'Sample unit used',
      })
      .expect(201);

    expect(decRes.body.data.stockQty).toBe('23.000');

    const setRes = await request(app.getHttpServer())
      .post(`/api/inventory/products/${productId}/adjust-stock`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        warehouseId: bizADefaultWarehouseId,
        batchNumber: 'DEFAULT',
        adjustmentType: 'SET',
        quantity: '5.000',
        reason: 'Physical audit count',
      })
      .expect(201);

    expect(setRes.body.data.stockQty).toBe('20.500');

    await request(app.getHttpServer())
      .post(`/api/inventory/products/${productId}/adjust-stock`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        warehouseId: bizADefaultWarehouseId,
        batchNumber: 'DEFAULT',
        adjustmentType: 'DECREASE',
        quantity: '10.000',
        reason: 'Invalid over-deduction',
      })
      .expect(400);

    const detailRes = await request(app.getHttpServer())
      .get(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(
      detailRes.body.data.auditLogs.some(
        (log: { action: string }) => log.action === 'STOCK_ADJUSTED',
      ),
    ).toBe(true);
  });

  it('supports search, category, lowStock, expiringSoon filters, pagination, and inventory alerts', async () => {
    const soonExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();

    await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `MILK-${runId}`,
        name: 'Toned Milk 500ml',
        category: 'Dairy',
        unit: 'PKT',
        salePrice: '28.00',
        stockQty: '2.000',
        reorderLevel: '5.000',
        expiryDate: soonExpiry,
      })
      .expect(201);

    const listRes = await request(app.getHttpServer())
      .get('/api/inventory/products?category=Dairy&lowStock=true&expiringSoon=true&page=1&limit=10')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0].sku).toBe(`MILK-${runId}`);
    expect(listRes.body.data.items[0].isLowStock).toBe(true);
    expect(listRes.body.data.items[0].isExpiringSoon).toBe(true);
    expect(listRes.body.data.categories).toContain('Dairy');

    const alertsRes = await request(app.getHttpServer())
      .get('/api/inventory/alerts')
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(
      alertsRes.body.data.lowStock.some(
        (item: { sku: string }) => item.sku === `MILK-${runId}`,
      ),
    ).toBe(true);
    expect(
      alertsRes.body.data.expiringSoon.some(
        (item: { sku: string }) => item.sku === `MILK-${runId}`,
      ),
    ).toBe(true);
  });

  it('updates and deletes product, and enforces cross-business isolation (403/404)', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/inventory/products')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        sku: `TEA-${runId}`,
        name: 'Assam Tea 250g',
        category: 'Beverages',
        salePrice: '120.00',
      })
      .expect(201);

    const productId = createRes.body.data.id;

    // Cross-business access checks
    await request(app.getHttpServer())
      .get(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ name: 'Hijacked Tea' })
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/inventory/warehouses?branchId=${bizBBranchId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/inventory/products?warehouseId=${bizBWarehouseId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(403);

    // Update & Delete in owning business
    const patchRes = await request(app.getHttpServer())
      .patch(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ salePrice: '135.00' })
      .expect(200);

    expect(patchRes.body.data.salePrice).toBe('135.00');

    const deleteRes = await request(app.getHttpServer())
      .delete(`/api/inventory/products/${productId}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(deleteRes.body.data.deleted).toBe(true);
  });
});
