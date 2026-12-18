import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const ACCOUNTING_TABS = [
  'overview',
  'coa',
  'journals',
  'ledger',
  'trial-balance',
  'pnl',
  'balance-sheet',
  'opening-balances',
] as const;

test.describe('M19 Accounting Ledger, Trial Balance & Financial Reports', () => {
  test('renders /accounting tabs unauthenticated with responsive viewports, zero overflow, and zero console errors', async ({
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
    await page.goto('/accounting');

    await expect(
      page.getByRole('heading', {
        name: 'Accounting & Financial Reports',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const accountingLink = page.getByRole('link', { name: 'Accounting' }).first();
    await expect(accountingLink).toHaveAttribute('aria-current', 'page');

    for (const tab of ACCOUNTING_TABS) {
      await page.goto(`/accounting?tab=${tab}`);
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

  test('authenticated live API flow: COA, custom account, manual journal, GL, Trial Balance, P&L, Balance Sheet & reversal', async ({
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

    // Also verify /api/accounting route is mounted on the running backend
    let accountingApiMounted = false;
    try {
      const acctProbe = await request.get(`${API_BASE_URL}/api/accounting/summary`, {
        timeout: 2500,
      });
      accountingApiMounted = acctProbe.status() !== 404;
    } catch {
      accountingApiMounted = false;
    }
    test.skip(
      !accountingApiMounted,
      '/api/accounting endpoints are not mounted on the running backend',
    );

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    const uniqueSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const businessName = `Lakshmi M19 E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-m19-${uniqueSuffix}@example.com`;
    const customCode = `59${String(Math.floor(10 + Math.random() * 89))}`;
    const customName = `E2E Courier Expense ${uniqueSuffix}`;
    const journalDesc = `E2E Courier Payment ${uniqueSuffix}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/accounting');

    // 1. Register business
    await page.getByRole('button', { name: 'Register Business' }).first().click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();
    await authDialog.locator('#auth-name').fill('M19 Owner');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog.getByRole('button', { name: 'Create Business Account' }).click();
    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(businessName).first()).toBeVisible();

    // 2. Verify default Chart of Accounts & create custom account
    await page.goto('/accounting?tab=coa');
    await expect(page.getByRole('heading', { name: 'Chart of Accounts' })).toBeVisible();
    await expect(page.locator('table tbody tr').first()).toBeVisible();

    await page.getByRole('button', { name: 'New Account' }).click();
    const coaDialog = page.getByRole('dialog', { name: 'Create Account' });
    await expect(coaDialog).toBeVisible();
    await coaDialog.locator('#coa-code').fill(customCode);
    await coaDialog.locator('#coa-category').selectOption('EXPENSE');
    await coaDialog.locator('#coa-name').fill(customName);
    await coaDialog.getByRole('button', { name: 'Create Account' }).click();
    await expect(coaDialog).toHaveCount(0);
    await expect(page.getByText(customName).first()).toBeVisible();

    // 3. Post balanced manual journal
    await page.goto('/accounting?tab=journals');
    await page.getByRole('button', { name: 'New Manual Journal' }).click();
    const jeDialog = page.getByRole('dialog', { name: 'Create Manual Journal' });
    await expect(jeDialog).toBeVisible();
    await jeDialog.locator('#je-desc').fill(journalDesc);

    const line1Select = jeDialog.getByLabel('Line 1 account');
    await line1Select.selectOption({ label: `${customCode} — ${customName}` });
    await jeDialog.getByLabel('Line 1 debit').fill('1500');

    const line2Select = jeDialog.getByLabel('Line 2 account');
    // Pick first asset/cash account (index 1 after placeholder)
    const secondOptionVal = await line2Select
      .locator('option')
      .nth(1)
      .getAttribute('value');
    expect(secondOptionVal).toBeTruthy();
    await line2Select.selectOption(secondOptionVal!);
    await jeDialog.getByLabel('Line 2 credit').fill('1500');

    await expect(jeDialog.getByText('Balanced', { exact: true })).toBeVisible();
    await jeDialog.getByRole('button', { name: 'Save & Post' }).click();
    await expect(jeDialog).toHaveCount(0);
    await expect(page.getByText(journalDesc).first()).toBeVisible();

    // 4. Verify General Ledger
    await page.goto('/accounting?tab=ledger');
    await expect(page.getByRole('heading', { name: 'General Ledger' })).toBeVisible();
    const glSelect = page.locator('#gl-account');
    await glSelect.selectOption({
      label: `${customCode} — ${customName} (EXPENSE)`,
    });
    await expect(page.getByText(journalDesc).first()).toBeVisible();

    // 5. Verify Trial Balance (Balanced)
    await page.goto('/accounting?tab=trial-balance');
    await expect(page.getByRole('heading', { name: 'Trial Balance' })).toBeVisible();
    await expect(page.getByText('Balanced').first()).toBeVisible();
    await expect(page.getByText(customName).first()).toBeVisible();

    // 6. Verify Profit & Loss
    await page.goto('/accounting?tab=pnl');
    await expect(
      page.getByRole('heading', { name: 'Profit & Loss Statement' }),
    ).toBeVisible();
    await expect(page.getByText('Net Revenue')).toBeVisible();

    // 7. Verify Balance Sheet
    await page.goto('/accounting?tab=balance-sheet');
    await expect(page.getByRole('heading', { name: 'Balance Sheet' })).toBeVisible();
    await expect(page.getByText('Total Assets')).toBeVisible();

    // 8. Reverse the posted journal
    await page.goto('/accounting?tab=journals');
    const row = page.locator('tr', { hasText: journalDesc });
    await row.getByRole('button', { name: 'View' }).click();
    const detailDialog = page.getByRole('dialog');
    await expect(detailDialog).toBeVisible();
    await detailDialog.getByRole('button', { name: 'Reverse Journal' }).click();
    await detailDialog.locator('#reverse-reason').fill('E2E reversal check');
    await detailDialog.getByRole('button', { name: 'Confirm Reversal' }).click();
    await expect(detailDialog.getByText('REVERSED')).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
