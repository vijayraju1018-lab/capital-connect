import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import { SummaryGroupBy } from '../constants/financial.constants';
import {
  BusinessModel,
  FinancialAccountModel,
  RevenueRecordDocument,
  RevenueRecordModel,
} from '../models';
import {
  decimal128ToMinorUnits,
  formatPeriodBucket,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import { CreateRevenueRecordInput } from '../validators/phase4-financial.validators';
import { recordAuditEvent } from './audit-log.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface RevenueRecordDto {
  id: string;
  businessId: string;
  ownerId: string;
  source: string;
  category: string;
  description: string;
  amount: string;
  currency: CurrencyCode;
  revenueDate: Date;
  paymentMethod: string;
  referenceNumber?: string;
  idempotencyKey?: string;
  customerName?: string;
  debitAccountId: string;
  revenueAccountId: string;
  ledgerTransactionId: string;
  status: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface RevenueSummaryDto {
  businessId: string;
  currency: CurrencyCode;
  groupBy: SummaryGroupBy;
  period: { fromDate: string | null; toDate: string | null };
  totalRevenue: string;
  recordCount: number;
  byPeriod: Array<{ period: string; total: string; count: number }>;
  bySource: Array<{ source: string; total: string; count: number }>;
  byCategory: Array<{ category: string; total: string; count: number }>;
}

export function toRevenueRecordDto(doc: RevenueRecordDocument): RevenueRecordDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    source: doc.source,
    category: doc.category,
    description: doc.description,
    amount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.amount)),
    currency: doc.currency,
    revenueDate: doc.revenueDate,
    paymentMethod: doc.paymentMethod,
    referenceNumber: doc.referenceNumber,
    idempotencyKey: doc.idempotencyKey,
    customerName: doc.customerName,
    debitAccountId: doc.debitAccountId.toString(),
    revenueAccountId: doc.revenueAccountId.toString(),
    ledgerTransactionId: doc.ledgerTransactionId.toString(),
    status: doc.status,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function createRevenueRecord(
  businessId: string,
  input: CreateRevenueRecordInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<RevenueRecordDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    if (input.referenceNumber) {
      const existingRef = await RevenueRecordModel.findOne({
        businessId,
        referenceNumber: input.referenceNumber,
      })
        .select('_id')
        .session(session ?? null);
      if (existingRef) {
        throw new ConflictError(
          `Revenue record with referenceNumber "${input.referenceNumber}" already exists`,
          'DUPLICATE_REVENUE_REFERENCE'
        );
      }
    }

    if (input.idempotencyKey) {
      const existingKey = await RevenueRecordModel.findOne({
        businessId,
        idempotencyKey: input.idempotencyKey,
      })
        .select('_id')
        .session(session ?? null);
      if (existingKey) {
        throw new ConflictError(
          `Revenue record with idempotencyKey "${input.idempotencyKey}" already exists`,
          'DUPLICATE_IDEMPOTENCY_KEY'
        );
      }
    }

    const accounts = await FinancialAccountModel.find({
      _id: { $in: [input.debitAccountId, input.revenueAccountId] },
      businessId,
      isActive: true,
    }).session(session ?? null);

    const debitAccount = accounts.find((a) => a._id.toString() === input.debitAccountId);
    const revenueAccount = accounts.find((a) => a._id.toString() === input.revenueAccountId);

    if (!debitAccount || !revenueAccount) {
      throw new BadRequestError(
        'Referenced accounts do not exist, are inactive, or do not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }

    if (debitAccount.accountType !== 'asset') {
      throw new ValidationError(
        'debitAccountId must reference an asset account (cash, bank, or accounts receivable)',
        'INVALID_REVENUE_DEBIT_ACCOUNT'
      );
    }

    if (revenueAccount.accountType !== 'revenue') {
      throw new ValidationError(
        'revenueAccountId must reference a revenue account',
        'INVALID_REVENUE_CREDIT_ACCOUNT'
      );
    }

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: business.ownerId,
      entryType: 'revenue',
      transactionDate: input.revenueDate,
      description: input.description,
      category: input.category,
      currency: input.currency,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      counterpartyName: input.customerName,
      lines: [
        { accountId: input.debitAccountId, side: 'debit', amount: input.amount },
        { accountId: input.revenueAccountId, side: 'credit', amount: input.amount },
      ],
      actor,
      requestId,
      session,
    });

    const amountMinor = parseMoneyToMinorUnits(input.amount);

    const [created] = await RevenueRecordModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          source: input.source,
          category: input.category,
          description: input.description,
          amount: minorUnitsToDecimal128(amountMinor),
          currency: input.currency,
          revenueDate: input.revenueDate,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          customerName: input.customerName,
          debitAccountId: debitAccount._id,
          revenueAccountId: revenueAccount._id,
          ledgerTransactionId: transaction._id,
          status: 'posted',
          createdBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    await recordAuditEvent({
      businessId: business._id,
      ownerId: business.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'REVENUE_RECORD_CREATED',
      entityType: 'revenue_record',
      entityId: created._id.toString(),
      newState: {
        source: created.source,
        category: created.category,
        amount: input.amount,
        currency: created.currency,
        ledgerTransactionId: transaction._id.toString(),
      },
      requestId,
      session,
    });

    return toRevenueRecordDto(created);
  });
}

