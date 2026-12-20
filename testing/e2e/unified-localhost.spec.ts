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
  const regJson = (await reg.json()) as {
    data?: { verificationRequired?: boolean; user?: { status?: string } };
  };
  if (regJson.data?.verificationRequired) {
    const tokRes = await request.get(`${API}/__e2e/verification-token?email=${encodeURIComponent(email)}`);
    const { token } = (await tokRes.json()) as { token: string };
    expect(token).toBeTruthy();
    const ver = await request.post(`${API}/auth/verify-email`, { data: { token } });
    expect(ver.status()).toBe(200);
  } else {
    expect(regJson.data?.user?.status).toBe('ACTIVE');
  }
}

test('Unified Localhost Complete 15-Step Cross-Portal Workflow, Stitch Themes & Reload Persistence', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await fs.mkdir(SCREENSHOT_DIR, { recursive: true });

  // Verify Home reaches real localhost:5000/api/v1/health & both Stitch themes switch cleanly
  await page.goto('/');
  await expect(page.getByText(/API Reachable \(OK\)/i)).toBeVisible();
  await expect(page.getByText(/lbi_test/i)).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-home-midnight-crisis.png'), fullPage: true });

  await page.getByRole('button', { name: /Theme: Midnight Crisis/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'barely-working');
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '02-home-barely-working.png'), fullPage: true });
  await page.getByRole('button', { name: /Theme: Barely Working/i }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'midnight-crisis');

  // Step 1: Owner, Investor, Customer register & verify email
  const pw = 'LocalhostE2e#2026!';
  await registerAndVerifyViaApi(request, 'owner.e2e@lbi.test', 'Raju Vizag Owner', pw, 'BUSINESS_OWNER');
  await registerAndVerifyViaApi(request, 'investor.e2e@lbi.test', 'Vijay Investor E2E', pw, 'INVESTOR');
  await registerAndVerifyViaApi(request, 'customer.e2e@lbi.test', 'Sita Local Customer', pw, 'CUSTOMER');

  // Step 2: Owner signs in (confirming ZERO visible DEMO LOGIN buttons) & registers 2 businesses
  await page.goto('/login');
  await expect(page.getByTestId('demo-login-section')).toHaveCount(0);
  await page.getByLabel(/Email/i).fill('owner.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/owner$/);

  async function onboardBizInUi(name: string, slug: string, city: string, gstin: string, cin: string) {
    await page.getByRole('tab', { name: /Register Business/i }).click();
    await page.getByLabel(/Legal Business Name/i).fill(name);
    await page.getByLabel(/URL Slug/i).fill(slug);
    await page.getByRole('button', { name: /Next: Location & Indian Registration/i }).click();
    await page.getByLabel(/District/i).fill(city);
    await page.getByLabel(/City/i).fill(city);
    await page.getByLabel(/GSTIN/i).fill(gstin);
    await page.getByLabel(/CIN \/ LLPIN/i).fill(cin);
    await page.getByRole('button', { name: /Next: Review/i }).click();
    await page.getByRole('button', { name: /^Register Business$/i }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }

  await onboardBizInUi(
    'Vizag Marine Hydraulics Pvt Ltd',
    'vizag-marine-hydraulics',
    'Visakhapatnam',
    '37AABCV1234F1Z5',
    'U28999AP2024PTC123456',
  );
  await onboardBizInUi(
    'Guntur CNC Forgings Pvt Ltd',
    'guntur-cnc-forgings',
    'Guntur',
    '37AABCG5678G1Z9',
    'U28999AP2024PTC654321',
  );
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-owner-portal.png'), fullPage: true });

  // Verify database persistence after full browser refresh
  await page.reload();
  await expect(page.getByRole('heading', { name: /Guntur CNC Forgings Pvt Ltd|Vizag Marine Hydraulics Pvt Ltd/i })).toBeVisible();

  // Publish Public Business Website for active business
  await page.getByRole('tab', { name: /Public Website/i }).click();
  await page.getByRole('button', { name: /Save Website Draft/i }).click();
  await expect(page.getByText(/Public website draft saved/i)).toBeVisible();
  await page.getByRole('button', { name: /Publish Website/i }).click();
  await expect(page.getByText(/Website published at/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 3: Admin signs in and verifies both businesses
  await page.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await page.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-admin-portal.png'), fullPage: true });

  await page.getByRole('button', { name: /Businesses & Verification/i }).click();
  await expect(page.getByText('Vizag Marine Hydraulics Pvt Ltd')).toBeVisible();
  await expect(page.getByText('Guntur CNC Forgings Pvt Ltd')).toBeVisible();
  await page.getByRole('button', { name: /^Approve$/i }).nth(0).click();
  await expect(page.getByText(/Business verification updated to VERIFIED/i)).toBeVisible();
  await page.getByRole('button', { name: /^Approve$/i }).nth(1).click();
  await expect(page.getByText(/Business verification updated to VERIFIED/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 4: Owner submits an Investment Opportunity & enables Investor Disclosure
  await page.getByLabel(/Email/i).fill('owner.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/owner$/);

  await page.getByRole('tab', { name: /Investor & Settings/i }).click();
  await page.getByRole('button', { name: /Enable Investor Financial Disclosure/i }).click();
  await expect(page.getByText(/Investor profile & financial summary disclosure enabled/i)).toBeVisible();

  await page.getByLabel(/Opportunity Title/i).fill('CNC Marine Expansion Line');
  await page.getByLabel(/^Summary$/i).fill('Expand CNC machining capacity for Andhra Pradesh marine hydraulic orders.');
  await page.getByLabel(/Funding Purpose/i).fill('Purchase 5-axis CNC lathe');
  await page.getByRole('button', { name: /Submit Opportunity for Admin Approval/i }).click();
  await expect(page.getByText(/Investment opportunity submitted for administrative approval/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 5: Admin approves the Opportunity
  await page.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await page.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/admin$/);

  await page.getByRole('button', { name: /Opportunity Governance/i }).click();
  await expect(page.getByText('CNC Marine Expansion Line')).toBeVisible();
  await page.getByRole('button', { name: /^Publish$/i }).first().click();
  await expect(page.getByText(/Opportunity updated to PUBLISHED/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 6: Investor registers profile + submits KYC -> Admin approves KYC
  await page.getByLabel(/Email/i).fill('investor.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/investor$/);

  await page.getByRole('tab', { name: /Profile & KYC/i }).click();
  await page.getByLabel(/Display \/ Organization Name/i).fill('Vijay Industrial Ventures');
  await page.getByRole('button', { name: /Save Investor Profile/i }).click();
  await expect(page.getByText(/Investor profile updated/i)).toBeVisible();

  await page.getByLabel(/Indian PAN Number/i).fill('ABCDE5678K');
  await page.getByRole('button', { name: /Submit KYC for Verification/i }).click();
  await expect(page.getByText(/Investor KYC submitted/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  await page.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await page.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await page.getByRole('button', { name: /Investors & KYC/i }).click();
  await page.getByRole('button', { name: /Approve KYC/i }).first().click();
  await expect(page.getByText(/Investor KYC updated to VERIFIED/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Steps 7, 8, 9, 10, 11: Investor discovers businesses, watchlists both, compares, generates AI research, submits non-binding EOI
  await page.getByLabel(/Email/i).fill('investor.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await expect(page).toHaveURL(/\/investor$/);

  await page.getByRole('tab', { name: /Discover Opportunities/i }).click();
  await expect(page.getByRole('heading', { name: 'Vizag Marine Hydraulics Pvt Ltd' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Guntur CNC Forgings Pvt Ltd' })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-investor-portal.png'), fullPage: true });

  // Step 9: Add both businesses to Watchlist
  await page.getByRole('button', { name: /^Watchlist$/i }).nth(0).click();
  await expect(page.getByText(/Added business to Shortlist watchlist/i)).toBeVisible();
  await page.getByRole('button', { name: /^Watchlist$/i }).nth(1).click();

  // Step 8: Compare both watchlisted businesses side-by-side
  await page.getByRole('tab', { name: /Watchlists & Compare/i }).click();
  await page.locator('input[type="checkbox"]').nth(0).check();
  await page.locator('input[type="checkbox"]').nth(1).check();
  await page.getByRole('button', { name: /Compare Selected \(2\)/i }).click();
  await expect(page.getByText(/Side-by-side comparison saved/i)).toBeVisible();
  await expect(page.getByText(/Saved Comparison History/i)).toBeVisible();

  // Steps 10 & 11: Open Research Dossier -> AI Research -> Submit Non-Binding EOI
  await page.getByRole('tab', { name: /Discover Opportunities/i }).click();
  await page.getByRole('button', { name: /Research Dossier/i }).first().click();
  await page.getByRole('button', { name: /Run AI Research Summary/i }).click();
  await expect(page.getByText(/AI Unavailable:/i)).toBeVisible();

  await page.getByLabel(/Message to Business Owner/i).fill('Requesting FY2025-26 ledger review & Vizag plant visit.');
  await page.getByRole('button', { name: /Submit Non-Binding Interest/i }).click();
  await expect(page.getByText(/Non-binding expression of interest submitted/i)).toBeVisible();

  // Verify Investor Virtual Market (Paper Trade) & Unified Master AI Workspace live in browser
  await page.getByRole('tab', { name: /Virtual Market \(Paper Trade\)/i }).click();
  await expect(page.getByText(/PAPER TRADE \/ VIRTUAL INVESTMENT — SIMULATED ONLY/i).first()).toBeVisible();
  await page.getByRole('button', { name: /Execute Simulated BUY Order/i }).click();
  await expect(page.getByText(/Simulated BUY executed/i)).toBeVisible();

  await page.getByRole('tab', { name: /Master AI Workspace/i }).click();
  await page.getByRole('button', { name: /Run Multi-Agent Analysis/i }).click();
  await expect(page.getByText(/Specialist Agent Execution Trace/i)).toBeVisible();

  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 12: Owner receives & accepts investor interest
  await page.getByLabel(/Email/i).fill('owner.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await page.getByRole('tab', { name: /Investor & Settings/i }).click();
  await expect(page.getByText(/EXPRESSION_OF_INTEREST/i)).toBeVisible();
  await page.getByRole('button', { name: /^Accept$/i }).first().click();
  await expect(page.getByText(/Investor interest marked ACCEPTED/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 13: Admin reviews immutable audit trail
  await page.getByLabel(/Email/i).fill(ADMIN_EMAIL);
  await page.getByLabel(/Password/i).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await page.getByRole('button', { name: /Audit Logs/i }).click();
  await expect(page.getByText(/BUSINESS_VERIFICATION_REVIEWED/i).first()).toBeVisible();
  await expect(page.getByText(/OPPORTUNITY_REVIEWED/i).first()).toBeVisible();
  await expect(page.getByText(/INVESTOR_KYC_REVIEWED/i).first()).toBeVisible();
  await page.getByRole('button', { name: /Sign Out/i }).click();

  // Step 14: Customer discovers business on Public Directory -> visits Public Business Website -> submits enquiry
  await page.goto('/directory');
  await expect(page.getByRole('link', { name: /Visit Business Website/i }).first()).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-public-directory.png'), fullPage: true });

  await page.getByRole('link', { name: /Visit Business Website/i }).first().click();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-public-business-website.png'), fullPage: true });
  await page.getByRole('button', { name: /^Contact$/i }).click();
  await page.getByLabel(/Your Name/i).fill('Sita Local Customer');
  await page.getByLabel(/Email/i).fill('customer.e2e@lbi.test');
  await page.getByLabel(/Subject/i).fill('Industrial Hydraulic Cylinder Quote');
  await page.getByLabel(/Message/i).fill('Please share pricing and delivery timeline for 10 hydraulic cylinders.');
  await page.getByRole('button', { name: /Submit Enquiry/i }).click();
  await expect(page.getByText(/sent to the business owner/i)).toBeVisible();

  // Step 15: Owner receives the Customer Enquiry in Public Website inbox
  await page.goto('/login');
  await page.getByLabel(/Email/i).fill('owner.e2e@lbi.test');
  await page.getByLabel(/Password/i).fill(pw);
  await page.getByRole('button', { name: /^Sign In$/i }).click();
  await page.getByRole('tab', { name: /Public Website/i }).click();
  await expect(page.getByText(/Industrial Hydraulic Cylinder Quote/i)).toBeVisible();
});
