import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const FIXTURES_DIR = path.resolve(process.cwd(), 'test/fixtures/ecosystem');
const terminalSummary = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'terminal-summary.json'), 'utf8'),
);
const stratlabSummary = JSON.parse(
  fs.readFileSync(path.join(FIXTURES_DIR, 'stratlab-summary.json'), 'utf8'),
);

const VIEWPORTS = [
  { name: 'mobile-375x812', width: 375, height: 812 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];

async function signIn(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByLabel('Password').fill('PlaywrightPass!2026');
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.getByRole('heading', { name: 'Home Portal' })).toBeVisible();
}

for (const vp of VIEWPORTS) {
  test(`renders portal cleanly with zero horizontal overflow at ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    await page.route('**/localhost:5173/api/eco/summary', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(terminalSummary) }),
    );
    await page.route('**/localhost:3000/api/eco/summary', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stratlabSummary) }),
    );

    await signIn(page);

    await expect(page.getByText('AAPL')).toBeVisible();
    await expect(page.getByText('Momentum Breakout 4h')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    // Verify <eco-app-switcher> 44x44 trigger button
    const switcherBox = await page.evaluate(() => {
      const el = document.querySelector('eco-app-switcher');
      const btn = el?.shadowRoot?.querySelector('button.trigger');
      if (!btn) return null;
      const rect = btn.getBoundingClientRect();
      return { width: Math.round(rect.width), height: Math.round(rect.height) };
    });
    expect(switcherBox).not.toBeNull();
    expect(switcherBox!.width).toBeGreaterThanOrEqual(44);
    expect(switcherBox!.height).toBeGreaterThanOrEqual(44);
  });
}

test('handles partner 401 and 503 fail-soft states without breaking portal', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.route('**/localhost:5173/api/eco/summary', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'unauthorized', message: 'Sign in', request_id: '1' } }),
    }),
  );
  await page.route('**/localhost:3000/api/eco/summary', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'upstream_unavailable', message: 'Offline', request_id: '2' } }),
    }),
  );

  await signIn(page);
  await expect(page.getByTestId('terminal-unauthorized')).toBeVisible();
  await expect(page.getByTestId('stratlab-unavailable')).toBeVisible();
});

test('app switcher fails soft when /auth/me is unreachable', async ({ page }) => {
  await page.route('**/localhost:5173/api/eco/summary', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(terminalSummary) }),
  );
  await page.route('**/localhost:3000/api/eco/summary', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(stratlabSummary) }),
  );

  await signIn(page);

  await page.route('**/auth/me', (route) => route.abort('failed'));
  const opened = await page.evaluate(() => {
    const el = document.querySelector('eco-app-switcher');
    const btn = el?.shadowRoot?.querySelector('button.trigger') as HTMLButtonElement | null;
    btn?.click();
    const menu = el?.shadowRoot?.querySelector('.menu') as HTMLElement | null;
    return menu ? !menu.hidden : false;
  });
  expect(opened).toBe(true);
});
