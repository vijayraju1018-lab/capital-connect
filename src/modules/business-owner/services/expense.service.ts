import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  ExpensePaymentStatus,
  RecurrenceFrequency,
  SummaryGroupBy,
} from '../constants/financial.constants';
import {
  BusinessModel,
  ExpenseRecordDocument,
  ExpenseRecordModel,
  FinancialAccountModel,
} from '../models';
import {
  decimal128ToMinorUnits,
  formatPeriodBucket,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import {
  CreateExpenseRecordInput,
  PayExpenseInput,
} from '../validators/phase4-financial.validators';
import { recordAuditEvent } from './audit-log.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface ExpenseRecordDto {
  id: string;
  businessId: string;
  ownerId: string;
  category: string;
  vendorName: string;
  description: string;
  amount: string;
  currency: CurrencyCode;
  expenseDate: Date;
  dueDate?: Date;
  paidDate?: Date;
  paymentMethod: string;
  referenceNumber?: string;
  idempotencyKey?: string;
  paymentStatus: ExpensePaymentStatus;
  effectivePaymentStatus: ExpensePaymentStatus;
  isRecurring: boolean;
  recurrenceFrequency?: RecurrenceFrequency;
  nextDueDate?: Date;
  expenseAccountId: string;
  payableAccountId?: string;
  paymentAccountId?: string;
  accrualLedgerTransactionId?: string;
  paymentLedgerTransactionId?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExpenseSummaryDto {
  businessId: string;
  currency: CurrencyCode;
  groupBy: SummaryGroupBy;
  period: { fromDate: string | null; toDate: string | null };
  totalExpenses: string;
  paidTotal: string;
  pendingTotal: string;
  overdueTotal: string;
  recurringCount: number;
  recordCount: number;
  byCategory: Array<{ category: string; total: string; count: number }>;
  byPeriod: Array<{ period: string; total: string; count: number }>;
}

export function resolveEffectiveExpenseStatus(doc: ExpenseRecordDocument): ExpensePaymentStatus {
  if (doc.paymentStatus === 'pending' && doc.dueDate && doc.dueDate.getTime() < Date.now()) {
    return 'overdue';
  }
  return doc.paymentStatus;
}

export function toExpenseRecordDto(doc: ExpenseRecordDocument): ExpenseRecordDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    category: doc.category,
    vendorName: doc.vendorName,
    description: doc.description,
    amount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.amount)),
    currency: doc.currency,
    expenseDate: doc.expenseDate,
    dueDate: doc.dueDate,
    paidDate: doc.paidDate,
    paymentMethod: doc.paymentMethod,
    referenceNumber: doc.referenceNumber,
    idempotencyKey: doc.idempotencyKey,
    paymentStatus: doc.paymentStatus,
    effectivePaymentStatus: resolveEffectiveExpenseStatus(doc),
    isRecurring: doc.isRecurring,
    recurrenceFrequency: doc.recurrenceFrequency,
    nextDueDate: doc.nextDueDate,
    expenseAccountId: doc.expenseAccountId.toString(),
    payableAccountId: doc.payableAccountId?.toString(),
    paymentAccountId: doc.paymentAccountId?.toString(),
    accrualLedgerTransactionId: doc.accrualLedgerTransactionId?.toString(),
    paymentLedgerTransactionId: doc.paymentLedgerTransactionId?.toString(),
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function computeNextDueDate(baseDate: Date, frequency: RecurrenceFrequency): Date {
  const next = new Date(baseDate.getTime());
  switch (frequency) {
    case 'weekly':
      next.setUTCDate(next.getUTCDate() + 7);
      return next;
    case 'monthly':
      next.setUTCMonth(next.getUTCMonth() + 1);
      return next;
    case 'quarterly':
      next.setUTCMonth(next.getUTCMonth() + 3);
      return next;
    case 'annually':
      next.setUTCFullYear(next.getUTCFullYear() + 1);
      return next;
  }
}

