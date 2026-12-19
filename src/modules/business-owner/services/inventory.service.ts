import { ClientSession, Types } from 'mongoose';
import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import { StockMovementType } from '../constants/industrial.constants';
import {
  BusinessModel,
  FinancialAccountModel,
  InventoryItemDocument,
  InventoryItemModel,
  StockMovementDocument,
  StockMovementModel,
} from '../models';
import {
  calculateValuationOnStockOut,
  calculateWeightedAverageOnStockIn,
  computeLineCostMinor,
  decimal128ToMilliUnits,
  milliUnitsToDecimal128,
  milliUnitsToDecimalString,
  parseQuantityToMilliUnits,
} from '../utils/inventory-math.util';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import {
  CreateInventoryItemInput,
  RecordStockMovementInput,
  UpdateInventoryItemInput,
} from '../validators/phase6-industrial.validators';
import { recordAuditEvent } from './audit-log.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface InventoryItemDto {
  id: string;
  businessId: string;
  ownerId: string;
  itemCode: string;
  name: string;
  description?: string;
  itemType: string;
  category: string;
  unitOfMeasure: string;
  specifications?: Record<string, string>;
  availableQuantity: string;
  reservedQuantity: string;
  damagedQuantity: string;
  minimumStockQuantity: string;
  isLowStock: boolean;
  allowNegativeStock: boolean;
  valuationMethod: string;
  currency: CurrencyCode;
  weightedAverageUnitCost: string;
  totalInventoryValue: string;
  status: string;
  inventoryAccountId?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface StockMovementDto {
  id: string;
  businessId: string;
  itemId: string;
  movementType: StockMovementType;
  movementDate: Date;
  quantity: string;
  unitCost: string;
  totalCost: string;
  currency: CurrencyCode;
  availableBefore: string;
  availableAfter: string;
  reservedAfter: string;
  damagedAfter: string;
  weightedAvgUnitCostBefore: string;
  weightedAvgUnitCostAfter: string;
  totalValueAfter: string;
  reason: string;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  ledgerReferenceNumber?: string;
  idempotencyKey?: string;
  ledgerTransactionId?: string;
  recordedBy: string;
  createdAt: Date;
}

export function toInventoryItemDto(doc: InventoryItemDocument): InventoryItemDto {
  const availMilli = decimal128ToMilliUnits(doc.availableQuantity);
  const minMilli = decimal128ToMilliUnits(doc.minimumStockQuantity);

  let specs: Record<string, string> | undefined;
  if (doc.specifications) {
    specs =
      doc.specifications instanceof Map
        ? Object.fromEntries(doc.specifications.entries())
        : { ...(doc.specifications as Record<string, string>) };
  }

  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    itemCode: doc.itemCode,
    name: doc.name,
    description: doc.description,
    itemType: doc.itemType,
    category: doc.category,
    unitOfMeasure: doc.unitOfMeasure,
    specifications: specs,
    availableQuantity: milliUnitsToDecimalString(availMilli),
    reservedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.reservedQuantity)),
    damagedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.damagedQuantity)),
    minimumStockQuantity: milliUnitsToDecimalString(minMilli),
    isLowStock: availMilli <= minMilli,
    allowNegativeStock: doc.allowNegativeStock,
    valuationMethod: doc.valuationMethod,
    currency: doc.currency,
    weightedAverageUnitCost: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.weightedAverageUnitCost)
    ),
    totalInventoryValue: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.totalInventoryValue)
    ),
    status: doc.status,
    inventoryAccountId: doc.inventoryAccountId?.toString(),
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toStockMovementDto(doc: StockMovementDocument): StockMovementDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    itemId: doc.itemId.toString(),
    movementType: doc.movementType,
    movementDate: doc.movementDate,
    quantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.quantity)),
    unitCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.unitCost)),
    totalCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalCost)),
    currency: doc.currency,
    availableBefore: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.availableBefore)),
    availableAfter: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.availableAfter)),
    reservedAfter: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.reservedAfter)),
    damagedAfter: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.damagedAfter)),
    weightedAvgUnitCostBefore: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.weightedAvgUnitCostBefore)
    ),
    weightedAvgUnitCostAfter: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.weightedAvgUnitCostAfter)
    ),
    totalValueAfter: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalValueAfter)),
    reason: doc.reason,
    referenceType: doc.referenceType,
    referenceId: doc.referenceId,
    referenceNumber: doc.referenceNumber,
    idempotencyKey: doc.idempotencyKey,
    ledgerTransactionId: doc.ledgerTransactionId?.toString(),
    recordedBy: doc.recordedBy,
    createdAt: doc.createdAt,
  };
}

