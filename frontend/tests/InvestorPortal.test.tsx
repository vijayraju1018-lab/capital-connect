import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';

const INVESTOR_STATE = {
  status: 'authenticated' as const,
  accessToken: 'inv-jwt',
  sessionId: 'sess-inv',
  permissions: [
    'auth:profile:read:own',
    'investor:profile:read:own',
    'investor:profile:write:own',
    'investor:discovery:read',
    'investor:research:manage:own',
    'investor:ai:use:own',
    'investor:portfolio:read:own',
  ],
  user: {
    id: 'u-inv',
    email: 'investor@lbi.test',
    fullName: 'Vijay Investor',
    role: 'INVESTOR' as const,
    status: 'ACTIVE' as const,
    emailVerified: true,
    createdAt: '2026-12-18T00:00:00.000Z',
  },
};

const ok = (data: unknown) =>
  new Response(JSON.stringify({ status: 'ok', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('Phase 4 Investor Portal UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads portfolio overview, discovers verified business, opens research dossier, and displays AI unavailable state', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('/investor/portfolio')) {
        return ok({
          summary: {
            totalInterests: 1,
            totalIndicativeCommitmentPaise: 50000000,
            acceptedIndicativeCommitmentPaise: 50000000,
            watchlistCount: 1,
            openDueDiligenceTasks: 2,
            savedComparisonsCount: 0,
            mode: 'NON_BINDING_INDICATIVE_ONLY',
          },
          interests: [],
          legalNotice: 'Non-binding indicative expressions only.',
        });
      }
      if (u.includes('/investor/onboarding-status')) {
        return ok({
          steps: {
            profileCompleted: true,
            preferencesCompleted: true,
            financialSuitabilityDeclared: false,
            kycSubmitted: false,
            kycStatus: 'NOT_STARTED',
            agreementsAcceptedCount: 1,
          },
          verificationNotice: 'Manual review only.',
        });
      }
      if (u.includes('/investor/watchlist')) return ok({ watchlist: [] });
      if (u.includes('/investor/comparisons')) return ok({ comparisons: [] });
      if (u.includes('/investor/opportunities/biz-99/ai-research')) {
        return ok({
          businessId: 'biz-99',
          legalName: 'Vizag Turbine Works',
          reportingPeriod: 'FY2026-27',
          deterministicFacts: { findings: [], dataGaps: ['No records'] },
          dueDiligenceQuestions: ['Request audited statements.'],
          ai: { available: false, reason: 'AI provider is not configured on the server.' },
          disclaimer: 'Not investment advice.',
        });
      }
      if (u.includes('/investor/opportunities/biz-99/dossier')) {
        return ok({
          business: {
            id: 'biz-99',
            legalName: 'Vizag Turbine Works',
            slug: 'vizag-turbine',
            categoryName: 'Mechanical Fabrication',
            entityType: 'PRIVATE_LIMITED',
            state: 'Andhra Pradesh',
            district: 'Visakhapatnam',
            city: 'Visakhapatnam',
            isIndustrial: true,
            visibilityTier: 'INVESTOR_DISCLOSED',
            verificationStatus: 'VERIFIED',
          },
          profile: null,
          financialPerformance: {
            financialYear: 'FY2026-27',
            currency: 'INR',
            months: [],
            totals: {
              revenuePaise: 2500000,
              grossProfitPaise: 1500000,
              netProfitPaise: 1000000,
              netCashFlowPaise: 900000,
            },
            receivablesPaise: 0,
            payablesPaise: 0,
          },
          operationalIndicators: {
            lowStockAlerts: 0,
            totalProjects: 1,
            overBudgetProjects: 0,
            totalProductionOrders: 1,
          },
          authorizedDocuments: [],
          myDueDiligenceNotes: [],
        });
      }
      if (u.includes('/investor/opportunities')) {
        return ok({
          opportunities: [
            {
              id: 'biz-99',
              legalName: 'Vizag Turbine Works',
              slug: 'vizag-turbine',
              categoryName: 'Mechanical Fabrication',
              entityType: 'PRIVATE_LIMITED',
              state: 'Andhra Pradesh',
              district: 'Visakhapatnam',
              city: 'Visakhapatnam',
              isIndustrial: true,
              visibilityTier: 'INVESTOR_DISCLOSED',
            },
          ],
        });
      }
      return ok({});
    });

    render(
      <MemoryRouter initialEntries={['/investor']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh initialState={INVESTOR_STATE}>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Portfolio & Commitments Overview/i)).toBeVisible();
    });

    await user.click(screen.getByRole('tab', { name: /Discover Opportunities/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Vizag Turbine Works' })).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: /Research Dossier/i }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Run AI Research Summary/i })).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: /Run AI Research Summary/i }));
    await waitFor(() => {
      expect(screen.getByText(/AI Unavailable:/i)).toBeVisible();
    });
  });
});
