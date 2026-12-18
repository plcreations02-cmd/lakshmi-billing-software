import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Sales Returns & Credit Notes', () => {
  test('renders /sales/returns and /sales/returns/new unauthenticated states with responsive viewports and zero overflow', async ({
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
    await page.goto('/sales/returns');

    await expect(
      page.getByRole('heading', {
        name: 'Sales Returns & Credit Notes',
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText('Total Returns', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Approved Credit Notes', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText('Pending Approval', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText('This Month Returns', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const salesLink = page.getByRole('link', { name: 'Sales & Billing' }).first();
    await expect(salesLink).toHaveAttribute('aria-current', 'page');

    for (const route of ['/sales/returns', '/sales/returns/new']) {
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

  test('authenticated live API flow: partial SALEABLE return restock, DAMAGED quarantine return, A4/Thermal print, and cancel', async ({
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
    const businessName = `Lakshmi Returns E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-returns-${uniqueSuffix}@example.com`;
    const customerName = `Ramesh Traders ${uniqueSuffix}`;
    const productSku = `RET-SKU-${uniqueSuffix}`;
    const productName = `LED Panel 24W ${uniqueSuffix}`;

    // 1. Register temporary owner via API and seed customer, product (stock 10, price 500, GST 18), and PAID invoice (qty 4)
    const regRes = await request.post(`${API_BASE_URL}/api/auth/register`, {
      data: {
        name: 'Returns E2E Owner',
        email: ownerEmail,
        password: 'Secret123!',
        businessName,
      },
    });
    expect(regRes.ok()).toBe(true);
    const regJson = (await regRes.json()) as {
      data?: { accessToken?: string };
      accessToken?: string;
    };
    const token = regJson.data?.accessToken || regJson.accessToken;
    expect(token).toBeTruthy();

    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    const custRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: authHeaders,
      data: {
        type: 'CUSTOMER',
        name: customerName,
        phone: '9876543210',
      },
    });
    expect(custRes.ok()).toBe(true);
    const custJson = (await custRes.json()) as { data?: { id: string }; id?: string };
    const customerId = custJson.data?.id || custJson.id;
    expect(customerId).toBeTruthy();

    const prodRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: authHeaders,
      data: {
        sku: productSku,
        name: productName,
        unit: 'PCS',
        salePrice: '500.00',
        purchasePrice: '300.00',
        taxRate: '18',
        stockQty: '10',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodJson = (await prodRes.json()) as { data?: { id: string }; id?: string };
    const productId = prodJson.data?.id || prodJson.id;
    expect(productId).toBeTruthy();

    const invRes = await request.post(`${API_BASE_URL}/api/sales/invoices`, {
      headers: authHeaders,
      data: {
        customerId,
        paymentMode: 'CASH',
        items: [
          {
            productId,
            quantity: '4',
            unitPrice: '500.00',
            taxRate: '18',
          },
        ],
      },
    });
    expect(invRes.ok()).toBe(true);
    const invJson = (await invRes.json()) as {
      data?: { id: string; invoiceNumber: string };
      id?: string;
      invoiceNumber?: string;
    };
    const invoiceId = invJson.data?.id || invJson.id;
    expect(invoiceId).toBeTruthy();

    // Verify stock dropped from 10 to 6 after selling 4 units
    const afterSaleProdRes = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: authHeaders },
    );
    const afterSaleProdJson = (await afterSaleProdRes.json()) as {
      data?: { stockQty: string };
      stockQty?: string;
    };
    expect(
      Number.parseFloat(afterSaleProdJson.data?.stockQty || afterSaleProdJson.stockQty || '0'),
    ).toBe(6);

    // Inject JWT into browser localStorage
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/sales/returns');
    await page.evaluate((jwt) => {
      window.localStorage.setItem('lakshmi_access_token', jwt);
    }, token!);

    // 2. Create first partial SALEABLE return (qty 2, CUSTOMER_CREDIT) via UI
    await page.goto(`/sales/returns/new?invoiceId=${encodeURIComponent(invoiceId!)}`);
    await expect(page.getByTestId('selected-invoice-card')).toBeVisible();

    await page.getByTestId('return-qty-input-0').fill('2');
    await page.getByTestId('return-condition-select-0').selectOption('SALEABLE');
    await page.getByRole('button', { name: /Customer Credit/i }).click();
    await page.locator('#return-notes').fill('Customer returned 2 unopened units');

    await expect(page.getByTestId('summary-return-total')).toContainText('₹1,180');
    await page.getByRole('button', { name: 'Submit Sales Return' }).click();

    await expect(page.getByTestId('return-success-card')).toBeVisible();
    const firstDetailLink = page.getByRole('link', {
      name: 'View & Print Credit Note',
    });
    const firstReturnHref = await firstDetailLink.getAttribute('href');
    expect(firstReturnHref).toBeTruthy();

    // Open Credit Note Detail -> Approve -> Verify A4 & Thermal views
    await page.goto(firstReturnHref!);
    await expect(page.getByTestId('credit-note-sheet-a4')).toBeVisible();
    await expect(page.getByTestId('return-status-badge')).toContainText(/Pending/i);

    await page.getByRole('button', { name: 'Approve Return' }).click();
    await expect(page.getByTestId('return-status-badge')).toContainText(/Approved/i);

    // Switch to Thermal 80mm and back to A4
    await page.getByRole('button', { name: 'Thermal 80mm' }).click();
    await expect(page.getByTestId('credit-note-sheet-thermal')).toBeVisible();
    await page.getByRole('button', { name: 'A4 Credit Note' }).click();
    await expect(page.getByTestId('credit-note-sheet-a4')).toBeVisible();

    // Verify saleable stock restored from 6 to 8
    const afterFirstReturnProdRes = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: authHeaders },
    );
    const afterFirstReturnProdJson = (await afterFirstReturnProdRes.json()) as {
      data?: { stockQty: string };
      stockQty?: string;
    };
    expect(
      Number.parseFloat(
        afterFirstReturnProdJson.data?.stockQty ||
          afterFirstReturnProdJson.stockQty ||
          '0',
      ),
    ).toBe(8);

    // 3. Create second partial DAMAGED return (qty 1, REFUND via UPI) -> Approve Immediately
    await page.goto(`/sales/returns/new?invoiceId=${encodeURIComponent(invoiceId!)}`);
    await expect(page.getByTestId('selected-invoice-card')).toBeVisible();

    await page.getByTestId('return-qty-input-0').fill('1');
    await page.getByTestId('return-condition-select-0').selectOption('DAMAGED');
    await page.locator('#return-overall-reason').selectOption('DAMAGED');
    await page.getByRole('button', { name: /Direct Refund/i }).click();
    await page.getByRole('button', { name: 'UPI', exact: true }).click();
    await page.locator('#return-notes').fill('Transit damaged unit - quarantine');
    await page.locator('#return-approve-immediately').check();

    await expect(page.getByTestId('summary-return-total')).toContainText('₹590');
    await page.getByRole('button', { name: 'Create & Approve Return' }).click();
    await expect(page.getByTestId('return-success-card')).toBeVisible();

    // Verify damaged stock did NOT inflate saleable stock (remains 8)
    const afterDamagedReturnProdRes = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: authHeaders },
    );
    const afterDamagedReturnProdJson = (await afterDamagedReturnProdRes.json()) as {
      data?: { stockQty: string };
      stockQty?: string;
    };
    expect(
      Number.parseFloat(
        afterDamagedReturnProdJson.data?.stockQty ||
          afterDamagedReturnProdJson.stockQty ||
          '0',
      ),
    ).toBe(8);

    // 4. Cancel the first return -> verify CANCELLED status
    await page.goto(firstReturnHref!);
    await page.getByRole('button', { name: 'Cancel Return' }).click();
    const cancelDialog = page.getByRole('dialog', { name: 'Cancel Sales Return' });
    await expect(cancelDialog).toBeVisible();

    await cancelDialog.locator('#cancel-return-reason').fill('no');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(cancelDialog.getByText(/at least 3 characters/i)).toBeVisible();

    await cancelDialog
      .locator('#cancel-return-reason')
      .fill('Customer decided to keep the items after all');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();

    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('return-status-badge')).toContainText(/Cancelled/i);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