export async function createInventoryItem(
  businessId: string,
  input: CreateInventoryItemInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<InventoryItemDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const existing = await InventoryItemModel.findOne({
    businessId,
    itemCode: input.itemCode,
  }).select('_id');
  if (existing) {
    throw new ConflictError(
      `Inventory item code "${input.itemCode}" already exists for this business`,
      'DUPLICATE_ITEM_CODE'
    );
  }

  if (input.inventoryAccountId) {
    const acc = await FinancialAccountModel.findOne({
      _id: input.inventoryAccountId,
      businessId,
      isActive: true,
    });
    if (!acc || acc.accountType !== 'asset' || acc.currency !== input.currency) {
      throw new ValidationError(
        'inventoryAccountId must reference an active asset account in matching currency for this business',
        'INVALID_INVENTORY_ACCOUNT'
      );
    }
  }

  const minMilli = parseQuantityToMilliUnits(input.minimumStockQuantity, { allowZero: true });
  const created = await InventoryItemModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    itemCode: input.itemCode,
    name: input.name,
    description: input.description,
    itemType: input.itemType,
    category: input.category,
    unitOfMeasure: input.unitOfMeasure,
    specifications: input.specifications,
    minimumStockQuantity: milliUnitsToDecimal128(minMilli),
    allowNegativeStock: input.allowNegativeStock,
    currency: input.currency,
    inventoryAccountId: input.inventoryAccountId,
    createdBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'INVENTORY_ITEM_CREATED',
    entityType: 'inventory_item',
    entityId: created._id.toString(),
    newState: {
      itemCode: created.itemCode,
      itemType: created.itemType,
      unitOfMeasure: created.unitOfMeasure,
      currency: created.currency,
    },
    requestId,
  });

  return toInventoryItemDto(created);
}

export async function listInventoryItems(
  businessId: string,
  query: {
    page: number;
    limit: number;
    itemType?: string;
    category?: string;
    status?: string;
    lowStockOnly?: boolean;
  }
): Promise<{ items: InventoryItemDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.itemType) filter.itemType = query.itemType;
  if (query.category) filter.category = query.category;
  if (query.status) filter.status = query.status;
  if (query.lowStockOnly) {
    filter.$expr = { $lte: ['$availableQuantity', '$minimumStockQuantity'] };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    InventoryItemModel.find(filter).sort({ itemCode: 1 }).skip(skip).limit(query.limit),
    InventoryItemModel.countDocuments(filter),
  ]);

  return { items: items.map(toInventoryItemDto), total };
}

export async function getInventoryItemById(
  businessId: string,
  itemId: string
): Promise<InventoryItemDto> {
  const item = await InventoryItemModel.findOne({ _id: itemId, businessId });
  if (!item) {
    throw new NotFoundError('Inventory item not found', 'INVENTORY_ITEM_NOT_FOUND');
  }
  return toInventoryItemDto(item);
}

