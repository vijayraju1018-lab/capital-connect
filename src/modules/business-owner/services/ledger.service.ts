import crypto from 'node:crypto';
import { ClientSession, Types } from 'mongoose';
import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  LedgerEntryType,
  PaymentMethod,
  TransactionCategory,
  TransactionStatus,
} from '../constants/financial.constants';
import {
  BusinessModel,
  FinancialAccountDocument,
  FinancialAccountModel,
  LedgerLine,
  LedgerTransactionDocument,
  LedgerTransactionModel,
} from '../models';
import {
  computeBalancedTotals,
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import {
  AdjustTransactionInput,
  CreateLedgerTransactionInput,
  LedgerLineInput,
  RecordExpenseInput,
  RecordRevenueInput,
  ReverseTransactionInput,
  UpdateDraftTransactionInput,
  VoidTransactionInput,
} from '../validators/financial.validators';
import { recordAuditEvent } from './audit-log.service';
import { assertFinancialPeriodOpen } from './financial-period.guard';

export interface LedgerLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  side: 'debit' | 'credit';
  amount: string;
  memo?: string;
}

export interface LedgerTransactionDto {
  id: string;
  businessId: string;
  ownerId: string;
  transactionNumber: string;
  entryType: LedgerEntryType;
  transactionDate: Date;
  description: string;
  category: TransactionCategory;
  currency: CurrencyCode;
  paymentMethod?: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  counterpartyName?: string;
  status: TransactionStatus;
  lines: LedgerLineDto[];
  totalDebit: string;
  totalCredit: string;
  reversesTransactionId?: string;
  reversedByTransactionId?: string;
  adjustsTransactionId?: string;
  reversalReason?: string;
  voidReason?: string;
  postedAt?: Date;
  postedBy?: string;
  reversedAt?: Date;
  reversedBy?: string;
  voidedAt?: Date;
  voidedBy?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toLedgerTransactionDto(tx: LedgerTransactionDocument): LedgerTransactionDto {
  return {
    id: tx._id.toString(),
    businessId: tx.businessId.toString(),
    ownerId: tx.ownerId,
    transactionNumber: tx.transactionNumber,
    entryType: tx.entryType,
    transactionDate: tx.transactionDate,
    description: tx.description,
    category: tx.category,
    currency: tx.currency,
    paymentMethod: tx.paymentMethod,
    referenceNumber: tx.referenceNumber,
    idempotencyKey: tx.idempotencyKey,
    counterpartyName: tx.counterpartyName,
    status: tx.status,
    lines: tx.lines.map((line) => ({
      accountId: line.accountId.toString(),
      accountCode: line.accountCode,
      accountName: line.accountName,
      accountType: line.accountType,
      side: line.side,
      amount: minorUnitsToDecimalString(decimal128ToMinorUnits(line.amount)),
      memo: line.memo,
    })),
    totalDebit: minorUnitsToDecimalString(decimal128ToMinorUnits(tx.totalDebit)),
    totalCredit: minorUnitsToDecimalString(decimal128ToMinorUnits(tx.totalCredit)),
    reversesTransactionId: tx.reversesTransactionId?.toString(),
    reversedByTransactionId: tx.reversedByTransactionId?.toString(),
    adjustsTransactionId: tx.adjustsTransactionId?.toString(),
    reversalReason: tx.reversalReason,
    voidReason: tx.voidReason,
    postedAt: tx.postedAt,
    postedBy: tx.postedBy,
    reversedAt: tx.reversedAt,
    reversedBy: tx.reversedBy,
    voidedAt: tx.voidedAt,
    voidedBy: tx.voidedBy,
    createdBy: tx.createdBy,
    createdAt: tx.createdAt,
    updatedAt: tx.updatedAt,
  };
}

function generateTransactionNumber(): string {
  const ts = Date.now().toString(36).toUpperCase();
  const suffix = crypto.randomUUID().slice(0, 6).toUpperCase();
  return `TXN-${ts}-${suffix}`;
}

async function resolveAndValidateLines(
  businessId: string,
  currency: CurrencyCode,
  lineInputs: LedgerLineInput[],
  session?: ClientSession
): Promise<{
  resolvedLines: LedgerLine[];
  totalDebitMinor: bigint;
  totalCreditMinor: bigint;
  accountMap: Map<string, FinancialAccountDocument>;
}> {
  const uniqueIds = Array.from(new Set(lineInputs.map((line) => line.accountId)));
  const accounts = await FinancialAccountModel.find({
    _id: { $in: uniqueIds },
    businessId,
    isActive: true,
  }).session(session ?? null);

  const accountMap = new Map<string, FinancialAccountDocument>();
  for (const account of accounts) {
    accountMap.set(account._id.toString(), account);
  }

  for (const id of uniqueIds) {
    const account = accountMap.get(id);
    if (!account) {
      throw new BadRequestError(
        `Account "${id}" does not exist, is inactive, or does not belong to this business`,
        'INVALID_LEDGER_ACCOUNT'
      );
    }

    if (account.currency !== currency) {
      throw new ValidationError(
        `Account "${account.accountCode}" currency (${account.currency}) does not match transaction currency (${currency})`,
        'CURRENCY_MISMATCH'
      );
    }
  }

  const parsedLines = lineInputs.map((line) => {
    const account = accountMap.get(line.accountId)!;
    const amountMinor = parseMoneyToMinorUnits(line.amount);
    return {
      account,
      side: line.side,
      amountMinor,
      memo: line.memo,
    };
  });

  const totals = computeBalancedTotals(
    parsedLines.map((line) => ({ side: line.side, amountMinor: line.amountMinor }))
  );

  if (!totals.isBalanced) {
    throw new ValidationError(
      'Double-entry validation failed: total debits must strictly equal total credits',
      'UNBALANCED_LEDGER_ENTRY'
    );
  }

  const resolvedLines: LedgerLine[] = parsedLines.map((line) => ({
    accountId: line.account._id,
    accountCode: line.account.accountCode,
    accountName: line.account.name,
    accountType: line.account.accountType,
    side: line.side,
    amount: minorUnitsToDecimal128(line.amountMinor),
    memo: line.memo,
  }));

  return {
    resolvedLines,
    totalDebitMinor: totals.totalDebitMinor,
    totalCreditMinor: totals.totalCreditMinor,
    accountMap,
  };
}

async function assertNoDuplicateTransaction(
  businessId: string,
  referenceNumber?: string,
  idempotencyKey?: string,
  excludeTransactionId?: string,
  session?: ClientSession
): Promise<void> {
  if (referenceNumber) {
    const filter: Record<string, unknown> = {
      businessId,
      referenceNumber,
      status: { $in: ['draft', 'posted'] },
    };
    if (excludeTransactionId) {
      filter._id = { $ne: excludeTransactionId };
    }
    const duplicateRef = await LedgerTransactionModel.findOne(filter)
      .select('_id')
      .session(session ?? null);

    if (duplicateRef) {
      throw new ConflictError(
        `A transaction with referenceNumber "${referenceNumber}" already exists for this business`,
        'DUPLICATE_TRANSACTION_REFERENCE'
      );
    }
  }

  if (idempotencyKey) {
    const filter: Record<string, unknown> = {
      businessId,
      idempotencyKey,
    };
    if (excludeTransactionId) {
      filter._id = { $ne: excludeTransactionId };
    }
    const duplicateKey = await LedgerTransactionModel.findOne(filter)
      .select('_id')
      .session(session ?? null);

    if (duplicateKey) {
      throw new ConflictError(
        `A transaction with idempotencyKey "${idempotencyKey}" has already been recorded`,
        'DUPLICATE_IDEMPOTENCY_KEY'
      );
    }
  }
}

export interface CreatePostedLedgerEntryParams {
  businessId: string;
  ownerId: string;
  entryType: LedgerEntryType;
  transactionDate: Date;
  description: string;
  category: TransactionCategory;
  currency: CurrencyCode;
  paymentMethod?: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  counterpartyName?: string;
  lines: LedgerLineInput[];
  actor: AuthenticatedUser;
  requestId?: string;
  session?: ClientSession;
  allowClosedPeriod?: boolean;
}

/**
 * Reusable atomic helper for Phase 4 domain services to create a posted double-entry
 * LedgerTransaction within an active MongoDB session.
 */
export async function createPostedLedgerEntryInSession(
  params: CreatePostedLedgerEntryParams
): Promise<{
  transaction: LedgerTransactionDocument;
  accountMap: Map<string, FinancialAccountDocument>;
}> {
  if (!params.allowClosedPeriod) {
    await assertFinancialPeriodOpen(params.businessId, params.transactionDate, params.session);
  }

  await assertNoDuplicateTransaction(
    params.businessId,
    params.referenceNumber,
    params.idempotencyKey,
    undefined,
    params.session
  );

  const { resolvedLines, totalDebitMinor, totalCreditMinor, accountMap } =
    await resolveAndValidateLines(
      params.businessId,
      params.currency,
      params.lines,
      params.session
    );

  const now = new Date();
  const [created] = await LedgerTransactionModel.create(
    [
      {
        businessId: new Types.ObjectId(params.businessId),
        ownerId: params.ownerId,
        transactionNumber: generateTransactionNumber(),
        entryType: params.entryType,
        transactionDate: params.transactionDate,
        description: params.description,
        category: params.category,
        currency: params.currency,
        paymentMethod: params.paymentMethod,
        referenceNumber: params.referenceNumber,
        idempotencyKey: params.idempotencyKey,
        counterpartyName: params.counterpartyName,
        status: 'posted',
        lines: resolvedLines,
        totalDebit: minorUnitsToDecimal128(totalDebitMinor),
        totalCredit: minorUnitsToDecimal128(totalCreditMinor),
        postedAt: now,
        postedBy: params.actor.userId,
        createdBy: params.actor.userId,
      },
    ],
    params.session ? { session: params.session } : undefined
  );

  await recordAuditEvent({
    businessId: created.businessId,
    ownerId: params.ownerId,
    actorUserId: params.actor.userId,
    actorRole: params.actor.role,
    action: 'LEDGER_TRANSACTION_POSTED',
    entityType: 'ledger_transaction',
    entityId: created._id.toString(),
    newState: {
      transactionNumber: created.transactionNumber,
      entryType: created.entryType,
      status: created.status,
      currency: created.currency,
      totalDebit: minorUnitsToDecimalString(totalDebitMinor),
    },
    requestId: params.requestId,
    session: params.session,
  });

  return { transaction: created, accountMap };
}

export async function createLedgerTransaction(
  businessId: string,
  input: CreateLedgerTransactionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    await assertFinancialPeriodOpen(businessId, input.transactionDate, session);

    await assertNoDuplicateTransaction(
      businessId,
      input.referenceNumber,
      input.idempotencyKey,
      undefined,
      session
    );

    const { resolvedLines, totalDebitMinor, totalCreditMinor } = await resolveAndValidateLines(
      businessId,
      input.currency,
      input.lines,
      session
    );

    const now = new Date();
    const isPosted = input.status === 'posted';

    const [created] = await LedgerTransactionModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          transactionNumber: generateTransactionNumber(),
          entryType: input.entryType,
          transactionDate: input.transactionDate,
          description: input.description,
          category: input.category,
          currency: input.currency,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          counterpartyName: input.counterpartyName,
          status: input.status,
          lines: resolvedLines,
          totalDebit: minorUnitsToDecimal128(totalDebitMinor),
          totalCredit: minorUnitsToDecimal128(totalCreditMinor),
          postedAt: isPosted ? now : undefined,
          postedBy: isPosted ? actor.userId : undefined,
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
      action: isPosted ? 'LEDGER_TRANSACTION_POSTED' : 'LEDGER_TRANSACTION_DRAFT_CREATED',
      entityType: 'ledger_transaction',
      entityId: created._id.toString(),
      newState: {
        transactionNumber: created.transactionNumber,
        entryType: created.entryType,
        status: created.status,
        currency: created.currency,
        totalDebit: minorUnitsToDecimalString(totalDebitMinor),
      },
      requestId,
      session,
    });

    return toLedgerTransactionDto(created);
  });
}

