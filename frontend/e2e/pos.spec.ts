import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('POS Quick Billing & Keyboard Shortcuts', () => {
  test('renders /sales/pos across responsive viewports with zero overflow and opens/closes shortcuts modal with ? and Esc', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/sales/pos');
    await expect(
      page.getByRole('heading', { name: 'POS Quick Billing', exact: true }),
    ).toBeVisible();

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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('heading', { name: 'POS Quick Billing', exact: true }).click();
    await page.keyboard.press('?');
    const shortcutsDialog = page.getByRole('dialog', {
      name: 'POS Keyboard Shortcuts',
    });
    await expect(shortcutsDialog).toBeVisible();
    await expect(shortcutsDialog.getByText('F2')).toBeVisible();
    await expect(shortcutsDialog.getByText('F9')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(shortcutsDialog).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('authenticated live API flow: barcode scan, F2/F6/Delete shortcuts, Hold/Resume draft, and SPLIT payment checkout', async ({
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
    const businessName = `Lakshmi POS E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-pos-${uniqueSuffix}@example.com`;
    const customerName = `Counter Customer ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/sales/pos');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('POS Owner');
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

    // Seed customer and two products
    const partyRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'CUSTOMER',
        name: customerName,
        phone: '9876500111',
      },
    });
    expect(partyRes.ok()).toBeTruthy();

    const prod1Res = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        sku: 'POS-SKU-101',
        name: `POS Rice Bag ${uniqueSuffix}`,
        unit: 'BAG',
        purchasePrice: '400.00',
        salePrice: '500.00',
        taxRate: '18.00',
        stockQty: '20.000',
        reorderLevel: '2.000',
      },
    });
    expect(prod1Res.ok()).toBeTruthy();
    const prod1Json = (await prod1Res.json()) as { data?: { id?: string }; id?: string };
    const prod1Id = prod1Json.data?.id ?? prod1Json.id;
    expect(prod1Id).toBeTruthy();

    const prod2Res = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        sku: 'POS-SKU-102',
        name: `POS Sugar Pack ${uniqueSuffix}`,
        unit: 'PKT',
        purchasePrice: '80.00',
        salePrice: '100.00',
        taxRate: '18.00',
        stockQty: '10.000',
        reorderLevel: '2.000',
      },
    });
    expect(prod2Res.ok()).toBeTruthy();

    // Reload /sales/pos so catalog & customer are loaded
    await page.reload();
    await expect(page.getByText(`POS Rice Bag ${uniqueSuffix}`).first()).toBeVisible();

    // F2 focuses #pos-scanner-input; enter POS-SKU-101 + Enter to auto-add
    await page.keyboard.press('F2');
    const scanner = page.locator('#pos-scanner-input');
    await expect(scanner).toBeFocused();
    await scanner.fill('POS-SKU-101');
    await scanner.press('Enter');

    await expect(page.getByText('Counter Cart (1)')).toBeVisible();

    // F6 focuses quantity input of selected item; update qty to 2
    await page.keyboard.press('F6');
    const qtyInput = page.locator(`[data-pos-qty-input="${prod1Id}"]`);
    await expect(qtyInput).toBeFocused();
    await qtyInput.fill('2');
    await qtyInput.blur();

    // Add second item via scanner and remove it with Delete key
    await page.keyboard.press('F2');
    await scanner.fill('POS-SKU-102');
    await scanner.press('Enter');
    await expect(page.getByText('Counter Cart (2)')).toBeVisible();

    // Ensure focus is not inside an input, then press Delete
    await page.locator('h1').click();
    await page.keyboard.press('Delete');
    await expect(page.getByText('Counter Cart (1)')).toBeVisible();

    // Hold Draft and Resume Draft
    await page.getByRole('button', { name: 'Hold Draft' }).click();
    await expect(page.getByText('Counter Cart (0)')).toBeVisible();
    await page.getByRole('button', { name: /Held Drafts \(1\)/ }).click();
    const heldDialog = page.getByRole('dialog', { name: 'Held POS Drafts' });
    await expect(heldDialog).toBeVisible();
    await heldDialog.getByRole('button', { name: 'Resume' }).click();
    await expect(heldDialog).toHaveCount(0);
    await expect(page.getByText('Counter Cart (1)')).toBeVisible();

    // Select SPLIT payment (UPI ₹500 + CASH ₹700) for Grand Total ₹1,180.00 -> Change ₹20.00
    await page.getByRole('button', { name: 'Split' }).click();
    await page.getByLabel('Split payment mode 1').selectOption('UPI');
    await page.getByLabel('Split payment amount 1').fill('500');
    await page.getByLabel('Split payment mode 2').selectOption('CASH');
    await page.getByLabel('Split payment amount 2').fill('700');

    // Complete sale via F9
    await page.keyboard.press('F9');

    const receiptDialog = page.getByRole('dialog', {
      name: 'Sale Completed Receipt',
    });
    await expect(receiptDialog).toBeVisible({ timeout: 10000 });
    await expect(receiptDialog.getByText('Paid', { exact: true })).toBeVisible();
    await expect(receiptDialog.getByText('Change Due')).toBeVisible();
    const viewInvoiceLink = receiptDialog.getByRole('link', {
      name: 'View Invoice',
    });
    await expect(viewInvoiceLink).toHaveAttribute('href', /\/sales\/.+/);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
