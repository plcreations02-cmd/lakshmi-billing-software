import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Product & Inventory Pages', () => {
  test('renders /inventory unauthenticated state with responsive viewports and zero overflow', async ({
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
    await page.goto('/inventory');

    await expect(
      page.getByRole('heading', { name: 'Product & Inventory', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Products')).toBeVisible();
    await expect(page.getByText('Low Stock Items')).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Inventory Summary' }).getByText('Expiring Soon'),
    ).toBeVisible();
    await expect(page.getByText('Total Stock Value')).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In' }).first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Register Business' }).first(),
    ).toBeVisible();

    const inventoryLink = page.getByRole('link', { name: 'Inventory' }).first();
    await expect(inventoryLink).toHaveAttribute('aria-current', 'page');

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

  test('dashboard Add Product quick action navigates to /inventory?new=1', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByRole('button', { name: 'Add Product' }).click();
    await expect(page).toHaveURL(/\/inventory\?new=1$/);
    await expect(
      page.getByRole('heading', { name: 'Product & Inventory', exact: true }),
    ).toBeVisible();
  });

  test('authenticated CRUD, stock adjustment, detail page, and delete flow against live API', async ({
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
    const ownerEmail = `e2e-inv-${uniqueSuffix}@example.com`;
    const sku = `SKU-RICE-${uniqueSuffix}`;
    const productName = `Sona Masoori Rice ${uniqueSuffix}`;
    const updatedProductName = `Sona Masoori Premium ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/inventory');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('Inventory Owner');
    await authDialog.locator('#auth-business').fill(`Lakshmi Inv ${uniqueSuffix}`);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();

    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(`Lakshmi Inv ${uniqueSuffix}`).first()).toBeVisible();

    // Open Create Product Modal and validate form errors
    await page.getByRole('button', { name: 'Add Product' }).click();
    const formDialog = page.getByRole('dialog', { name: 'Add Product' });
    await expect(formDialog).toBeVisible();

    await formDialog.locator('#product-name').fill('A');
    await formDialog.locator('#product-sale-price').fill('abc');
    await formDialog.getByRole('button', { name: 'Create Product' }).click();

    await expect(formDialog.getByText('SKU is required.')).toBeVisible();
    await expect(
      formDialog.getByText('Product name must be at least 2 characters.'),
    ).toBeVisible();
    await expect(
      formDialog.getByText(/Sale price must be a valid decimal amount/i),
    ).toBeVisible();

    // Submit valid product
    await formDialog.locator('#product-sku').fill(sku);
    await formDialog.locator('#product-name').fill(productName);
    await formDialog.locator('#product-category').fill('Groceries');
    await formDialog.locator('#product-hsn').fill('100630');
    await formDialog.locator('#product-unit').fill('BAG');
    await formDialog.locator('#product-sale-price').fill('1450.00');
    await formDialog.locator('#product-purchase-price').fill('1280.00');
    await formDialog.locator('#product-tax-rate').fill('5.00');
    await formDialog.locator('#product-stock-qty').fill('25.000');
    await formDialog.locator('#product-reorder-level').fill('5.000');
    await formDialog.getByRole('button', { name: 'Create Product' }).click();

    await expect(formDialog).toHaveCount(0);
    await expect(page.getByText(productName).first()).toBeVisible();

    // Search & filter
    await page
      .getByPlaceholder('Search by name, SKU, HSN/barcode, category...')
      .fill(uniqueSuffix);
    await expect(page.getByText(productName).first()).toBeVisible();

    // Stock adjustment
    await page.getByRole('button', { name: `Adjust stock for ${productName}` }).click();
    const adjustDialog = page.getByRole('dialog', { name: 'Adjust Stock' });
    await expect(adjustDialog).toBeVisible();
    await adjustDialog.locator('#adjust-type').selectOption('INCREASE');
    await adjustDialog.locator('#adjust-qty').fill('10');
    await adjustDialog.locator('#adjust-reason').fill('Physical stock count');
    await adjustDialog.getByRole('button', { name: 'Apply Adjustment' }).click();
    await expect(adjustDialog).toHaveCount(0);
    await expect(page.getByText(/35 BAG/).first()).toBeVisible();

    // Navigate to detail page /inventory/[id]
    await page.getByRole('link', { name: `View ${productName}` }).click();
    await expect(page).toHaveURL(/\/inventory\/.+/);
    await expect(
      page.getByRole('heading', { name: productName, exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Warehouse Stock Balances')).toBeVisible();
    await expect(page.getByText('Stock & Product Audit Log')).toBeVisible();
    await expect(page.getByText('Stock Adjusted').first()).toBeVisible();

    // Edit product from detail page
    await page.getByRole('button', { name: 'Edit Product' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit Product' });
    await expect(editDialog).toBeVisible();
    await editDialog.locator('#product-name').fill(updatedProductName);
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();
    await expect(editDialog).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: updatedProductName, exact: true }),
    ).toBeVisible();

    // Return to /inventory and delete product
    await page.getByRole('link', { name: 'Back to Inventory' }).click();
    await expect(page).toHaveURL(/\/inventory$/);
    await page.getByRole('button', { name: `Delete ${updatedProductName}` }).click();
    const deleteDialog = page.getByRole('dialog', { name: 'Delete Product' });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(page.getByText(/deleted\./i)).toBeVisible();
    await expect(page.getByText('No products found')).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
