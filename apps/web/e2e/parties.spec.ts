import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Customers & Suppliers Pages', () => {
  test('renders /customers and /suppliers unauthenticated state with responsive viewports and zero overflow', async ({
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

    // Check /customers
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/customers');

    await expect(
      page.getByRole('heading', { name: 'Customers', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Customers')).toBeVisible();
    await expect(page.getByText('Active Customers')).toBeVisible();
    await expect(page.getByText('Total Outstanding Balance')).toBeVisible();
    await expect(page.getByText(/Sign in or register a business account/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Register Business' }).first()).toBeVisible();

    const customersLink = page.getByRole('link', { name: 'Customers' }).first();
    await expect(customersLink).toHaveAttribute('aria-current', 'page');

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

    // Check /suppliers
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/suppliers');

    await expect(
      page.getByRole('heading', { name: 'Suppliers', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Suppliers')).toBeVisible();
    await expect(page.getByText('Active Suppliers')).toBeVisible();

    const suppliersLink = page.getByRole('link', { name: 'Suppliers' }).first();
    await expect(suppliersLink).toHaveAttribute('aria-current', 'page');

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

  test('dashboard quick actions navigate to /customers?new=1 and /suppliers?new=1', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    await page.getByRole('button', { name: 'Add Customer' }).click();
    await expect(page).toHaveURL(/\/customers\?new=1$/);
    await expect(
      page.getByRole('heading', { name: 'Customers', exact: true }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Dashboard' }).first().click();
    await expect(page).toHaveURL(/\/$/);

    await page.getByRole('button', { name: 'Add Supplier' }).click();
    await expect(page).toHaveURL(/\/suppliers\?new=1$/);
    await expect(
      page.getByRole('heading', { name: 'Suppliers', exact: true }),
    ).toBeVisible();
  });

  test('authenticated CRUD flow against live API when reachable', async ({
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
    const ownerEmail = `e2e-parties-${uniqueSuffix}@example.com`;
    const customerName = `Kaveri Mart ${uniqueSuffix}`;
    const updatedCustomerName = `Kaveri Mart Updated ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/customers');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('E2E Owner');
    await authDialog.locator('#auth-business').fill(`Lakshmi E2E ${uniqueSuffix}`);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();

    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(`Lakshmi E2E ${uniqueSuffix}`).first()).toBeVisible();

    // Open Create Customer Modal and validate form errors
    await page.getByRole('button', { name: 'Add Customer' }).click();
    const formDialog = page.getByRole('dialog', { name: 'Add Customer' });
    await expect(formDialog).toBeVisible();

    await formDialog.locator('#party-name').fill('A');
    await formDialog.locator('#party-email').fill('bad-email');
    await formDialog.locator('#party-opening-balance').fill('abc');
    await formDialog.getByRole('button', { name: 'Create Customer' }).click();

    await expect(
      formDialog.getByText('Name must be at least 2 characters.'),
    ).toBeVisible();
    await expect(
      formDialog.getByText('Please enter a valid email address.'),
    ).toBeVisible();
    await expect(
      formDialog.getByText(/Opening balance must be a valid decimal amount/i),
    ).toBeVisible();

    // Submit valid customer
    await formDialog.locator('#party-name').fill(customerName);
    await formDialog.locator('#party-phone').fill('9876543210');
    await formDialog.locator('#party-email').fill(`kaveri-${uniqueSuffix}@example.in`);
    await formDialog.locator('#party-gstin').fill('29ABCDE1234F1Z5');
    await formDialog.locator('#party-state-code').fill('29');
    await formDialog.locator('#party-opening-balance').fill('1500.50');
    await formDialog.locator('#party-credit-limit').fill('25000.00');
    await formDialog.locator('#party-address').fill('12 MG Road, Bengaluru');
    await formDialog.getByRole('button', { name: 'Create Customer' }).click();

    await expect(formDialog).toHaveCount(0);
    await expect(page.getByText(customerName).first()).toBeVisible();

    // Search & filter
    await page.getByPlaceholder('Search by name, phone, email, GSTIN...').fill(uniqueSuffix);
    await expect(page.getByText(customerName).first()).toBeVisible();

    // Edit
    await page.getByRole('button', { name: `Edit ${customerName}` }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit Customer' });
    await editDialog.locator('#party-name').fill(updatedCustomerName);
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();
    await expect(editDialog).toHaveCount(0);
    await expect(page.getByText(updatedCustomerName).first()).toBeVisible();

    // View details
    await page.getByRole('button', { name: `View ${updatedCustomerName}` }).click();
    const viewDialog = page.getByRole('dialog', { name: 'Customer Details' });
    await expect(viewDialog).toBeVisible();
    await expect(viewDialog.getByText('29ABCDE1234F1Z5')).toBeVisible();
    await expect(viewDialog.getByText('Linked Financial Records')).toBeVisible();
    await viewDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(viewDialog).toHaveCount(0);

    // Delete
    await page.getByRole('button', { name: `Delete ${updatedCustomerName}` }).click();
    const deleteDialog = page.getByRole('dialog', { name: 'Delete Customer' });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(page.getByText(/deleted\./i)).toBeVisible();
    await expect(page.getByText('No customers found')).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