export async function updateInventoryItem(
  businessId: string,
  itemId: string,
  input: UpdateInventoryItemInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<InventoryItemDto> {
  const item = await InventoryItemModel.findOne({ _id: itemId, businessId });
  if (!item) {
    throw new NotFoundError('Inventory item not found', 'INVENTORY_ITEM_NOT_FOUND');
  }

  if (input.inventoryAccountId) {
    const acc = await FinancialAccountModel.findOne({
      _id: input.inventoryAccountId,
      businessId,
      isActive: true,
    });
    if (!acc || acc.accountType !== 'asset' || acc.currency !== item.currency) {
      throw new ValidationError(
        'inventoryAccountId must reference an active asset account in matching currency',
        'INVALID_INVENTORY_ACCOUNT'
      );
    }
  }

  const previousState = {
    name: item.name,
    status: item.status,
    allowNegativeStock: item.allowNegativeStock,
  };

  if (input.name !== undefined) item.name = input.name;
  if (input.description !== undefined) item.description = input.description;
  if (input.category !== undefined) item.category = input.category;
  if (input.specifications !== undefined) item.specifications = input.specifications;
  if (input.minimumStockQuantity !== undefined) {
    item.minimumStockQuantity = milliUnitsToDecimal128(
      parseQuantityToMilliUnits(input.minimumStockQuantity, { allowZero: true })
    );
  }
  if (input.allowNegativeStock !== undefined) item.allowNegativeStock = input.allowNegativeStock;
  if (input.status !== undefined) item.status = input.status;
  if (input.inventoryAccountId !== undefined) {
    item.inventoryAccountId = new Types.ObjectId(input.inventoryAccountId);
  }

  await item.save();

  await recordAuditEvent({
    businessId: item.businessId,
    ownerId: item.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'INVENTORY_ITEM_UPDATED',
    entityType: 'inventory_item',
    entityId: item._id.toString(),
    previousState,
    newState: {
      name: item.name,
      status: item.status,
      allowNegativeStock: item.allowNegativeStock,
    },
    requestId,
  });

  return toInventoryItemDto(item);
}

export interface ApplyStockMutationParams {
  businessId: string;
  itemId: string;
  movementType: StockMovementType;
  movementDate: Date;
  quantityMilli: bigint;
  incomingUnitCostMinor?: bigint;
  incomingTotalCostMinor?: bigint;
  reason: string;
  referenceType?: string;
  referenceId?: string;
  referenceNumber?: string;
  ledgerReferenceNumber?: string;
  idempotencyKey?: string;
  consumeFromReserved?: boolean;
  inventoryAccountId?: string;
  counterAccountId?: string;
  existingLedgerTransactionId?: Types.ObjectId;
  actor: AuthenticatedUser;
  requestId?: string;
  session?: ClientSession;
}

/**
 * Atomically mutates an InventoryItem's quantities & WAC valuation inside an active MongoDB session
 * using optimistic version locking, recording an immutable StockMovement and optional LedgerTransaction.
 */
export async function applyStockMutationInSession(
  params: ApplyStockMutationParams
): Promise<{ item: InventoryItemDocument; movement: StockMovementDocument }> {
  if (params.idempotencyKey) {
    const dupMovement = await StockMovementModel.findOne({
      businessId: params.businessId,
      idempotencyKey: params.idempotencyKey,
    })
      .select('_id')
      .session(params.session ?? null);

    if (dupMovement) {
      throw new ConflictError(
        `Stock movement with idempotencyKey "${params.idempotencyKey}" already recorded`,
        'DUPLICATE_STOCK_MOVEMENT'
      );
    }
  }

  const item = await InventoryItemModel.findOne({
    _id: params.itemId,
    businessId: params.businessId,
  }).session(params.session ?? null);

  if (!item) {
    throw new NotFoundError('Inventory item not found', 'INVENTORY_ITEM_NOT_FOUND');
  }

  if (item.status !== 'active') {
    throw new ConflictError(
      `Cannot record stock movements for an inventory item in "${item.status}" status`,
      'INVENTORY_ITEM_INACTIVE'
    );
  }

  const availBefore = decimal128ToMilliUnits(item.availableQuantity);
  const resBefore = decimal128ToMilliUnits(item.reservedQuantity);
  const dmgBefore = decimal128ToMilliUnits(item.damagedQuantity);
  const avgCostBefore = decimal128ToMinorUnits(item.weightedAverageUnitCost);
  const totalValueBefore = decimal128ToMinorUnits(item.totalInventoryValue);

  const qty = params.quantityMilli;
  if (qty <= 0n) {
    throw new ValidationError('Quantity must be greater than zero', 'VALIDATION_ERROR');
  }

  let availAfter = availBefore;
  let resAfter = resBefore;
  let dmgAfter = dmgBefore;
  let avgCostAfter = avgCostBefore;
  let totalValueAfter = totalValueBefore;
  let movementUnitCostMinor = avgCostBefore;
  let movementTotalCostMinor = 0n;

  switch (params.movementType) {
    case 'stock_in':
    case 'purchase_receipt':
    case 'adjustment_in':
    case 'work_order_return':
    case 'production_output': {
      const unitCostMinor = params.incomingUnitCostMinor ?? 0n;
      const totalCostMinor =
        params.incomingTotalCostMinor ?? computeLineCostMinor(qty, unitCostMinor);
      const wac = calculateWeightedAverageOnStockIn({
        currentValuedQtyMilli: availBefore + resBefore,
        currentTotalValueMinor: totalValueBefore,
        incomingQtyMilli: qty,
        incomingTotalCostMinor: totalCostMinor,
      });

      availAfter = availBefore + qty;
      avgCostAfter = wac.newWeightedAvgUnitCostMinor;
      totalValueAfter = wac.newTotalValueMinor;
      movementUnitCostMinor = unitCostMinor;
      movementTotalCostMinor = totalCostMinor;
      break;
    }

    case 'stock_out':
    case 'adjustment_out':
    case 'work_order_issue':
    case 'production_consumption': {
      if (params.consumeFromReserved) {
        if (resBefore < qty) {
          throw new ConflictError(
            `Insufficient reserved stock for "${item.itemCode}" (reserved: ${milliUnitsToDecimalString(resBefore)}, requested: ${milliUnitsToDecimalString(qty)})`,
            'INSUFFICIENT_RESERVED_STOCK'
          );
        }

        const val = calculateValuationOnStockOut({
          currentValuedQtyMilli: availBefore + resBefore,
          currentTotalValueMinor: totalValueBefore,
          currentWeightedAvgUnitCostMinor: avgCostBefore,
          outgoingQtyMilli: qty,
        });

        resAfter = resBefore - qty;
        avgCostAfter = val.newWeightedAvgUnitCostMinor;
        totalValueAfter = val.newTotalValueMinor;
        movementUnitCostMinor = avgCostBefore;
        movementTotalCostMinor = val.issuedCostMinor;
        break;
      }

      if (!item.allowNegativeStock && availBefore < qty) {
        throw new ConflictError(
          `Insufficient available stock for "${item.itemCode}" (available: ${milliUnitsToDecimalString(availBefore)}, requested: ${milliUnitsToDecimalString(qty)})`,
          'INSUFFICIENT_STOCK'
        );
      }

      const val = calculateValuationOnStockOut({
        currentValuedQtyMilli: availBefore + resBefore,
        currentTotalValueMinor: totalValueBefore,
        currentWeightedAvgUnitCostMinor: avgCostBefore,
        outgoingQtyMilli: qty,
      });

      availAfter = availBefore - qty;
      avgCostAfter = val.newWeightedAvgUnitCostMinor;
      totalValueAfter = val.newTotalValueMinor;
      movementUnitCostMinor = avgCostBefore;
      movementTotalCostMinor = val.issuedCostMinor;
      break;
    }

    case 'reserve': {
      if (availBefore < qty) {
        throw new ConflictError(
          `Insufficient available stock to reserve for "${item.itemCode}"`,
          'INSUFFICIENT_STOCK'
        );
      }
      availAfter = availBefore - qty;
      resAfter = resBefore + qty;
      movementTotalCostMinor = computeLineCostMinor(qty, avgCostBefore);
      break;
    }

    case 'release_reservation': {
      if (resBefore < qty) {
        throw new ConflictError(
          `Cannot release ${milliUnitsToDecimalString(qty)} exceeding reserved quantity (${milliUnitsToDecimalString(resBefore)})`,
          'INSUFFICIENT_RESERVED_STOCK'
        );
      }
      resAfter = resBefore - qty;
      availAfter = availBefore + qty;
      movementTotalCostMinor = computeLineCostMinor(qty, avgCostBefore);
      break;
    }

    case 'mark_damaged': {
      if (availBefore < qty) {
        throw new ConflictError(
          `Insufficient available stock to mark damaged for "${item.itemCode}"`,
          'INSUFFICIENT_STOCK'
        );
      }
      const val = calculateValuationOnStockOut({
        currentValuedQtyMilli: availBefore + resBefore,
        currentTotalValueMinor: totalValueBefore,
        currentWeightedAvgUnitCostMinor: avgCostBefore,
        outgoingQtyMilli: qty,
      });

      availAfter = availBefore - qty;
      dmgAfter = dmgBefore + qty;
      avgCostAfter = val.newWeightedAvgUnitCostMinor;
      totalValueAfter = val.newTotalValueMinor;
      movementUnitCostMinor = avgCostBefore;
      movementTotalCostMinor = val.issuedCostMinor;
      break;
    }

    case 'write_off_damaged': {
      if (dmgBefore < qty) {
        throw new ConflictError(
          `Cannot write off ${milliUnitsToDecimalString(qty)} exceeding damaged quantity (${milliUnitsToDecimalString(dmgBefore)})`,
          'INSUFFICIENT_DAMAGED_STOCK'
        );
      }
      dmgAfter = dmgBefore - qty;
      movementTotalCostMinor = 0n;
      break;
    }
  }

  const updated = await InventoryItemModel.findOneAndUpdate(
    { _id: item._id, businessId: params.businessId, version: item.version },
    {
      $set: {
        availableQuantity: milliUnitsToDecimal128(availAfter),
        reservedQuantity: milliUnitsToDecimal128(resAfter),
        damagedQuantity: milliUnitsToDecimal128(dmgAfter),
        weightedAverageUnitCost: minorUnitsToDecimal128(avgCostAfter),
        totalInventoryValue: minorUnitsToDecimal128(totalValueAfter),
      },
      $inc: { version: 1 },
    },
    { returnDocument: 'after', session: params.session }
  );

  if (!updated) {
    throw new ConflictError(
      'Concurrent stock update detected; retry transaction',
      'CONCURRENT_STOCK_CONFLICT'
    );
  }

  let ledgerTxId = params.existingLedgerTransactionId;

  if (
    !ledgerTxId &&
    params.inventoryAccountId &&
    params.counterAccountId &&
    movementTotalCostMinor > 0n
  ) {
    const accounts = await FinancialAccountModel.find({
      _id: { $in: [params.inventoryAccountId, params.counterAccountId] },
      businessId: params.businessId,
      isActive: true,
    }).session(params.session ?? null);

    const invAcc = accounts.find((a) => a._id.toString() === params.inventoryAccountId);
    const counterAcc = accounts.find((a) => a._id.toString() === params.counterAccountId);

    if (!invAcc || !counterAcc) {
      throw new BadRequestError(
        'Referenced ledger accounts do not exist, are inactive, or do not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }
    if (invAcc.accountType !== 'asset') {
      throw new ValidationError(
        'inventoryAccountId must reference an asset account',
        'INVALID_INVENTORY_ACCOUNT'
      );
    }

    const isInbound =
      params.movementType === 'stock_in' ||
      params.movementType === 'purchase_receipt' ||
      params.movementType === 'adjustment_in' ||
      params.movementType === 'work_order_return' ||
      params.movementType === 'production_output';

    const amountStr = minorUnitsToDecimalString(movementTotalCostMinor);
    const entryType =
      params.movementType === 'adjustment_in' ||
      params.movementType === 'adjustment_out' ||
      params.movementType === 'mark_damaged'
        ? 'inventory_adjustment'
        : isInbound
          ? 'inventory_receipt'
          : 'inventory_issue';

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId: params.businessId,
      ownerId: item.ownerId,
      entryType,
      transactionDate: params.movementDate,
      description: `Inventory ${params.movementType} (${item.itemCode}): ${params.reason}`,
      category: entryType === 'inventory_receipt' ? 'inventory_receipt' : 'inventory_adjustment',
      currency: item.currency,
      referenceNumber:
        'ledgerReferenceNumber' in params ? params.ledgerReferenceNumber : params.referenceNumber,
      idempotencyKey: params.idempotencyKey ? `ledger-${params.idempotencyKey}` : undefined,
      lines: isInbound
        ? [
            { accountId: invAcc._id.toString(), side: 'debit', amount: amountStr },
            { accountId: counterAcc._id.toString(), side: 'credit', amount: amountStr },
          ]
        : [
            { accountId: counterAcc._id.toString(), side: 'debit', amount: amountStr },
            { accountId: invAcc._id.toString(), side: 'credit', amount: amountStr },
          ],
      actor: params.actor,
      requestId: params.requestId,
      session: params.session,
    });

    ledgerTxId = transaction._id;
  }

  const [movement] = await StockMovementModel.create(
    [
      {
        businessId: item.businessId,
        ownerId: item.ownerId,
        itemId: item._id,
        movementType: params.movementType,
        movementDate: params.movementDate,
        quantity: milliUnitsToDecimal128(qty),
        unitCost: minorUnitsToDecimal128(movementUnitCostMinor),
        totalCost: minorUnitsToDecimal128(movementTotalCostMinor),
        currency: item.currency,
        availableBefore: milliUnitsToDecimal128(availBefore),
        availableAfter: milliUnitsToDecimal128(availAfter),
        reservedAfter: milliUnitsToDecimal128(resAfter),
        damagedAfter: milliUnitsToDecimal128(dmgAfter),
        weightedAvgUnitCostBefore: minorUnitsToDecimal128(avgCostBefore),
        weightedAvgUnitCostAfter: minorUnitsToDecimal128(avgCostAfter),
        totalValueAfter: minorUnitsToDecimal128(totalValueAfter),
        reason: params.reason,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        referenceNumber: params.referenceNumber,
        idempotencyKey: params.idempotencyKey,
        ledgerTransactionId: ledgerTxId,
        recordedBy: params.actor.userId,
      },
    ],
    params.session ? { session: params.session } : undefined
  );

  await recordAuditEvent({
    businessId: item.businessId,
    ownerId: item.ownerId,
    actorUserId: params.actor.userId,
    actorRole: params.actor.role,
    action: `STOCK_${params.movementType.toUpperCase()}`,
    entityType: 'stock_movement',
    entityId: movement._id.toString(),
    previousState: {
      availableQuantity: milliUnitsToDecimalString(availBefore),
      totalInventoryValue: minorUnitsToDecimalString(totalValueBefore),
    },
    newState: {
      availableQuantity: milliUnitsToDecimalString(availAfter),
      totalInventoryValue: minorUnitsToDecimalString(totalValueAfter),
      ledgerTransactionId: ledgerTxId?.toString(),
    },
    notes: params.reason,
    requestId: params.requestId,
    session: params.session,
  });

  return { item: updated, movement };
}

function isRetryableConcurrencyError(err: unknown): boolean {
  if (err instanceof ConflictError && err.code === 'CONCURRENT_STOCK_CONFLICT') {
    return true;
  }
  if (err && typeof err === 'object') {
    const mongoErr = err as { code?: number; errorLabels?: string[]; message?: string };
    if (
      mongoErr.code === 112 ||
      mongoErr.errorLabels?.includes('TransientTransactionError') ||
      mongoErr.message?.includes('WriteConflict')
    ) {
      return true;
    }
  }
  return false;
}

export async function recordStockMovement(
  businessId: string,
  itemId: string,
  input: RecordStockMovementInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ item: InventoryItemDto; movement: StockMovementDto }> {
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await runInTransaction(async (session) => {
        const qtyMilli = parseQuantityToMilliUnits(input.quantity);
        const unitCostMinor =
          input.unitCost !== undefined
            ? parseMoneyToMinorUnits(input.unitCost, { allowZero: true })
            : undefined;

        const { item, movement } = await applyStockMutationInSession({
          businessId,
          itemId,
          movementType: input.movementType,
          movementDate: input.movementDate,
          quantityMilli: qtyMilli,
          incomingUnitCostMinor: unitCostMinor,
          reason: input.reason,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          inventoryAccountId: input.inventoryAccountId,
          counterAccountId: input.counterAccountId,
          actor,
          requestId,
          session,
        });

        return {
          item: toInventoryItemDto(item),
          movement: toStockMovementDto(movement),
        };
      });
    } catch (err) {
      if (isRetryableConcurrencyError(err) && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 15 * attempt));
        continue;
      }
      throw err;
    }
  }

  throw new ConflictError('Concurrent stock update conflict; please retry', 'CONCURRENT_STOCK_CONFLICT');
}

export async function listStockMovements(
  businessId: string,
  query: {
    page: number;
    limit: number;
    itemId?: string;
    movementType?: StockMovementType;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<{ items: StockMovementDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.itemId) filter.itemId = new Types.ObjectId(query.itemId);
  if (query.movementType) filter.movementType = query.movementType;
  if (query.fromDate || query.toDate) {
    filter.movementDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    StockMovementModel.find(filter)
      .sort({ movementDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit),
    StockMovementModel.countDocuments(filter),
  ]);

  return { items: items.map(toStockMovementDto), total };
}