export async function listRevenueRecords(
  businessId: string,
  query: {
    page: number;
    limit: number;
    source?: string;
    category?: string;
    currency?: CurrencyCode;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<{ items: RevenueRecordDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.source) filter.source = query.source;
  if (query.category) filter.category = query.category;
  if (query.currency) filter.currency = query.currency;
  if (query.fromDate || query.toDate) {
    filter.revenueDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    RevenueRecordModel.find(filter).sort({ revenueDate: -1, createdAt: -1 }).skip(skip).limit(query.limit),
    RevenueRecordModel.countDocuments(filter),
  ]);

  return { items: items.map(toRevenueRecordDto), total };
}

export async function getRevenueRecordById(
  businessId: string,
  revenueId: string
): Promise<RevenueRecordDto> {
  const doc = await RevenueRecordModel.findOne({ _id: revenueId, businessId });
  if (!doc) {
    throw new NotFoundError('Revenue record not found', 'REVENUE_RECORD_NOT_FOUND');
  }
  return toRevenueRecordDto(doc);
}

export async function getRevenueSummary(
  businessId: string,
  options: {
    currency: CurrencyCode;
    groupBy: SummaryGroupBy;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<RevenueSummaryDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const filter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
    status: 'posted',
  };
  if (options.fromDate || options.toDate) {
    filter.revenueDate = {
      ...(options.fromDate ? { $gte: options.fromDate } : {}),
      ...(options.toDate ? { $lte: options.toDate } : {}),
    };
  }

  const records = await RevenueRecordModel.find(filter).sort({ revenueDate: 1 });

  let totalMinor = 0n;
  const byPeriodMap = new Map<string, { total: bigint; count: number }>();
  const bySourceMap = new Map<string, { total: bigint; count: number }>();
  const byCategoryMap = new Map<string, { total: bigint; count: number }>();

  for (const rec of records) {
    const amountMinor = decimal128ToMinorUnits(rec.amount);
    totalMinor += amountMinor;

    const periodKey = formatPeriodBucket(rec.revenueDate, options.groupBy);
    const p = byPeriodMap.get(periodKey) ?? { total: 0n, count: 0 };
    p.total += amountMinor;
    p.count += 1;
    byPeriodMap.set(periodKey, p);

    const s = bySourceMap.get(rec.source) ?? { total: 0n, count: 0 };
    s.total += amountMinor;
    s.count += 1;
    bySourceMap.set(rec.source, s);

    const c = byCategoryMap.get(rec.category) ?? { total: 0n, count: 0 };
    c.total += amountMinor;
    c.count += 1;
    byCategoryMap.set(rec.category, c);
  }

  return {
    businessId,
    currency: options.currency,
    groupBy: options.groupBy,
    period: {
      fromDate: options.fromDate ? options.fromDate.toISOString() : null,
      toDate: options.toDate ? options.toDate.toISOString() : null,
    },
    totalRevenue: minorUnitsToDecimalString(totalMinor),
    recordCount: records.length,
    byPeriod: Array.from(byPeriodMap.entries()).map(([period, val]) => ({
      period,
      total: minorUnitsToDecimalString(val.total),
      count: val.count,
    })),
    bySource: Array.from(bySourceMap.entries()).map(([source, val]) => ({
      source,
      total: minorUnitsToDecimalString(val.total),
      count: val.count,
    })),
    byCategory: Array.from(byCategoryMap.entries()).map(([category, val]) => ({
      category,
      total: minorUnitsToDecimalString(val.total),
      count: val.count,
    })),
  };
}
