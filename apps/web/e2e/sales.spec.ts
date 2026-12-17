import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Sales Billing & Invoice Management', () => {
  test('renders /sales and /sales/new unauthenticated states with responsive viewports and zero overflow', async ({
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
    await page.goto('/sales');

    await expect(
      page.getByRole('heading', { name: 'Sales & Billing', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Invoices')).toBeVisible();
    await expect(page.getByText('Total Billed')).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const salesLink = page.getByRole('link', { name: 'Sales & Billing' }).first();
    await expect(salesLink).toHaveAttribute('aria-current', 'page');

    for (const route of ['/sales', '/sales/new']) {
      await page.goto(route);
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

  test('dashboard New Bill quick action navigates to /sales/new', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByRole('button', { name: 'New Bill' }).click();
    await expect(page).toHaveURL(/\/sales\/new$/);
    await expect(
      page.getByRole('heading', { name: 'New Sales Invoice', exact: true }),
    ).toBeVisible();
  });

  test('authenticated live API flow: PAID invoice, A4 & Thermal views, PARTIAL invoice, and cancellation restoring stock', async ({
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

    test.skip(!apiReachable, 'Live apps/api is not reachable at http://localhost:3001');

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const businessName = `Lakshmi Sales E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-sales-${uniqueSuffix}@example.com`;
    const customerName = `Aarav Traders ${uniqueSuffix}`;
    const sku = `SKU-SALE-${uniqueSuffix}`;
    const productName = `Premium Basmati ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/sales');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('Sales Owner');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();

    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(businessName).first()).toBeVisible();

    // Seed customer & product (stock 10, price 500.00, GST 18) using the session token
    const token = await page.evaluate(() =>
      window.localStorage.getItem('lakshmi_access_token'),
    );
    expect(token).toBeTruthy();

    const custRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'CUSTOMER',
        name: customerName,
        phone: '9876543210',
      },
    });
    expect(custRes.ok()).toBe(true);
    const custBody = (await custRes.json()) as { data: { id: string } };
    const customerId = custBody.data.id;

    const prodRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        sku,
        name: productName,
        unit: 'PCS',
        salePrice: '500.00',
        purchasePrice: '350.00',
        taxRate: '18.00',
        stockQty: '10.000',
        reorderLevel: '2.000',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodBody = (await prodRes.json()) as { data: { id: string } };
    const productId = prodBody.data.id;

    // 1. Create PAID invoice on /sales/new
    await page.goto('/sales/new');
    await expect(
      page.getByRole('heading', { name: 'New Sales Invoice', exact: true }),
    ).toBeVisible();

    await page.locator('#sale-customer').selectOption(customerId);
    const skuSearch = page.locator('#sale-product-search');
    await skuSearch.fill(sku);
    await skuSearch.press('Enter');

    await expect(page.getByText(productName).first()).toBeVisible();
    // Increase quantity to 2 (2 * 500 = 1000 + 18% GST = 1180)
    await page.getByRole('button', { name: `Increase quantity for ${productName}` }).click();
    await expect(page.getByTestId('grand-total-amount')).toContainText('₹1,180');

    await page.getByRole('button', { name: 'UPI' }).click();
    await page.getByRole('button', { name: 'Create Sales Invoice' }).click();

    await expect(page.getByText('Invoice Created Successfully')).toBeVisible();
    await expect(page.getByText(/Paid · UPI/i)).toBeVisible();

    // 2. View & Print A4 and Thermal 80mm layouts on /sales/[id]
    await page.getByRole('link', { name: 'View & Print A4' }).click();
    await expect(page).toHaveURL(/\/sales\/.+\?format=a4$/);
    await expect(page.getByTestId('invoice-sheet-a4')).toBeVisible();
    await expect(page.getByText('LAKSHMI BILLING SUITE').first()).toBeVisible();
    await expect(page.getByText(customerName).first()).toBeVisible();

    await page.getByRole('button', { name: 'Thermal 80mm' }).click();
    await expect(page.getByTestId('invoice-sheet-thermal')).toBeVisible();

    // 3. Create PARTIAL invoice on /sales/new
    await page.goto('/sales/new');
    await page.locator('#sale-customer').selectOption(customerId);
    await page.locator('#sale-product-search').fill(sku);
    await page.locator('#sale-product-search').press('Enter');
    await page.getByRole('button', { name: `Increase quantity for ${productName}` }).click();

    await page.locator('#sale-paid-amount').fill('500.00');
    await page.getByRole('button', { name: 'Create Sales Invoice' }).click();

    await expect(page.getByText('Invoice Created Successfully')).toBeVisible();
    await expect(page.getByText(/Partial · Cash/i)).toBeVisible();

    // 4. Open partial invoice and cancel it, verifying stock restoration
    await page.getByRole('link', { name: 'View & Print A4' }).click();
    await expect(page.getByTestId('invoice-sheet-a4')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel Invoice' }).click();
    const cancelDialog = page.getByRole('dialog', { name: 'Cancel Invoice' });
    await expect(cancelDialog).toBeVisible();

    // Validation check (< 3 chars)
    await cancelDialog.locator('#cancel-reason-input').fill('ab');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(
      cancelDialog.getByText(/at least 3 characters/i),
    ).toBeVisible();

    await cancelDialog
      .locator('#cancel-reason-input')
      .fill('Customer cancelled order at counter');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();

    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('invoice-status-badge')).toContainText(/Cancelled/i);

    // Verify product stock restored to 8.000 (10 - 2 from first PAID invoice)
    const prodCheck = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(prodCheck.ok()).toBe(true);
    const prodCheckBody = (await prodCheck.json()) as { data: { stockQty: string } };
    expect(Number.parseFloat(prodCheckBody.data.stockQty)).toBe(8);

    // 5. Verify Sales History page lists both invoices
    await page.goto('/sales');
    await expect(page.getByText(customerName).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
