import { Types } from 'mongoose';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  ACCOUNT_NORMAL_BALANCE,
  AccountType,
  CASH_EQUIVALENT_SUB_TYPES,
} from '../constants/financial.constants';
import {
  BusinessModel,
  FinancialAccountDocument,
  FinancialAccountModel,
  LedgerTransactionModel,
} from '../models';
import { decimal128ToMinorUnits, minorUnitsToDecimalString } from '../utils/money.util';
import {
  CreateFinancialAccountInput,
  UpdateFinancialAccountInput,
} from '../validators/financial.validators';
import { recordAuditEvent } from './audit-log.service';

export interface FinancialAccountDto {
  id: string;
  businessId: string;
  ownerId: string;
  accountCode: string;
  name: string;
  accountType: AccountType;
  normalBalance: 'debit' | 'credit';
  subType: string;
  currency: CurrencyCode;
  isCashEquivalent: boolean;
  description?: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FinancialAccountBalanceDto {
  account: FinancialAccountDto;
  totalDebits: string;
  totalCredits: string;
  netBalance: string;
}

export function toFinancialAccountDto(account: FinancialAccountDocument): FinancialAccountDto {
  return {
    id: account._id.toString(),
    businessId: account.businessId.toString(),
    ownerId: account.ownerId,
    accountCode: account.accountCode,
    name: account.name,
    accountType: account.accountType,
    normalBalance: account.normalBalance,
    subType: account.subType,
    currency: account.currency,
    isCashEquivalent: account.isCashEquivalent,
    description: account.description,
    isActive: account.isActive,
    createdBy: account.createdBy,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}

async function computeAccountTotalsMinor(
  businessId: string,
  accountId: Types.ObjectId
): Promise<{ debitMinor: bigint; creditMinor: bigint }> {
  const transactions = await LedgerTransactionModel.find({
    businessId,
    status: { $in: ['posted', 'reversed'] },
    'lines.accountId': accountId,
  }).select('lines');

  let debitMinor = 0n;
  let creditMinor = 0n;

  for (const tx of transactions) {
    for (const line of tx.lines) {
      if (line.accountId.toString() === accountId.toString()) {
        const amountMinor = decimal128ToMinorUnits(line.amount);
        if (line.side === 'debit') {
          debitMinor += amountMinor;
        } else {
          creditMinor += amountMinor;
        }
      }
    }
  }

  return { debitMinor, creditMinor };
}

export async function createFinancialAccount(
  businessId: string,
  input: CreateFinancialAccountInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<FinancialAccountDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true });
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const existing = await FinancialAccountModel.findOne({
    businessId: business._id,
    accountCode: input.accountCode,
  }).select('_id');

  if (existing) {
    throw new ConflictError(
      `Account code "${input.accountCode}" already exists for this business`,
      'DUPLICATE_ACCOUNT_CODE'
    );
  }

  const isCashEquivalent =
    input.isCashEquivalent ??
    (input.accountType === 'asset' && CASH_EQUIVALENT_SUB_TYPES.includes(input.subType));

  const account = await FinancialAccountModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    accountCode: input.accountCode,
    name: input.name,
    accountType: input.accountType,
    normalBalance: ACCOUNT_NORMAL_BALANCE[input.accountType],
    subType: input.subType,
    currency: input.currency,
    isCashEquivalent,
    description: input.description,
    isActive: true,
    createdBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'FINANCIAL_ACCOUNT_CREATED',
    entityType: 'financial_account',
    entityId: account._id.toString(),
    newState: {
      accountCode: account.accountCode,
      name: account.name,
      accountType: account.accountType,
      currency: account.currency,
      isCashEquivalent: account.isCashEquivalent,
    },
    requestId,
  });

  return toFinancialAccountDto(account);
}

export async function listFinancialAccounts(
  businessId: string,
  query: {
    accountType?: AccountType;
    currency?: CurrencyCode;
    isActive?: boolean;
  }
): Promise<FinancialAccountDto[]> {
  const filter: Record<string, unknown> = { businessId };
  if (query.accountType !== undefined) filter.accountType = query.accountType;
  if (query.currency !== undefined) filter.currency = query.currency;
  if (query.isActive !== undefined) filter.isActive = query.isActive;

  const accounts = await FinancialAccountModel.find(filter).sort({ accountCode: 1 });
  return accounts.map(toFinancialAccountDto);
}

