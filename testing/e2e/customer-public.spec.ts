/**
 * LBI Phase 6 — Customer Portal & Public Business Websites Playwright E2E Specification
 *
 * Prerequisites:
 * 1. Install @playwright/test and Chromium (`npx playwright install chromium`).
 * 2. Run backend against isolated `lbi_test` (`http://localhost:5000`) and frontend (`http://localhost:3000`).
 */
import { expect, test } from '@playwright/test';

const BASE_URL = process.env.LBI_E2E_FRONTEND_URL ?? 'http://localhost:3000';

test.describe('Phase 6 Public Directory & Customer Portal E2E', () => {
  test('public visitor can browse /directory and see search filters without signing in', async ({
    page,
  }) => {
    await page.goto(`${BASE_URL}/directory`);
    await expect(page.getByRole('heading', { name: /Public Local Business Directory/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Search Directory/i })).toBeVisible();
  });

  test('non-existent or unpublished business slug shows clean unavailable page', async ({ page }) => {
    await page.goto(`${BASE_URL}/b/unpublished-nonexistent-slug`);
    await expect(page.getByRole('heading', { name: /Business Website Unavailable/i })).toBeVisible();
  });
});
