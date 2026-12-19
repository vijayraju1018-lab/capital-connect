import { runInTransaction } from '../../../config';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  FinancialPeriodDocument,
  FinancialPeriodModel,
  LedgerTransactionModel,
} from '../models';
import { parseFinancialYear } from '../utils/financial-year.util';
import { recordAuditEvent } from './audit-log.service';
import {
  getBalanceSheetStatement,
  getCashFlowStatement,
  getProfitAndLossStatement,
} from './financial-statements.service';
import { getTrialBalance } from './financial-summary.service';
import {
  LedgerTransactionDto,
  createPostedLedgerEntryInSession,
  toLedgerTransactionDto,
} from './ledger.service';
import { LedgerLineInput } from '../validators/financial.validators';

export interface FinancialPeriodDto {
  id: string | null;
  businessId: string;
  financialYear: string;
  startDate: Date;
  endDate: Date;
  status: 'open' | 'closed';
  closedAt?: Date;
  closedBy?: string;
  closingNotes?: string;
  reopenedAt?: Date;
  reopenedBy?: string;
  reopenReason?: string;
  closingSnapshot?: FinancialPeriodDocument['closingSnapshot'];
}

function toPeriodDto(
  businessId: string,
  doc: FinancialPeriodDocument | null,
  financialYear: string
): FinancialPeriodDto {
  const parsed = parseFinancialYear(financialYear);
  if (!doc) {
    return {
      id: null,
      businessId,
      financialYear: parsed.financialYear,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      status: 'open',
    };
  }

  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    financialYear: doc.financialYear,
    startDate: doc.startDate,
    endDate: doc.endDate,
    status: doc.status,
    closedAt: doc.closedAt,
    closedBy: doc.closedBy,
    closingNotes: doc.closingNotes,
    reopenedAt: doc.reopenedAt,
    reopenedBy: doc.reopenedBy,
    reopenReason: doc.reopenReason,
    closingSnapshot: doc.closingSnapshot,
  };
}

export async function listFinancialPeriods(businessId: string): Promise<FinancialPeriodDto[]> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const periods = await FinancialPeriodModel.find({ businessId }).sort({ startDate: -1 });
  return periods.map((p) => toPeriodDto(businessId, p, p.financialYear));
}

export async function getFinancialPeriodStatus(
  businessId: string,
  financialYear: string
): Promise<FinancialPeriodDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const parsed = parseFinancialYear(financialYear);
  const doc = await FinancialPeriodModel.findOne({
    businessId,
    financialYear: parsed.financialYear,
  });

  return toPeriodDto(businessId, doc, parsed.financialYear);
}

export async function closeFinancialPeriod(
  businessId: string,
  financialYear: string,
  input: { confirmClose: true; currency: CurrencyCode; notes?: string },
  actor: AuthenticatedUser,
  requestId?: string
): Promise<FinancialPeriodDto> {
  const parsed = parseFinancialYear(financialYear);

  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    const existing = await FinancialPeriodModel.findOne({
      businessId,
      financialYear: parsed.financialYear,
    }).session(session ?? null);

    if (existing && existing.status === 'closed') {
      throw new ConflictError(
        `Financial period ${parsed.financialYear} is already closed`,
        'FINANCIAL_PERIOD_ALREADY_CLOSED'
      );
    }

    const draftCount = await LedgerTransactionModel.countDocuments({
      businessId,
      status: 'draft',
      transactionDate: { $gte: parsed.startDate, $lte: parsed.endDate },
    }).session(session ?? null);

    if (draftCount > 0) {
      throw new ConflictError(
        `Cannot close ${parsed.financialYear} while ${draftCount} draft transaction(s) remain unposted or unvoided`,
        'OPEN_DRAFTS_IN_PERIOD',
        { draftCount }
      );
    }

    const [trialBalance, pnl, balanceSheet, cashFlow] = await Promise.all([
      getTrialBalance(businessId, {
        currency: input.currency,
        fromDate: parsed.startDate,
        toDate: parsed.endDate,
      }),
      getProfitAndLossStatement(businessId, {
        financialYear: parsed.financialYear,
        currency: input.currency,
      }),
      getBalanceSheetStatement(businessId, {
        financialYear: parsed.financialYear,
        currency: input.currency,
      }),
      getCashFlowStatement(businessId, {
        financialYear: parsed.financialYear,
        currency: input.currency,
      }),
    ]);

    if (!trialBalance.isBalanced || !balanceSheet.accountingEquation.isBalanced) {
      throw new ConflictError(
        `Financial period ${parsed.financialYear} is not balanced and cannot be closed`,
        'PERIOD_NOT_BALANCED'
      );
    }

    const now = new Date();
    const snapshot = {
      currency: input.currency,
      trialBalanceBalanced: trialBalance.isBalanced,
      totalAssets: balanceSheet.assets.totalAssets,
      totalLiabilities: balanceSheet.liabilities.totalLiabilities,
      totalEquity: balanceSheet.equity.totalEquity,
      netProfit: pnl.totals.netProfit,
      closingCashBalance: cashFlow.closingCashBalance,
      capturedAt: now,
    };

    let periodDoc: FinancialPeriodDocument;
    if (existing) {
      existing.status = 'closed';
      existing.closedAt = now;
      existing.closedBy = actor.userId;
      existing.closingNotes = input.notes;
      existing.closingSnapshot = snapshot;
      await existing.save(session ? { session } : undefined);
      periodDoc = existing;
    } else {
      const [created] = await FinancialPeriodModel.create(
        [
          {
            businessId: business._id,
            ownerId: business.ownerId,
            financialYear: parsed.financialYear,
            startDate: parsed.startDate,
            endDate: parsed.endDate,
            status: 'closed',
            closedAt: now,
            closedBy: actor.userId,
            closingNotes: input.notes,
            closingSnapshot: snapshot,
          },
        ],
        session ? { session } : undefined
      );
      periodDoc = created;
    }

    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FINANCIAL_PERIOD_CLOSED',
      entityType: 'financial_period',
      entityId: periodDoc._id.toString(),
      previousState: { status: 'open' },
      newState: {
        financialYear: parsed.financialYear,
        status: 'closed',
        closingSnapshot: snapshot,
      },
      notes: input.notes,
      requestId,
      session,
    });

    return toPeriodDto(businessId, periodDoc, parsed.financialYear);
  });
}

