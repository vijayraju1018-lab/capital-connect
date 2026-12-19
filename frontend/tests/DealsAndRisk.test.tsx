import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DealsWorkspaceSection } from '../src/features/deals/DealsWorkspaceSection';
import { R2RiskScorePanel } from '../src/features/ai-assistant/R2RiskScorePanel';

function mockJson(data: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify({ success: true, data }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('HackWithAditya Phase 2 UI — Deals Workspace & R2 Risk Validation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders R2 risk score (top 3 reasons, red flags) and 100-business ROC-AUC validation metrics', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/ai/master/risk-score')) {
        return mockJson({
          businessId: '507f1f77bcf86cd799439011',
          businessName: 'Krishna Precision Gears Pvt Ltd',
          verificationStatus: 'approved',
          financialYear: 'FY2026-27',
          analyzedAt: new Date().toISOString(),
          score: 42.5,
          riskCategory: 'MODERATE',
          topThreeReasons: [
            {
              factorKey: 'debt_exposure',
              label: 'Debt Exposure',
              weight: 0.14,
              factorRiskScore: 55,
              weightedContribution: 12.1,
              observedValue: '52% of revenue',
              explanation: 'Outstanding liabilities represent 52% of annual revenue.',
            },
            {
              factorKey: 'profitability',
              label: 'Profitability & Margins',
              weight: 0.16,
              factorRiskScore: 48,
              weightedContribution: 10.4,
              observedValue: '7.5%',
              explanation: 'Thin net profit margin.',
            },
            {
              factorKey: 'data_completeness',
              label: 'Financial Data Completeness',
              weight: 0.06,
              factorRiskScore: 30,
              weightedContribution: 4.0,
              observedValue: '70% complete',
              explanation: '70% of expected records present.',
            },
          ],
          detectedRedFlags: [
            {
              code: 'ELEVATED_LEVERAGE',
              severity: 'HIGH',
              title: 'Elevated Leverage',
              detail: 'Debt exceeds 50% of revenue.',
            },
          ],
          mitigationRecommendations: ['Cap new short-term borrowing.'],
          missingDataSignals: [],
          methodology: {
            modelVersion: '2.0.0-deterministic-explainable',
            approach: 'Deterministic weighted multi-factor engine',
          },
        });
      }
      if (url.includes('/api/v1/ai/master/risk-validation')) {
        return mockJson({
          datasetName: 'LBI Synthetic SME Risk Benchmark v1 (100 Businesses, In-Memory)',
          syntheticOnly: true,
          databaseModified: false,
          sampleSize: 100,
          decisionThreshold: 50,
          modelVersion: '2.0.0-deterministic-explainable',
          rocAuc: 0.9421,
          rocAucTarget: 0.75,
          meetsRocAucTarget: true,
          precision: 0.88,
          recall: 0.9,
          f1Score: 0.89,
          accuracy: 0.91,
          confusionMatrix: { tp: 36, fp: 5, tn: 55, fn: 4 },
          mlStatus: 'Deterministic explainable scoring engine validated.',
        });
      }
      return mockJson({});
    });

    const user = userEvent.setup();
    render(<R2RiskScorePanel token="test-jwt" businessId="507f1f77bcf86cd799439011" />);

    await user.click(screen.getByRole('button', { name: /Compute R2 Risk Score/i }));
    await waitFor(() => {
      expect(screen.getByText('42.5')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /Top 3 Contributing Reasons/i })).toBeInTheDocument();
      expect(screen.getByText(/Elevated Leverage/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Run 100-Business ROC-AUC Validation/i }));
    await waitFor(() => {
      expect(screen.getByText(/0.9421 \(PASS\)/i)).toBeInTheDocument();
      expect(screen.getByText(/36 \/ 5 \/ 55 \/ 4/i)).toBeInTheDocument();
    });
  });

  it('loads deals with 3 dated milestones, notifications, and document version history', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/deals/notifications')) {
        return mockJson({
          unreadCount: 1,
          notifications: [
            {
              _id: 'n1',
              dealId: 'd1',
              dealCode: 'DEAL-2026-AB12',
              eventType: 'MILESTONE_UPDATED',
              title: 'Milestone Updated',
              message: 'Due diligence completed',
              isRead: false,
              createdAt: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/api/v1/deals')) {
        return mockJson({
          deals: [
            {
              _id: 'd1',
              dealCode: 'DEAL-2026-AB12',
              businessId: 'b1',
              businessName: 'Krishna Precision Gears Pvt Ltd',
              ownerId: 'o1',
              investorUserId: 'i1',
              title: 'CNC Expansion Tranche',
              instrumentType: 'EQUITY',
              investmentAmountPaise: 50000000,
              status: 'TERM_SHEET_ISSUED',
              termSheets: [
                {
                  version: 1,
                  title: 'Term Sheet v1',
                  generatedAt: new Date().toISOString(),
                  instrumentType: 'EQUITY',
                  investmentAmountPaise: 50000000,
                  conditionsPrecedent: ['DD Sign-off'],
                  governingLaw: 'Laws of India',
                  summary: 'Non-binding term sheet',
                  sha256Checksum: 'a'.repeat(64),
                  status: 'ISSUED',
                },
              ],
              milestones: [
                {
                  milestoneId: 'm1',
                  sequence: 1,
                  title: 'DD Sign-off',
                  dueDate: '2026-07-15T00:00:00.000Z',
                  trancheAmountPaise: 15000000,
                  status: 'COMPLETED',
                  updatedBy: 'o1',
                  updatedAt: new Date().toISOString(),
                  history: [],
                },
                {
                  milestoneId: 'm2',
                  sequence: 2,
                  title: 'CNC Delivery',
                  dueDate: '2026-09-15T00:00:00.000Z',
                  trancheAmountPaise: 20000000,
                  status: 'IN_PROGRESS',
                  updatedBy: 'o1',
                  updatedAt: new Date().toISOString(),
                  history: [],
                },
                {
                  milestoneId: 'm3',
                  sequence: 3,
                  title: 'Production Audit',
                  dueDate: '2026-12-15T00:00:00.000Z',
                  trancheAmountPaise: 15000000,
                  status: 'PENDING',
                  updatedBy: 'o1',
                  updatedAt: new Date().toISOString(),
                  history: [],
                },
              ],
              documents: [
                {
                  documentId: 'doc2',
                  documentKey: 'sha_agreement',
                  documentType: 'SHA',
                  title: 'Shareholders Agreement',
                  version: 2,
                  fileName: 'sha-v2.pdf',
                  mimeType: 'application/pdf',
                  sizeBytes: 1200,
                  sha256Checksum: 'b'.repeat(64),
                  changeSummary: 'Added milestone clause',
                  uploadedBy: 'i1',
                  uploadedByRole: 'INVESTOR',
                  isLatest: true,
                  createdAt: new Date().toISOString(),
                },
              ],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        });
      }
      return mockJson({});
    });

    render(
      <DealsWorkspaceSection
        token="test-jwt"
        portalRole="INVESTOR"
        availableBusinesses={[{ id: 'b1', name: 'Krishna Precision Gears Pvt Ltd' }]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Dated Milestones \(3\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Document Version History \(1 versions\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Download Term Sheet PDF/i)).toBeInTheDocument();
      expect(screen.getByText(/Notifications: 1 unread/i)).toBeInTheDocument();
    });
  });
});
