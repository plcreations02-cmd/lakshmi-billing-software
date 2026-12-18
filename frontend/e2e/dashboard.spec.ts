import { expect, test } from '@playwright/test';

test.describe('Lakshmi Billing Suite Dashboard', () => {
  test('interactive controls, date-range tabs, alerts modal, search, and responsive viewports', async ({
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
    await page.goto('/');

    await expect(page.getByText('LAKSHMI').first()).toBeVisible();
    await expect(page.getByText('Lakshmi Traders').first()).toBeVisible();
    await expect(page.getByText("Today's Sales")).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sales Trend' })).toBeVisible();
    await expect(page.getByText('Sales by Payment Mode')).toBeVisible();
    await expect(page.getByText('Quick Actions')).toBeVisible();
    await expect(page.getByText('Top Selling Products (This Month)')).toBeVisible();
    await expect(page.getByText('Recent Transactions')).toBeVisible();
    await expect(page.getByText('Business Summary')).toBeVisible();

    const thirtyDaysTab = page.getByRole('tab', { name: '30 Days' });
    await thirtyDaysTab.click();
    await expect(thirtyDaysTab).toHaveAttribute('aria-selected', 'true');

    const monthTab = page.getByRole('tab', { name: 'This Month' });
    await monthTab.click();
    await expect(monthTab).toHaveAttribute('aria-selected', 'true');

    await page.getByRole('button', { name: /Stock Alerts/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: 'Close alert details' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const searchInput = page.getByPlaceholder('Search for products, customers, invoices...');
    await searchInput.fill('rice');
    await expect(page.getByText(/Sign in to search live products/i)).toBeVisible();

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
});