export async function recordRevenueTransaction(
  businessId: string,
  input: RecordRevenueInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    await assertFinancialPeriodOpen(businessId, input.transactionDate, session);

    await assertNoDuplicateTransaction(
      businessId,
      input.referenceNumber,
      input.idempotencyKey,
      undefined,
      session
    );

    const { resolvedLines, totalDebitMinor, totalCreditMinor, accountMap } =
      await resolveAndValidateLines(
        businessId,
        input.currency,
        [
          { accountId: input.debitAccountId, side: 'debit', amount: input.amount },
          { accountId: input.revenueAccountId, side: 'credit', amount: input.amount },
        ],
        session
      );

    const debitAccount = accountMap.get(input.debitAccountId)!;
    const revenueAccount = accountMap.get(input.revenueAccountId)!;

    if (debitAccount.accountType !== 'asset') {
      throw new ValidationError(
        'Revenue debitAccountId must reference an asset account (e.g., cash, bank, or accounts receivable)',
        'INVALID_REVENUE_DEBIT_ACCOUNT'
      );
    }

    if (revenueAccount.accountType !== 'revenue') {
      throw new ValidationError(
        'Revenue revenueAccountId must reference a revenue account',
        'INVALID_REVENUE_CREDIT_ACCOUNT'
      );
    }

    const now = new Date();
    const isPosted = input.status === 'posted';

    const [created] = await LedgerTransactionModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          transactionNumber: generateTransactionNumber(),
          entryType: 'revenue',
          transactionDate: input.transactionDate,
          description: input.description,
          category: input.category,
          currency: input.currency,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          counterpartyName: input.counterpartyName,
          status: input.status,
          lines: resolvedLines,
          totalDebit: minorUnitsToDecimal128(totalDebitMinor),
          totalCredit: minorUnitsToDecimal128(totalCreditMinor),
          postedAt: isPosted ? now : undefined,
          postedBy: isPosted ? actor.userId : undefined,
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
      action: 'REVENUE_RECORDED',
      entityType: 'ledger_transaction',
      entityId: created._id.toString(),
      newState: {
        transactionNumber: created.transactionNumber,
        status: created.status,
        category: created.category,
        currency: created.currency,
        amount: input.amount,
      },
      requestId,
      session,
    });

    return toLedgerTransactionDto(created);
  });
}