export async function getFinancialAccountWithBalance(
  businessId: string,
  accountId: string
): Promise<FinancialAccountBalanceDto> {
  const account = await FinancialAccountModel.findOne({ _id: accountId, businessId });
  if (!account) {
    throw new NotFoundError('Financial account not found', 'FINANCIAL_ACCOUNT_NOT_FOUND');
  }

  const { debitMinor, creditMinor } = await computeAccountTotalsMinor(businessId, account._id);
  const netMinor =
    account.normalBalance === 'debit' ? debitMinor - creditMinor : creditMinor - debitMinor;

  return {
    account: toFinancialAccountDto(account),
    totalDebits: minorUnitsToDecimalString(debitMinor),
    totalCredits: minorUnitsToDecimalString(creditMinor),
    netBalance: minorUnitsToDecimalString(netMinor),
  };
}

export async function updateFinancialAccount(
  businessId: string,
  accountId: string,
  input: UpdateFinancialAccountInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<FinancialAccountDto> {
  const account = await FinancialAccountModel.findOne({ _id: accountId, businessId });
  if (!account) {
    throw new NotFoundError('Financial account not found', 'FINANCIAL_ACCOUNT_NOT_FOUND');
  }

  const nextAccountType = input.accountType ?? account.accountType;
  const nextIsCashEquivalent = input.isCashEquivalent ?? account.isCashEquivalent;
  if (nextIsCashEquivalent && nextAccountType !== 'asset') {
    throw new ValidationError(
      'Only asset accounts can be marked as cash-equivalent',
      'VALIDATION_ERROR'
    );
  }

  const structuralChangeRequested =
    (input.accountType !== undefined && input.accountType !== account.accountType) ||
    (input.currency !== undefined && input.currency !== account.currency) ||
    (input.isCashEquivalent !== undefined &&
      input.isCashEquivalent !== account.isCashEquivalent);

  if (structuralChangeRequested) {
    const hasPostedUsage = await LedgerTransactionModel.exists({
      businessId,
      status: { $in: ['posted', 'reversed'] },
      'lines.accountId': account._id,
    });

    if (hasPostedUsage) {
      throw new ConflictError(
        'Cannot change accountType, currency, or cash-equivalent flag after ledger transactions have been posted',
        'ACCOUNT_HAS_POSTED_TRANSACTIONS'
      );
    }
  }

  const previousState = {
    name: account.name,
    accountType: account.accountType,
    subType: account.subType,
    currency: account.currency,
    isCashEquivalent: account.isCashEquivalent,
  };

  if (input.name !== undefined) account.name = input.name;
  if (input.description !== undefined) account.description = input.description;
  if (input.subType !== undefined) account.subType = input.subType;
  if (input.accountType !== undefined) {
    account.accountType = input.accountType;
    account.normalBalance = ACCOUNT_NORMAL_BALANCE[input.accountType];
  }
  if (input.currency !== undefined) account.currency = input.currency;
  if (input.isCashEquivalent !== undefined) account.isCashEquivalent = input.isCashEquivalent;

  await account.save();

  await recordAuditEvent({
    businessId: account.businessId,
    ownerId: account.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'FINANCIAL_ACCOUNT_UPDATED',
    entityType: 'financial_account',
    entityId: account._id.toString(),
    previousState,
    newState: {
      name: account.name,
      accountType: account.accountType,
      subType: account.subType,
      currency: account.currency,
      isCashEquivalent: account.isCashEquivalent,
    },
    requestId,
  });

  return toFinancialAccountDto(account);
}

export async function deactivateFinancialAccount(
  businessId: string,
  accountId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<FinancialAccountDto> {
  const account = await FinancialAccountModel.findOne({ _id: accountId, businessId });
  if (!account) {
    throw new NotFoundError('Financial account not found', 'FINANCIAL_ACCOUNT_NOT_FOUND');
  }

  if (!account.isActive) {
    return toFinancialAccountDto(account);
  }

  const hasDraftUsage = await LedgerTransactionModel.exists({
    businessId,
    status: 'draft',
    'lines.accountId': account._id,
  });

  if (hasDraftUsage) {
    throw new ConflictError(
      'Cannot deactivate account referenced by active draft transactions',
      'ACCOUNT_IN_DRAFT_TRANSACTIONS'
    );
  }

  const { debitMinor, creditMinor } = await computeAccountTotalsMinor(businessId, account._id);
  if (debitMinor !== creditMinor) {
    throw new ConflictError(
      'Cannot deactivate an account with a non-zero posted balance',
      'ACCOUNT_NON_ZERO_BALANCE'
    );
  }

  account.isActive = false;
  await account.save();

  await recordAuditEvent({
    businessId: account.businessId,
    ownerId: account.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'FINANCIAL_ACCOUNT_DEACTIVATED',
    entityType: 'financial_account',
    entityId: account._id.toString(),
    previousState: { isActive: true },
    newState: { isActive: false },
    requestId,
  });

  return toFinancialAccountDto(account);
}
