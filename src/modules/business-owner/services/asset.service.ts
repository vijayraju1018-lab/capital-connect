import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  AssetDepreciationRecordDocument,
  AssetDepreciationRecordModel,
  BusinessAssetDocument,
  BusinessAssetModel,
  BusinessModel,
  FinancialAccountModel,
} from '../models';
import {
  bpsToPercentString,
  calculateDepreciationMinor,
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
  parsePercentageToBps,
} from '../utils/money.util';
import { LedgerLineInput } from '../validators/financial.validators';
import {
  DepreciateAssetInput,
  DisposeAssetInput,
  RegisterAssetInput,
} from '../validators/phase4-financial.validators';
import { recordAuditEvent } from './audit-log.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface AssetDto {
  id: string;
  businessId: string;
  ownerId: string;
  assetCode: string;
  name: string;
  category: string;
  description?: string;
  purchaseDate: Date;
  purchaseCost: string;
  salvageValue: string;
  usefulLifeMonths: number;
  depreciationMethod: string;
  annualDepreciationRatePercent?: string;
  accumulatedDepreciation: string;
  currentBookValue: string;
  currency: CurrencyCode;
  status: string;
  assetAccountId: string;
  fundingAccountId: string;
  acquisitionLedgerTransactionId: string;
  disposal?: {
    disposalDate?: Date;
    disposalProceeds?: string;
    gainOrLoss?: string;
    disposalLedgerTransactionId?: string;
    reason?: string;
  };
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface DepreciationRecordDto {
  id: string;
  assetId: string;
  periodLabel: string;
  periodMonths: number;
  depreciationDate: Date;
  method: string;
  openingBookValue: string;
  depreciationAmount: string;
  closingBookValue: string;
  currency: CurrencyCode;
  ledgerTransactionId: string;
  recordedBy: string;
  createdAt: Date;
}

export interface AssetSummaryDto {
  businessId: string;
  currency: CurrencyCode;
  totalHistoricalCost: string;
  totalAccumulatedDepreciation: string;
  totalBookValue: string;
  activeCount: number;
  fullyDepreciatedCount: number;
  disposedCount: number;
  byCategory: Array<{
    category: string;
    historicalCost: string;
    bookValue: string;
    count: number;
  }>;
}

export function toAssetDto(doc: BusinessAssetDocument): AssetDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    assetCode: doc.assetCode,
    name: doc.name,
    category: doc.category,
    description: doc.description,
    purchaseDate: doc.purchaseDate,
    purchaseCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.purchaseCost)),
    salvageValue: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.salvageValue)),
    usefulLifeMonths: doc.usefulLifeMonths,
    depreciationMethod: doc.depreciationMethod,
    annualDepreciationRatePercent:
      doc.annualDepreciationRateBps !== undefined
        ? bpsToPercentString(doc.annualDepreciationRateBps)
        : undefined,
    accumulatedDepreciation: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.accumulatedDepreciation)
    ),
    currentBookValue: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.currentBookValue)),
    currency: doc.currency,
    status: doc.status,
    assetAccountId: doc.assetAccountId.toString(),
    fundingAccountId: doc.fundingAccountId.toString(),
    acquisitionLedgerTransactionId: doc.acquisitionLedgerTransactionId.toString(),
    disposal: doc.disposal
      ? {
          disposalDate: doc.disposal.disposalDate,
          disposalProceeds: doc.disposal.disposalProceeds
            ? minorUnitsToDecimalString(decimal128ToMinorUnits(doc.disposal.disposalProceeds))
            : undefined,
          gainOrLoss: doc.disposal.gainOrLoss
            ? minorUnitsToDecimalString(decimal128ToMinorUnits(doc.disposal.gainOrLoss))
            : undefined,
          disposalLedgerTransactionId: doc.disposal.disposalLedgerTransactionId?.toString(),
          reason: doc.disposal.reason,
        }
      : undefined,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toDepreciationRecordDto(
  doc: AssetDepreciationRecordDocument
): DepreciationRecordDto {
  return {
    id: doc._id.toString(),
    assetId: doc.assetId.toString(),
    periodLabel: doc.periodLabel,
    periodMonths: doc.periodMonths,
    depreciationDate: doc.depreciationDate,
    method: doc.method,
    openingBookValue: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.openingBookValue)),
    depreciationAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.depreciationAmount)),
    closingBookValue: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.closingBookValue)),
    currency: doc.currency,
    ledgerTransactionId: doc.ledgerTransactionId.toString(),
    recordedBy: doc.recordedBy,
    createdAt: doc.createdAt,
  };
}

