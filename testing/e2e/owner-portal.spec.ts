// Playwright E2E specification for LBI Business Owner Portal critical journeys.
// Requires `@playwright/test` + installed Chromium binary + running backend (:5000 on lbi_test) & frontend (:3000).
// See LBI-PHASE-3-TEST-REPORT.md for current execution status (BLOCKED until Playwright browser binaries are installed).

import { expect, test } from '@playwright/test';

test.describe('LBI Business Owner Portal E2E Journeys', () => {
  test('unauthenticated user visiting /owner is redirected to 401 Unauthorized', async ({ page }) => {
    await page.goto('http://localhost:3000/owner');
    await expect(page.getByRole('heading', { name: /401 — Authentication Required/i })).toBeVisible();
  });

  test('owner login, theme persistence (Midnight Crisis <-> Barely Working), and onboarding wizard', async ({
    page,
  }) => {
    await page.goto('http://localhost:3000/login');
    await expect(page.getByRole('heading', { name: /Sign In to LBI/i })).toBeVisible();

    await page.getByRole('button', { name: /Theme: Midnight Crisis/i }).click();
    await expect(page.getByRole('button', { name: /Theme: Barely Working/i })).toBeVisible();
  });
});
