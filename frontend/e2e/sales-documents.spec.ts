import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('M12 Quotations, Proforma Invoices & Delivery Challans', () => {
  test('renders unauthenticated /sales/documents across all 3 tabs and responsive viewports with zero horizontal overflow', async ({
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

    const tabs = ['quotations', 'proformas', 'challans'] as const;
    const viewports = [
      { width: 1440, height: 900 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
    ];

    for (const tab of tabs) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/sales/documents?tab=${tab}`);

      await expect(
        page.getByRole('heading', {
          name: 'Quotations, Proforma & Delivery Challans',
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByText(/Sign in or register a business account/i),
      ).toBeVisible();
      await expect(page.getByTestId(`tab-${tab}`)).toHaveAttribute(
        'aria-selected',
        'true',
      );

      for (const vp of viewports) {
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

  test('authenticated live API flow: Quotation lifecycle, Proforma preview banner, Challan partial+full delivery, and Quotation-to-Invoice conversion', async ({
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

    test.skip(!apiReachable, 'Live backend API is not reachable at http://localhost:3001');

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const ownerEmail = `e2e-m12-${uniqueSuffix}@example.com`;
    const businessName = `Lakshmi M12 E2E ${uniqueSuffix}`;
    const customerName = `Shree Ganesh Agencies ${uniqueSuffix}`;
    const productSku = `M12-SKU-${uniqueSuffix}`;
    const productName = `Solar Inverter 1500VA ${uniqueSuffix}`;

    // 1. Register owner & seed customer + product via API
    const regRes = await request.post(`${API_BASE_URL}/api/auth/register`, {
      data: {
        name: 'M12 E2E Owner',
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
        address: '42 MG Road, Bengaluru',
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
        salePrice: '1000.00',
        purchasePrice: '700.00',
        taxRate: '18',
        stockQty: '20',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodJson = (await prodRes.json()) as { data?: { id: string }; id?: string };
    const productId = prodJson.data?.id || prodJson.id;
    expect(productId).toBeTruthy();

    // Inject JWT into browser localStorage
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/sales/documents');
    await page.evaluate((jwt) => {
      window.localStorage.setItem('lakshmi_access_token', jwt);
    }, token!);
    await page.reload();

    // 2. Create Quotation on /sales/documents (qty = 3)
    await expect(page.getByTestId('new-quotation-btn')).toBeEnabled();
    await page.getByTestId('new-quotation-btn').click();
    await expect(page.getByTestId('quotation-modal')).toBeVisible();

    await page.locator('#q-customer').selectOption(customerId!);
    await page.locator('#q-add-product').selectOption(productId!);
    await page.getByTestId('q-add-item-btn').click();
    await page.getByTestId('q-item-qty-0').fill('3');
    await page.getByTestId('q-submit-btn').click();

    await expect(page.getByTestId('quotation-modal')).toBeHidden();
    const quotationRow = page.locator('tbody tr', { hasText: customerName }).first();
    await expect(quotationRow).toBeVisible();
    await expect(quotationRow.getByText('Draft', { exact: true })).toBeVisible();

    // Transition DRAFT -> SENT -> ACCEPTED
    await quotationRow.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(quotationRow.getByText('Sent', { exact: true })).toBeVisible();

    await quotationRow.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(quotationRow.getByText('Accepted', { exact: true })).toBeVisible();

    // 3. Generate Proforma from Quotation, open Proforma tab, preview & assert non-tax banner
    await quotationRow
      .getByRole('button', { name: 'Generate Proforma', exact: true })
      .click();
    await expect(page.getByText(/Generated Proforma/i)).toBeVisible();

    await page.getByTestId('tab-proformas').click();
    const proformaRow = page.locator('tbody tr', { hasText: customerName }).first();
    await expect(proformaRow).toBeVisible();
    await proformaRow.getByRole('button', { name: 'Preview', exact: true }).click();

    await expect(page.getByTestId('document-print-modal')).toBeVisible();
    await expect(
      page.getByTestId('proforma-not-tax-invoice-banner'),
    ).toContainText('PROFORMA INVOICE — NOT A TAX INVOICE');
    await page.getByRole('button', { name: 'Close document preview' }).click();
    await expect(page.getByTestId('document-print-modal')).toBeHidden();

    // 4. Create Delivery Challan from Accepted Quotation
    await page.getByTestId('tab-quotations').click();
    const acceptedRow = page.locator('tbody tr', { hasText: customerName }).first();
    await acceptedRow
      .getByRole('button', { name: 'Create Challan', exact: true })
      .click();
    await expect(page.getByTestId('challan-modal')).toBeVisible();
    await page.locator('#c-vehicle-number').fill('KA-01-XY-4321');
    await page.getByTestId('c-submit-btn').click();
    await expect(page.getByTestId('challan-modal')).toBeHidden();

    // Open Challans tab -> record partial delivery (1 of 3) -> verify Partially Delivered
    await page.getByTestId('tab-challans').click();
    const challanRow = page.locator('tbody tr', { hasText: customerName }).first();
    await expect(challanRow).toBeVisible();
    await expect(challanRow.getByText('Pending', { exact: true })).toBeVisible();

    await challanRow
      .getByRole('button', { name: 'Record Delivery', exact: true })
      .click();
    await expect(page.getByTestId('record-delivery-modal')).toBeVisible();
    await page.getByTestId('deliver-qty-input-0').fill('1');
    await page.locator('#deliver-notes').fill('First partial dispatch');
    await page.getByTestId('confirm-deliver-btn').click();
    await expect(page.getByTestId('record-delivery-modal')).toBeHidden();

    await expect(
      challanRow.getByText('Partially Delivered', { exact: true }),
    ).toBeVisible();

    // Record remaining delivery (2 of 3) -> verify Delivered
    await challanRow
      .getByRole('button', { name: 'Record Delivery', exact: true })
      .click();
    await expect(page.getByTestId('record-delivery-modal')).toBeVisible();
    await page.getByTestId('deliver-qty-input-0').fill('2');
    await page.locator('#deliver-notes').fill('Final remaining dispatch');
    await page.getByTestId('confirm-deliver-btn').click();
    await expect(page.getByTestId('record-delivery-modal')).toBeHidden();

    await expect(challanRow.getByText('Delivered', { exact: true })).toBeVisible();

    // 5. Return to Quotations tab, convert Accepted Quotation to Sales Invoice (CASH)
    await page.getByTestId('tab-quotations').click();
    const rowToConvert = page.locator('tbody tr', { hasText: customerName }).first();
    await rowToConvert
      .getByRole('button', { name: 'Convert to Invoice', exact: true })
      .click();

    await expect(page.getByTestId('convert-quotation-modal')).toBeVisible();
    await page.locator('#convert-payment-mode').selectOption('CASH');
    await page.getByTestId('confirm-convert-btn').click();

    await expect(page.getByTestId('converted-invoice-number')).toBeVisible();
    const createdInvoiceNo = (
      await page.getByTestId('converted-invoice-number').textContent()
    )?.trim();
    expect(createdInvoiceNo).toBeTruthy();

    await page
      .getByTestId('convert-quotation-modal')
      .getByRole('button', { name: 'Close', exact: true })
      .click();

    await expect(rowToConvert.getByText('Converted', { exact: true })).toBeVisible();
    await expect(
      rowToConvert.getByRole('link', { name: createdInvoiceNo! }),
    ).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