export async function registerAsset(
  businessId: string,
  input: RegisterAssetInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<AssetDto> {
  return runInTransaction(async (session) => {
    const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).session(
      session ?? null
    );
    if (!business) {
      throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
    }

    const existingCode = await BusinessAssetModel.findOne({
      businessId,
      assetCode: input.assetCode,
    })
      .select('_id')
      .session(session ?? null);

    if (existingCode) {
      throw new ConflictError(
        `Asset with code "${input.assetCode}" already exists for this business`,
        'DUPLICATE_ASSET_CODE'
      );
    }

    const accounts = await FinancialAccountModel.find({
      _id: { $in: [input.assetAccountId, input.fundingAccountId] },
      businessId,
      isActive: true,
    }).session(session ?? null);

    const assetAccount = accounts.find((a) => a._id.toString() === input.assetAccountId);
    const fundingAccount = accounts.find((a) => a._id.toString() === input.fundingAccountId);

    if (!assetAccount || !fundingAccount) {
      throw new BadRequestError(
        'Referenced accounts do not exist, are inactive, or do not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }

    if (assetAccount.accountType !== 'asset') {
      throw new ValidationError(
        'assetAccountId must reference an asset account',
        'INVALID_ASSET_ACCOUNT'
      );
    }

    if (!['asset', 'liability', 'equity'].includes(fundingAccount.accountType)) {
      throw new ValidationError(
        'fundingAccountId must reference an asset, liability, or equity account',
        'INVALID_FUNDING_ACCOUNT'
      );
    }

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: business.ownerId,
      entryType: 'asset_acquisition',
      transactionDate: input.purchaseDate,
      description: `Asset acquisition (${input.assetCode}): ${input.name}`,
      category: 'asset_acquisition',
      currency: input.currency,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      lines: [
        { accountId: input.assetAccountId, side: 'debit', amount: input.purchaseCost },
        { accountId: input.fundingAccountId, side: 'credit', amount: input.purchaseCost },
      ],
      actor,
      requestId,
      session,
    });

    const costMinor = parseMoneyToMinorUnits(input.purchaseCost);
    const salvageMinor = parseMoneyToMinorUnits(input.salvageValue, { allowZero: true });
    const annualRateBps = input.annualDepreciationRatePercent
      ? parsePercentageToBps(input.annualDepreciationRatePercent)
      : undefined;

    const [created] = await BusinessAssetModel.create(
      [
        {
          businessId: business._id,
          ownerId: business.ownerId,
          assetCode: input.assetCode,
          name: input.name,
          category: input.category,
          description: input.description,
          purchaseDate: input.purchaseDate,
          purchaseCost: minorUnitsToDecimal128(costMinor),
          salvageValue: minorUnitsToDecimal128(salvageMinor),
          usefulLifeMonths: input.usefulLifeMonths,
          depreciationMethod: input.depreciationMethod,
          annualDepreciationRateBps: annualRateBps,
          accumulatedDepreciation: minorUnitsToDecimal128(0n),
          currentBookValue: minorUnitsToDecimal128(costMinor),
          currency: input.currency,
          status: 'active',
          assetAccountId: assetAccount._id,
          fundingAccountId: fundingAccount._id,
          acquisitionLedgerTransactionId: transaction._id,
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
      action: 'ASSET_REGISTERED',
      entityType: 'business_asset',
      entityId: created._id.toString(),
      newState: {
        assetCode: created.assetCode,
        purchaseCost: input.purchaseCost,
        depreciationMethod: created.depreciationMethod,
        acquisitionLedgerTransactionId: transaction._id.toString(),
      },
      requestId,
      session,
    });

    return toAssetDto(created);
  });
}

export async function listAssets(
  businessId: string,
  query: {
    page: number;
    limit: number;
    category?: string;
    status?: string;
    currency?: CurrencyCode;
  }
): Promise<{ items: AssetDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.category) filter.category = query.category;
  if (query.status) filter.status = query.status;
  if (query.currency) filter.currency = query.currency;

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    BusinessAssetModel.find(filter).sort({ purchaseDate: -1, createdAt: -1 }).skip(skip).limit(query.limit),
    BusinessAssetModel.countDocuments(filter),
  ]);

  return { items: items.map(toAssetDto), total };
}

