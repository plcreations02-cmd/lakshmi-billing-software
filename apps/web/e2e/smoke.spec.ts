import { expect, test } from '@playwright/test';

test('dashboard renders Lakshmi Billing Suite with zero console or page errors and no horizontal overflow', async ({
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

  const response = await page.goto('/');
  expect(response).not.toBeNull();
  expect(response?.status()).toBe(200);

  await expect(page.getByText('LAKSHMI').first()).toBeVisible();
  await expect(page.getByText('Billing & Business Suite').first()).toBeVisible();
  await expect(page.getByText('Lakshmi Traders').first()).toBeVisible();
  await expect(page.getByText('Main Branch').first()).toBeVisible();

  const desktopOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(desktopOverflow).toBe(false);

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(mobileOverflow).toBe(false);

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
