import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('M17 Credit Limits, Aging & Reminders', () => {
  test('renders /credit unauthenticated state and all 5 tabs with zero horizontal overflow across desktop, tablet, and mobile', async ({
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
    await page.goto('/credit');

    await expect(
      page.getByRole('heading', {
        name: 'Credit Limits, Aging & Reminders',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const creditLink = page
      .getByRole('link', { name: 'Credit & Aging' })
      .first();
    await expect(creditLink).toHaveAttribute('aria-current', 'page');

    const tabs = [
      { label: 'Credit Limits', check: /Business Credit Defaults/i },
      { label: 'AR Aging', check: /Accounts Receivable Aging Breakdown/i },
      { label: 'AP Aging', check: /Accounts Payable Aging Breakdown/i },
      { label: 'Reminders', check: /Reminder Settings/i },
      { label: 'Reminder History', check: /Reminder History/i },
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

  test('live API flow: credit limit config, /sales/new block & override, AR/AP aging, and reminder send/history', async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    let apiReachable = false;
    try {
      const probe = await request.get(`${API_BASE_URL}/api/health`, {
        timeout: 2500,
      });
      if (probe.status() < 500) {
        const creditProbe = await request.get(
          `${API_BASE_URL}/api/credit/settings`,
          { timeout: 2500 },
        );
        apiReachable = creditProbe.status() !== 404;
      }
    } catch {
      apiReachable = false;
    }

    test.skip(
      !apiReachable,
      'Live M17 credit/aging/reminders API is not reachable at http://localhost:3001',
    );

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const businessName = `Lakshmi M17 E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-m17-${uniqueSuffix}@example.com`;
    const customerName = `Kaveri Retail ${uniqueSuffix}`;
    const sku = `SKU-M17-${uniqueSuffix}`;
    const productName = `Cardamom Pack ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/credit');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();
    await authDialog.locator('#auth-name').fill('M17 Manager');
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

    // Seed customer & product
    const custResp = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'CUSTOMER',
        name: customerName,
        phone: '9876543210',
        email: `e2e-m17-cust-${uniqueSuffix}@example.com`,
      },
    });
    expect(custResp.ok()).toBe(true);
    const custJson = (await custResp.json()) as { data: { id: string } };
    const customerId = custJson.data.id;

    const prodResp = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: productName,
        sku,
        unit: 'PCS',
        salePrice: '1000.00',
        purchasePrice: '700.00',
        taxRate: '0.00',
        stockQty: '20.000',
        reorderLevel: '2.000',
      },
    });
    expect(prodResp.ok()).toBe(true);

    // 1. Configure business defaults & customer credit limit on /credit
    await page.reload();
    await expect(page.getByText(customerName).first()).toBeVisible();
    await page.locator('#biz-default-unlimited').uncheck();
    await page.locator('#biz-default-limit').fill('5000');
    await page.locator('#biz-warning-threshold').fill('75');
    await page.getByRole('button', { name: 'Save Defaults' }).click();
    await expect(page.getByText('Business credit defaults updated.')).toBeVisible();

    await page.getByRole('button', { name: 'Configure' }).first().click();
    const configDialog = page.getByRole('dialog');
    await configDialog.locator('#cust-credit-unlimited').uncheck();
    await configDialog.locator('#cust-credit-limit').fill('500');
    await configDialog.getByRole('button', { name: 'Save Credit Limit' }).click();
    await expect(configDialog).toHaveCount(0);

    // 2. /sales/new shows credit availability, blocks exceeding limit without override, succeeds with override
    await page.goto('/sales/new');
    await page.locator('#sale-customer').selectOption(customerId);
    await page.locator('#sale-product-search').fill(sku);
    await page.getByText(productName).first().click();
    await page.getByRole('button', { name: 'Credit' }).click();

    await expect(page.getByTestId('customer-credit-badge')).toBeVisible();
    await expect(page.getByTestId('credit-blocking-banner')).toBeVisible();

    await page.getByRole('button', { name: 'Create Sales Invoice' }).click();
    await expect(
      page.getByText(/Credit limit exceeded/i).first(),
    ).toBeVisible();

    await page.locator('#sale-credit-override-checkbox').check();
    await page
      .locator('#sale-credit-override-reason')
      .fill('Manager approved seasonal credit');
    await page.getByRole('button', { name: 'Create Sales Invoice' }).click();
    await expect(page.getByText(/Invoice Created/i)).toBeVisible();

    // 3. AR Aging & AP Aging 5-bucket views & asOfDate filter
    await page.goto('/credit?tab=ar-aging');
    await expect(page.getByTestId('aging-total-AR')).toBeVisible();
    await page.locator('#aging-date-AR').fill(new Date().toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Invoice-wise' }).click();
    await expect(page.getByText(customerName).first()).toBeVisible();

    await page.getByRole('tab', { name: 'AP Aging', exact: true }).click();
    await expect(page.getByTestId('aging-total-AP')).toBeVisible();

    // 4. Reminders tab & Reminder History
    await page.getByRole('tab', { name: 'Reminders', exact: true }).click();
    const sendBtn = page.getByRole('button', { name: 'Send Reminder' }).first();
    if (await sendBtn.isVisible()) {
      await sendBtn.click();
      await page.getByRole('button', { name: 'Confirm & Send' }).click();
      await expect(page.getByText(/Reminder sent/i)).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Already Sent' }).first(),
      ).toBeDisabled();

      await page
        .getByRole('tab', { name: 'Reminder History', exact: true })
        .click();
      await expect(page.getByText(customerName).first()).toBeVisible();
    }
  });
});
