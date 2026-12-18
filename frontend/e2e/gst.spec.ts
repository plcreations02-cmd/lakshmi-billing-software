import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const GST_TABS = [
  'dashboard',
  'gstr1',
  'gstr3b',
  'reconciliation',
  'filings',
  'settings',
] as const;

test.describe('M20 GST Reports (GSTR-1 & GSTR-3B)', () => {
  test('renders /gst tabs unauthenticated with responsive viewports, zero overflow, and zero console errors', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/gst');

    await expect(
      page.getByRole('heading', {
        name: 'GST Reports & Compliance',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const gstLink = page
      .getByRole('link', { name: 'GST & Compliance' })
      .first();
    await expect(gstLink).toHaveAttribute('aria-current', 'page');

    for (const tab of GST_TABS) {
      await page.goto(`/gst?tab=${tab}`);
      for (const vp of [
        { width: 1440, height: 900 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
      ]) {
        await page.setViewportSize(vp);
        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(hasOverflow).toBe(false);
      }
    }

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('authenticated live API flow: configure GSTIN, seed sales/purchase, inspect GSTR-1, GSTR-3B, Reconciliation, and mark GSTR-1 Reviewed & Filed', async ({
    page,
    request,
  }) => {
    let apiReachable = false;
    try {
      const probe = await request.get(`${API_BASE_URL}/api/health`, {
        timeout: 2500,
      });
      apiReachable = probe.status() < 500;
    } catch {
      apiReachable = false;
    }
    test.skip(
      !apiReachable,
      'Live apps/api is not reachable at http://localhost:3001',
    );

    let gstApiMounted = false;
    try {
      const gstProbe = await request.get(`${API_BASE_URL}/api/gst/settings`, {
        timeout: 2500,
      });
      gstApiMounted = gstProbe.status() !== 404;
    } catch {
      gstApiMounted = false;
    }
    test.skip(
      !gstApiMounted,
      '/api/gst endpoints are not mounted on the running backend',
    );

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const businessName = `Lakshmi M20 E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-m20-${uniqueSuffix}@example.com`;
    const businessGstin = '27AABCU9603R1ZM';
    const customerGstin = '27AAACT2727Q1ZW';
    const customerName = `E2E B2B Buyer ${uniqueSuffix}`;
    const supplierName = `E2E Supplier ${uniqueSuffix}`;
    const productName = `E2E Taxable Item ${uniqueSuffix}`;
    const productSku = `SKU-M20-${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/gst');

    // 1. Register business
    await page
      .getByRole('button', { name: 'Register Business' })
      .first()
      .click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();
    await authDialog.locator('#auth-name').fill('M20 Owner');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();
    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(businessName).first()).toBeVisible();

    // 2. Configure GSTIN & state code on /gst?tab=settings
    await page.goto('/gst?tab=settings');
    await expect(
      page.getByRole('heading', {
        name: 'GST Registration & Compliance Configuration',
      }),
    ).toBeVisible();
    await page.locator('#gst-gstin').fill(businessGstin);
    await page.locator('#gst-state-code').selectOption('27');
    await page.locator('#gst-legal-name').fill(businessName);
    await page.getByRole('button', { name: 'Save GST Settings' }).click();
    await expect(page.getByText('GST configuration saved.')).toBeVisible();

    // 3. Seed B2B customer, supplier, taxable product, sales invoice, and purchase bill via API
    const token = await page.evaluate(() =>
      window.localStorage.getItem('lakshmi_access_token'),
    );
    expect(token).toBeTruthy();

    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const customerRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: authHeaders,
      data: {
        type: 'CUSTOMER',
        name: customerName,
        gstin: customerGstin,
        stateCode: '27',
        phone: '9876543210',
      },
    });
    expect(customerRes.ok()).toBeTruthy();
    const customerPayload = (await customerRes.json()) as {
      data?: { id?: string };
      id?: string;
    };
    const customerId = customerPayload.data?.id ?? customerPayload.id;
    expect(customerId).toBeTruthy();

    const supplierRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: authHeaders,
      data: {
        type: 'SUPPLIER',
        name: supplierName,
        gstin: '27AAACS1234F1Z5',
        stateCode: '27',
        phone: '9876543211',
      },
    });
    expect(supplierRes.ok()).toBeTruthy();
    const supplierPayload = (await supplierRes.json()) as {
      data?: { id?: string };
      id?: string;
    };
    const supplierId = supplierPayload.data?.id ?? supplierPayload.id;
    expect(supplierId).toBeTruthy();

    const productRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: authHeaders,
      data: {
        name: productName,
        sku: productSku,
        hsnCode: '8471',
        unit: 'NOS',
        salePrice: '1000.00',
        purchasePrice: '600.00',
        taxRate: '18',
        stockQty: '50',
      },
    });
    expect(productRes.ok()).toBeTruthy();
    const productPayload = (await productRes.json()) as {
      data?: { id?: string };
      id?: string;
    };
    const productId = productPayload.data?.id ?? productPayload.id;
    expect(productId).toBeTruthy();

    const saleRes = await request.post(`${API_BASE_URL}/api/sales/invoices`, {
      headers: authHeaders,
      data: {
        customerId,
        paymentMode: 'CASH',
        items: [
          {
            productId,
            quantity: '2',
            unitPrice: '1000.00',
            taxRate: '18',
          },
        ],
      },
    });
    expect(saleRes.ok()).toBeTruthy();

    const purchaseRes = await request.post(`${API_BASE_URL}/api/purchases/bills`, {
      headers: authHeaders,
      data: {
        supplierId,
        supplierInvoiceNumber: `SUP-${uniqueSuffix}`,
        paymentMode: 'CASH',
        items: [
          {
            productId,
            quantity: '2',
            unitCost: '600.00',
            taxRate: '18',
          },
        ],
      },
    });
    expect(purchaseRes.ok()).toBeTruthy();

    // 4. Inspect GSTR-1 (B2B & HSN)
    await page.goto('/gst?tab=gstr1');
    await expect(
      page.getByRole('heading', {
        name: 'GSTR-1 — Details of Outward Supplies',
      }),
    ).toBeVisible();
    await expect(page.getByText(customerName).first()).toBeVisible();
    await expect(page.getByText(customerGstin).first()).toBeVisible();

    await page.getByRole('button', { name: /HSN Summary/i }).click();
    await expect(page.getByText('8471').first()).toBeVisible();

    // 5. Inspect GSTR-3B (Tables 3.1, 4, 6)
    await page.goto('/gst?tab=gstr3b');
    await expect(
      page.getByRole('heading', {
        name: 'GSTR-3B — Consolidated Return Summary',
      }),
    ).toBeVisible();
    await expect(page.getByText(/Table 3\.1 —/)).toBeVisible();
    await expect(page.getByText(/Table 4 —/)).toBeVisible();
    await expect(page.getByText(/Table 6 —/)).toBeVisible();

    // 6. Inspect Reconciliation
    await page.goto('/gst?tab=reconciliation');
    await expect(
      page.getByRole('heading', {
        name: 'GST Cross-Verification & Ledger Reconciliation',
      }),
    ).toBeVisible();
    await expect(page.getByText(/GSTR-1 vs GSTR-3B/i).first()).toBeVisible();

    // 7. Mark GSTR-1 Reviewed & Filed on /gst?tab=filings
    await page.goto('/gst?tab=filings');
    await expect(
      page.getByText(/does not transmit data directly to the GSTN portal/i),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Mark Reviewed' }).first().click();
    await expect(page.getByText(/marked as Reviewed/i)).toBeVisible();

    await page.getByRole('button', { name: 'Confirm Filed' }).first().click();
    const fileDialog = page.getByRole('dialog', {
      name: 'Confirm GST Return Filed',
    });
    await expect(fileDialog).toBeVisible();
    await fileDialog.locator('#gst-ack-number').fill(`ARN${uniqueSuffix}`);
    await fileDialog.getByRole('button', { name: 'Save Filing Record' }).click();
    await expect(fileDialog).toHaveCount(0);
    await expect(page.getByText(`ARN${uniqueSuffix}`).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
