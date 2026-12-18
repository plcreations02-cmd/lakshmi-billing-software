import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('M18 Pricing Tiers, Discounts & Loyalty', () => {
  test('renders /pricing unauthenticated state and all 4 tabs with zero horizontal overflow across desktop, tablet, and mobile', async ({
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

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/pricing');

    await expect(
      page.getByRole('heading', {
        name: 'Pricing Tiers, Discounts & Loyalty',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const pricingLink = page
      .getByRole('link', { name: 'Pricing & Loyalty' })
      .first();
    await expect(pricingLink).toHaveAttribute('aria-current', 'page');

    const tabs = [
      { label: 'Pricing Tiers', check: /Create Pricing Tier/i },
      { label: 'Discounts', check: /Business Discount Settings/i },
      { label: 'Loyalty', check: /Loyalty Program Settings/i },
      { label: 'Reports', check: /Pricing, Discount & Loyalty Reports/i },
    ];

    for (const t of tabs) {
      await page.getByRole('tab', { name: t.label, exact: true }).click();
      await expect(page.getByText(t.check).first()).toBeVisible();
    }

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

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('live API flow: pricing tier + customer assignment, discount rule, loyalty enable & adjust, /sales/new invoice with tier/discount/loyalty, and verify points', async ({
    page,
    request,
  }) => {
    let apiReachable = false;
    try {
      const probe = await request.get(`${API_BASE_URL}/api/health`, {
        timeout: 2500,
      });
      if (probe.status() < 500) {
        const pricingProbe = await request.get(
          `${API_BASE_URL}/api/pricing/tiers`,
          { timeout: 2500 },
        );
        apiReachable = pricingProbe.status() !== 404;
      }
    } catch {
      apiReachable = false;
    }

    test.skip(
      !apiReachable,
      'Live M18 pricing/discounts/loyalty API is not reachable at http://localhost:3001',
    );

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const businessName = `Lakshmi M18 E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-m18-${uniqueSuffix}@example.com`;
    const customerName = `Ananya Traders ${uniqueSuffix}`;
    const sku = `SKU-M18-${uniqueSuffix}`;
    const productName = `Saffron Tin ${uniqueSuffix}`;
    const tierName = `Wholesale Gold ${uniqueSuffix}`;
    const ruleName = `Festive 10 ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/pricing');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();
    await authDialog.locator('#auth-name').fill('M18 Manager');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog
      .getByRole('button', { name: 'Create Business Account' })
      .click();
    await expect(authDialog).toHaveCount(0);

    const token = await page.evaluate(() =>
      window.localStorage.getItem('lakshmi_access_token'),
    );
    expect(token).toBeTruthy();

    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // Seed customer & product
    const custRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers,
      data: {
        type: 'CUSTOMER',
        name: customerName,
        phone: '9876543210',
      },
    });
    expect(custRes.ok()).toBe(true);
    const custJson = await custRes.json();
    const customerId = custJson.data?.id ?? custJson.id;

    const prodRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers,
      data: {
        sku,
        name: productName,
        salePrice: '1000.00',
        purchasePrice: '700.00',
        taxRate: '0.00',
        stockQty: '50.000',
        reorderLevel: '2.000',
        unit: 'PCS',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodJson = await prodRes.json();
    const productId = prodJson.data?.id ?? prodJson.id;

    await page.reload();

    // 1. Create Pricing Tier + Assign Customer + Tier Product Price
    await page.locator('#tier-name').fill(tierName);
    await page.locator('#tier-adj-value').fill('10');
    await page.getByRole('button', { name: 'Create Pricing Tier' }).click();
    await expect(page.getByText(tierName).first()).toBeVisible();

    await page.locator('#assign-customer').selectOption(customerId);
    await page.locator('#assign-tier').selectOption({ label: tierName });
    await page.getByRole('button', { name: 'Save Customer Tier' }).click();

    await page.locator('#tp-product').selectOption(productId);
    await page.locator('#tp-value').fill('850');
    await page.getByRole('button', { name: 'Save Price' }).click();

    // 2. Discounts Tab: Create Discount Rule
    await page.getByRole('tab', { name: 'Discounts', exact: true }).click();
    await page.locator('#rule-name').fill(ruleName);
    await page.locator('#rule-value').fill('5');
    await page.getByRole('button', { name: 'Create Discount Rule' }).click();
    await expect(page.getByText(ruleName).first()).toBeVisible();

    // 3. Loyalty Tab: Enable Loyalty + Grant Initial Points
    await page.getByRole('tab', { name: 'Loyalty', exact: true }).click();
    await page.getByLabel('Enable Loyalty Program').check();
    await page.getByRole('button', { name: 'Save Loyalty Settings' }).click();

    const custRow = page.locator('tr', { hasText: customerName });
    await expect(custRow).toBeVisible();
    await custRow.getByRole('button', { name: 'Adjust Points' }).click();
    const modal = page.getByRole('dialog');
    await modal.locator('#adjust-delta').fill('50');
    await modal.locator('#adjust-reason').fill('Initial E2E grant');
    await modal.getByRole('button', { name: 'Apply Adjustment' }).click();
    await expect(modal).toHaveCount(0);

    // 4. Create Invoice on /sales/new using tier price + discount + loyalty redemption
    await page.goto('/sales/new');
    await page.locator('#sale-customer').selectOption(customerId);
    await expect(page.getByTestId('customer-tier-badge')).toContainText(tierName);
    await expect(page.getByTestId('customer-loyalty-balance')).toContainText('50');

    const productSearch = page.getByPlaceholder(/Scan barcode|Search product/i);
    await productSearch.fill(sku);
    await productSearch.press('Enter');

    await expect(page.getByText(`Tier: ${tierName}`).first()).toBeVisible();
    await page.locator('#sale-discount-rule').selectOption({ label: `${ruleName} (5.00%)` });
    await page.locator('#sale-loyalty-redeem').fill('20');
    await page.getByRole('button', { name: 'Create Sales Invoice' }).click();
    await expect(page.getByText(/Invoice Created/i)).toBeVisible();

    // 5. Verify earned/redeemed points on /pricing?tab=loyalty
    await page.goto('/pricing?tab=loyalty');
    await expect(page.getByText('REDEEM').first()).toBeVisible();
  });
});
