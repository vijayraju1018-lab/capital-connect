import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import { LiabilityStatus } from '../constants/financial.constants';
import {
  BusinessLiabilityDocument,
  BusinessLiabilityModel,
  BusinessModel,
  FinancialAccountModel,
  LiabilityRepaymentDocument,
  LiabilityRepaymentModel,
} from '../models';
import {
  bpsToPercentString,
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
  parsePercentageToBps,
} from '../utils/money.util';
import { LedgerLineInput } from '../validators/financial.validators';
import {
  CreateLiabilityInput,
  RecordLiabilityRepaymentInput,
} from '../validators/phase4-financial.validators';
import { recordAuditEvent } from './audit-log.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface LiabilityDto {
  id: string;
  businessId: string;
  ownerId: string;
  liabilityCode: string;
  name: string;
  liabilityType: string;
  lenderName: string;
  description?: string;
  principalAmount: string;
  interestRatePercent: string;
  startDate: Date;
  dueDate?: Date;
  currency: CurrencyCode;
  principalPaid: string;
  interestPaid: string;
  outstandingPrincipal: string;
  status: LiabilityStatus;
  effectiveStatus: LiabilityStatus;
  liabilityAccountId: string;
  proceedsAccountId?: string;
  originationLedgerTransactionId?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface LiabilityRepaymentDto {
  id: string;
  liabilityId: string;
  paymentDate: Date;
  principalAmount: string;
  interestAmount: string;
  totalAmount: string;
  outstandingAfter: string;
  currency: CurrencyCode;
  paymentMethod: string;
  referenceNumber?: string;
  idempotencyKey?: string;
  ledgerTransactionId: string;
  notes?: string;
  recordedBy: string;
  createdAt: Date;
}

export interface LiabilitySummaryDto {
  businessId: string;
  currency: CurrencyCode;
  totalOriginalPrincipal: string;
  totalPrincipalPaid: string;
  totalInterestPaid: string;
  totalOutstandingPrincipal: string;
  activeCount: number;
  paidOffCount: number;
  overdueCount: number;
  byType: Array<{
    liabilityType: string;
    originalPrincipal: string;
    outstandingPrincipal: string;
    count: number;
  }>;
}

export function resolveEffectiveLiabilityStatus(doc: BusinessLiabilityDocument): LiabilityStatus {
  if (
    (doc.status === 'active' || doc.status === 'partially_paid') &&
    doc.dueDate &&
    doc.dueDate.getTime() < Date.now()
  ) {
    return 'overdue';
  }
  return doc.status;
}

export function toLiabilityDto(doc: BusinessLiabilityDocument): LiabilityDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    liabilityCode: doc.liabilityCode,
    name: doc.name,
    liabilityType: doc.liabilityType,
    lenderName: doc.lenderName,
    description: doc.description,
    principalAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.principalAmount)),
    interestRatePercent: bpsToPercentString(doc.interestRateBps),
    startDate: doc.startDate,
    dueDate: doc.dueDate,
    currency: doc.currency,
    principalPaid: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.principalPaid)),
    interestPaid: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.interestPaid)),
    outstandingPrincipal: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.outstandingPrincipal)
    ),
    status: doc.status,
    effectiveStatus: resolveEffectiveLiabilityStatus(doc),
    liabilityAccountId: doc.liabilityAccountId.toString(),
    proceedsAccountId: doc.proceedsAccountId?.toString(),
    originationLedgerTransactionId: doc.originationLedgerTransactionId?.toString(),
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toRepaymentDto(doc: LiabilityRepaymentDocument): LiabilityRepaymentDto {
  return {
    id: doc._id.toString(),
    liabilityId: doc.liabilityId.toString(),
    paymentDate: doc.paymentDate,
    principalAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.principalAmount)),
    interestAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.interestAmount)),
    totalAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalAmount)),
    outstandingAfter: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.outstandingAfter)),
    currency: doc.currency,
    paymentMethod: doc.paymentMethod,
    referenceNumber: doc.referenceNumber,
    idempotencyKey: doc.idempotencyKey,
    ledgerTransactionId: doc.ledgerTransactionId.toString(),
    notes: doc.notes,
    recordedBy: doc.recordedBy,
    createdAt: doc.createdAt,
  };
}