export async function getAssetWithHistory(
  businessId: string,
  assetId: string
): Promise<{ asset: AssetDto; depreciationHistory: DepreciationRecordDto[] }> {
  const asset = await BusinessAssetModel.findOne({ _id: assetId, businessId });
  if (!asset) {
    throw new NotFoundError('Asset not found', 'ASSET_NOT_FOUND');
  }

  const history = await AssetDepreciationRecordModel.find({
    businessId,
    assetId: asset._id,
  }).sort({ depreciationDate: 1, createdAt: 1 });

  return {
    asset: toAssetDto(asset),
    depreciationHistory: history.map(toDepreciationRecordDto),
  };
}

export async function depreciateAsset(
  businessId: string,
  assetId: string,
  input: DepreciateAssetInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ asset: AssetDto; depreciationRecord: DepreciationRecordDto }> {
  return runInTransaction(async (session) => {
    const asset = await BusinessAssetModel.findOne({ _id: assetId, businessId }).session(
      session ?? null
    );
    if (!asset) {
      throw new NotFoundError('Asset not found', 'ASSET_NOT_FOUND');
    }

    if (asset.status === 'disposed') {
      throw new ConflictError('Disposed assets cannot be depreciated', 'ASSET_DISPOSED');
    }

    if (asset.status === 'fully_depreciated') {
      throw new ConflictError(
        'Asset has already reached its salvage value',
        'ASSET_FULLY_DEPRECIATED'
      );
    }

    const existingPeriod = await AssetDepreciationRecordModel.findOne({
      businessId,
      assetId: asset._id,
      periodLabel: input.periodLabel,
    })
      .select('_id')
      .session(session ?? null);

    if (existingPeriod) {
      throw new ConflictError(
        `Depreciation for period "${input.periodLabel}" has already been recorded for this asset`,
        'DUPLICATE_DEPRECIATION_PERIOD'
      );
    }

    const accounts = await FinancialAccountModel.find({
      _id: { $in: [input.depreciationExpenseAccountId, input.accumulatedDepreciationAccountId] },
      businessId,
      isActive: true,
    }).session(session ?? null);

    const depExpAccount = accounts.find(
      (a) => a._id.toString() === input.depreciationExpenseAccountId
    );
    const accDepAccount = accounts.find(
      (a) => a._id.toString() === input.accumulatedDepreciationAccountId
    );

    if (!depExpAccount || !accDepAccount) {
      throw new BadRequestError(
        'Referenced depreciation accounts do not exist, are inactive, or do not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }

    if (depExpAccount.accountType !== 'expense') {
      throw new ValidationError(
        'depreciationExpenseAccountId must reference an expense account',
        'INVALID_DEPRECIATION_EXPENSE_ACCOUNT'
      );
    }

    if (accDepAccount.accountType !== 'asset') {
      throw new ValidationError(
        'accumulatedDepreciationAccountId must reference an asset/contra-asset account',
        'INVALID_ACCUMULATED_DEPRECIATION_ACCOUNT'
      );
    }

    const purchaseCostMinor = decimal128ToMinorUnits(asset.purchaseCost);
    const salvageValueMinor = decimal128ToMinorUnits(asset.salvageValue);
    const openingBookMinor = decimal128ToMinorUnits(asset.currentBookValue);
    const priorAccumulatedMinor = decimal128ToMinorUnits(asset.accumulatedDepreciation);

    const depMinor = calculateDepreciationMinor({
      method: asset.depreciationMethod,
      purchaseCostMinor,
      salvageValueMinor,
      currentBookValueMinor: openingBookMinor,
      usefulLifeMonths: asset.usefulLifeMonths,
      annualRateBps: asset.annualDepreciationRateBps,
      periodMonths: input.periodMonths,
    });

    if (depMinor <= 0n) {
      throw new ConflictError(
        'No remaining depreciable book value above salvage value',
        'ASSET_FULLY_DEPRECIATED'
      );
    }

    const closingBookMinor = openingBookMinor - depMinor;
    const newAccumulatedMinor = priorAccumulatedMinor + depMinor;
    const depAmountStr = minorUnitsToDecimalString(depMinor);

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: asset.ownerId,
      entryType: 'depreciation',
      transactionDate: input.depreciationDate,
      description: `Depreciation (${asset.assetCode} - ${input.periodLabel})`,
      category: 'depreciation_expense',
      currency: asset.currency,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      lines: [
        { accountId: depExpAccount._id.toString(), side: 'debit', amount: depAmountStr },
        { accountId: accDepAccount._id.toString(), side: 'credit', amount: depAmountStr },
      ],
      actor,
      requestId,
      session,
    });

    const [depRecord] = await AssetDepreciationRecordModel.create(
      [
        {
          businessId: asset.businessId,
          ownerId: asset.ownerId,
          assetId: asset._id,
          periodLabel: input.periodLabel,
          periodMonths: input.periodMonths,
          depreciationDate: input.depreciationDate,
          method: asset.depreciationMethod,
          openingBookValue: minorUnitsToDecimal128(openingBookMinor),
          depreciationAmount: minorUnitsToDecimal128(depMinor),
          closingBookValue: minorUnitsToDecimal128(closingBookMinor),
          currency: asset.currency,
          ledgerTransactionId: transaction._id,
          recordedBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    const previousBookStr = minorUnitsToDecimalString(openingBookMinor);
    asset.accumulatedDepreciation = minorUnitsToDecimal128(newAccumulatedMinor);
    asset.currentBookValue = minorUnitsToDecimal128(closingBookMinor);
    if (closingBookMinor <= salvageValueMinor) {
      asset.status = 'fully_depreciated';
    }

    await asset.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: asset.businessId,
      ownerId: asset.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ASSET_DEPRECIATED',
      entityType: 'asset_depreciation',
      entityId: depRecord._id.toString(),
      previousState: { bookValue: previousBookStr, status: 'active' },
      newState: {
        periodLabel: input.periodLabel,
        depreciationAmount: depAmountStr,
        closingBookValue: minorUnitsToDecimalString(closingBookMinor),
        status: asset.status,
      },
      requestId,
      session,
    });

    return {
      asset: toAssetDto(asset),
      depreciationRecord: toDepreciationRecordDto(depRecord),
    };
  });
}

export async function disposeAsset(
  businessId: string,
  assetId: string,
  input: DisposeAssetInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<AssetDto> {
  return runInTransaction(async (session) => {
    const asset = await BusinessAssetModel.findOne({ _id: assetId, businessId }).session(
      session ?? null
    );
    if (!asset) {
      throw new NotFoundError('Asset not found', 'ASSET_NOT_FOUND');
    }

    if (asset.status === 'disposed') {
      throw new ConflictError('Asset has already been disposed', 'ASSET_ALREADY_DISPOSED');
    }

    const proceedsMinor = parseMoneyToMinorUnits(input.disposalProceeds, { allowZero: true });
    const purchaseCostMinor = decimal128ToMinorUnits(asset.purchaseCost);
    const accDepMinor = decimal128ToMinorUnits(asset.accumulatedDepreciation);
    const bookValueMinor = decimal128ToMinorUnits(asset.currentBookValue);
    const gainOrLossMinor = proceedsMinor - bookValueMinor;

    const lines: LedgerLineInput[] = [];

    if (proceedsMinor > 0n) {
      const proceedsAcc = await FinancialAccountModel.findOne({
        _id: input.proceedsAccountId,
        businessId,
        isActive: true,
      }).session(session ?? null);

      if (!proceedsAcc || proceedsAcc.accountType !== 'asset') {
        throw new ValidationError(
          'proceedsAccountId must reference an active asset account for this business',
          'INVALID_PROCEEDS_ACCOUNT'
        );
      }

      lines.push({
        accountId: proceedsAcc._id.toString(),
        side: 'debit',
        amount: minorUnitsToDecimalString(proceedsMinor),
      });
    }

    if (accDepMinor > 0n && input.accumulatedDepreciationAccountId) {
      const accDepAcc = await FinancialAccountModel.findOne({
        _id: input.accumulatedDepreciationAccountId,
        businessId,
        isActive: true,
      }).session(session ?? null);

      if (!accDepAcc || accDepAcc.accountType !== 'asset') {
        throw new ValidationError(
          'accumulatedDepreciationAccountId must reference an active asset/contra-asset account',
          'INVALID_ACCUMULATED_DEPRECIATION_ACCOUNT'
        );
      }

      lines.push({
        accountId: accDepAcc._id.toString(),
        side: 'debit',
        amount: minorUnitsToDecimalString(accDepMinor),
      });
      lines.push({
        accountId: asset.assetAccountId.toString(),
        side: 'credit',
        amount: minorUnitsToDecimalString(purchaseCostMinor),
      });
    } else {
      lines.push({
        accountId: asset.assetAccountId.toString(),
        side: 'credit',
        amount: minorUnitsToDecimalString(bookValueMinor),
      });
    }

    if (gainOrLossMinor !== 0n) {
      if (!input.gainLossAccountId) {
        throw new ValidationError(
          'gainLossAccountId is required when disposal proceeds differ from current book value',
          'GAIN_LOSS_ACCOUNT_REQUIRED'
        );
      }

      const gainLossAcc = await FinancialAccountModel.findOne({
        _id: input.gainLossAccountId,
        businessId,
        isActive: true,
      }).session(session ?? null);

      if (!gainLossAcc) {
        throw new BadRequestError(
          'gainLossAccountId does not exist, is inactive, or does not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }

      if (gainOrLossMinor > 0n) {
        if (gainLossAcc.accountType !== 'revenue') {
          throw new ValidationError(
            'gainLossAccountId must reference a revenue account when recording a gain on disposal',
            'INVALID_GAIN_LOSS_ACCOUNT'
          );
        }
        lines.push({
          accountId: gainLossAcc._id.toString(),
          side: 'credit',
          amount: minorUnitsToDecimalString(gainOrLossMinor),
        });
      } else {
        if (gainLossAcc.accountType !== 'expense') {
          throw new ValidationError(
            'gainLossAccountId must reference an expense account when recording a loss on disposal',
            'INVALID_GAIN_LOSS_ACCOUNT'
          );
        }
        lines.push({
          accountId: gainLossAcc._id.toString(),
          side: 'debit',
          amount: minorUnitsToDecimalString(-gainOrLossMinor),
        });
      }
    }

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: asset.ownerId,
      entryType: 'asset_disposal',
      transactionDate: input.disposalDate,
      description: `Asset disposal (${asset.assetCode}): ${input.reason}`,
      category: 'asset_disposal',
      currency: asset.currency,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey,
      lines,
      actor,
      requestId,
      session,
    });

    const previousStatus = asset.status;
    asset.status = 'disposed';
    asset.disposal = {
      disposalDate: input.disposalDate,
      disposalProceeds: minorUnitsToDecimal128(proceedsMinor),
      gainOrLoss: minorUnitsToDecimal128(gainOrLossMinor),
      disposalLedgerTransactionId: transaction._id,
      reason: input.reason,
    };

    await asset.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: asset.businessId,
      ownerId: asset.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ASSET_DISPOSED',
      entityType: 'business_asset',
      entityId: asset._id.toString(),
      previousState: { status: previousStatus, bookValue: minorUnitsToDecimalString(bookValueMinor) },
      newState: {
        status: 'disposed',
        disposalProceeds: minorUnitsToDecimalString(proceedsMinor),
        gainOrLoss: minorUnitsToDecimalString(gainOrLossMinor),
        disposalLedgerTransactionId: transaction._id.toString(),
      },
      notes: input.reason,
      requestId,
      session,
    });

    return toAssetDto(asset);
  });
}