export async function recordExpenseTransaction(
  businessId: string,
  input: RecordExpenseInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    await assertFinancialPeriodOpen(businessId, input.transactionDate, session);

    await assertNoDuplicateTransaction(
      businessId,
      input.referenceNumber,
      input.idempotencyKey,
      undefined,
      session
    );

    const { resolvedLines, totalDebitMinor, totalCreditMinor, accountMap } =
      await resolveAndValidateLines(
        businessId,
        input.currency,
        [
          { accountId: input.expenseAccountId, side: 'debit', amount: input.amount },
          { accountId: input.creditAccountId, side: 'credit', amount: input.amount },
        ],
        session
      );

    const expenseAccount = accountMap.get(input.expenseAccountId)!;
    const creditAccount = accountMap.get(input.creditAccountId)!;

    if (expenseAccount.accountType !== 'expense') {
      throw new ValidationError(
        'Expense expenseAccountId must reference an expense account',
        'INVALID_EXPENSE_DEBIT_ACCOUNT'
      );
    }

    if (creditAccount.accountType !== 'asset' && creditAccount.accountType !== 'liability') {
      throw new ValidationError(
        'Expense creditAccountId must reference an asset (cash/bank) or liability (accounts payable) account',
        'INVALID_EXPENSE_CREDIT_ACCOUNT'
      );
    }

    const now = new Date();
    const isPosted = input.status === 'posted';

    const [created] = await LedgerTransactionModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          transactionNumber: generateTransactionNumber(),
          entryType: 'expense',
          transactionDate: input.transactionDate,
          description: input.description,
          category: input.category,
          currency: input.currency,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          counterpartyName: input.counterpartyName,
          status: input.status,
          lines: resolvedLines,
          totalDebit: minorUnitsToDecimal128(totalDebitMinor),
          totalCredit: minorUnitsToDecimal128(totalCreditMinor),
          postedAt: isPosted ? now : undefined,
          postedBy: isPosted ? actor.userId : undefined,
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
      action: 'EXPENSE_RECORDED',
      entityType: 'ledger_transaction',
      entityId: created._id.toString(),
      newState: {
        transactionNumber: created.transactionNumber,
        status: created.status,
        category: created.category,
        currency: created.currency,
        amount: input.amount,
      },
      requestId,
      session,
    });

    return toLedgerTransactionDto(created);
  });
}

