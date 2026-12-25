import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const NOTIFICATION_TABS = [
  'inbox',
  'preferences',
  'templates',
  'outbox',
  'email',
] as const;

test.describe('M23 Notifications, Outbox & Free Email Integration', () => {
  test('renders /notifications tabs unauthenticated across viewports with zero overflow and zero console errors', async ({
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
    await page.goto('/notifications');

    await expect(
      page.getByRole('heading', {
        name: 'Notifications & Email Centre',
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/Sign in or register a business account/i),
    ).toBeVisible();

    const navLink = page.getByRole('link', { name: 'Notifications' }).first();
    await expect(navLink).toHaveAttribute('aria-current', 'page');

    for (const tab of NOTIFICATION_TABS) {
      await page.goto(`/notifications?tab=${tab}`);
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

  test('authenticated live API flow: SAFE_TEST email setup, test dispatch, inbox read/archive, preferences, templates, and outbox failure retry', async ({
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
    test.skip(
      !apiReachable,
      'Live apps/api is not reachable at http://localhost:3001',
    );

    let notificationsMounted = false;
    try {
      const notifProbe = await request.get(
        `${API_BASE_URL}/api/notifications/unread-count`,
        { timeout: 2500 },
      );
      notificationsMounted = notifProbe.status() !== 404;
    } catch {
      notificationsMounted = false;
    }
    test.skip(
      !notificationsMounted,
      '/api/notifications endpoints are not mounted on the running backend',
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
    const businessName = `Lakshmi M23 E2E ${uniqueSuffix}`;
    const ownerEmail = `e2e-m23-${uniqueSuffix}@example.com`;
    const customTemplateCode = `CUSTOM_E2E_${Date.now()}`;

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/notifications');

    // 1. Register owner
    await page
      .getByRole('button', { name: 'Register Owner / Business' })
      .first()
      .click();
    const authDialog = page.getByRole('dialog');
    await expect(authDialog).toBeVisible();
    await authDialog.getByRole('button', { name: 'Register Owner' }).click();
    await authDialog.locator('#auth-name').fill('M23 Owner');
    await authDialog.locator('#auth-business').fill(businessName);
    await authDialog.locator('#auth-email').fill(ownerEmail);
    await authDialog.locator('#auth-password').fill('Secret123!');
    await authDialog
      .getByRole('button', { name: 'Create Business Account' })
      .click();
    await expect(authDialog).toHaveCount(0);
    await expect(page.getByText(businessName).first()).toBeVisible();

    // 2. Navigate to ?tab=email, enable SAFE_TEST email mode and save
    await page.goto('/notifications?tab=email');
    await expect(
      page.getByRole('heading', { name: 'Email Delivery Settings' }),
    ).toBeVisible();

    const enableEmailCheckbox = page.getByLabel('Enable External Email Delivery');
    if (!(await enableEmailCheckbox.isChecked())) {
      await enableEmailCheckbox.check();
    }
    await page.locator('#email-provider-select').selectOption('SAFE_TEST');
    await page.getByRole('button', { name: 'Save Email Settings' }).click();
    await expect(page.getByText('Email configuration saved.')).toBeVisible();
    await expect(page.getByText('READY_SAFE_TEST')).toBeVisible();

    // 3. Send a BOTH test notification to test@example.com
    await page.locator('#test-channel-select').selectOption('BOTH');
    await page.locator('#test-recipient-email').fill('test@example.com');
    await page
      .locator('#test-title')
      .fill(`M23 Live Test ${uniqueSuffix}`);
    await page
      .locator('#test-body')
      .fill('Verifying in-app and SAFE_TEST email delivery.');
    await page.getByRole('button', { name: 'Send Test Notification' }).click();
    await expect(page.getByText('Immediate Delivery Result')).toBeVisible();
    await expect(page.getByText('SIMULATED_TEST', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('PROVIDER_ACCEPTED', { exact: true }).first()).toBeVisible();

    // 4. Open ?tab=inbox, verify unread badge & notification, mark read, archive
    await page.goto('/notifications?tab=inbox');
    await expect(page.getByText(`M23 Live Test ${uniqueSuffix}`)).toBeVisible();
    await expect(page.getByText('1 Unread').first()).toBeVisible();

    await page.getByRole('button', { name: 'Mark Read', exact: true }).first().click();
    await expect(page.getByText('0 Unread').first()).toBeVisible();

    await page.getByRole('button', { name: 'Archive', exact: true }).first().click();
    await expect(page.getByText('Notification archived.')).toBeVisible();

    // 5. Open ?tab=preferences, toggle Email Notifications, save, verify persisted
    await page.goto('/notifications?tab=preferences');
    const emailPrefCheckbox = page.getByLabel('Email Notifications');
    const initialEmailPref = await emailPrefCheckbox.isChecked();
    await emailPrefCheckbox.click();
    await page.getByRole('button', { name: 'Save Preferences' }).click();
    await expect(
      page.getByText('Notification preferences saved successfully.'),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Email Notifications')).toBeChecked({
      checked: !initialEmailPref,
    });

    // 6. Open ?tab=templates, verify default templates load, create custom template
    await page.goto('/notifications?tab=templates');
    await expect(page.getByText('INVOICE_CREATED')).toBeVisible();
    await page.getByRole('button', { name: 'New Template' }).click();
    const tplDialog = page.getByRole('dialog');
    await expect(tplDialog).toBeVisible();
    await tplDialog.locator('#tpl-code').fill(customTemplateCode);
    await tplDialog.locator('#tpl-name').fill('Custom E2E Billing Notice');
    await tplDialog.locator('#tpl-variables').fill('invoiceNumber, customerName');
    await tplDialog
      .locator('#tpl-subject')
      .fill('Notice for {{invoiceNumber}}');
    await tplDialog
      .locator('#tpl-body')
      .fill('Hello {{customerName}}, your invoice {{invoiceNumber}} is ready.');
    await tplDialog.getByRole('button', { name: 'Create Template' }).click();
    await expect(tplDialog).toHaveCount(0);
    await expect(
      page.getByText(customTemplateCode, { exact: true }).first(),
    ).toBeVisible();

    // 7. Send failing test email to bounce@fail.test, verify FAILED in outbox & Retry
    await page.goto('/notifications?tab=email');
    await page.locator('#test-channel-select').selectOption('EMAIL');
    await page.locator('#test-recipient-email').fill('bounce@fail.test');
    await page.locator('#test-title').fill(`M23 Failure Test ${uniqueSuffix}`);
    await page
      .locator('#test-body')
      .fill('Simulating a delivery failure in SAFE_TEST mode.');
    await page.getByRole('button', { name: 'Send Test Notification' }).click();
    await expect(page.getByText('Immediate Delivery Result')).toBeVisible();

    await page.goto('/notifications?tab=outbox');
    await expect(page.getByText('SIMULATED_TEST').first()).toBeVisible();
    await expect(page.getByText('bounce@fail.test').first()).toBeVisible();

    const failedRow = page
      .locator('tbody tr')
      .filter({ hasText: 'bounce@fail.test' })
      .first();
    await expect(failedRow).toContainText('FAILED');
    await expect(failedRow).toContainText('1/5');

    await failedRow.getByRole('button', { name: 'Retry' }).click();
    await expect(
      page.getByText(/Retried outbox entry.*attempt 2\/5/i),
    ).toBeVisible();
    await expect(failedRow).toContainText('2/5');

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