export async function createLiability(
  businessId: string,
  input: CreateLiabilityInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<LiabilityDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    const existingCode = await BusinessLiabilityModel.findOne({
      businessId,
      liabilityCode: input.liabilityCode,
    })
      .select('_id')
      .session(session ?? null);

    if (existingCode) {
      throw new ConflictError(
        `Liability with code "${input.liabilityCode}" already exists for this business`,
        'DUPLICATE_LIABILITY_CODE'
      );
    }

    const accountIds = [input.liabilityAccountId];
    if (input.proceedsAccountId) accountIds.push(input.proceedsAccountId);

    const accounts = await FinancialAccountModel.find({
      _id: { $in: accountIds },
      businessId,
      isActive: true,
    }).session(session ?? null);

    const liabilityAccount = accounts.find((a) => a._id.toString() === input.liabilityAccountId);
    if (!liabilityAccount) {
      throw new BadRequestError(
        'liabilityAccountId does not exist, is inactive, or does not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }
    if (liabilityAccount.accountType !== 'liability') {
      throw new ValidationError(
        'liabilityAccountId must reference a liability account',
        'INVALID_LIABILITY_ACCOUNT'
      );
    }

    let originationTxId;
    if (input.proceedsAccountId) {
      const proceedsAccount = accounts.find((a) => a._id.toString() === input.proceedsAccountId);
      if (!proceedsAccount) {
        throw new BadRequestError(
          'proceedsAccountId does not exist, is inactive, or does not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }
      if (proceedsAccount.accountType !== 'asset' && proceedsAccount.accountType !== 'expense') {
        throw new ValidationError(
          'proceedsAccountId must reference an asset or expense account',
          'INVALID_PROCEEDS_ACCOUNT'
        );
      }

      const { transaction } = await createPostedLedgerEntryInSession({
        businessId,
        ownerId: business.ownerId,
        entryType: 'liability_origination',
        transactionDate: input.startDate,
        description: `Liability origination (${input.liabilityCode}): ${input.name}`,
        category: 'loan_origination',
        currency: input.currency,
        referenceNumber: input.referenceNumber,
        idempotencyKey: input.idempotencyKey,
        counterpartyName: input.lenderName,
        lines: [
          { accountId: proceedsAccount._id.toString(), side: 'debit', amount: input.principalAmount },
          {
            accountId: liabilityAccount._id.toString(),
            side: 'credit',
            amount: input.principalAmount,
          },
        ],
        actor,
        requestId,
        session,
      });

      originationTxId = transaction._id;
    }

    const principalMinor = parseMoneyToMinorUnits(input.principalAmount);
    const interestRateBps = parsePercentageToBps(input.interestRatePercent);

    const [created] = await BusinessLiabilityModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          liabilityCode: input.liabilityCode,
          name: input.name,
          liabilityType: input.liabilityType,
          lenderName: input.lenderName,
          description: input.description,
          principalAmount: minorUnitsToDecimal128(principalMinor),
          interestRateBps,
          startDate: input.startDate,
          dueDate: input.dueDate,
          currency: input.currency,
          principalPaid: minorUnitsToDecimal128(0n),
          interestPaid: minorUnitsToDecimal128(0n),
          outstandingPrincipal: minorUnitsToDecimal128(principalMinor),
          status: 'active',
          liabilityAccountId: liabilityAccount._id,
          proceedsAccountId: input.proceedsAccountId,
          originationLedgerTransactionId: originationTxId,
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
      action: 'LIABILITY_CREATED',
      entityType: 'business_liability',
      entityId: created._id.toString(),
      newState: {
        liabilityCode: created.liabilityCode,
        principalAmount: input.principalAmount,
        lenderName: created.lenderName,
        originationLedgerTransactionId: originationTxId?.toString(),
      },
      requestId,
      session,
    });

    return toLiabilityDto(created);
  });
}

export async function listLiabilities(
  businessId: string,
  query: {
    page: number;
    limit: number;
    liabilityType?: string;
    status?: LiabilityStatus;
    currency?: CurrencyCode;
  }
): Promise<{ items: LiabilityDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.liabilityType) filter.liabilityType = query.liabilityType;
  if (query.currency) filter.currency = query.currency;

  if (query.status === 'overdue') {
    filter.status = { $in: ['active', 'partially_paid'] };
    filter.dueDate = { $lt: new Date() };
  } else if (query.status) {
    filter.status = query.status;
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    BusinessLiabilityModel.find(filter)
      .sort({ startDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit),
    BusinessLiabilityModel.countDocuments(filter),
  ]);

  return { items: items.map(toLiabilityDto), total };
}

