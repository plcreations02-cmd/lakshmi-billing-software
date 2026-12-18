import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

test.describe('Expenses & Petty Cash', () => {
  test('renders /expenses and /expenses/new unauthenticated states with responsive viewports and zero overflow', async ({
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
    await page.goto('/expenses');

    await expect(
      page.getByRole('heading', { name: 'Expenses & Petty Cash', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('Total Expenses', { exact: true })).toBeVisible();
    await expect(page.getByText('This Month')).toBeVisible();
    await expect(page.getByText('Petty Cash').first()).toBeVisible();
    await expect(page.getByText('This Year')).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const expensesLink = page.getByRole('link', { name: 'Expenses' }).first();
    await expect(expensesLink).toHaveAttribute('aria-current', 'page');

    for (const route of ['/expenses', '/expenses/new', '/expenses/new?pettyCash=1']) {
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

  test('authenticated live API flow: regular expense, petty cash, tabs, dashboard integration, edit, and cancel', async ({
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
    const businessName = `Lakshmi Expenses E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-expenses-${uniqueSuffix}@example.com`;
    const rentTitle = `Shop Rent ${uniqueSuffix}`;
    const updatedRentTitle = `Shop Rent Updated ${uniqueSuffix}`;
    const rentPayee = 'Sri Lakshmi Properties';
    const pettyCashTitle = `Stationery & Tape ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/expenses');

    // Register temporary owner via AuthModal
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();

    await authDialog.locator('#auth-name').fill('Expenses Owner');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();

    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(businessName).first()).toBeVisible();

    // 1. Create a regular expense (Rent, 12000.00)
    await page.goto('/expenses/new');
    await expect(
      page.getByRole('heading', { name: 'Add Business Expense', exact: true }),
    ).toBeVisible();

    await page.locator('#expense-category').selectOption('Rent');
    await page.locator('#expense-title').fill(rentTitle);
    await page.locator('#expense-payee').fill(rentPayee);
    await page.locator('#expense-amount').fill('12000.00');
    await page.getByRole('button', { name: 'Bank Transfer' }).click();
    await page.locator('#expense-notes').fill('Monthly shop lease NEFT');

    await expect(page.getByTestId('summary-expense-amount')).toContainText('₹12,000');
    await page.getByRole('button', { name: 'Record Expense' }).click();

    await expect(
      page.getByText('Expense Recorded Successfully'),
    ).toBeVisible();
    await expect(page.getByText(/EXP-/).first()).toBeVisible();

    // Grab detail link href for later edit/cancel
    const voucherLink = page.getByRole('link', { name: 'View & Print Voucher' });
    const rentDetailHref = await voucherLink.getAttribute('href');
    expect(rentDetailHref).toBeTruthy();

    // 2. Create a petty cash transaction (Office Supplies, 350.00)
    await page.goto('/expenses/new?pettyCash=1');
    await expect(
      page.getByRole('heading', { name: 'Record Petty Cash', exact: true }),
    ).toBeVisible();

    await page.locator('#expense-category').selectOption('Office Supplies');
    await page.locator('#expense-title').fill(pettyCashTitle);
    await page.locator('#expense-payee').fill('Local Stationery Mart');
    await page.locator('#expense-amount').fill('350.00');
    await page.getByRole('button', { name: 'Cash', exact: true }).click();
    await page.locator('#expense-notes').fill('Counter petty cash box');

    await expect(page.getByTestId('summary-expense-amount')).toContainText('₹350');
    await page.getByRole('button', { name: 'Record Petty Cash' }).click();

    await expect(
      page.getByText('Petty Cash Recorded Successfully'),
    ).toBeVisible();
    await expect(page.getByText(/PC-/).first()).toBeVisible();

    // 3. Verify Expenses Workspace KPIs, Petty Cash tab, Reports tab, and Categories tab
    await page.goto('/expenses');
    await expect(page.getByTestId('kpi-total-expenses')).toContainText('₹12,350');
    await expect(page.getByTestId('kpi-petty-cash')).toContainText('₹350');
    await expect(page.getByText(rentTitle).first()).toBeVisible();
    await expect(page.getByText(pettyCashTitle).first()).toBeVisible();

    // Petty Cash tab
    await page.getByRole('tab', { name: 'Petty Cash' }).click();
    await expect(page.getByText('Total Petty Cash Spend')).toBeVisible();
    await expect(page.getByText(pettyCashTitle).first()).toBeVisible();

    // Reports & Summaries tab
    await page.getByRole('tab', { name: 'Reports & Summaries' }).click();
    await expect(page.getByText('Category Breakdown')).toBeVisible();
    await expect(page.getByText('Monthly & Yearly Summary')).toBeVisible();
    await expect(page.getByText('Rent (1)')).toBeVisible();
    await expect(page.getByText('Office Supplies (1)')).toBeVisible();

    // Categories tab
    await page.getByRole('tab', { name: 'Categories' }).click();
    await expect(page.getByText(/Default Expense Categories/i)).toBeVisible();

    // 4. Verify Dashboard Expense Integration
    await page.goto('/');
    await expect(page.getByTestId('dashboard-month-expenses')).toContainText('₹12,350');
    await expect(page.getByTestId('dashboard-total-expenses')).toContainText('₹12,350');
    await expect(page.getByTestId('dashboard-expense-breakdown')).toBeVisible();
    await expect(
      page.getByTestId('dashboard-expense-breakdown').getByText('Rent'),
    ).toBeVisible();

    // 5. Open regular expense detail page, edit it, and then cancel it
    await page.goto(rentDetailHref!);
    await expect(page.getByTestId('expense-voucher-sheet')).toBeVisible();
    await expect(page.getByText('LAKSHMI BILLING SUITE').first()).toBeVisible();
    await expect(page.getByText(rentTitle).first()).toBeVisible();

    // Edit expense
    await page.getByRole('button', { name: 'Edit Expense' }).click();
    const editDialog = page.getByRole('dialog', { name: 'Edit Expense' });
    await expect(editDialog).toBeVisible();
    await editDialog.locator('#edit-expense-title').fill(updatedRentTitle);
    await editDialog.locator('#edit-expense-notes').fill('Updated rent receipt ref');
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();

    await expect(editDialog).toHaveCount(0);
    await expect(page.getByText(updatedRentTitle).first()).toBeVisible();
    await expect(page.getByText(/EXPENSE UPDATED/i)).toBeVisible();

    // Cancel expense
    await page.getByRole('button', { name: 'Cancel Expense' }).click();
    const cancelDialog = page.getByRole('dialog', { name: 'Cancel Expense' });
    await expect(cancelDialog).toBeVisible();

    // Validation check (< 3 chars)
    await cancelDialog.locator('#cancel-expense-reason').fill('no');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(cancelDialog.getByText(/at least 3 characters/i)).toBeVisible();

    await cancelDialog
      .locator('#cancel-expense-reason')
      .fill('Duplicate rent entry recorded in error');
    await cancelDialog.getByRole('button', { name: 'Confirm Cancellation' }).click();

    await expect(cancelDialog).toHaveCount(0);
    await expect(page.getByTestId('expense-status-badge')).toContainText(/Cancelled/i);
    await expect(page.getByText('EXPENSE CANCELLED', { exact: true })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