export async function listLedgerTransactions(
  businessId: string,
  query: {
    page: number;
    limit: number;
    status?: TransactionStatus;
    entryType?: LedgerEntryType;
    category?: TransactionCategory;
    accountId?: string;
    currency?: CurrencyCode;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<{ items: LedgerTransactionDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.status) filter.status = query.status;
  if (query.entryType) filter.entryType = query.entryType;
  if (query.category) filter.category = query.category;
  if (query.currency) filter.currency = query.currency;
  if (query.accountId) filter['lines.accountId'] = new Types.ObjectId(query.accountId);
  if (query.fromDate || query.toDate) {
    filter.transactionDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    LedgerTransactionModel.find(filter)
      .sort({ transactionDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit),
    LedgerTransactionModel.countDocuments(filter),
  ]);

  return { items: items.map(toLedgerTransactionDto), total };
}

export async function getLedgerTransactionById(
  businessId: string,
  transactionId: string
): Promise<LedgerTransactionDto> {
  const tx = await LedgerTransactionModel.findOne({ _id: transactionId, businessId });
  if (!tx) {
    throw new NotFoundError('Ledger transaction not found', 'LEDGER_TRANSACTION_NOT_FOUND');
  }
  return toLedgerTransactionDto(tx);
}

export async function updateDraftTransaction(
  businessId: string,
  transactionId: string,
  input: UpdateDraftTransactionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const tx = await LedgerTransactionModel.findOne({
      _id: transactionId,
      businessId,
    }).session(session ?? null);

    if (!tx) {
      throw new NotFoundError('Ledger transaction not found', 'LEDGER_TRANSACTION_NOT_FOUND');
    }

    if (tx.status !== 'draft') {
      throw new ConflictError(
        'Posted, reversed, or voided transactions are immutable and cannot be modified; use reversal or adjustment entries instead',
        'IMMUTABLE_POSTED_TRANSACTION'
      );
    }

    await assertFinancialPeriodOpen(businessId, tx.transactionDate, session);
    if (input.transactionDate !== undefined) {
      await assertFinancialPeriodOpen(businessId, input.transactionDate, session);
    }

    if (input.referenceNumber !== undefined) {
      await assertNoDuplicateTransaction(
        businessId,
        input.referenceNumber,
        undefined,
        tx._id.toString(),
        session
      );
    }

    const nextCurrency = input.currency ?? tx.currency;
    const linesToValidate: LedgerLineInput[] =
      input.lines ??
      tx.lines.map((line) => ({
        accountId: line.accountId.toString(),
        side: line.side,
        amount: minorUnitsToDecimalString(decimal128ToMinorUnits(line.amount)),
        memo: line.memo,
      }));

    const { resolvedLines, totalDebitMinor, totalCreditMinor } = await resolveAndValidateLines(
      businessId,
      nextCurrency,
      linesToValidate,
      session
    );

    const previousState = {
      description: tx.description,
      currency: tx.currency,
      totalDebit: minorUnitsToDecimalString(decimal128ToMinorUnits(tx.totalDebit)),
    };

    if (input.transactionDate !== undefined) tx.transactionDate = input.transactionDate;
    if (input.description !== undefined) tx.description = input.description;
    if (input.category !== undefined) tx.category = input.category;
    if (input.currency !== undefined) tx.currency = input.currency;
    if (input.paymentMethod !== undefined) tx.paymentMethod = input.paymentMethod;
    if (input.referenceNumber !== undefined) tx.referenceNumber = input.referenceNumber;
    if (input.counterpartyName !== undefined) tx.counterpartyName = input.counterpartyName;

    tx.lines = resolvedLines;
    tx.totalDebit = minorUnitsToDecimal128(totalDebitMinor);
    tx.totalCredit = minorUnitsToDecimal128(totalCreditMinor);

    await tx.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: tx.businessId,
      ownerId: tx.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'LEDGER_DRAFT_UPDATED',
      entityType: 'ledger_transaction',
      entityId: tx._id.toString(),
      previousState,
      newState: {
        description: tx.description,
        currency: tx.currency,
        totalDebit: minorUnitsToDecimalString(totalDebitMinor),
      },
      requestId,
      session,
    });

    return toLedgerTransactionDto(tx);
  });
}