export async function getLiabilityWithRepayments(
  businessId: string,
  liabilityId: string
): Promise<{ liability: LiabilityDto; repayments: LiabilityRepaymentDto[] }> {
  const liability = await BusinessLiabilityModel.findOne({ _id: liabilityId, businessId });
  if (!liability) {
    throw new NotFoundError('Liability not found', 'LIABILITY_NOT_FOUND');
  }

  const repayments = await LiabilityRepaymentModel.find({
    businessId,
    liabilityId: liability._id,
  }).sort({ paymentDate: 1, createdAt: 1 });

  return {
    liability: toLiabilityDto(liability),
    repayments: repayments.map(toRepaymentDto),
  };
}

export async function recordLiabilityRepayment(
  businessId: string,
  liabilityId: string,
  input: RecordLiabilityRepaymentInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ liability: LiabilityDto; repayment: LiabilityRepaymentDto }> {
  return runInTransaction(async (session) => {
    const liability = await BusinessLiabilityModel.findOne({
      _id: liabilityId,
      businessId,
    }).session(session ?? null);

    if (!liability) {
      throw new NotFoundError('Liability not found', 'LIABILITY_NOT_FOUND');
    }

    if (liability.status === 'paid_off') {
      throw new ConflictError('Liability has already been paid off', 'LIABILITY_ALREADY_PAID_OFF');
    }

    if (input.referenceNumber) {
      const dupRef = await LiabilityRepaymentModel.findOne({
        businessId,
        liabilityId: liability._id,
        referenceNumber: input.referenceNumber,
      })
        .select('_id')
        .session(session ?? null);
      if (dupRef) {
        throw new ConflictError(
          `Repayment with referenceNumber "${input.referenceNumber}" already exists for this liability`,
          'DUPLICATE_REPAYMENT_REFERENCE'
        );
      }
    }

    if (input.idempotencyKey) {
      const dupKey = await LiabilityRepaymentModel.findOne({
        businessId,
        idempotencyKey: input.idempotencyKey,
      })
        .select('_id')
        .session(session ?? null);
      if (dupKey) {
        throw new ConflictError(
          `Repayment with idempotencyKey "${input.idempotencyKey}" already exists`,
          'DUPLICATE_IDEMPOTENCY_KEY'
        );
      }
    }

    const principalMinor = parseMoneyToMinorUnits(input.principalAmount, { allowZero: true });
    const interestMinor = parseMoneyToMinorUnits(input.interestAmount, { allowZero: true });
    const totalPaymentMinor = principalMinor + interestMinor;

    const outstandingBeforeMinor = decimal128ToMinorUnits(liability.outstandingPrincipal);
    if (principalMinor > outstandingBeforeMinor) {
      throw new ValidationError(
        `Repayment principal (${input.principalAmount}) exceeds outstanding principal (${minorUnitsToDecimalString(outstandingBeforeMinor)})`,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    const accountIds = [input.paymentAccountId];
    if (input.interestExpenseAccountId) accountIds.push(input.interestExpenseAccountId);

    const accounts = await FinancialAccountModel.find({
      _id: { $in: accountIds },
      businessId,
      isActive: true,
    }).session(session ?? null);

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
        'INVALID_PAYMENT_ACCOUNT'
      );
    }

    const lines: LedgerLineInput[] = [];
    if (principalMinor > 0n) {
      lines.push({
        accountId: liability.liabilityAccountId.toString(),
        side: 'debit',
        amount: minorUnitsToDecimalString(principalMinor),
      });
    }

    if (interestMinor > 0n) {
      const interestAcc = accounts.find((a) => a._id.toString() === input.interestExpenseAccountId);
      if (!interestAcc) {
        throw new BadRequestError(
          'interestExpenseAccountId does not exist, is inactive, or does not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }
      if (interestAcc.accountType !== 'expense') {
        throw new ValidationError(
          'interestExpenseAccountId must reference an expense account',
          'INVALID_INTEREST_EXPENSE_ACCOUNT'
        );
      }
      lines.push({
        accountId: interestAcc._id.toString(),
        side: 'debit',
        amount: minorUnitsToDecimalString(interestMinor),
      });
    }

    lines.push({
      accountId: paymentAccount._id.toString(),
      side: 'credit',
      amount: minorUnitsToDecimalString(totalPaymentMinor),
    });

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: liability.ownerId,
      entryType: 'liability_repayment',
      transactionDate: input.paymentDate,
      description: `Liability repayment (${liability.liabilityCode}): ${liability.name}`,
      category: 'loan_repayment',
      currency: liability.currency,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      counterpartyName: liability.lenderName,
      lines,
      actor,
      requestId,
      session,
    });

    const newPrincipalPaidMinor =
      decimal128ToMinorUnits(liability.principalPaid) + principalMinor;
    const newInterestPaidMinor = decimal128ToMinorUnits(liability.interestPaid) + interestMinor;
    const outstandingAfterMinor = outstandingBeforeMinor - principalMinor;

    const [repayment] = await LiabilityRepaymentModel.create(
      [
        {
          businessId: liability.businessId,
          ownerId: liability.ownerId,
          liabilityId: liability._id,
          paymentDate: input.paymentDate,
          principalAmount: minorUnitsToDecimal128(principalMinor),
          interestAmount: minorUnitsToDecimal128(interestMinor),
          totalAmount: minorUnitsToDecimal128(totalPaymentMinor),
          outstandingAfter: minorUnitsToDecimal128(outstandingAfterMinor),
          currency: liability.currency,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          ledgerTransactionId: transaction._id,
          notes: input.notes,
          recordedBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    const previousStatus = liability.status;
    liability.principalPaid = minorUnitsToDecimal128(newPrincipalPaidMinor);
    liability.interestPaid = minorUnitsToDecimal128(newInterestPaidMinor);
    liability.outstandingPrincipal = minorUnitsToDecimal128(outstandingAfterMinor);
    liability.status =
      outstandingAfterMinor === 0n
        ? 'paid_off'
        : newPrincipalPaidMinor > 0n
          ? 'partially_paid'
          : liability.status;

    await liability.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: liability.businessId,
      ownerId: liability.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'LIABILITY_REPAYMENT_RECORDED',
      entityType: 'liability_repayment',
      entityId: repayment._id.toString(),
      previousState: {
        status: previousStatus,
        outstandingPrincipal: minorUnitsToDecimalString(outstandingBeforeMinor),
      },
      newState: {
        status: liability.status,
        principalPaid: input.principalAmount,
        interestPaid: input.interestAmount,
        outstandingPrincipal: minorUnitsToDecimalString(outstandingAfterMinor),
        ledgerTransactionId: transaction._id.toString(),
      },
      notes: input.notes,
      requestId,
      session,
    });

    return {
      liability: toLiabilityDto(liability),
      repayment: toRepaymentDto(repayment),
    };
  });
}

export async function getLiabilitySummary(
  businessId: string,
  options: { currency: CurrencyCode }
): Promise<LiabilitySummaryDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const liabilities = await BusinessLiabilityModel.find({
    businessId,
    currency: options.currency,
  });

  let totalOriginalMinor = 0n;
  let totalPrincipalPaidMinor = 0n;
  let totalInterestPaidMinor = 0n;
  let totalOutstandingMinor = 0n;
  let activeCount = 0;
  let paidOffCount = 0;
  let overdueCount = 0;

  const byTypeMap = new Map<
    string,
    { original: bigint; outstanding: bigint; count: number }
  >();

  for (const item of liabilities) {
    const original = decimal128ToMinorUnits(item.principalAmount);
    const paid = decimal128ToMinorUnits(item.principalPaid);
    const interest = decimal128ToMinorUnits(item.interestPaid);
    const outstanding = decimal128ToMinorUnits(item.outstandingPrincipal);

    totalOriginalMinor += original;
    totalPrincipalPaidMinor += paid;
    totalInterestPaidMinor += interest;
    totalOutstandingMinor += outstanding;

    const effective = resolveEffectiveLiabilityStatus(item);
    if (effective === 'paid_off') {
      paidOffCount += 1;
    } else if (effective === 'overdue') {
      overdueCount += 1;
    } else {
      activeCount += 1;
    }

    const bucket = byTypeMap.get(item.liabilityType) ?? {
      original: 0n,
      outstanding: 0n,
      count: 0,
    };
    bucket.original += original;
    bucket.outstanding += outstanding;
    bucket.count += 1;
    byTypeMap.set(item.liabilityType, bucket);
  }

  return {
    businessId,
    currency: options.currency,
    totalOriginalPrincipal: minorUnitsToDecimalString(totalOriginalMinor),
    totalPrincipalPaid: minorUnitsToDecimalString(totalPrincipalPaidMinor),
    totalInterestPaid: minorUnitsToDecimalString(totalInterestPaidMinor),
    totalOutstandingPrincipal: minorUnitsToDecimalString(totalOutstandingMinor),
    activeCount,
    paidOffCount,
    overdueCount,
    byType: Array.from(byTypeMap.entries()).map(([liabilityType, val]) => ({
      liabilityType,
      originalPrincipal: minorUnitsToDecimalString(val.original),
      outstandingPrincipal: minorUnitsToDecimalString(val.outstanding),
      count: val.count,
    })),
  };
}
