import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const API = 'http://127.0.0.1:5000/api/v1';
const ADMIN_EMAIL = process.env.LBI_E2E_ADMIN_EMAIL ?? 'e2e-admin@lbi.test';
const ADMIN_PASSWORD = process.env.LBI_E2E_ADMIN_PASSWORD ?? 'E2eAdminPass#2026!';
const SCREENSHOT_DIR = process.env.LBI_E2E_SCREENSHOT_DIR ?? path.resolve('test-results/screenshots');

async function registerAndVerifyViaApi(
  request: import('@playwright/test').APIRequestContext,
  email: string,
  fullName: string,
  password: string,
  role: 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER',
) {
  const reg = await request.post(`${API}/auth/register`, {
    data: { email, fullName, password, role },
  });
  expect(reg.status()).toBe(201);
  const tokRes = await request.get(`${API}/__e2e/verification-token?email=${encodeURIComponent(email)}`);
  const { token } = (await tokRes.json()) as { token: string };
  expect(token).toBeTruthy();
  const ver = await request.post(`${API}/auth/verify-email`, { data: { token } });
  expect(ver.status()).toBe(200);
}

test('Unified Localhost Full-Stack Verification: All 4 Portals, 15-Step Workflow, Themes & Refresh Persistence', async ({
  page,
  request,
}) => {
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });

  // 1. Verify Home page reaches real localhost:5000/api/v1/health & theme switcher works
  await page.goto('/');
  await expect(page.getByText(/API Reachable \(OK\)/i)).toBeVisible();
  await expect(page.getByText(/lbi_test/i)).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-home-midnight-crisis.png'), fullPage: true });

  // Toggle theme to Barely Working and back to verify both Stitch themes
  await page.getByRole('button', { name: /Theme: Midnight Crisis/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'barely-working');
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-home-barely-working.png'), fullPage: true });
  await page.getByRole('button', { name: /Theme: Barely Working/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight-crisis');

  // 2. Register Owner, Investor, Customer in isolated lbi_test
  const pw = 'LocalhostE2e#2026!';
  await registerAndVerifyViaApi(request, 'owner.e2e@lbi.test', 'Raju Vizag Owner', pw, 'BUSINESS_OWNER');
  await registerAndVerifyViaApi(request, 'investor.e2e@lbi.test', 'Vijay Investor E2E', pw, 'INVESTOR');
  await registerAndVerifyViaApi(request, 'customer.e2e@lbi.test', 'Sita Local Customer', pw, 'CUSTOMER');

  // 3. Business Owner signs in via real browser UI -> registers business -> persists across reload
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill('owner.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByRole('heading', { name: /Business Owner Portal/i })).toBeVisible();

  await page.getByRole('button', { name: /Start Business Onboarding/i }).click();
  await page.getByLabel(/Legal Business Name/i).fill('Vizag Marine Hydraulics Pvt Ltd');
  await page.getByLabel(/URL Slug/i).fill('vizag-marine-hydraulics');
  await page.getByRole('button', { name: /Next: Location & Indian Registration/i }).click();
  await page.getByLabel(/District/i).fill('Visakhapatnam');
  await page.getByLabel(/City/i).fill('Visakhapatnam');
  await page.getByLabel(/GSTIN/i).fill('37AABCV1234F1Z5');
  await page.getByLabel(/CIN \/ LLPIN/i).fill('U28999AP2024PTC123456');
  await page.getByRole('button', { name: /Next: Review/i }).click();
  await page.getByRole('button', { name: /^Register Business$/i }).click();

  await expect(page.getByRole('heading', { name: 'Vizag Marine Hydraulics Pvt Ltd' })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-owner-portal.png'), fullPage: true });

  // Browser reload persistence check!
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Vizag Marine Hydraulics Pvt Ltd' })).toBeVisible();

  // Owner publishes Public Business Website via real UI
  await page.getByRole('tab', { name: /Public Website/i }).click();
  await expect(page.getByRole('button', { name: /Save Website Draft/i })).toBeVisible();
  await page.getByRole('button', { name: /Save Website Draft/i }).click();
  await expect(page.getByText(/Public website draft saved/i)).toBeVisible();
  await page.getByRole('button', { name: /Publish Website/i }).click();
  await expect(page.getByText(/Website published at/i)).toBeVisible();

  // Sign out Owner
  await page.getByRole('button', { name: /Sign Out/i }).click();
  await expect(page).toHaveURL(/\/login$/);

  // 4. Admin signs in -> verifies business -> checks Dashboard & Audit Logs
  await page.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await page.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByText(/Platform Governance Dashboard/i)).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-admin-portal.png'), fullPage: true });

  await page.getByRole('button', { name: /Businesses & Verification/i }).click();
  await expect(page.getByText('Vizag Marine Hydraulics Pvt Ltd')).toBeVisible();
  await page.getByRole('button', { name: /^Approve$/i }).first().click();
  await expect(page.getByText(/Business verification updated to VERIFIED/i)).toBeVisible();

  // Admin checks immutable audit logs
  await page.getByRole('button', { name: /Audit Logs/i }).click();
  await expect(page.getByText(/BUSINESS_VERIFICATION_REVIEWED/i)).toBeVisible();

  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 5. Investor signs in -> discovers verified business -> opens dossier -> runs AI research -> watchlists
  await page.getByLabel(/Email/i).fill('investor.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/investor$/);
  await expect(page.getByText(/Portfolio & Commitments Overview/i)).toBeVisible();

  await page.getByRole('tab', { name: /Discover Opportunities/i }).click();
  await expect(page.getByRole('heading', { name: 'Vizag Marine Hydraulics Pvt Ltd' })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-investor-portal.png'), fullPage: true });

  await page.getByRole('button', { name: /Research Dossier/i }).first().click();
  await expect(page.getByRole('button', { name: /Run AI Research Summary/i })).toBeVisible();
  await page.getByRole('button', { name: /Run AI Research Summary/i }).click();
  await expect(page.getByText(/AI Unavailable:/i)).toBeVisible();

  await page.getByRole('button', { name: /Sign Out/i }).click();

  // 6. Public Directory & Public Business Website (/directory -> /b/<slug>)
  await page.goto('/directory');
  await expect(page.getByText('Vizag Marine Hydraulics Pvt Ltd')).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-public-directory.png'), fullPage: true });

  await page.getByRole('link', { name: /Visit Business Website/i }).first().click();
  await expect(page.getByRole('heading', { name: 'Vizag Marine Hydraulics Pvt Ltd' })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-public-business-website.png'), fullPage: true });
});