export async function postDraftTransaction(
  businessId: string,
  transactionId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const tx = await LedgerTransactionModel.findOne({
      _id: transactionId,
      businessId,
    }).session(session ?? null);

    if (!tx) {
      throw new NotFoundError('Ledger transaction not found', 'LEDGER_TRANSACTION_NOT_FOUND');
    }

    if (tx.status !== 'draft') {
      throw new ConflictError(
        `Transaction in "${tx.status}" status cannot be posted`,
        'INVALID_TRANSACTION_STATUS'
      );
    }

    await assertFinancialPeriodOpen(businessId, tx.transactionDate, session);

    await resolveAndValidateLines(
      businessId,
      tx.currency,
      tx.lines.map((line) => ({
        accountId: line.accountId.toString(),
        side: line.side,
        amount: minorUnitsToDecimalString(decimal128ToMinorUnits(line.amount)),
        memo: line.memo,
      })),
      session
    );

    tx.status = 'posted';
    tx.postedAt = new Date();
    tx.postedBy = actor.userId;

    await tx.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: tx.businessId,
      ownerId: tx.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'LEDGER_TRANSACTION_POSTED',
      entityType: 'ledger_transaction',
      entityId: tx._id.toString(),
      previousState: { status: 'draft' },
      newState: { status: 'posted', transactionNumber: tx.transactionNumber },
      requestId,
      session,
    });

    return toLedgerTransactionDto(tx);
  });
}

