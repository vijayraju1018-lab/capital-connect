import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';

const OWNER_STATE = {
  status: 'authenticated' as const,
  accessToken: 'owner-jwt',
  sessionId: 'sess-owner',
  permissions: [
    'auth:profile:read:own',
    'business:workspace:read:own',
    'business:workspace:write:own',
    'business:finance:read:own',
    'business:finance:write:own',
    'business:analytics:read:own',
    'business:ai:use:own',
  ],
  user: {
    id: 'u-owner',
    email: 'owner@lbi.test',
    fullName: 'Ramesh Owner',
    role: 'BUSINESS_OWNER' as const,
    status: 'ACTIVE' as const,
    emailVerified: true,
    createdAt: '2026-12-18T00:00:00.000Z',
  },
};

function okJson(data: unknown) {
  return new Response(JSON.stringify({ status: 'ok', data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 3 Business Owner Portal UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads persisted business overview, switches to BI Analytics & AI, and shows clear AI unavailable state', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input);
      if (u.includes('/api/v1/business-owner/businesses?')) {
        return okJson({
          businesses: [
            {
              id: 'biz-1',
              legalName: 'Godavari Precision Works',
              slug: 'godavari-precision',
              categoryName: 'Mechanical Fabrication',
              state: 'Andhra Pradesh',
              district: 'Visakhapatnam',
              city: 'Visakhapatnam',
              isIndustrial: true,
              status: 'DRAFT',
              visibilityTier: 'OWNER_PRIVATE',
            },
          ],
        });
      }
      if (u.includes('/financials/dashboard')) {
        return okJson({
          period: 'FY2026-27',
          currency: 'INR',
          months: [
            {
              month: '2026-04',
              revenuePaise: 500000,
              cogsPaise: 200000,
              expensePaise: 50000,
              grossProfitPaise: 300000,
              netProfitPaise: 250000,
              cashInPaise: 500000,
              cashOutPaise: 250000,
              netCashFlowPaise: 250000,
            },
          ],
          totals: {
            revenuePaise: 500000,
            cogsPaise: 200000,
            expensePaise: 50000,
            grossProfitPaise: 300000,
            netProfitPaise: 250000,
            cashInPaise: 500000,
            cashOutPaise: 250000,
            netCashFlowPaise: 250000,
          },
          receivablesPaise: 0,
          payablesPaise: 0,
          formulaNotes: {},
        });
      }
      if (u.includes('/analytics/operations')) {
        return okJson({
          lowStock: [],
          projectVariance: [],
          delayedMilestones: [],
          production: { total: 0, byStatus: {}, plannedQuantity: 0, completedQuantity: 0 },
        });
      }
      if (u.includes('/ai/insights')) {
        return okJson({
          deterministic: {
            facts: {
              periodLabel: 'FY2026-27',
              currency: 'INR',
              figuresInPaise: {},
              findings: ['Outstanding receivables: 0 paise.'],
              dataGaps: ['Fewer than 3 months of data.'],
            },
            anomalies: [],
            formulaNotes: {},
          },
          ai: {
            available: false,
            reason: 'AI provider is not configured on the server.',
          },
          disclaimer: 'Not audited advice.',
        });
      }
      return okJson({});
    });

    render(
      <MemoryRouter initialEntries={['/owner']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh initialState={OWNER_STATE}>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Godavari Precision Works' })).toBeVisible();
    });

    await user.click(screen.getByRole('tab', { name: /BI Analytics & AI/i }));
    await waitFor(() => {
      expect(screen.getByRole('img', { name: /Monthly revenue versus costs/i })).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: /Run Business Analysis/i }));
    await waitFor(() => {
      expect(screen.getByText(/AI Unavailable:/i)).toBeVisible();
    });
  });

  it('adapts conditional Indian registration fields (CIN/LLPIN) in the onboarding wizard', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(okJson({ businesses: [] }));

    render(
      <MemoryRouter initialEntries={['/owner']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh initialState={OWNER_STATE}>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Start Business Onboarding/i })).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: /Start Business Onboarding/i }));
    await user.click(screen.getByRole('button', { name: /Next: Location & Indian Registration/i }));

    // PRIVATE_LIMITED is default -> CIN / LLPIN field is shown
    expect(screen.getByLabelText(/CIN \/ LLPIN/i)).toBeVisible();

    // Switch back to PROPRIETORSHIP -> CIN / LLPIN field is hidden
    await user.click(screen.getByRole('button', { name: /^Back$/i }));
    await user.selectOptions(screen.getByLabelText(/Entity Type/i), 'PROPRIETORSHIP');
    await user.click(screen.getByRole('button', { name: /Next: Location & Indian Registration/i }));
    expect(screen.queryByLabelText(/CIN \/ LLPIN/i)).toBeNull();
  });
});