export async function reopenFinancialPeriod(
  businessId: string,
  financialYear: string,
  input: { reason: string },
  actor: AuthenticatedUser,
  requestId?: string
): Promise<FinancialPeriodDto> {
  const parsed = parseFinancialYear(financialYear);

  return runInTransaction(async (session) => {
    const periodDoc = await FinancialPeriodModel.findOne({
      businessId,
      financialYear: parsed.financialYear,
    }).session(session ?? null);

    if (!periodDoc || periodDoc.status !== 'closed') {
      throw new ConflictError(
        `Financial period ${parsed.financialYear} is not currently closed`,
        'FINANCIAL_PERIOD_NOT_CLOSED'
      );
    }

    const now = new Date();
    periodDoc.status = 'open';
    periodDoc.reopenedAt = now;
    periodDoc.reopenedBy = actor.userId;
    periodDoc.reopenReason = input.reason;

    await periodDoc.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: periodDoc.businessId,
      ownerId: periodDoc.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'FINANCIAL_PERIOD_REOPENED',
      entityType: 'financial_period',
      entityId: periodDoc._id.toString(),
      previousState: { status: 'closed' },
      newState: { status: 'open', financialYear: parsed.financialYear },
      notes: input.reason,
      requestId,
      session,
    });

    return toPeriodDto(businessId, periodDoc, parsed.financialYear);
  });
}

export async function postClosedPeriodAdjustment(
  businessId: string,
  financialYear: string,
  input: {
    transactionDate: Date;
    description: string;
    reason: string;
    currency: CurrencyCode;
    referenceNumber?: string;
    idempotencyKey?: string;
    lines: LedgerLineInput[];
  },
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  const parsed = parseFinancialYear(financialYear);

  if (
    input.transactionDate.getTime() < parsed.startDate.getTime() ||
    input.transactionDate.getTime() > parsed.endDate.getTime()
  ) {
    throw new ValidationError(
      `Adjustment transactionDate must fall within ${parsed.financialYear} (${parsed.startDate.toISOString()} to ${parsed.endDate.toISOString()})`,
      'DATE_OUTSIDE_FINANCIAL_YEAR'
    );
  }

  return runInTransaction(async (session) => {
    const periodDoc = await FinancialPeriodModel.findOne({
      businessId,
      financialYear: parsed.financialYear,
      status: 'closed',
    }).session(session ?? null);

    if (!periodDoc) {
      throw new ConflictError(
        `Financial period ${parsed.financialYear} is not closed; use standard ledger endpoints for open periods`,
        'FINANCIAL_PERIOD_NOT_CLOSED'
      );
    }

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: periodDoc.ownerId,
      entryType: 'adjustment',
      transactionDate: input.transactionDate,
      description: `[Closed Period Adjustment ${parsed.financialYear}] ${input.description}`,
      category: 'general_journal',
      currency: input.currency,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      lines: input.lines,
      actor,
      requestId,
      session,
      allowClosedPeriod: true,
    });

    await recordAuditEvent({
      businessId: periodDoc.businessId,
      ownerId: periodDoc.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'CLOSED_PERIOD_ADJUSTMENT_POSTED',
      entityType: 'financial_period',
      entityId: periodDoc._id.toString(),
      newState: {
        financialYear: parsed.financialYear,
        adjustmentTransactionId: transaction._id.toString(),
        transactionNumber: transaction.transactionNumber,
      },
      notes: input.reason,
      requestId,
      session,
    });

    return toLedgerTransactionDto(transaction);
  });
}
