import { expect, test } from '@playwright/test';

test('home page renders Prompt 1 shell with zero console or page errors', async ({ page }) => {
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

  await expect(page.getByText('PL CREATIONS').first()).toBeVisible();
  await expect(page.getByText(/Prompt 1/i).first()).toBeVisible();

  expect(consoleErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
