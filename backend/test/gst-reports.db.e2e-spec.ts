import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  GstFilingStatus,
  GstRegistrationType,
  GstReturnType,
  GstSupplyCategory,
  InvoiceStatus,
  ItcEligibilityStatus,
  JournalSourceType,
  JournalStatus,
  PartyType,
  PaymentMode,
  Prisma,
  PurchaseReturnReason,
  PurchaseReturnSettlementType,
  PurchaseReturnStatus,
  RefundSettlementType,
  ReturnItemCondition,
  ReturnReason,
  SalesReturnStatus,
} from '@prisma/client';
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

describe('GST Reports (GSTR-1 & GSTR-3B) API (DB e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const createdBusinessIds: string[] = [];
  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const periodKey = '2026-04';
  const docDate = new Date('2026-04-15T10:00:00.000+05:30');

  let bizAToken = '';
  let bizAId = '';
  let bizABranchId = '';
  let bizAWarehouseId = '';
  let bizAOwnerId = '';
  let bizAStaffToken = '';

  let bizBToken = '';
  let bizBId = '';

  let filingId = '';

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
        businessName: `GST Biz A ${runId}`,
        legalName: `GST Biz A Pvt Ltd ${runId}`,
        name: 'GST Owner A',
        email: `gst-a-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizAToken = bizAReg.body.data.accessToken;
    bizAId = bizAReg.body.data.business.id;
    bizABranchId = bizAReg.body.data.branch.id;
    bizAOwnerId = bizAReg.body.data.user.id;
    createdBusinessIds.push(bizAId);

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
        permissions: { billing: true },
      },
    });
    const staffUser = await prisma.user.create({
      data: {
        businessId: bizAId,
        roleId: staffRole.id,
        fullName: 'GST Cashier',
        email: `gst-cashier-${runId}@lakshmibilling-test.in`,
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

    // Register Biz B for isolation tests
    const bizBReg = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        businessName: `GST Biz B ${runId}`,
        legalName: `GST Biz B Pvt Ltd ${runId}`,
        name: 'GST Owner B',
        email: `gst-b-${runId}@lakshmibilling-test.in`,
        password: 'StrongPass123!',
      })
      .expect(201);

    bizBToken = bizBReg.body.data.accessToken;
    bizBId = bizBReg.body.data.business.id;
    createdBusinessIds.push(bizBId);
  });

  afterAll(async () => {
    if (prisma && createdBusinessIds.length > 0) {
      for (const businessId of createdBusinessIds) {
        await prisma.gstFilingRecord.deleteMany({ where: { businessId } });
        await prisma.gstSetting.deleteMany({ where: { businessId } });
        await prisma.journalEntryLine.deleteMany({ where: { businessId } });
        await prisma.journalEntry.deleteMany({ where: { businessId } });
        await prisma.account.deleteMany({ where: { businessId } });
        await prisma.purchaseReturnItem.deleteMany({ where: { businessId } });
        await prisma.purchaseReturn.deleteMany({ where: { businessId } });
        await prisma.salesReturnItem.deleteMany({ where: { businessId } });
        await prisma.salesReturn.deleteMany({ where: { businessId } });
        await prisma.purchaseBillItem.deleteMany({ where: { businessId } });
        await prisma.purchaseBill.deleteMany({ where: { businessId } });
        await prisma.salesInvoiceItem.deleteMany({ where: { businessId } });
        await prisma.salesInvoice.deleteMany({ where: { businessId } });
        await prisma.product.deleteMany({ where: { businessId } });
        await prisma.party.deleteMany({ where: { businessId } });
      }
      await prisma.business.deleteMany({
        where: { id: { in: createdBusinessIds } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('rejects invalid GSTIN and stateCode mismatch, then updates GST settings & syncs Business', async () => {
    await request(app.getHttpServer())
      .patch('/api/gst/settings')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ gstin: 'INVALID_GSTIN' })
      .expect(400);

    await request(app.getHttpServer())
      .patch('/api/gst/settings')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ gstin: '29ABCDE1234F1Z5', stateCode: '27' })
      .expect(400);

    const res = await request(app.getHttpServer())
      .patch('/api/gst/settings')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        gstin: '29ABCDE1234F1Z5',
        legalName: `GST Biz A Legal ${runId}`,
        tradeName: 'Lakshmi GST Store',
        registrationType: GstRegistrationType.REGULAR,
      })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.data.gstin).toBe('29ABCDE1234F1Z5');
    expect(res.body.data.stateCode).toBe('29');

    const biz = await prisma.business.findUniqueOrThrow({
      where: { id: bizAId },
    });
    expect(biz.gstin).toBe('29ABCDE1234F1Z5');
    expect(biz.stateCode).toBe('29');

    const audit = await prisma.auditLog.findFirst({
      where: { businessId: bizAId, action: 'GST_SETTINGS_UPDATED' },
    });
    expect(audit).toBeTruthy();
  });

  it('enforces RBAC 403 for non-privileged staff on mutations', async () => {
    await request(app.getHttpServer())
      .patch('/api/gst/settings')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({ tradeName: 'Unauthorized Change' })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/gst/filings/review')
      .set('Authorization', `Bearer ${bizAStaffToken}`)
      .send({ returnType: GstReturnType.GSTR1, periodKey })
      .expect(403);
  });

  it('computes GSTR-1, GSTR-3B, and Reconciliation against source docs & M19 JournalEntryLines', async () => {
    // Seed Parties
    const b2bCustomer = await prisma.party.create({
      data: {
        businessId: bizAId,
        type: PartyType.CUSTOMER,
        name: 'Karnataka B2B Buyer',
        gstin: '29AAACP1234A1Z9',
        stateCode: '29',
      },
    });
    const b2cLargeCustomer = await prisma.party.create({
      data: {
        businessId: bizAId,
        type: PartyType.CUSTOMER,
        name: 'Maharashtra Unregistered Buyer',
        stateCode: '27',
      },
    });
    const supplier = await prisma.party.create({
      data: {
        businessId: bizAId,
        type: PartyType.SUPPLIER,
        name: 'Karnataka Supplier',
        gstin: '29AAACB1234B1Z2',
        stateCode: '29',
      },
    });

    // Seed Products
    const taxableProduct = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `SKU-TAX-${runId}`,
        name: 'Taxable Silk Saree',
        hsnCode: '5007',
        unit: 'PCS',
        salePrice: new Prisma.Decimal('1000.00'),
        purchasePrice: new Prisma.Decimal('600.00'),
        taxRate: new Prisma.Decimal('18.00'),
        gstSupplyCategory: GstSupplyCategory.TAXABLE,
      },
    });
    const exemptProduct = await prisma.product.create({
      data: {
        businessId: bizAId,
        sku: `SKU-EXM-${runId}`,
        name: 'Exempt Handloom Item',
        hsnCode: '5208',
        unit: 'PCS',
        salePrice: new Prisma.Decimal('500.00'),
        purchasePrice: new Prisma.Decimal('300.00'),
        taxRate: new Prisma.Decimal('0.00'),
        gstSupplyCategory: GstSupplyCategory.EXEMPT,
      },
    });

    // 1. Intra-state B2B invoice: 10000 taxable + 1800 tax (900 CGST + 900 SGST) = 11800
    const b2bInv = await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        customerId: b2bCustomer.id,
        invoiceNumber: `INV-B2B-${runId}`,
        issuedAt: docDate,
        paymentMode: PaymentMode.CREDIT,
        status: InvoiceStatus.UNPAID,
        subtotal: new Prisma.Decimal('10000.00'),
        taxAmount: new Prisma.Decimal('1800.00'),
        totalAmount: new Prisma.Decimal('11800.00'),
        placeOfSupplyStateCode: '29',
        gstSupplyCategory: GstSupplyCategory.TAXABLE,
        items: {
          create: {
            businessId: bizAId,
            productId: taxableProduct.id,
            quantity: new Prisma.Decimal('10.000'),
            unitPrice: new Prisma.Decimal('1000.00'),
            taxRate: new Prisma.Decimal('18.00'),
            taxAmount: new Prisma.Decimal('1800.00'),
            lineTotal: new Prisma.Decimal('11800.00'),
          },
        },
      },
      include: { items: true },
    });

    // 2. Inter-state B2C Large invoice (> 2,50,000): 300000 taxable + 54000 IGST = 354000
    await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        customerId: b2cLargeCustomer.id,
        invoiceNumber: `INV-B2CL-${runId}`,
        issuedAt: docDate,
        paymentMode: PaymentMode.BANK_TRANSFER,
        status: InvoiceStatus.PAID,
        subtotal: new Prisma.Decimal('300000.00'),
        taxAmount: new Prisma.Decimal('54000.00'),
        totalAmount: new Prisma.Decimal('354000.00'),
        paidAmount: new Prisma.Decimal('354000.00'),
        placeOfSupplyStateCode: '27',
        gstSupplyCategory: GstSupplyCategory.TAXABLE,
        items: {
          create: {
            businessId: bizAId,
            productId: taxableProduct.id,
            quantity: new Prisma.Decimal('300.000'),
            unitPrice: new Prisma.Decimal('1000.00'),
            taxRate: new Prisma.Decimal('18.00'),
            taxAmount: new Prisma.Decimal('54000.00'),
            lineTotal: new Prisma.Decimal('354000.00'),
          },
        },
      },
    });

    // 3. Exempt invoice: 5000 taxable + 0 tax = 5000
    await prisma.salesInvoice.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        customerId: b2cLargeCustomer.id,
        invoiceNumber: `INV-EXM-${runId}`,
        issuedAt: docDate,
        paymentMode: PaymentMode.CASH,
        status: InvoiceStatus.PAID,
        subtotal: new Prisma.Decimal('5000.00'),
        taxAmount: new Prisma.Decimal('0.00'),
        totalAmount: new Prisma.Decimal('5000.00'),
        paidAmount: new Prisma.Decimal('5000.00'),
        placeOfSupplyStateCode: '29',
        gstSupplyCategory: GstSupplyCategory.EXEMPT,
        items: {
          create: {
            businessId: bizAId,
            productId: exemptProduct.id,
            quantity: new Prisma.Decimal('10.000'),
            unitPrice: new Prisma.Decimal('500.00'),
            taxRate: new Prisma.Decimal('0.00'),
            taxAmount: new Prisma.Decimal('0.00'),
            lineTotal: new Prisma.Decimal('5000.00'),
          },
        },
      },
    });

    // 4. Approved Sales Return (Credit Note) against B2B invoice: 2000 taxable + 360 tax (180 CGST + 180 SGST) = 2360
    await prisma.salesReturn.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        originalInvoiceId: b2bInv.id,
        customerId: b2bCustomer.id,
        creditNoteNumber: `CN-${runId}`,
        status: SalesReturnStatus.APPROVED,
        reason: ReturnReason.DEFECTIVE,
        settlementType: RefundSettlementType.CUSTOMER_CREDIT,
        gstType: 'INTRA_STATE',
        subtotal: new Prisma.Decimal('2000.00'),
        cgstAmount: new Prisma.Decimal('180.00'),
        sgstAmount: new Prisma.Decimal('180.00'),
        igstAmount: new Prisma.Decimal('0.00'),
        taxAmount: new Prisma.Decimal('360.00'),
        totalAmount: new Prisma.Decimal('2360.00'),
        creditAmount: new Prisma.Decimal('2360.00'),
        returnedAt: docDate,
        approvedAt: docDate,
        items: {
          create: {
            businessId: bizAId,
            originalInvoiceItemId: b2bInv.items[0].id,
            productId: taxableProduct.id,
            quantity: new Prisma.Decimal('2.000'),
            unitPrice: new Prisma.Decimal('1000.00'),
            taxRate: new Prisma.Decimal('18.00'),
            taxAmount: new Prisma.Decimal('360.00'),
            lineTotal: new Prisma.Decimal('2360.00'),
            condition: ReturnItemCondition.SALEABLE,
          },
        },
      },
    });

    // 5. Purchase Bill Eligible ITC: 20000 taxable + 3600 tax (1800 CGST + 1800 SGST)
    const eligibleBill = await prisma.purchaseBill.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: supplier.id,
        billNumber: `PB-ELIG-${runId}`,
        supplierInvoiceNumber: `SUP-001-${runId}`,
        billedAt: docDate,
        paymentMode: PaymentMode.CREDIT,
        status: InvoiceStatus.UNPAID,
        subtotal: new Prisma.Decimal('20000.00'),
        taxAmount: new Prisma.Decimal('3600.00'),
        totalAmount: new Prisma.Decimal('23600.00'),
        placeOfSupplyStateCode: '29',
        itcEligibility: ItcEligibilityStatus.ELIGIBLE,
        items: {
          create: {
            businessId: bizAId,
            productId: taxableProduct.id,
            quantity: new Prisma.Decimal('20.000'),
            unitCost: new Prisma.Decimal('1000.00'),
            taxRate: new Prisma.Decimal('18.00'),
            taxAmount: new Prisma.Decimal('3600.00'),
            lineTotal: new Prisma.Decimal('23600.00'),
          },
        },
      },
      include: { items: true },
    });

    // 6. Purchase Bill Ineligible ITC: 5000 taxable + 900 tax
    await prisma.purchaseBill.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        supplierId: supplier.id,
        billNumber: `PB-INELIG-${runId}`,
        supplierInvoiceNumber: `SUP-002-${runId}`,
        billedAt: docDate,
        paymentMode: PaymentMode.CASH,
        status: InvoiceStatus.PAID,
        subtotal: new Prisma.Decimal('5000.00'),
        taxAmount: new Prisma.Decimal('900.00'),
        totalAmount: new Prisma.Decimal('5900.00'),
        paidAmount: new Prisma.Decimal('5900.00'),
        placeOfSupplyStateCode: '29',
        itcEligibility: ItcEligibilityStatus.INELIGIBLE,
        itcIneligibleReason: 'Blocked credit u/s 17(5)',
        items: {
          create: {
            businessId: bizAId,
            productId: taxableProduct.id,
            quantity: new Prisma.Decimal('5.000'),
            unitCost: new Prisma.Decimal('1000.00'),
            taxRate: new Prisma.Decimal('18.00'),
            taxAmount: new Prisma.Decimal('900.00'),
            lineTotal: new Prisma.Decimal('5900.00'),
          },
        },
      },
    });

    // 7. Approved Purchase Return against eligible bill: 2000 taxable + 360 tax (180 CGST + 180 SGST)
    await prisma.purchaseReturn.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        warehouseId: bizAWarehouseId,
        originalBillId: eligibleBill.id,
        supplierId: supplier.id,
        debitNoteNumber: `DN-${runId}`,
        status: PurchaseReturnStatus.APPROVED,
        reason: PurchaseReturnReason.DAMAGED,
        settlementType: PurchaseReturnSettlementType.SUPPLIER_CREDIT,
        gstType: 'INTRA_STATE',
        subtotal: new Prisma.Decimal('2000.00'),
        cgstAmount: new Prisma.Decimal('180.00'),
        sgstAmount: new Prisma.Decimal('180.00'),
        igstAmount: new Prisma.Decimal('0.00'),
        taxAmount: new Prisma.Decimal('360.00'),
        totalAmount: new Prisma.Decimal('2360.00'),
        creditAmount: new Prisma.Decimal('2360.00'),
        remainingCreditAmount: new Prisma.Decimal('2360.00'),
        returnedAt: docDate,
        approvedAt: docDate,
        items: {
          create: {
            businessId: bizAId,
            originalBillItemId: eligibleBill.items[0].id,
            productId: taxableProduct.id,
            quantity: new Prisma.Decimal('2.000'),
            unitCost: new Prisma.Decimal('1000.00'),
            taxRate: new Prisma.Decimal('18.00'),
            taxAmount: new Prisma.Decimal('360.00'),
            lineTotal: new Prisma.Decimal('2360.00'),
            condition: ReturnItemCondition.DAMAGED,
          },
        },
      },
    });

    // 8. Lookup M19 Accounts & create Posted JournalEntry matching net Output/Input GST
    const [outCgstAcc, outSgstAcc, outIgstAcc, inCgstAcc, inSgstAcc, arAcc] =
      await Promise.all([
        prisma.account.findFirstOrThrow({
          where: { businessId: bizAId, systemCode: 'OUTPUT_CGST' },
        }),
        prisma.account.findFirstOrThrow({
          where: { businessId: bizAId, systemCode: 'OUTPUT_SGST' },
        }),
        prisma.account.findFirstOrThrow({
          where: { businessId: bizAId, systemCode: 'OUTPUT_IGST' },
        }),
        prisma.account.findFirstOrThrow({
          where: { businessId: bizAId, systemCode: 'INPUT_CGST' },
        }),
        prisma.account.findFirstOrThrow({
          where: { businessId: bizAId, systemCode: 'INPUT_SGST' },
        }),
        prisma.account.findFirstOrThrow({
          where: { businessId: bizAId, systemCode: 'AR' },
        }),
      ]);

    // Net Output: CGST = 900 - 180 = 720, SGST = 720, IGST = 54000
    // Net Input: CGST = 1800 - 180 = 1620, SGST = 1620
    await prisma.journalEntry.create({
      data: {
        businessId: bizAId,
        branchId: bizABranchId,
        journalNumber: `JV-GST-${runId}`,
        entryDate: docDate,
        postedAt: docDate,
        status: JournalStatus.POSTED,
        sourceType: JournalSourceType.MANUAL,
        description: 'GST Reconciliation Test Journal',
        totalDebit: new Prisma.Decimal('58680.00'),
        totalCredit: new Prisma.Decimal('58680.00'),
        createdByUserId: bizAOwnerId,
        lines: {
          create: [
            {
              businessId: bizAId,
              accountId: outCgstAcc.id,
              lineNumber: 1,
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal('720.00'),
            },
            {
              businessId: bizAId,
              accountId: outSgstAcc.id,
              lineNumber: 2,
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal('720.00'),
            },
            {
              businessId: bizAId,
              accountId: outIgstAcc.id,
              lineNumber: 3,
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal('54000.00'),
            },
            {
              businessId: bizAId,
              accountId: inCgstAcc.id,
              lineNumber: 4,
              debit: new Prisma.Decimal('1620.00'),
              credit: new Prisma.Decimal('0.00'),
            },
            {
              businessId: bizAId,
              accountId: inSgstAcc.id,
              lineNumber: 5,
              debit: new Prisma.Decimal('1620.00'),
              credit: new Prisma.Decimal('0.00'),
            },
            {
              businessId: bizAId,
              accountId: arAcc.id,
              lineNumber: 6,
              debit: new Prisma.Decimal('55440.00'),
              credit: new Prisma.Decimal('0.00'),
            },
            {
              businessId: bizAId,
              accountId: arAcc.id,
              lineNumber: 7,
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal('3240.00'),
            },
          ],
        },
      },
    });

    // Verify GSTR-1
    const gstr1Res = await request(app.getHttpServer())
      .get(`/api/gst/gstr1?periodKey=${periodKey}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const gstr1 = gstr1Res.body.data;
    expect(gstr1.sections.b2b).toHaveLength(1);
    expect(gstr1.sections.b2cLarge).toHaveLength(1);
    expect(gstr1.sections.nilExemptNonGst).toHaveLength(1);
    expect(gstr1.sections.cdnr).toHaveLength(1);
    expect(gstr1.summary.netOutward.taxableValue).toBe('313000.00');
    expect(gstr1.summary.netOutward.cgstAmount).toBe('720.00');
    expect(gstr1.summary.netOutward.sgstAmount).toBe('720.00');
    expect(gstr1.summary.netOutward.igstAmount).toBe('54000.00');
    expect(gstr1.sections.hsnSummary.length).toBeGreaterThanOrEqual(2);
    expect(gstr1.sections.documentSummary).toHaveLength(2);

    // Verify GSTR-3B
    const gstr3bRes = await request(app.getHttpServer())
      .get(`/api/gst/gstr3b?periodKey=${periodKey}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const gstr3b = gstr3bRes.body.data;
    expect(gstr3b.table3_1.outwardTaxable.taxableValue).toBe('308000.00');
    expect(gstr3b.table3_1.outwardNilExempt.taxableValue).toBe('5000.00');
    expect(gstr3b.table3_2.unregisteredInterState).toHaveLength(1);
    expect(gstr3b.table4.itcAvailable.allOtherItc.totalTax).toBe('3600.00');
    expect(gstr3b.table4.itcReversed.totalTax).toBe('360.00');
    expect(gstr3b.table4.netItcAvailable.totalTax).toBe('3240.00');
    expect(gstr3b.table4.ineligibleItc.summary.totalTax).toBe('900.00');
    // Net Output: IGST 54000, CGST 720, SGST 720; Net ITC: CGST 1620, SGST 1620
    // CGST ITC pays 720 CGST + 900 IGST; SGST ITC pays 720 SGST + 900 IGST -> Cash IGST = 52200
    expect(gstr3b.table6.cashPayable.igst).toBe('52200.00');
    expect(gstr3b.table6.cashPayable.cgst).toBe('0.00');
    expect(gstr3b.table6.cashPayable.sgst).toBe('0.00');

    // Verify Reconciliation
    const reconRes = await request(app.getHttpServer())
      .get(`/api/gst/reconciliation?periodKey=${periodKey}`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    const recon = reconRes.body.data;
    expect(recon.gstr1VsGstr3bOutward.isMatched).toBe(true);
    expect(recon.gstr1VsSourceDocuments.isMatched).toBe(true);
    expect(recon.gstr3bItcVsSourceDocuments.isMatched).toBe(true);
    expect(recon.gstVsAccountingLedger.allMatched).toBe(true);
  });

  it('exports valid XLSX (PK ZIP signature) and CSV for GSTR-1 and GSTR-3B', async () => {
    const xlsxRes = await request(app.getHttpServer())
      .get(`/api/gst/gstr1/export?periodKey=${periodKey}&format=xlsx`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const xlsxBuf = xlsxRes.body as Buffer;
    expect(xlsxBuf.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))).toBe(true);

    const csvRes = await request(app.getHttpServer())
      .get(`/api/gst/gstr3b/export?periodKey=${periodKey}&format=csv`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .expect(200);

    expect(csvRes.text).toContain('Table 3.1 Outward & Reverse Charge');
    expect(csvRes.text).toContain('Table 6 Payment of Tax');
  });

  it('manages filing lifecycle (REVIEWED -> FILED -> duplicate 409 -> REOPENED) and cross-business isolation', async () => {
    const reviewRes = await request(app.getHttpServer())
      .post('/api/gst/filings/review')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        returnType: GstReturnType.GSTR1,
        periodKey,
        notes: 'Reviewed by owner',
      })
      .expect(200);

    expect(reviewRes.body.data.status).toBe(GstFilingStatus.REVIEWED);
    filingId = reviewRes.body.data.id;

    const fileRes = await request(app.getHttpServer())
      .post('/api/gst/filings/file')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        returnType: GstReturnType.GSTR1,
        periodKey,
        acknowledgementNumber: 'AA2904260000123',
      })
      .expect(200);

    expect(fileRes.body.data.status).toBe(GstFilingStatus.FILED);

    // Duplicate file without reopen -> 409
    await request(app.getHttpServer())
      .post('/api/gst/filings/file')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        returnType: GstReturnType.GSTR1,
        periodKey,
      })
      .expect(409);

    // Cross-business isolation: Biz B cannot see Biz A's filings or reopen them
    const bizBFilings = await request(app.getHttpServer())
      .get('/api/gst/filings')
      .set('Authorization', `Bearer ${bizBToken}`)
      .expect(200);
    expect(bizBFilings.body.data).toHaveLength(0);

    await request(app.getHttpServer())
      .post(`/api/gst/filings/${filingId}/reopen`)
      .set('Authorization', `Bearer ${bizBToken}`)
      .send({ reason: 'Cross-tenant attempt' })
      .expect(404);

    // Reopen by Biz A
    const reopenRes = await request(app.getHttpServer())
      .post(`/api/gst/filings/${filingId}/reopen`)
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({ reason: 'Need to revise credit note' })
      .expect(200);

    expect(reopenRes.body.data.status).toBe(GstFilingStatus.REOPENED);
    expect(reopenRes.body.data.reopenReason).toBe('Need to revise credit note');

    // Re-file after reopen succeeds
    const refileRes = await request(app.getHttpServer())
      .post('/api/gst/filings/file')
      .set('Authorization', `Bearer ${bizAToken}`)
      .send({
        returnType: GstReturnType.GSTR1,
        periodKey,
        acknowledgementNumber: 'AA2904260000124',
      })
      .expect(200);
    expect(refileRes.body.data.status).toBe(GstFilingStatus.FILED);
  });
});
