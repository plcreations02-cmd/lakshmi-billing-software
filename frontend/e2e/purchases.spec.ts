import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Purchases & Supplier Bills Management', () => {
  test('renders /purchases and /purchases/new unauthenticated states with responsive viewports and zero overflow', async ({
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
    await page.goto('/purchases');

    await expect(
      page.getByRole('heading', { name: 'Purchases & Supplier Bills', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Bills')).toBeVisible();
    await expect(page.getByText('Total Purchased')).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const purchasesLink = page.getByRole('link', { name: 'Purchases' }).first();
    await expect(purchasesLink).toHaveAttribute('aria-current', 'page');

    for (const route of ['/purchases', '/purchases/new']) {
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

  test('dashboard New Purchase quick action navigates to /purchases/new', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByRole('button', { name: 'New Purchase' }).click();
    await expect(page).toHaveURL(/\/purchases\/new$/);
    await expect(
      page.getByRole('heading', { name: 'New Purchase Bill', exact: true }),
    ).toBeVisible();
  });

  test('authenticated live API flow: PAID purchase bill with batch/expiry, A4 & Thermal views, stock increase, PARTIAL bill, and cancellation reversing stock', async ({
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
    const businessName = `Lakshmi Purchases E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-purchases-${uniqueSuffix}@example.com`;
    const supplierName = `Bharat Wholesale ${uniqueSuffix}`;
    const sku = `SKU-PUR-${uniqueSuffix}`;
    const productName = `Whole Wheat Flour ${uniqueSuffix}`;
    const supplierInvNumber = `SUP-INV-${uniqueSuffix.slice(-6)}`;
    const batchNumber = `BATCH-${uniqueSuffix.slice(-5)}`;
    const expiryDate = '2027-08-31';

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/purchases');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('Purchases Owner');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();

    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(businessName).first()).toBeVisible();

    const token = await page.evaluate(() =>
      window.localStorage.getItem('lakshmi_access_token'),
    );
    expect(token).toBeTruthy();

    // Seed supplier & product (initial stock 10, purchasePrice 400.00, GST 18%)
    const supRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'SUPPLIER',
        name: supplierName,
        phone: '9876501234',
      },
    });
    expect(supRes.ok()).toBe(true);
    const supBody = (await supRes.json()) as { data: { id: string } };
    const supplierId = supBody.data.id;

    const prodRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        sku,
        name: productName,
        unit: 'BAG',
        salePrice: '550.00',
        purchasePrice: '400.00',
        taxRate: '18.00',
        stockQty: '10.000',
        reorderLevel: '2.000',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodBody = (await prodRes.json()) as { data: { id: string } };
    const productId = prodBody.data.id;

    // 1. Create PAID purchase bill with batch & expiry on /purchases/new
    await page.goto('/purchases/new');
    await expect(
      page.getByRole('heading', { name: 'New Purchase Bill', exact: true }),
    ).toBeVisible();

    await page.locator('#purchase-supplier').selectOption(supplierId);
    await page.locator('#purchase-supplier-invoice').fill(supplierInvNumber);

    const skuSearch = page.locator('#purchase-product-search');
    await skuSearch.fill(sku);
    await skuSearch.press('Enter');

    await expect(page.getByText(productName).first()).toBeVisible();
    // Increase quantity to 5 (5 * 400 = 2000 + 18% GST = 2360)
    await page.getByRole('spinbutton', { name: `Quantity for ${productName}` }).fill('5');
    await page.getByRole('textbox', { name: `Batch number for ${productName}` }).fill(batchNumber);
    await page.getByLabel(`Expiry date for ${productName}`).fill(expiryDate);

    await expect(page.getByTestId('grand-total-amount')).toContainText('₹2,360');

    await page.getByRole('button', { name: 'Bank Transfer' }).click();
    await page.getByRole('button', { name: 'Save Purchase Bill' }).click();

    await expect(page.getByText('Purchase Bill Created Successfully')).toBeVisible();
    await expect(page.getByText(/PUR-/).first()).toBeVisible();
    await expect(page.getByText(/Paid · Bank Transfer/i)).toBeVisible();

    // Verify stock increased from 10 to 15
    const prodAfterPaid = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(prodAfterPaid.ok()).toBe(true);
    const prodAfterPaidBody = (await prodAfterPaid.json()) as {
      data: { stockQty: string };
    };
    expect(Number.parseFloat(prodAfterPaidBody.data.stockQty)).toBe(15);

    // 2. View & Print A4 and Thermal 80mm layouts on /purchases/[id]
    await page.getByRole('link', { name: 'View & Print A4' }).click();
    await expect(page).toHaveURL(/\/purchases\/.+\?format=a4$/);
    await expect(page.getByTestId('purchase-sheet-a4')).toBeVisible();
    await expect(page.getByText('LAKSHMI BILLING SUITE').first()).toBeVisible();
    await expect(page.getByText(supplierName).first()).toBeVisible();
    await expect(page.getByText(supplierInvNumber).first()).toBeVisible();
    await expect(page.getByText(batchNumber).first()).toBeVisible();

    await page.getByRole('button', { name: 'Thermal 80mm' }).click();
    await expect(page.getByTestId('purchase-sheet-thermal')).toBeVisible();

    // 3. Create PARTIAL purchase bill on /purchases/new (qty 3 => 3*400=1200 + 18% = 1416)
    await page.goto('/purchases/new');
    await page.locator('#purchase-supplier').selectOption(supplierId);
    await page.locator('#purchase-product-search').fill(sku);
    await page.locator('#purchase-product-search').press('Enter');
    await page.getByRole('spinbutton', { name: `Quantity for ${productName}` }).fill('3');

    await page.locator('#purchase-paid-amount').fill('500.00');
    await page.getByRole('button', { name: 'Save Purchase Bill' }).click();

    await expect(page.getByText('Purchase Bill Created Successfully')).toBeVisible();
    await expect(page.getByText(/Partial · Cash/i)).toBeVisible();

    // Verify stock increased to 18 (15 + 3)
    const prodAfterPartial = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(prodAfterPartial.ok()).toBe(true);
    const prodAfterPartialBody = (await prodAfterPartial.json()) as {
      data: { stockQty: string };
    };
    expect(Number.parseFloat(prodAfterPartialBody.data.stockQty)).toBe(18);

    // 4. Open partial purchase bill and cancel it, verifying stock reversal back to 15
    await page.getByRole('link', { name: 'View & Print A4' }).click();
    await expect(page.getByTestId('purchase-sheet-a4')).toBeVisible();

    await page.getByRole('button', { name: 'Cancel Purchase Bill' }).click();
    const cancelDialog = page.getByRole('dialog', { name: 'Cancel Purchase Bill' });
    await expect(cancelDialog).toBeVisible();

    // Validation check (< 3 chars)
    await cancelDialog.locator('#cancel-reason-input').fill('ab');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(
      cancelDialog.getByText(/at least 3 characters/i),
    ).toBeVisible();

    await cancelDialog
      .locator('#cancel-reason-input')
      .fill('Duplicate supplier bill entry');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();

    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('purchase-status-badge')).toContainText(/Cancelled/i);

    // Verify product stock reversed back to 15.000
    const prodAfterCancel = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(prodAfterCancel.ok()).toBe(true);
    const prodAfterCancelBody = (await prodAfterCancel.json()) as {
      data: { stockQty: string };
    };
    expect(Number.parseFloat(prodAfterCancelBody.data.stockQty)).toBe(15);

    // 5. Verify Purchases History page lists supplier bills
    await page.goto('/purchases');
    await expect(page.getByText(supplierName).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
