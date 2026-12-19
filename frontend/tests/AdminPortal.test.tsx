import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';

describe('Phase 5 Admin Portal UI & Permission-Aware Navigation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('loads database-backed admin KPIs and displays advisory-only AI unavailable fallback', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              kpis: {
                totalUsers: 18,
                businessOwners: 6,
                investors: 5,
                customers: 5,
                adminUsers: 2,
                registeredBusinesses: 4,
                verifiedBusinesses: 3,
                pendingBusinessVerifications: 1,
                pendingInvestorVerifications: 2,
                activeOpportunities: 2,
                pendingOpportunityReviews: 1,
                investorEnquiries: 7,
                openSupportTickets: 3,
                openComplianceCases: 1,
              },
              verificationWorkload: {
                businessPending: 1,
                businessUnderReview: 0,
                businessActionRequired: 0,
                investorPending: 2,
                investorUnderReview: 0,
                investorActionRequired: 0,
                opportunitiesPending: 1,
              },
              platformGrowthMonthly: [{ month: '2026-12', users: 18, businesses: 4 }],
              recentActivity: [
                {
                  id: 'act-1',
                  action: 'BUSINESS_VERIFICATION_REVIEWED',
                  adminRole: 'ADMIN',
                  targetType: 'Business',
                  targetId: 'biz-1',
                  reason: 'Manual verification completed',
                  createdAt: '2026-12-18T10:00:00.000Z',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              mode: 'PLATFORM_SUMMARY',
              aiStatus: 'UNAVAILABLE',
              provider: null,
              model: null,
              advisoryOnly: true,
              autonomousActionsPermitted: false,
              disclaimer: 'Advisory administrative analysis only.',
              deterministicFindings: ['Platform currently holds 18 registered users.'],
              dataGaps: [],
              narrative: null,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <ThemeProvider>
          <AuthProvider
            skipInitialRefresh
            initialState={{
              status: 'authenticated',
              accessToken: 'admin-jwt-token',
              sessionId: 'sess-admin',
              permissions: [
                'admin:dashboard:read',
                'admin:users:read',
                'admin:business:read',
                'admin:investor:read',
                'admin:ai:use',
                'admin:audit:read',
              ],
              user: {
                id: 'u-admin',
                email: 'admin@lbi.test',
                fullName: 'Governance Admin',
                role: 'ADMIN',
                status: 'ACTIVE',
                emailVerified: true,
                createdAt: '2026-12-18T00:00:00.000Z',
              },
            }}
          >
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('18')).toBeVisible();
    });
    expect(screen.getByText(/BUSINESS_VERIFICATION_REVIEWED/i)).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Admin AI Analyst/i }));
    await user.click(screen.getByRole('button', { name: /Run Admin Analysis/i }));

    await waitFor(() => {
      expect(screen.getByText(/AI Status: UNAVAILABLE/i)).toBeVisible();
    });
    expect(screen.getByText(/Platform currently holds 18 registered users/i)).toBeVisible();
  });

  it('scopes Admin Sidebar navigation to permissions granted to SUPPORT_ADMIN', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'ok',
          data: {
            kpis: {
              totalUsers: 5,
              businessOwners: 1,
              investors: 1,
              customers: 2,
              adminUsers: 1,
              registeredBusinesses: 1,
              verifiedBusinesses: 0,
              pendingBusinessVerifications: 1,
              pendingInvestorVerifications: 0,
              activeOpportunities: 0,
              pendingOpportunityReviews: 0,
              investorEnquiries: 0,
              openSupportTickets: 1,
              openComplianceCases: 0,
            },
            verificationWorkload: {
              businessPending: 1,
              businessUnderReview: 0,
              businessActionRequired: 0,
              investorPending: 0,
              investorUnderReview: 0,
              investorActionRequired: 0,
              opportunitiesPending: 0,
            },
            platformGrowthMonthly: [],
            recentActivity: [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <ThemeProvider>
          <AuthProvider
            skipInitialRefresh
            initialState={{
              status: 'authenticated',
              accessToken: 'support-jwt-token',
              sessionId: 'sess-support',
              permissions: [
                'admin:dashboard:read',
                'admin:users:read',
                'admin:support:manage',
                'admin:audit:read',
              ],
              user: {
                id: 'u-support',
                email: 'support@lbi.test',
                fullName: 'Support Officer',
                role: 'SUPPORT_ADMIN',
                status: 'ACTIVE',
                emailVerified: true,
                createdAt: '2026-12-18T00:00:00.000Z',
              },
            }}
          >
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Support Tickets/i })).toBeVisible();
    });
    expect(screen.queryByRole('button', { name: /Platform Settings/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Opportunity Governance/i })).toBeNull();
  });

  it('parses authoritative root backend nested error envelope and exposes business suspend governance controls', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              kpis: {
                totalUsers: 4,
                businessOwners: 1,
                investors: 1,
                customers: 1,
                adminUsers: 1,
                registeredBusinesses: 1,
                verifiedBusinesses: 1,
                pendingBusinessVerifications: 0,
                pendingInvestorVerifications: 0,
                activeOpportunities: 1,
                pendingOpportunityReviews: 0,
                investorEnquiries: 0,
                openSupportTickets: 0,
                openComplianceCases: 0,
              },
              verificationWorkload: {
                businessPending: 0,
                businessUnderReview: 0,
                businessActionRequired: 0,
                investorPending: 0,
                investorUnderReview: 0,
                investorActionRequired: 0,
                opportunitiesPending: 0,
              },
              platformGrowthMonthly: [],
              recentActivity: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              businesses: [
                {
                  id: 'biz-99',
                  ownerUserId: 'u-owner',
                  legalName: 'Krishna Precision Gears Pvt Ltd',
                  categoryName: 'Precision CNC Machining',
                  entityType: 'private_limited',
                  state: 'Andhra Pradesh',
                  district: 'NTR',
                  city: 'Vijayawada',
                  status: 'ACTIVE',
                  visibilityTier: 'INVESTOR_DISCLOSED',
                  verificationStatus: 'VERIFIED',
                  createdAt: '2026-12-18T00:00:00.000Z',
                },
              ],
              pagination: { total: 1, page: 1, totalPages: 1 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: false,
            error: {
              code: 'FORBIDDEN_PERMISSION',
              message: 'Custom backend nested error verified',
            },
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <ThemeProvider>
          <AuthProvider
            skipInitialRefresh
            initialState={{
              status: 'authenticated',
              accessToken: 'super-admin-token',
              sessionId: 'sess-sa',
              permissions: [
                'admin:dashboard:read',
                'admin:business:read',
                'admin:business:verify',
                'admin:business:manage',
              ],
              user: {
                id: 'u-sa',
                email: 'sa@lbi.test',
                fullName: 'Super Admin',
                role: 'SUPER_ADMIN',
                status: 'ACTIVE',
                emailVerified: true,
                createdAt: '2026-12-18T00:00:00.000Z',
              },
            }}
          >
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /Businesses & Verification/i }));
    await waitFor(() => {
      expect(screen.getByText(/Krishna Precision Gears Pvt Ltd/i)).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: /^Suspend$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Custom backend nested error verified/i)).toBeVisible();
    });
  });
});
