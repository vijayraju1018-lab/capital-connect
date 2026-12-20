import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import { DealDoc, DealTermSheetVersion } from '../../../src/modules/deals/deals.module';
import {
  diffTermSheetVersions,
  evaluateMilestonesDeterministic,
} from '../../../src/modules/master-ai/services/deal-intelligence.service';

function makeTermSheet(overrides: Partial<DealTermSheetVersion> = {}): DealTermSheetVersion {
  return {
    version: 1,
    title: 'Draft Term Sheet v1',
    generatedAt: new Date('2026-03-01T00:00:00.000Z'),
    generatedBy: '507f1f77bcf86cd799439011',
    generatedByRole: 'INVESTOR',
    instrumentType: 'EQUITY',
    investmentAmountPaise: 50_000_000,
    preMoneyValuationPaise: 250_000_000,
    equityPercentage: 16.67,
    fundingPurpose: 'CNC line expansion',
    expectedReturnTerms: 'Board observer rights + quarterly dividend review',
    investorRightsAndObligations: ['Monthly MIS reporting'],
    conditionsPrecedent: ['GST & PAN verification'],
    expiryDate: new Date('2026-09-30T00:00:00.000Z'),
    referencedDocumentIds: ['doc_1'],
    missingInformation: [],
    governingLaw: 'Laws of India (Andhra Pradesh)',
    summary: 'Non-binding commercial summary',
    sha256Checksum: 'a'.repeat(64),
    nonBindingNotice: 'DRAFT / PROPOSAL — NON-BINDING COMMERCIAL SUMMARY.',
    status: 'DRAFT',
    ...overrides,
  };
}

describe('Phase 3 Deal Intelligence — Unit Tests (Term-Sheet Diff & Milestone Evaluation)', () => {
  it('detects all changed commercial, valuation, governance, and status fields between term-sheet versions', () => {
    const v1 = makeTermSheet({ version: 1, status: 'SUPERSEDED' });
    const v2 = makeTermSheet({
      version: 2,
      investmentAmountPaise: 65_000_000,
      preMoneyValuationPaise: 260_000_000,
      equityPercentage: 20,
      conditionsPrecedent: ['GST & PAN verification', 'Clear overdue vendor bills'],
      status: 'ISSUED',
    });

    const diffs = diffTermSheetVersions(v1, v2);
    const changedFields = diffs.map((d) => d.field);
    expect(changedFields).toEqual(
      expect.arrayContaining([
        'investmentAmountPaise',
        'preMoneyValuationPaise',
        'equityPercentage',
        'conditionsPrecedent',
        'status',
      ]),
    );
    expect(diffs.every((d) => d.financialImplication.length > 10)).toBe(true);
    expect(diffTermSheetVersions(v1, v1)).toHaveLength(0);
  });

  it('classifies completed, pending, overdue milestones, detects downstream dependency blockages, and validates funding release conditions', () => {
    const pastDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const futureDate = new Date(Date.now() + 45 * 24 * 60 * 60 * 1000);

    const mockDeal = {
      _id: new Types.ObjectId(),
      dealCode: 'DEAL-UNIT-001',
      investmentAmountPaise: 100_000_000,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      milestones: [
        {
          milestoneId: 'ms_1',
          sequence: 1,
          title: 'Statutory Audit & Ledger Sign-Off',
          dueDate: pastDate,
          trancheAmountPaise: 30_000_000,
          status: 'VERIFIED',
          evidenceNote: 'GST v2 & 24-month ledger verified by investor',
          updatedBy: 'u1',
          updatedAt: new Date(),
          history: [],
        },
        {
          milestoneId: 'ms_2',
          sequence: 2,
          title: 'CNC Machine Procurement & Installation',
          dueDate: pastDate,
          trancheAmountPaise: 40_000_000,
          status: 'IN_PROGRESS',
          updatedBy: 'u1',
          updatedAt: new Date(),
          history: [],
        },
        {
          milestoneId: 'ms_3',
          sequence: 3,
          title: 'Commercial Output Scale-Up',
          dueDate: futureDate,
          trancheAmountPaise: 20_000_000, // Deliberately 90L total vs 100L deal to verify mismatch detection
          status: 'PENDING',
          updatedBy: 'u1',
          updatedAt: new Date(),
          history: [],
        },
      ],
    } as unknown as DealDoc;

    const result = evaluateMilestonesDeterministic(mockDeal);
    expect(result.completedMilestones).toHaveLength(1);
    expect(result.overdueMilestones).toHaveLength(1);
    expect(result.overdueMilestones[0].milestoneId).toBe('ms_2');
    expect(result.overdueMilestones[0].daysOverdue).toBeGreaterThanOrEqual(9);
    expect(result.pendingMilestones).toHaveLength(1);
    expect(result.pendingMilestones[0].milestoneId).toBe('ms_3');

    // Milestone #3 must be flagged as blocked by overdue prerequisite #2
    expect(result.delayedDependencies).toHaveLength(1);
    expect(result.delayedDependencies[0].blockedMilestoneId).toBe('ms_3');
    expect(result.delayedDependencies[0].blockedByMilestoneId).toBe('ms_2');

    // Funding release conditions: #1 eligible, #2 & #3 blocked
    expect(result.fundingReleaseConditions[0].eligibleForRelease).toBe(true);
    expect(result.fundingReleaseConditions[1].eligibleForRelease).toBe(false);
    expect(result.fundingReleaseConditions[2].eligibleForRelease).toBe(false);

    // Tranche mismatch detected (₹9L vs ₹10L)
    expect(result.dealProgress.trancheAllocationMatchesDealAmount).toBe(false);
    expect(result.dealProgress.progressPercent).toBe(33);
    expect(result.recommendedFollowUpActions.some((a) => a.includes('Reconcile milestone tranches'))).toBe(true);
    expect(result.chartData).toHaveLength(1);
  });
});
