// Playwright E2E specification for LBI Investor Portal critical journeys.
// Requires `@playwright/test` + installed Chromium binary + running backend (:5000 on lbi_test) & frontend (:3000).
// See LBI-PHASE-4-TEST-REPORT.md for current execution status (BLOCKED until Playwright browser binaries are installed).

import { expect, test } from '@playwright/test';

test.describe('LBI Investor Portal E2E Journeys', () => {
  test('unauthenticated visitor to /investor is redirected to 401 Unauthorized', async ({ page }) => {
    await page.goto('http://localhost:3000/investor');
    await expect(page.getByRole('heading', { name: /401 — Authentication Required/i })).toBeVisible();
  });
});