export async function getAssetSummary(
  businessId: string,
  options: { currency: CurrencyCode }
): Promise<AssetSummaryDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const assets = await BusinessAssetModel.find({
    businessId,
    currency: options.currency,
  });

  let totalCostMinor = 0n;
  let totalAccDepMinor = 0n;
  let totalBookMinor = 0n;
  let activeCount = 0;
  let fullyDepreciatedCount = 0;
  let disposedCount = 0;

  const byCategoryMap = new Map<string, { cost: bigint; book: bigint; count: number }>();

  for (const asset of assets) {
    const cost = decimal128ToMinorUnits(asset.purchaseCost);
    const accDep = decimal128ToMinorUnits(asset.accumulatedDepreciation);
    const book = asset.status === 'disposed' ? 0n : decimal128ToMinorUnits(asset.currentBookValue);

    if (asset.status === 'disposed') {
      disposedCount += 1;
    } else {
      totalCostMinor += cost;
      totalAccDepMinor += accDep;
      totalBookMinor += book;

      if (asset.status === 'fully_depreciated') {
        fullyDepreciatedCount += 1;
      } else {
        activeCount += 1;
      }
    }

    const bucket = byCategoryMap.get(asset.category) ?? { cost: 0n, book: 0n, count: 0 };
    if (asset.status !== 'disposed') {
      bucket.cost += cost;
      bucket.book += book;
    }
    bucket.count += 1;
    byCategoryMap.set(asset.category, bucket);
  }

  return {
    businessId,
    currency: options.currency,
    totalHistoricalCost: minorUnitsToDecimalString(totalCostMinor),
    totalAccumulatedDepreciation: minorUnitsToDecimalString(totalAccDepMinor),
    totalBookValue: minorUnitsToDecimalString(totalBookMinor),
    activeCount,
    fullyDepreciatedCount,
    disposedCount,
    byCategory: Array.from(byCategoryMap.entries()).map(([category, val]) => ({
      category,
      historicalCost: minorUnitsToDecimalString(val.cost),
      bookValue: minorUnitsToDecimalString(val.book),
      count: val.count,
    })),
  };
}
