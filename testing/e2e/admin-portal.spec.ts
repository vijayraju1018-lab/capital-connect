/**
 * LBI Phase 5 — Admin Portal & Platform Governance Playwright E2E Specification
 *
 * Execution prerequisites:
 * 1. Install @playwright/test and Chromium (`npx playwright install chromium`).
 * 2. Run backend against isolated `lbi_test` (`http://localhost:5000`) and frontend (`http://localhost:3000`).
 * 3. Seed an isolated test admin account in `lbi_test` via test fixture script (no hardcoded production passwords).
 */
import { expect, test } from '@playwright/test';

const BASE_URL = process.env.LBI_E2E_FRONTEND_URL ?? 'http://localhost:3000';
const ADMIN_EMAIL = process.env.LBI_E2E_ADMIN_EMAIL ?? '';
const ADMIN_PASSWORD = process.env.LBI_E2E_ADMIN_PASSWORD ?? '';

test.describe('Phase 5 Admin Portal E2E Governance Flows', () => {
  test('unauthenticated visitor to /admin is blocked with 401', async ({ page }) => {
    await page.goto(`${BASE_URL}/admin`);
    await expect(page.getByRole('heading', { name: /401/i })).toBeVisible();
  });

  test('authenticated admin navigates dashboard, verification queues, support tickets, and AI fallback', async ({
    page,
  }) => {
    test.skip(!ADMIN_EMAIL || !ADMIN_PASSWORD, 'Set LBI_E2E_ADMIN_EMAIL and LBI_E2E_ADMIN_PASSWORD in isolated lbi_test');

    await page.goto(`${BASE_URL}/login`);
    await page.getByLabel(/Email Address/i).fill(ADMIN_EMAIL);
    await page.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /^Sign In$/i }).click();

    await expect(page.getByRole('heading', { name: /Admin Governance Portal/i })).toBeVisible();
    await page.getByRole('button', { name: /Businesses & Verification/i }).click();
    await expect(page.getByRole('heading', { name: /Business Directory/i })).toBeVisible();

    await page.getByRole('button', { name: /Admin AI Analyst/i }).click();
    await page.getByRole('button', { name: /Run Admin Analysis/i }).click();
    await expect(page.getByText(/Advisory Only/i)).toBeVisible();
  });
});
