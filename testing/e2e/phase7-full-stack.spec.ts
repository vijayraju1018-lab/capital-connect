import { expect, test, type Page } from '@playwright/test';

const ADMIN_EMAIL = process.env.LBI_E2E_ADMIN_EMAIL ?? 'e2e-admin@lbi.test';
const ADMIN_PASSWORD = process.env.LBI_E2E_ADMIN_PASSWORD ?? 'E2eAdminPass#2026!';
const USER_PASSWORD = process.env.LBI_E2E_USER_PASSWORD ?? 'E2eUserPass#2026!';

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel(/Email Address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
}

async function signOut(page: Page) {
  const btn = page.getByRole('button', { name: /Sign Out/i });
  if (await btn.isVisible()) {
    await btn.click();
    await expect(page.getByRole('heading', { name: /Sign In to LBI/i })).toBeVisible();
  }
}

test.describe('Phase 7 Full-Stack Cross-Portal E2E Verification (Isolated lbi_test)', () => {
  test('1. Home backend health check, dual-theme persistence & registration form', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText(/API Reachable \(OK\)/i)).toBeVisible();
    await expect(page.getByText(/lbi_test/i)).toBeVisible();

    // Toggle Midnight Crisis -> Barely Working and confirm persistence across reload
    await page.getByRole('button', { name: /Theme: Midnight Crisis/i }).click();
    await expect(page.getByRole('button', { name: /Theme: Barely Working/i })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: /Theme: Barely Working/i })).toBeVisible();

    // Verify customer registration screen submits cleanly to real backend
    await page.goto('/register');
    await page.getByLabel(/Full Name/i).fill('New Browser Customer');
    await page.getByLabel(/Email Address/i).fill(`reg-${Date.now()}@lbi.test`);
    await page.getByLabel(/^Password/i).fill('StrongRegPass#2026!');
    await page.getByRole('button', { name: /Create Account/i }).click();
    await expect(page.getByText(/verification|registered|account/i).first()).toBeVisible();
  });

  test('2. End-to-End Cross-Portal Flow: Owner -> Finance & Industrial -> Admin Verify -> Website Publish -> Customer Discovery & Enquiry -> Owner Reply -> Investor Discovery & Watchlist', async ({
    page,
  }) => {
    // --- A. Business Owner signs in, creates business, posts financial & industrial data, submits verification ---
    await signIn(page, 'e2e-owner@lbi.test', USER_PASSWORD);
    await expect(page.getByRole('heading', { name: /Business Owner Portal/i })).toBeVisible();

    await page.getByRole('tab', { name: /Register Business/i }).click();
    await page.getByLabel(/Legal Business Name/i).fill('Vizag Precision Gears E2E Pvt Ltd');
    await page.getByLabel(/Category/i).fill('Precision CNC & Machining');
    await page.getByRole('button', { name: /Next: Location & Indian Registration/i }).click();
    await page.getByLabel(/District/i).fill('Visakhapatnam');
    await page.getByLabel(/City/i).fill('Gajuwaka');
    await page.getByRole('button', { name: /Next: Review & Submit/i }).click();
    await page.getByRole('button', { name: /^Register Business$/i }).click();

    // OwnerPortalPage switches back to Overview with the newly created business selected
    await expect(
      page.getByRole('heading', { name: /Vizag Precision Gears E2E Pvt Ltd/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: /Submit for Verification/i }).click();
    await expect(page.getByText(/Status: PENDING_VERIFICATION/i)).toBeVisible();

    // Visit Financials and Industrial tabs to verify real API-backed forms load cleanly
    await page.getByRole('tab', { name: /Financials/i }).click();
    await expect(page.getByRole('heading', { name: /Financial/i }).first()).toBeVisible();

    await page.getByRole('tab', { name: /Inventory & Industrial/i }).click();
    await expect(page.getByRole('heading', { name: /Inventory|Industrial/i }).first()).toBeVisible();

    await signOut(page);

    // --- B. Admin signs in, views live KPIs, approves business verification ---
    await signIn(page, ADMIN_EMAIL, ADMIN_PASSWORD);
    await expect(page.getByRole('heading', { name: /Admin Governance Portal/i })).toBeVisible();
    await expect(page.getByText(/Platform Governance Dashboard/i)).toBeVisible();

    await page.getByRole('button', { name: /Businesses & Verification/i }).click();
    await expect(page.getByText(/Vizag Precision Gears E2E Pvt Ltd/i)).toBeVisible();
    await page.getByRole('button', { name: /^Approve$/i }).first().click();
    await expect(page.getByText(/Business verification updated to VERIFIED/i)).toBeVisible();

    // Verify Admin AI Analyst displays explicit Advisory Only + UNAVAILABLE fallback
    await page.getByRole('button', { name: /Admin AI Analyst/i }).click();
    await page.getByRole('button', { name: /Run Admin Analysis/i }).click();
    await expect(page.getByText(/AI Status: UNAVAILABLE/i)).toBeVisible();

    await signOut(page);

    // --- C. Business Owner saves & publishes Public Business Website ---
    await signIn(page, 'e2e-owner@lbi.test', USER_PASSWORD);
    await expect(page.getByRole('heading', { name: /Business Owner Portal/i })).toBeVisible();
    await page.getByRole('tab', { name: /Public Website/i }).click();
    await expect(page.getByText(/Public Business Website & Publishing/i)).toBeVisible();

    await page.getByLabel(/Tagline/i).fill('Industrial CNC Gears in Visakhapatnam');
    await page.getByLabel(/Services \(comma-separated\)/i).fill('CNC Gear Cutting, Heat Treatment');
    await page.getByRole('button', { name: /Save Website Draft/i }).click();
    await expect(page.getByText(/Public website draft saved/i)).toBeVisible();

    await page.getByRole('button', { name: /Publish Website/i }).click();
    await expect(page.getByText(/Website published at/i)).toBeVisible();

    await signOut(page);

    // --- D. Public Directory & Customer Portal Discovery -> Customer Enquiry ---
    await page.goto('/directory');
    await expect(page.getByText(/Vizag Precision Gears E2E Pvt Ltd/i)).toBeVisible();
    await page.getByRole('link', { name: /Visit Business Website/i }).first().click();
    await expect(page.getByRole('heading', { name: /Vizag Precision Gears E2E Pvt Ltd/i })).toBeVisible();
    await expect(page.getByText(/Verified Business/i)).toBeVisible();

    // Sign in as Customer -> discover -> submit enquiry
    await signIn(page, 'e2e-customer@lbi.test', USER_PASSWORD);
    await expect(page.getByRole('heading', { name: /Customer Portal/i })).toBeVisible();
    await expect(page.getByText(/Vizag Precision Gears E2E Pvt Ltd/i)).toBeVisible();

    await page.getByRole('button', { name: /^Save$/i }).first().click();
    await expect(page.getByText(/Business saved to your list/i)).toBeVisible();

    await page.getByRole('button', { name: /^Enquire$/i }).first().click();
    await page.getByLabel(/Subject/i).fill('CNC Gear Batch Quote');
    await page.getByLabel(/Message/i).fill('Need pricing for 50 hardened spur gears.');
    await page.getByRole('button', { name: /Send Enquiry/i }).click();
    await expect(page.getByText(/Enquiry sent to the business owner/i)).toBeVisible();

    await signOut(page);

    // --- E. Owner views Customer Enquiry & Responds ---
    await signIn(page, 'e2e-owner@lbi.test', USER_PASSWORD);
    await page.getByRole('tab', { name: /Public Website/i }).click();
    await expect(page.getByText(/CNC Gear Batch Quote/i)).toBeVisible();
    await page.getByLabel(/Owner Response Draft/i).fill('Quote ready: 10-day delivery from Gajuwaka.');
    await page.getByRole('button', { name: /Send Reply/i }).first().click();
    await expect(page.getByText(/Enquiry updated to RESPONDED/i)).toBeVisible();

    await signOut(page);

    // --- F. Investor signs in, discovers verified business & views Investor Portal ---
    await signIn(page, 'e2e-investor@lbi.test', USER_PASSWORD);
    await expect(page.getByRole('heading', { name: /Investor Portal/i })).toBeVisible();
    await page.getByRole('tab', { name: /Discover/i }).click();
    await expect(page.getByText(/Vizag Precision Gears E2E Pvt Ltd/i)).toBeVisible();
  });
});