export async function voidDraftTransaction(
  businessId: string,
  transactionId: string,
  input: VoidTransactionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const tx = await LedgerTransactionModel.findOne({
      _id: transactionId,
      businessId,
    }).session(session ?? null);

    if (!tx) {
      throw new NotFoundError('Ledger transaction not found', 'LEDGER_TRANSACTION_NOT_FOUND');
    }

    if (tx.status !== 'draft') {
      throw new ConflictError(
        'Posted transactions cannot be voided or deleted; create a reversal entry instead',
        'IMMUTABLE_POSTED_TRANSACTION'
      );
    }

    await assertFinancialPeriodOpen(businessId, tx.transactionDate, session);

    tx.status = 'voided';
    tx.voidReason = input.reason;
    tx.voidedAt = new Date();
    tx.voidedBy = actor.userId;

    await tx.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: tx.businessId,
      ownerId: tx.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'LEDGER_DRAFT_VOIDED',
      entityType: 'ledger_transaction',
      entityId: tx._id.toString(),
      previousState: { status: 'draft' },
      newState: { status: 'voided', voidReason: input.reason },
      notes: input.reason,
      requestId,
      session,
    });

    return toLedgerTransactionDto(tx);
  });
}

export async function reversePostedTransaction(
  businessId: string,
  transactionId: string,
  input: ReverseTransactionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ original: LedgerTransactionDto; reversal: LedgerTransactionDto }> {
  return runInTransaction(async (session) => {
    const original = await LedgerTransactionModel.findOne({
      _id: transactionId,
      businessId,
    }).session(session ?? null);

    if (!original) {
      throw new NotFoundError('Ledger transaction not found', 'LEDGER_TRANSACTION_NOT_FOUND');
    }

    if (original.status === 'reversed') {
      throw new ConflictError(
        'This transaction has already been reversed',
        'ALREADY_REVERSED'
      );
    }

    if (original.status !== 'posted') {
      throw new ConflictError(
        `Transaction in "${original.status}" status cannot be reversed`,
        'INVALID_TRANSACTION_STATUS'
      );
    }

    const reversalDate = input.reversalDate ?? new Date();
    await assertFinancialPeriodOpen(businessId, original.transactionDate, session);
    await assertFinancialPeriodOpen(businessId, reversalDate, session);

    const now = new Date();
    const reversedLines: LedgerLine[] = original.lines.map((line) => ({
      accountId: line.accountId,
      accountCode: line.accountCode,
      accountName: line.accountName,
      accountType: line.accountType,
      side: line.side === 'debit' ? 'credit' : 'debit',
      amount: line.amount,
      memo: `Reversal of ${original.transactionNumber}`,
    }));

    const [reversal] = await LedgerTransactionModel.create(
      [
        {
          businessId: original.businessId,
          ownerId: original.ownerId,
          transactionNumber: generateTransactionNumber(),
          entryType: 'reversal',
          transactionDate: reversalDate,
          description: `Reversal of ${original.transactionNumber}: ${input.reason}`,
          category: original.category,
          currency: original.currency,
          paymentMethod: original.paymentMethod,
          counterpartyName: original.counterpartyName,
          status: 'posted',
          lines: reversedLines,
          totalDebit: original.totalCredit,
          totalCredit: original.totalDebit,
          reversesTransactionId: original._id,
          reversalReason: input.reason,
          postedAt: now,
          postedBy: actor.userId,
          createdBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    original.status = 'reversed';
    original.reversedByTransactionId = reversal._id;
    original.reversedAt = now;
    original.reversedBy = actor.userId;

    await original.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: original.businessId,
      ownerId: original.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'LEDGER_TRANSACTION_REVERSED',
      entityType: 'ledger_transaction',
      entityId: original._id.toString(),
      previousState: { status: 'posted' },
      newState: {
        status: 'reversed',
        reversedByTransactionId: reversal._id.toString(),
        reversalTransactionNumber: reversal.transactionNumber,
      },
      notes: input.reason,
      requestId,
      session,
    });

    return {
      original: toLedgerTransactionDto(original),
      reversal: toLedgerTransactionDto(reversal),
    };
  });
}

export async function createAdjustmentTransaction(
  businessId: string,
  transactionId: string,
  input: AdjustTransactionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LedgerTransactionDto> {
  return runInTransaction(async (session) => {
    const original = await LedgerTransactionModel.findOne({
      _id: transactionId,
      businessId,
    }).session(session ?? null);

    if (!original) {
      throw new NotFoundError('Original ledger transaction not found', 'LEDGER_TRANSACTION_NOT_FOUND');
    }

    if (original.status !== 'posted') {
      throw new ConflictError(
        `Only posted transactions can be adjusted (current status: "${original.status}")`,
        'INVALID_TRANSACTION_STATUS'
      );
    }

    await assertFinancialPeriodOpen(businessId, input.transactionDate, session);

    await assertNoDuplicateTransaction(
      businessId,
      input.referenceNumber,
      input.idempotencyKey,
      undefined,
      session
    );

    const { resolvedLines, totalDebitMinor, totalCreditMinor } = await resolveAndValidateLines(
      businessId,
      original.currency,
      input.lines,
      session
    );

    const now = new Date();
    const [adjustment] = await LedgerTransactionModel.create(
      [
        {
          businessId: original.businessId,
          ownerId: original.ownerId,
          transactionNumber: generateTransactionNumber(),
          entryType: 'adjustment',
          transactionDate: input.transactionDate,
          description: `${input.description} (Adjustment for ${original.transactionNumber})`,
          category: original.category,
          currency: original.currency,
          paymentMethod: original.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          counterpartyName: original.counterpartyName,
          status: 'posted',
          lines: resolvedLines,
          totalDebit: minorUnitsToDecimal128(totalDebitMinor),
          totalCredit: minorUnitsToDecimal128(totalCreditMinor),
          adjustsTransactionId: original._id,
          reversalReason: input.reason,
          postedAt: now,
          postedBy: actor.userId,
          createdBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    await recordAuditEvent({
      businessId: original.businessId,
      ownerId: original.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'LEDGER_TRANSACTION_ADJUSTED',
      entityType: 'ledger_transaction',
      entityId: adjustment._id.toString(),
      newState: {
        transactionNumber: adjustment.transactionNumber,
        adjustsTransactionId: original._id.toString(),
        totalDebit: minorUnitsToDecimalString(totalDebitMinor),
      },
      notes: input.reason,
      requestId,
      session,
    });

    return toLedgerTransactionDto(adjustment);
  });
}
