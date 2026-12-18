import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Payments, Receipts & Settlements', () => {
  test('renders /payments, /payments/receive, and /payments/pay unauthenticated states with responsive viewports and zero overflow', async ({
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
    await page.goto('/payments');

    await expect(
      page.getByRole('heading', { name: 'Payments & Settlements', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Receipts')).toBeVisible();
    await expect(page.getByText('Total Payouts')).toBeVisible();
    await expect(page.getByText('Net Cash Flow')).toBeVisible();
    await expect(page.getByText('Total Transactions')).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const paymentsLink = page.getByRole('link', { name: 'Payments' }).first();
    await expect(paymentsLink).toHaveAttribute('aria-current', 'page');

    for (const route of ['/payments', '/payments/receive', '/payments/pay']) {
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

  test('dashboard Receive Payment and Make Payment quick actions navigate to /payments/receive and /payments/pay', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByRole('button', { name: 'Receive Payment' }).click();
    await expect(page).toHaveURL(/\/payments\/receive$/);
    await expect(
      page.getByRole('heading', { name: 'Receive Customer Payment', exact: true }),
    ).toBeVisible();

    await page.goto('/');
    await page.getByRole('button', { name: 'Make Payment' }).click();
    await expect(page).toHaveURL(/\/payments\/pay$/);
    await expect(
      page.getByRole('heading', { name: 'Pay Supplier', exact: true }),
    ).toBeVisible();
  });

  test('authenticated live API flow: multi-invoice customer receipt (full + partial + advance), A4 & Thermal views, cancellation reversing invoices, and supplier payout', async ({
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
    const businessName = `Lakshmi Payments E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-payments-${uniqueSuffix}@example.com`;
    const customerName = `Kaveri Retail ${uniqueSuffix}`;
    const supplierName = `Deccan Distributors ${uniqueSuffix}`;
    const sku = `SKU-PAY-${uniqueSuffix}`;
    const productName = `Refined Oil 5L ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/payments');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('Payments Owner');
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

    // Seed Customer, Supplier, Product
    const custRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'CUSTOMER',
        name: customerName,
        phone: '9876543210',
      },
    });
    expect(custRes.ok()).toBe(true);
    const customerId = ((await custRes.json()) as { data: { id: string } }).data.id;

    const supRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        type: 'SUPPLIER',
        name: supplierName,
        phone: '9876509876',
      },
    });
    expect(supRes.ok()).toBe(true);
    const supplierId = ((await supRes.json()) as { data: { id: string } }).data.id;

    const prodRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        sku,
        name: productName,
        unit: 'CAN',
        salePrice: '1000.00',
        purchasePrice: '700.00',
        taxRate: '18.00',
        stockQty: '50.000',
        reorderLevel: '5.000',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    // Seed 2 unpaid sales invoices (each 1 * 1000 + 18% GST = 1180.00)
    const inv1Res = await request.post(`${API_BASE_URL}/api/sales/invoices`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        customerId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '1.000' }],
      },
    });
    expect(inv1Res.ok()).toBe(true);
    const inv1 = (
      (await inv1Res.json()) as { data: { id: string; invoiceNumber: string } }
    ).data;

    const inv2Res = await request.post(`${API_BASE_URL}/api/sales/invoices`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        customerId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '1.000' }],
      },
    });
    expect(inv2Res.ok()).toBe(true);
    const inv2 = (
      (await inv2Res.json()) as { data: { id: string; invoiceNumber: string } }
    ).data;

    // Seed 1 unpaid purchase bill (2 * 700 = 1400 + 18% GST = 1652.00)
    const billRes = await request.post(`${API_BASE_URL}/api/purchases/bills`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        supplierId,
        paymentMode: 'CREDIT',
        paidAmount: '0.00',
        items: [{ productId, quantity: '2.000', unitCost: '700.00' }],
      },
    });
    expect(billRes.ok()).toBe(true);
    const bill1 = (
      (await billRes.json()) as { data: { id: string; billNumber: string } }
    ).data;

    // 1. Record multi-invoice customer receipt (full 1180 + partial 420 + advance 200 = 1800)
    await page.goto('/payments/receive');
    await expect(
      page.getByRole('heading', { name: 'Receive Customer Payment', exact: true }),
    ).toBeVisible();

    await page.locator('#payment-party').selectOption(customerId);
    await expect(page.getByText(inv1.invoiceNumber)).toBeVisible();
    await expect(page.getByText(inv2.invoiceNumber)).toBeVisible();

    await page.locator('#payment-amount').fill('1800.00');
    await page.getByRole('button', { name: 'UPI' }).click();
    await page.locator('#payment-notes').fill('UTR-E2E-889900');

    await page
      .getByRole('textbox', { name: `Allocate amount for ${inv1.invoiceNumber}` })
      .fill('1180.00');
    await page
      .getByRole('textbox', { name: `Allocate amount for ${inv2.invoiceNumber}` })
      .fill('420.00');

    await expect(page.getByTestId('summary-payment-amount')).toContainText('₹1,800');
    await expect(page.getByTestId('summary-allocated-amount')).toContainText('₹1,600');
    await expect(page.getByTestId('summary-advance-amount')).toContainText('₹200');

    await page.getByRole('button', { name: 'Record Customer Receipt' }).click();

    await expect(
      page.getByText('Customer Receipt Recorded Successfully'),
    ).toBeVisible();
    await expect(page.getByText(/RCPT-/).first()).toBeVisible();

    // Verify invoice statuses updated in API (inv1 PAID, inv2 PARTIAL)
    const inv1AfterPay = (
      (await (
        await request.get(`${API_BASE_URL}/api/sales/invoices/${inv1.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: { status: string; paidAmount: string } }
    ).data;
    expect(inv1AfterPay.status).toBe('PAID');
    expect(Number.parseFloat(inv1AfterPay.paidAmount)).toBe(1180);

    const inv2AfterPay = (
      (await (
        await request.get(`${API_BASE_URL}/api/sales/invoices/${inv2.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: { status: string; paidAmount: string } }
    ).data;
    expect(inv2AfterPay.status).toBe('PARTIAL');
    expect(Number.parseFloat(inv2AfterPay.paidAmount)).toBe(420);

    // 2. View & Print A4 and Thermal 80mm receipt views
    await page.getByRole('link', { name: 'View & Print Receipt' }).click();
    await expect(page).toHaveURL(/\/payments\/.+\?format=a4$/);
    await expect(page.getByTestId('payment-sheet-a4')).toBeVisible();
    await expect(page.getByText('LAKSHMI BILLING SUITE').first()).toBeVisible();
    await expect(page.getByText(customerName).first()).toBeVisible();
    await expect(page.getByText(inv1.invoiceNumber).first()).toBeVisible();
    await expect(page.getByText(inv2.invoiceNumber).first()).toBeVisible();

    await page.getByRole('button', { name: 'Thermal 80mm' }).click();
    await expect(page.getByTestId('payment-sheet-thermal')).toBeVisible();

    // Switch back to A4 and cancel payment, verifying invoice reversal
    await page.getByRole('button', { name: 'A4 Receipt' }).click();
    await page.getByRole('button', { name: 'Cancel Payment' }).click();

    const cancelDialog = page.getByRole('dialog', { name: 'Cancel Payment' });
    await expect(cancelDialog).toBeVisible();

    // Validation check (< 3 chars)
    await cancelDialog.locator('#cancel-reason-input').fill('no');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(
      cancelDialog.getByText(/at least 3 characters/i),
    ).toBeVisible();

    await cancelDialog
      .locator('#cancel-reason-input')
      .fill('Cheque dishonored by customer bank');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();

    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('payment-status-badge')).toContainText(/Cancelled/i);

    // Verify invoices reversed back to UNPAID with paidAmount = 0
    const inv1AfterCancel = (
      (await (
        await request.get(`${API_BASE_URL}/api/sales/invoices/${inv1.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: { status: string; paidAmount: string } }
    ).data;
    expect(inv1AfterCancel.status).toBe('UNPAID');
    expect(Number.parseFloat(inv1AfterCancel.paidAmount)).toBe(0);

    const inv2AfterCancel = (
      (await (
        await request.get(`${API_BASE_URL}/api/sales/invoices/${inv2.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: { status: string; paidAmount: string } }
    ).data;
    expect(inv2AfterCancel.status).toBe('UNPAID');
    expect(Number.parseFloat(inv2AfterCancel.paidAmount)).toBe(0);

    // 3. Record supplier payout against purchase bill using Auto-Allocate
    await page.goto('/payments/pay');
    await expect(
      page.getByRole('heading', { name: 'Pay Supplier', exact: true }),
    ).toBeVisible();

    await page.locator('#payment-party').selectOption(supplierId);
    await expect(page.getByText(bill1.billNumber)).toBeVisible();

    await page.getByRole('button', { name: 'Auto-Allocate' }).click();
    await page.getByRole('button', { name: 'Bank Transfer' }).click();
    await page.locator('#payment-notes').fill('NEFT-E2E-112233');

    await expect(page.getByTestId('summary-payment-amount')).toContainText('₹1,652');
    await expect(page.getByTestId('summary-allocated-amount')).toContainText('₹1,652');
    await expect(page.getByTestId('summary-advance-amount')).toContainText('₹0');

    await page.getByRole('button', { name: 'Record Supplier Payout' }).click();

    await expect(
      page.getByText('Supplier Payout Recorded Successfully'),
    ).toBeVisible();
    await expect(page.getByText(/PYMT-/).first()).toBeVisible();

    // Verify purchase bill updated to PAID
    const billAfterPay = (
      (await (
        await request.get(`${API_BASE_URL}/api/purchases/bills/${bill1.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as { data: { status: string; paidAmount: string } }
    ).data;
    expect(billAfterPay.status).toBe('PAID');
    expect(Number.parseFloat(billAfterPay.paidAmount)).toBe(1652);

    // 4. Verify Payments History page lists both transactions
    await page.goto('/payments');
    await expect(page.getByText(customerName).first()).toBeVisible();
    await expect(page.getByText(supplierName).first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
