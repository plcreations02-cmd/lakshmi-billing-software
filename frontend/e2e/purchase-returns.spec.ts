import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Purchase Returns & Debit Notes', () => {
  test('renders /purchases/returns and /purchases/returns/new unauthenticated states with responsive viewports and zero overflow', async ({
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
    await page.goto('/purchases/returns');

    await expect(
      page.getByRole('heading', {
        name: 'Purchase Returns & Debit Notes',
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText('Total Returns', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Approved Debit Notes', { exact: true }),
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

    const purchasesLink = page.getByRole('link', { name: 'Purchases' }).first();
    await expect(purchasesLink).toHaveAttribute('aria-current', 'page');

    for (const route of ['/purchases/returns', '/purchases/returns/new']) {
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

  test('authenticated live API flow: partial SALEABLE return, A4/Thermal print, apply supplier credit, DAMAGED refund return, and cancel', async ({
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
    const businessName = `Lakshmi PurReturns E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-pur-returns-${uniqueSuffix}@example.com`;
    const supplierName = `Shree Supplier ${uniqueSuffix}`;
    const productSku = `PR-SKU-${uniqueSuffix}`;
    const productName = `Copper Cable Roll ${uniqueSuffix}`;

    // 1. Register temporary owner via API and seed supplier, product, and 2 purchase bills
    const regRes = await request.post(`${API_BASE_URL}/api/auth/register`, {
      data: {
        name: 'Purchase Returns E2E Owner',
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

    const suppRes = await request.post(`${API_BASE_URL}/api/parties`, {
      headers: authHeaders,
      data: {
        type: 'SUPPLIER',
        name: supplierName,
        phone: '9876501234',
      },
    });
    expect(suppRes.ok()).toBe(true);
    const suppJson = (await suppRes.json()) as { data?: { id: string }; id?: string };
    const supplierId = suppJson.data?.id || suppJson.id;
    expect(supplierId).toBeTruthy();

    const prodRes = await request.post(`${API_BASE_URL}/api/inventory/products`, {
      headers: authHeaders,
      data: {
        sku: productSku,
        name: productName,
        unit: 'PCS',
        salePrice: '600.00',
        purchasePrice: '300.00',
        taxRate: '18',
        stockQty: '0',
      },
    });
    expect(prodRes.ok()).toBe(true);
    const prodJson = (await prodRes.json()) as { data?: { id: string }; id?: string };
    const productId = prodJson.data?.id || prodJson.id;
    expect(productId).toBeTruthy();

    // Purchase Bill 1: qty 6 @ 300 + 18% GST (PAID CASH)
    const bill1Res = await request.post(`${API_BASE_URL}/api/purchases/bills`, {
      headers: authHeaders,
      data: {
        supplierId,
        paymentMode: 'CASH',
        items: [
          {
            productId,
            quantity: '6',
            unitCost: '300.00',
            taxRate: '18',
          },
        ],
      },
    });
    expect(bill1Res.ok()).toBe(true);
    const bill1Json = (await bill1Res.json()) as {
      data?: { id: string; billNumber: string };
      id?: string;
      billNumber?: string;
    };
    const bill1Id = bill1Json.data?.id || bill1Json.id;
    expect(bill1Id).toBeTruthy();

    // Purchase Bill 2: qty 4 @ 300 + 18% GST (UNPAID CREDIT) for applying supplier credit
    const bill2Res = await request.post(`${API_BASE_URL}/api/purchases/bills`, {
      headers: authHeaders,
      data: {
        supplierId,
        paymentMode: 'CREDIT',
        items: [
          {
            productId,
            quantity: '4',
            unitCost: '300.00',
            taxRate: '18',
          },
        ],
      },
    });
    expect(bill2Res.ok()).toBe(true);
    const bill2Json = (await bill2Res.json()) as {
      data?: { id: string; billNumber: string };
      id?: string;
      billNumber?: string;
    };
    const bill2Id = bill2Json.data?.id || bill2Json.id;
    expect(bill2Id).toBeTruthy();

    // Verify stock increased to 10 (6 + 4)
    const afterPurchaseProdRes = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: authHeaders },
    );
    const afterPurchaseProdJson = (await afterPurchaseProdRes.json()) as {
      data?: { stockQty: string };
      stockQty?: string;
    };
    expect(
      Number.parseFloat(
        afterPurchaseProdJson.data?.stockQty ||
          afterPurchaseProdJson.stockQty ||
          '0',
      ),
    ).toBe(10);

    // Inject JWT into browser localStorage
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/purchases/returns');
    await page.evaluate((jwt) => {
      window.localStorage.setItem('lakshmi_access_token', jwt);
    }, token!);

    // 2. Create partial SALEABLE purchase return (qty 2, SUPPLIER_CREDIT) via UI
    await page.goto(
      `/purchases/returns/new?billId=${encodeURIComponent(bill1Id!)}`,
    );
    await expect(page.getByTestId('selected-bill-card')).toBeVisible();

    await page.getByTestId('purchase-return-qty-input-0').fill('2');
    await page
      .getByTestId('purchase-return-condition-select-0')
      .selectOption('SALEABLE');
    await page.getByRole('button', { name: /Supplier Credit/i }).click();
    await page
      .locator('#purchase-return-notes')
      .fill('Returning 2 excess saleable rolls');

    await expect(
      page.getByTestId('summary-purchase-return-total'),
    ).toContainText('₹708');
    await page.getByRole('button', { name: 'Submit Purchase Return' }).click();

    await expect(page.getByTestId('purchase-return-success-card')).toBeVisible();
    const firstDetailLink = page.getByRole('link', {
      name: 'View & Print Debit Note',
    });
    const firstReturnHref = await firstDetailLink.getAttribute('href');
    expect(firstReturnHref).toBeTruthy();

    // Open Debit Note Detail -> Approve -> Verify A4 & Thermal views
    await page.goto(firstReturnHref!);
    await expect(page.getByTestId('debit-note-sheet-a4')).toBeVisible();
    await expect(page.getByTestId('purchase-return-status-badge')).toContainText(
      /Pending/i,
    );

    await page.getByRole('button', { name: 'Approve Return' }).click();
    await expect(page.getByTestId('purchase-return-status-badge')).toContainText(
      /Approved/i,
    );

    // Switch to Thermal 80mm and back to A4
    await page.getByRole('button', { name: 'Thermal 80mm' }).click();
    await expect(page.getByTestId('debit-note-sheet-thermal')).toBeVisible();
    await page.getByRole('button', { name: 'A4 Debit Note' }).click();
    await expect(page.getByTestId('debit-note-sheet-a4')).toBeVisible();

    // Verify saleable stock reduced from 10 to 8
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

    // Apply Supplier Credit to second purchase bill
    await page.getByRole('button', { name: 'Apply Credit to Bill' }).click();
    const applyDialog = page.getByRole('dialog', {
      name: 'Apply Supplier Credit to Purchase Bill',
    });
    await expect(applyDialog).toBeVisible();
    await applyDialog
      .getByRole('button', { name: 'Confirm Credit Application' })
      .click();
    await expect(applyDialog).toHaveCount(0);
    await expect(page.getByTestId('remaining-supplier-credit')).toContainText(
      '₹0',
    );

    // 3. Create second partial DAMAGED return (qty 1, SUPPLIER_REFUND via UPI) -> Approve Immediately
    await page.goto(
      `/purchases/returns/new?billId=${encodeURIComponent(bill1Id!)}`,
    );
    await expect(page.getByTestId('selected-bill-card')).toBeVisible();

    await page.getByTestId('purchase-return-qty-input-0').fill('1');
    await page
      .getByTestId('purchase-return-condition-select-0')
      .selectOption('DAMAGED');
    await page
      .locator('#purchase-return-overall-reason')
      .selectOption('DAMAGED');
    await page.getByRole('button', { name: /Supplier Refund/i }).click();
    await page.getByRole('button', { name: 'UPI', exact: true }).click();
    await page
      .locator('#purchase-return-notes')
      .fill('Damaged roll in transit - quarantine');
    await page.locator('#purchase-return-approve-immediately').check();

    await expect(
      page.getByTestId('summary-purchase-return-total'),
    ).toContainText('₹354');
    await page.getByRole('button', { name: 'Create & Approve Return' }).click();
    await expect(page.getByTestId('purchase-return-success-card')).toBeVisible();

    const secondDetailLink = page.getByRole('link', {
      name: 'View & Print Debit Note',
    });
    const secondReturnHref = await secondDetailLink.getAttribute('href');
    expect(secondReturnHref).toBeTruthy();

    // Verify damaged return did NOT deduct saleable stock (remains 8)
    const afterDamagedReturnProdRes = await request.get(
      `${API_BASE_URL}/api/inventory/products/${productId}`,
      { headers: authHeaders },
    );
    const afterDamagedReturnProdJson =
      (await afterDamagedReturnProdRes.json()) as {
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

    // 4. Cancel the second return -> verify CANCELLED status
    await page.goto(secondReturnHref!);
    await page.getByRole('button', { name: 'Cancel Return' }).click();
    const cancelDialog = page.getByRole('dialog', {
      name: 'Cancel Purchase Return',
    });
    await expect(cancelDialog).toBeVisible();

    await cancelDialog
      .locator('#cancel-purchase-return-reason-input')
      .fill('no');
    await cancelDialog
      .getByRole('button', { name: 'Confirm Cancellation' })
      .click();
    await expect(
      cancelDialog.getByText(/at least 3 characters/i),
    ).toBeVisible();

    await cancelDialog
      .locator('#cancel-purchase-return-reason-input')
      .fill('Supplier rejected return claim');
    await cancelDialog
      .getByRole('button', { name: 'Confirm Cancellation' })
      .click();

    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('purchase-return-status-badge')).toContainText(
      /Cancelled/i,
    );

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