export async function createExpenseRecord(
  businessId: string,
  input: CreateExpenseRecordInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ExpenseRecordDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    if (input.referenceNumber) {
      const existingRef = await ExpenseRecordModel.findOne({
        businessId,
        referenceNumber: input.referenceNumber,
      })
        .select('_id')
        .session(session ?? null);
      if (existingRef) {
        throw new ConflictError(
          `Expense record with referenceNumber "${input.referenceNumber}" already exists`,
          'DUPLICATE_EXPENSE_REFERENCE'
        );
      }
    }

    if (input.idempotencyKey) {
      const existingKey = await ExpenseRecordModel.findOne({
        businessId,
        idempotencyKey: input.idempotencyKey,
      })
        .select('_id')
        .session(session ?? null);
      if (existingKey) {
        throw new ConflictError(
          `Expense record with idempotencyKey "${input.idempotencyKey}" already exists`,
          'DUPLICATE_IDEMPOTENCY_KEY'
        );
      }
    }

    const accountIds = [input.expenseAccountId];
    if (input.paymentAccountId) accountIds.push(input.paymentAccountId);
    if (input.payableAccountId) accountIds.push(input.payableAccountId);

    const accounts = await FinancialAccountModel.find({
      _id: { $in: accountIds },
      businessId,
      isActive: true,
    }).session(session ?? null);

    const expenseAccount = accounts.find((a) => a._id.toString() === input.expenseAccountId);
    if (!expenseAccount) {
      throw new BadRequestError(
        'expenseAccountId does not exist, is inactive, or does not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }
    if (expenseAccount.accountType !== 'expense') {
      throw new ValidationError(
        'expenseAccountId must reference an expense account',
        'INVALID_EXPENSE_DEBIT_ACCOUNT'
      );
    }

    let paymentLedgerTxId;
    let accrualLedgerTxId;

    if (input.paymentStatus === 'paid') {
      const paymentAccount = accounts.find((a) => a._id.toString() === input.paymentAccountId);
      if (!paymentAccount) {
        throw new BadRequestError(
          'paymentAccountId does not exist, is inactive, or does not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }
      if (paymentAccount.accountType !== 'asset') {
        throw new ValidationError(
          'paymentAccountId must reference an asset account (cash/bank)',
          'INVALID_EXPENSE_CREDIT_ACCOUNT'
        );
      }

      const { transaction } = await createPostedLedgerEntryInSession({
        businessId,
        ownerId: business.ownerId,
        entryType: 'expense',
        transactionDate: input.expenseDate,
        description: `${input.vendorName}: ${input.description}`,
        category: input.category,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        referenceNumber: input.referenceNumber,
        idempotencyKey: input.idempotencyKey,
        counterpartyName: input.vendorName,
        lines: [
          { accountId: input.expenseAccountId, side: 'debit', amount: input.amount },
          { accountId: paymentAccount._id.toString(), side: 'credit', amount: input.amount },
        ],
        actor,
        requestId,
        session,
      });
      paymentLedgerTxId = transaction._id;
    } else if (input.payableAccountId) {
      const payableAccount = accounts.find((a) => a._id.toString() === input.payableAccountId);
      if (!payableAccount) {
        throw new BadRequestError(
          'payableAccountId does not exist, is inactive, or does not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }
      if (payableAccount.accountType !== 'liability') {
        throw new ValidationError(
          'payableAccountId must reference a liability account (e.g., accounts payable)',
          'INVALID_EXPENSE_CREDIT_ACCOUNT'
        );
      }

      const { transaction } = await createPostedLedgerEntryInSession({
        businessId,
        ownerId: business.ownerId,
        entryType: 'expense',
        transactionDate: input.expenseDate,
        description: `Accrued expense (${input.vendorName}): ${input.description}`,
        category: input.category,
        currency: input.currency,
        paymentMethod: input.paymentMethod,
        referenceNumber: input.referenceNumber,
        idempotencyKey: input.idempotencyKey,
        counterpartyName: input.vendorName,
        lines: [
          { accountId: input.expenseAccountId, side: 'debit', amount: input.amount },
          { accountId: payableAccount._id.toString(), side: 'credit', amount: input.amount },
        ],
        actor,
        requestId,
        session,
      });
      accrualLedgerTxId = transaction._id;
    }

    const amountMinor = parseMoneyToMinorUnits(input.amount);
    const nextDueDate =
      input.isRecurring && input.recurrenceFrequency
        ? input.nextDueDate ?? computeNextDueDate(input.dueDate ?? input.expenseDate, input.recurrenceFrequency)
        : undefined;

    const [created] = await ExpenseRecordModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          category: input.category,
          vendorName: input.vendorName,
          description: input.description,
          amount: minorUnitsToDecimal128(amountMinor),
          currency: input.currency,
          expenseDate: input.expenseDate,
          dueDate: input.dueDate,
          paidDate: input.paymentStatus === 'paid' ? input.expenseDate : undefined,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          paymentStatus: input.paymentStatus,
          isRecurring: input.isRecurring,
          recurrenceFrequency: input.recurrenceFrequency,
          nextDueDate,
          expenseAccountId: expenseAccount._id,
          payableAccountId: input.payableAccountId,
          paymentAccountId: input.paymentAccountId,
          accrualLedgerTransactionId: accrualLedgerTxId,
          paymentLedgerTransactionId: paymentLedgerTxId,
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
      action: 'EXPENSE_RECORD_CREATED',
      entityType: 'expense_record',
      entityId: created._id.toString(),
      newState: {
        category: created.category,
        vendorName: created.vendorName,
        amount: input.amount,
        paymentStatus: created.paymentStatus,
        isRecurring: created.isRecurring,
      },
      requestId,
      session,
    });

    return toExpenseRecordDto(created);
  });
}

export async function payPendingExpense(
  businessId: string,
  expenseId: string,
  input: PayExpenseInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ExpenseRecordDto> {
  return runInTransaction(async (session) => {
    const expense = await ExpenseRecordModel.findOne({
      _id: expenseId,
      businessId,
    }).session(session ?? null);

    if (!expense) {
      throw new NotFoundError('Expense record not found', 'EXPENSE_RECORD_NOT_FOUND');
    }

    if (expense.paymentStatus === 'paid') {
      throw new ConflictError('Expense has already been marked as paid', 'EXPENSE_ALREADY_PAID');
    }

    if (expense.paymentStatus === 'cancelled') {
      throw new ConflictError('Cancelled expense cannot be paid', 'EXPENSE_CANCELLED');
    }

    const paymentAccount = await FinancialAccountModel.findOne({
      _id: input.paymentAccountId,
      businessId,
      isActive: true,
    }).session(session ?? null);

    if (!paymentAccount) {
      throw new BadRequestError(
        'paymentAccountId does not exist, is inactive, or does not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }
    if (paymentAccount.accountType !== 'asset') {
      throw new ValidationError(
        'paymentAccountId must reference an asset account (cash/bank)',
        'INVALID_EXPENSE_CREDIT_ACCOUNT'
      );
    }

    const amountString = minorUnitsToDecimalString(decimal128ToMinorUnits(expense.amount));
    const debitAccountId = expense.payableAccountId
      ? expense.payableAccountId.toString()
      : expense.expenseAccountId.toString();

    const paymentDate = input.paymentDate ?? new Date();

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: expense.ownerId,
      entryType: 'expense',
      transactionDate: paymentDate,
      description: `Expense settlement (${expense.vendorName}): ${expense.description}`,
      category: expense.category,
      currency: expense.currency,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      counterpartyName: expense.vendorName,
      lines: [
        { accountId: debitAccountId, side: 'debit', amount: amountString },
        { accountId: paymentAccount._id.toString(), side: 'credit', amount: amountString },
      ],
      actor,
      requestId,
      session,
    });

    expense.paymentStatus = 'paid';
    expense.paidDate = paymentDate;
    expense.paymentMethod = input.paymentMethod;
    expense.paymentAccountId = paymentAccount._id;
    expense.paymentLedgerTransactionId = transaction._id;

    await expense.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: expense.businessId,
      ownerId: expense.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'EXPENSE_MARKED_PAID',
      entityType: 'expense_record',
      entityId: expense._id.toString(),
      previousState: { paymentStatus: 'pending' },
      newState: {
        paymentStatus: 'paid',
        paymentLedgerTransactionId: transaction._id.toString(),
      },
      requestId,
      session,
    });

    return toExpenseRecordDto(expense);
  });
}

export async function listExpenseRecords(
  businessId: string,
  query: {
    page: number;
    limit: number;
    category?: string;
    paymentStatus?: ExpensePaymentStatus;
    isRecurring?: boolean;
    currency?: CurrencyCode;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<{ items: ExpenseRecordDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.category) filter.category = query.category;
  if (query.isRecurring !== undefined) filter.isRecurring = query.isRecurring;
  if (query.currency) filter.currency = query.currency;

  if (query.paymentStatus === 'overdue') {
    filter.paymentStatus = 'pending';
    filter.dueDate = { $lt: new Date() };
  } else if (query.paymentStatus) {
    filter.paymentStatus = query.paymentStatus;
  }

  if (query.fromDate || query.toDate) {
    filter.expenseDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    ExpenseRecordModel.find(filter).sort({ expenseDate: -1, createdAt: -1 }).skip(skip).limit(query.limit),
    ExpenseRecordModel.countDocuments(filter),
  ]);

  return { items: items.map(toExpenseRecordDto), total };
}

export async function getExpenseRecordById(
  businessId: string,
  expenseId: string
): Promise<ExpenseRecordDto> {
  const doc = await ExpenseRecordModel.findOne({ _id: expenseId, businessId });
  if (!doc) {
    throw new NotFoundError('Expense record not found', 'EXPENSE_RECORD_NOT_FOUND');
  }
  return toExpenseRecordDto(doc);
}

export async function getExpenseSummary(
  businessId: string,
  options: {
    currency: CurrencyCode;
    groupBy: SummaryGroupBy;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<ExpenseSummaryDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const filter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
    paymentStatus: { $ne: 'cancelled' },
  };
  if (options.fromDate || options.toDate) {
    filter.expenseDate = {
      ...(options.fromDate ? { $gte: options.fromDate } : {}),
      ...(options.toDate ? { $lte: options.toDate } : {}),
    };
  }

  const records = await ExpenseRecordModel.find(filter).sort({ expenseDate: 1 });

  let totalMinor = 0n;
  let paidMinor = 0n;
  let pendingMinor = 0n;
  let overdueMinor = 0n;
  let recurringCount = 0;

  const byCategoryMap = new Map<string, { total: bigint; count: number }>();
  const byPeriodMap = new Map<string, { total: bigint; count: number }>();

  for (const rec of records) {
    const amountMinor = decimal128ToMinorUnits(rec.amount);
    totalMinor += amountMinor;
    if (rec.isRecurring) recurringCount += 1;

    const effectiveStatus = resolveEffectiveExpenseStatus(rec);
    if (effectiveStatus === 'paid') {
      paidMinor += amountMinor;
    } else if (effectiveStatus === 'overdue') {
      overdueMinor += amountMinor;
    } else if (effectiveStatus === 'pending') {
      pendingMinor += amountMinor;
    }

    const cat = byCategoryMap.get(rec.category) ?? { total: 0n, count: 0 };
    cat.total += amountMinor;
    cat.count += 1;
    byCategoryMap.set(rec.category, cat);

    const periodKey = formatPeriodBucket(rec.expenseDate, options.groupBy);
    const p = byPeriodMap.get(periodKey) ?? { total: 0n, count: 0 };
    p.total += amountMinor;
    p.count += 1;
    byPeriodMap.set(periodKey, p);
  }

  return {
    businessId,
    currency: options.currency,
    groupBy: options.groupBy,
    period: {
      fromDate: options.fromDate ? options.fromDate.toISOString() : null,
      toDate: options.toDate ? options.toDate.toISOString() : null,
    },
    totalExpenses: minorUnitsToDecimalString(totalMinor),
    paidTotal: minorUnitsToDecimalString(paidMinor),
    pendingTotal: minorUnitsToDecimalString(pendingMinor),
    overdueTotal: minorUnitsToDecimalString(overdueMinor),
    recurringCount,
    recordCount: records.length,
    byCategory: Array.from(byCategoryMap.entries()).map(([category, val]) => ({
      category,
      total: minorUnitsToDecimalString(val.total),
      count: val.count,
    })),
    byPeriod: Array.from(byPeriodMap.entries()).map(([period, val]) => ({
      period,
      total: minorUnitsToDecimalString(val.total),
      count: val.count,
    })),
  };
}
