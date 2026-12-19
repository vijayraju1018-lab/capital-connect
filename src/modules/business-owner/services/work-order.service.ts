import { Types } from 'mongoose';
import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  WORK_ORDER_ALLOWED_TRANSITIONS,
  WorkOrderCostType,
  WorkOrderPriority,
  WorkOrderStatus,
} from '../constants/phase7-operations.constants';
import {
  BusinessModel,
  FinancialAccountModel,
  InventoryItemModel,
  MachineryModel,
  ProjectModel,
  WorkOrderDocument,
  WorkOrderModel,
} from '../models';
import {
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
import { calculateUnitCostFromTotalMinor } from '../utils/phase7-math.util';
import {
  CancelWorkOrderInput,
  CompleteWorkOrderInput,
  CreateWorkOrderInput,
  RecordWorkOrderCostInput,
  WorkOrderMaterialActionInput,
} from '../validators/phase7-operations.validators';
import { recordAuditEvent } from './audit-log.service';
import { applyStockMutationInSession } from './inventory.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface WorkOrderBomItemDto {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  unitOfMeasure: string;
  plannedQuantity: string;
  reservedQuantity: string;
  issuedQuantity: string;
  returnedQuantity: string;
  netConsumedQuantity: string;
  consumedCost: string;
}

export interface WorkOrderCostEntryDto {
  id: string;
  costType: WorkOrderCostType;
  description: string;
  amount: string;
  incurredDate: Date;
  idempotencyKey?: string;
  referenceNumber?: string;
  ledgerTransactionId?: string;
  recordedBy: string;
  createdAt: Date;
}

export interface WorkOrderDto {
  id: string;
  businessId: string;
  ownerId: string;
  projectId?: string;
  workOrderNumber: string;
  title: string;
  description?: string;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  currency: CurrencyCode;
  scheduledStartDate?: Date;
  dueDate: Date;
  startedAt?: Date;
  completedAt?: Date;
  plannedQuantity: string;
  actualQuantity: string;
  bomItems: WorkOrderBomItemDto[];
  costEntries: WorkOrderCostEntryDto[];
  totalMaterialCost: string;
  totalLabourAndOperationalCost: string;
  totalActualCost: string;
  assignedEquipmentIds: string[];
  approvedAt?: Date;
  approvedBy?: string;
  cancellationReason?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toWorkOrderDto(doc: WorkOrderDocument): WorkOrderDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    projectId: doc.projectId?.toString(),
    workOrderNumber: doc.workOrderNumber,
    title: doc.title,
    description: doc.description,
    priority: doc.priority,
    status: doc.status,
    currency: doc.currency,
    scheduledStartDate: doc.scheduledStartDate,
    dueDate: doc.dueDate,
    startedAt: doc.startedAt,
    completedAt: doc.completedAt,
    plannedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.plannedQuantity)),
    actualQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.actualQuantity)),
    bomItems: doc.bomItems.map((b) => {
      const issuedMilli = decimal128ToMilliUnits(b.issuedQuantity);
      const returnedMilli = decimal128ToMilliUnits(b.returnedQuantity);
      return {
        id: b._id.toString(),
        itemId: b.itemId.toString(),
        itemCode: b.itemCode,
        itemName: b.itemName,
        unitOfMeasure: b.unitOfMeasure,
        plannedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(b.plannedQuantity)),
        reservedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(b.reservedQuantity)),
        issuedQuantity: milliUnitsToDecimalString(issuedMilli),
        returnedQuantity: milliUnitsToDecimalString(returnedMilli),
        netConsumedQuantity: milliUnitsToDecimalString(issuedMilli - returnedMilli),
        consumedCost: minorUnitsToDecimalString(decimal128ToMinorUnits(b.consumedCost)),
      };
    }),
    costEntries: doc.costEntries.map((c) => ({
      id: c._id.toString(),
      costType: c.costType,
      description: c.description,
      amount: minorUnitsToDecimalString(decimal128ToMinorUnits(c.amount)),
      incurredDate: c.incurredDate,
      idempotencyKey: c.idempotencyKey,
      referenceNumber: c.referenceNumber,
      ledgerTransactionId: c.ledgerTransactionId?.toString(),
      recordedBy: c.recordedBy,
      createdAt: c.createdAt,
    })),
    totalMaterialCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalMaterialCost)),
    totalLabourAndOperationalCost: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.totalLabourAndOperationalCost)
    ),
    totalActualCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalActualCost)),
    assignedEquipmentIds: doc.assignedEquipmentIds.map((id) => id.toString()),
    approvedAt: doc.approvedAt,
    approvedBy: doc.approvedBy,
    cancellationReason: doc.cancellationReason,
    createdBy: doc.createdBy,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function recomputeWorkOrderTotals(wo: WorkOrderDocument): void {
  let materialMinor = 0n;
  for (const b of wo.bomItems) {
    materialMinor += decimal128ToMinorUnits(b.consumedCost);
  }
  let labourMinor = 0n;
  for (const c of wo.costEntries) {
    labourMinor += decimal128ToMinorUnits(c.amount);
  }
  wo.totalMaterialCost = minorUnitsToDecimal128(materialMinor);
  wo.totalLabourAndOperationalCost = minorUnitsToDecimal128(labourMinor);
  wo.totalActualCost = minorUnitsToDecimal128(materialMinor + labourMinor);
}

function assertWorkOrderTransition(current: WorkOrderStatus, target: WorkOrderStatus): void {
  const allowed = WORK_ORDER_ALLOWED_TRANSITIONS[current];
  if (!allowed.includes(target)) {
    throw new ConflictError(
      `Invalid work order transition from "${current}" to "${target}"`,
      'INVALID_WORK_ORDER_TRANSITION'
    );
  }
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

export async function createWorkOrder(
  businessId: string,
  input: CreateWorkOrderInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('ownerId');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const dup = await WorkOrderModel.findOne({
    businessId,
    workOrderNumber: input.workOrderNumber,
  }).select('_id');
  if (dup) {
    throw new ConflictError(
      `Work order "${input.workOrderNumber}" already exists for this business`,
      'DUPLICATE_WORK_ORDER_NUMBER'
    );
  }

  if (input.projectId) {
    const project = await ProjectModel.findOne({ _id: input.projectId, businessId }).select('status');
    if (!project) {
      throw new BadRequestError(
        'Referenced projectId does not exist or does not belong to this business',
        'INVALID_PROJECT_REFERENCE'
      );
    }
    if (project.status === 'cancelled') {
      throw new ConflictError('Cannot create work order for a cancelled project', 'PROJECT_CANCELLED');
    }
  }

  const bomIds = input.bomItems.map((b) => b.itemId);
  const invItems =
    bomIds.length > 0
      ? await InventoryItemModel.find({
          _id: { $in: bomIds },
          businessId,
        })
      : [];
  const invMap = new Map(invItems.map((i) => [i._id.toString(), i]));

  const bomDocs = input.bomItems.map((line) => {
    const item = invMap.get(line.itemId);
    if (!item) {
      throw new BadRequestError(
        `Inventory item ${line.itemId} does not exist or does not belong to this business`,
        'INVALID_BOM_ITEM'
      );
    }
    if (item.status !== 'active') {
      throw new ConflictError(
        `Inventory item "${item.itemCode}" is "${item.status}" and cannot be added to a BOM`,
        'INVENTORY_ITEM_INACTIVE'
      );
    }
    return {
      itemId: item._id,
      itemCode: item.itemCode,
      itemName: item.name,
      unitOfMeasure: item.unitOfMeasure,
      plannedQuantity: milliUnitsToDecimal128(parseQuantityToMilliUnits(line.plannedQuantity)),
      reservedQuantity: Types.Decimal128.fromString('0.000'),
      issuedQuantity: Types.Decimal128.fromString('0.000'),
      returnedQuantity: Types.Decimal128.fromString('0.000'),
      consumedCost: Types.Decimal128.fromString('0.00'),
    };
  });

  if (input.assignedEquipmentIds.length > 0) {
    const count = await MachineryModel.countDocuments({
      _id: { $in: input.assignedEquipmentIds },
      businessId,
    });
    if (count !== new Set(input.assignedEquipmentIds).size) {
      throw new BadRequestError(
        'One or more assignedEquipmentIds do not exist or do not belong to this business',
        'INVALID_EQUIPMENT_REFERENCE'
      );
    }
  }

  const wo = await WorkOrderModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    projectId: input.projectId ? new Types.ObjectId(input.projectId) : undefined,
    workOrderNumber: input.workOrderNumber,
    title: input.title,
    description: input.description,
    priority: input.priority,
    status: 'draft',
    currency: input.currency,
    scheduledStartDate: input.scheduledStartDate,
    dueDate: input.dueDate,
    plannedQuantity: milliUnitsToDecimal128(parseQuantityToMilliUnits(input.plannedQuantity)),
    actualQuantity: Types.Decimal128.fromString('0.000'),
    bomItems: bomDocs,
    costEntries: [],
    assignedEquipmentIds: Array.from(new Set(input.assignedEquipmentIds)).map(
      (id) => new Types.ObjectId(id)
    ),
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'WORK_ORDER_CREATED',
    entityType: 'work_order',
    entityId: wo._id.toString(),
    newState: {
      workOrderNumber: wo.workOrderNumber,
      projectId: wo.projectId?.toString(),
      status: wo.status,
      bomCount: wo.bomItems.length,
    },
    requestId,
  });

  return toWorkOrderDto(wo);
}

export async function listWorkOrders(
  businessId: string,
  query: {
    page: number;
    limit: number;
    projectId?: string;
    status?: WorkOrderStatus;
    priority?: WorkOrderPriority;
  }
): Promise<{ items: WorkOrderDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.status) filter.status = query.status;
  if (query.priority) filter.priority = query.priority;

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    WorkOrderModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    WorkOrderModel.countDocuments(filter),
  ]);

  return { items: docs.map(toWorkOrderDto), total };
}

export async function getWorkOrderById(
  businessId: string,
  workOrderId: string
): Promise<WorkOrderDto> {
  const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId });
  if (!wo) {
    throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
  }
  return toWorkOrderDto(wo);
}

export async function approveWorkOrder(
  businessId: string,
  workOrderId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId });
  if (!wo) {
    throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
  }

  assertWorkOrderTransition(wo.status, 'approved');
  const prevStatus = wo.status;
  wo.status = 'approved';
  wo.approvedAt = new Date();
  wo.approvedBy = actor.userId;
  wo.updatedBy = actor.userId;
  await wo.save();

  await recordAuditEvent({
    businessId: wo.businessId,
    ownerId: wo.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'WORK_ORDER_APPROVED',
    entityType: 'work_order',
    entityId: wo._id.toString(),
    previousState: { status: prevStatus },
    newState: { status: wo.status },
    requestId,
  });

  return toWorkOrderDto(wo);
}

export async function startWorkOrder(
  businessId: string,
  workOrderId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId });
  if (!wo) {
    throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
  }

  assertWorkOrderTransition(wo.status, 'in_progress');
  const prevStatus = wo.status;
  wo.status = 'in_progress';
  wo.startedAt = new Date();
  wo.updatedBy = actor.userId;
  await wo.save();

  await recordAuditEvent({
    businessId: wo.businessId,
    ownerId: wo.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'WORK_ORDER_STARTED',
    entityType: 'work_order',
    entityId: wo._id.toString(),
    previousState: { status: prevStatus },
    newState: { status: wo.status },
    requestId,
  });

  return toWorkOrderDto(wo);
}

export async function completeWorkOrder(
  businessId: string,
  workOrderId: string,
  input: CompleteWorkOrderInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  return runInTransaction(async (session) => {
    const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId }).session(session ?? null);
    if (!wo) {
      throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
    }

    assertWorkOrderTransition(wo.status, 'completed');
    const prevStatus = wo.status;

    for (const bom of wo.bomItems) {
      const reservedMilli = decimal128ToMilliUnits(bom.reservedQuantity);
      if (reservedMilli > 0n) {
        await applyStockMutationInSession({
          businessId,
          itemId: bom.itemId.toString(),
          movementType: 'release_reservation',
          movementDate: new Date(),
          quantityMilli: reservedMilli,
          reason: `Auto-release remaining reservation upon completing work order ${wo.workOrderNumber}`,
          referenceType: 'work_order',
          referenceId: wo._id.toString(),
          referenceNumber: wo.workOrderNumber,
          actor,
          requestId,
          session,
        });
        bom.reservedQuantity = Types.Decimal128.fromString('0.000');
      }
    }

    wo.status = 'completed';
    wo.completedAt = new Date();
    wo.actualQuantity =
      input.actualQuantity !== undefined
        ? milliUnitsToDecimal128(parseQuantityToMilliUnits(input.actualQuantity))
        : wo.plannedQuantity;
    wo.updatedBy = actor.userId;
    await wo.save({ session });

    await recordAuditEvent({
      businessId: wo.businessId,
      ownerId: wo.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'WORK_ORDER_COMPLETED',
      entityType: 'work_order',
      entityId: wo._id.toString(),
      previousState: { status: prevStatus },
      newState: {
        status: wo.status,
        actualQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(wo.actualQuantity)),
        totalActualCost: minorUnitsToDecimalString(decimal128ToMinorUnits(wo.totalActualCost)),
      },
      requestId,
      session,
    });

    return toWorkOrderDto(wo);
  });
}

export async function cancelWorkOrder(
  businessId: string,
  workOrderId: string,
  input: CancelWorkOrderInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  return runInTransaction(async (session) => {
    const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId }).session(session ?? null);
    if (!wo) {
      throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
    }

    assertWorkOrderTransition(wo.status, 'cancelled');
    const prevStatus = wo.status;

    for (const bom of wo.bomItems) {
      const reservedMilli = decimal128ToMilliUnits(bom.reservedQuantity);
      if (reservedMilli > 0n) {
        await applyStockMutationInSession({
          businessId,
          itemId: bom.itemId.toString(),
          movementType: 'release_reservation',
          movementDate: new Date(),
          quantityMilli: reservedMilli,
          reason: `Release reservation upon cancelling work order ${wo.workOrderNumber}: ${input.reason}`,
          referenceType: 'work_order',
          referenceId: wo._id.toString(),
          referenceNumber: wo.workOrderNumber,
          actor,
          requestId,
          session,
        });
        bom.reservedQuantity = Types.Decimal128.fromString('0.000');
      }
    }

    wo.status = 'cancelled';
    wo.cancellationReason = input.reason;
    wo.updatedBy = actor.userId;
    await wo.save({ session });

    await recordAuditEvent({
      businessId: wo.businessId,
      ownerId: wo.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'WORK_ORDER_CANCELLED',
      entityType: 'work_order',
      entityId: wo._id.toString(),
      previousState: { status: prevStatus },
      newState: { status: wo.status },
      notes: input.reason,
      requestId,
      session,
    });

    return toWorkOrderDto(wo);
  });
}

async function runStockTransactionWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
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

export async function reserveWorkOrderMaterial(
  businessId: string,
  workOrderId: string,
  input: WorkOrderMaterialActionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  return runStockTransactionWithRetry(() =>
    runInTransaction(async (session) => {
      const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId }).session(session ?? null);
      if (!wo) {
        throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
      }
      if (wo.status !== 'approved' && wo.status !== 'in_progress') {
        throw new ConflictError(
          `Materials can only be reserved when work order is approved or in_progress (current: "${wo.status}")`,
          'INVALID_WORK_ORDER_STATE'
        );
      }

      const bom = wo.bomItems.find((b) => b.itemId.toString() === input.itemId);
      if (!bom) {
        throw new NotFoundError(
          'Inventory item is not part of this work order BOM',
          'BOM_ITEM_NOT_FOUND'
        );
      }

      const qtyMilli = parseQuantityToMilliUnits(input.quantity);
      await applyStockMutationInSession({
        businessId,
        itemId: input.itemId,
        movementType: 'reserve',
        movementDate: input.movementDate,
        quantityMilli: qtyMilli,
        reason: `WO ${wo.workOrderNumber} reserve: ${input.reason}`,
        referenceType: 'work_order',
        referenceId: wo._id.toString(),
        referenceNumber: wo.workOrderNumber,
        ledgerReferenceNumber: undefined,
        idempotencyKey: input.idempotencyKey,
        actor,
        requestId,
        session,
      });

      bom.reservedQuantity = milliUnitsToDecimal128(
        decimal128ToMilliUnits(bom.reservedQuantity) + qtyMilli
      );
      wo.updatedBy = actor.userId;
      await wo.save({ session });

      return toWorkOrderDto(wo);
    })
  );
}

export async function issueWorkOrderMaterial(
  businessId: string,
  workOrderId: string,
  input: WorkOrderMaterialActionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  return runStockTransactionWithRetry(() =>
    runInTransaction(async (session) => {
      const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId }).session(session ?? null);
      if (!wo) {
        throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
      }
      if (wo.status !== 'approved' && wo.status !== 'in_progress') {
        throw new ConflictError(
          `Materials can only be issued when work order is approved or in_progress (current: "${wo.status}")`,
          'INVALID_WORK_ORDER_STATE'
        );
      }

      const bom = wo.bomItems.find((b) => b.itemId.toString() === input.itemId);
      if (!bom) {
        throw new NotFoundError(
          'Inventory item is not part of this work order BOM',
          'BOM_ITEM_NOT_FOUND'
        );
      }

      const qtyMilli = parseQuantityToMilliUnits(input.quantity);
      const currentReservedMilli = decimal128ToMilliUnits(bom.reservedQuantity);
      if (input.consumeFromReserved && currentReservedMilli < qtyMilli) {
        throw new ConflictError(
          `Cannot issue ${milliUnitsToDecimalString(qtyMilli)} from work order reservation; only ${milliUnitsToDecimalString(currentReservedMilli)} reserved`,
          'INSUFFICIENT_WORK_ORDER_RESERVATION'
        );
      }

      const { movement } = await applyStockMutationInSession({
        businessId,
        itemId: input.itemId,
        movementType: 'work_order_issue',
        movementDate: input.movementDate,
        quantityMilli: qtyMilli,
        consumeFromReserved: input.consumeFromReserved,
        reason: `WO ${wo.workOrderNumber} issue: ${input.reason}`,
        referenceType: 'work_order',
        referenceId: wo._id.toString(),
        referenceNumber: wo.workOrderNumber,
        ledgerReferenceNumber: undefined,
        idempotencyKey: input.idempotencyKey,
        inventoryAccountId: input.inventoryAccountId,
        counterAccountId: input.counterAccountId,
        actor,
        requestId,
        session,
      });

      if (input.consumeFromReserved) {
        bom.reservedQuantity = milliUnitsToDecimal128(currentReservedMilli - qtyMilli);
      }
      bom.issuedQuantity = milliUnitsToDecimal128(
        decimal128ToMilliUnits(bom.issuedQuantity) + qtyMilli
      );
      bom.consumedCost = minorUnitsToDecimal128(
        decimal128ToMinorUnits(bom.consumedCost) + decimal128ToMinorUnits(movement.totalCost)
      );

      recomputeWorkOrderTotals(wo);
      wo.updatedBy = actor.userId;
      await wo.save({ session });

      return toWorkOrderDto(wo);
    })
  );
}

export async function returnWorkOrderMaterial(
  businessId: string,
  workOrderId: string,
  input: WorkOrderMaterialActionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  return runStockTransactionWithRetry(() =>
    runInTransaction(async (session) => {
      const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId }).session(session ?? null);
      if (!wo) {
        throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
      }
      if (wo.status !== 'approved' && wo.status !== 'in_progress') {
        throw new ConflictError(
          `Materials can only be returned when work order is approved or in_progress (current: "${wo.status}")`,
          'INVALID_WORK_ORDER_STATE'
        );
      }

      const bom = wo.bomItems.find((b) => b.itemId.toString() === input.itemId);
      if (!bom) {
        throw new NotFoundError(
          'Inventory item is not part of this work order BOM',
          'BOM_ITEM_NOT_FOUND'
        );
      }

      const qtyMilli = parseQuantityToMilliUnits(input.quantity);
      const issuedMilli = decimal128ToMilliUnits(bom.issuedQuantity);
      const returnedMilli = decimal128ToMilliUnits(bom.returnedQuantity);
      const netIssuedMilli = issuedMilli - returnedMilli;

      if (qtyMilli > netIssuedMilli) {
        throw new ConflictError(
          `Cannot return ${milliUnitsToDecimalString(qtyMilli)} exceeding net issued quantity (${milliUnitsToDecimalString(netIssuedMilli)})`,
          'RETURN_EXCEEDS_ISSUED'
        );
      }

      const consumedCostMinor = decimal128ToMinorUnits(bom.consumedCost);
      const returnUnitCostMinor = calculateUnitCostFromTotalMinor(
        consumedCostMinor,
        netIssuedMilli
      );
      const rawReturnCostMinor = computeLineCostMinor(qtyMilli, returnUnitCostMinor);
      const returnTotalCostMinor =
        rawReturnCostMinor > consumedCostMinor ? consumedCostMinor : rawReturnCostMinor;

      await applyStockMutationInSession({
        businessId,
        itemId: input.itemId,
        movementType: 'work_order_return',
        movementDate: input.movementDate,
        quantityMilli: qtyMilli,
        incomingUnitCostMinor: returnUnitCostMinor,
        incomingTotalCostMinor: returnTotalCostMinor,
        reason: `WO ${wo.workOrderNumber} return: ${input.reason}`,
        referenceType: 'work_order',
        referenceId: wo._id.toString(),
        referenceNumber: wo.workOrderNumber,
        ledgerReferenceNumber: undefined,
        idempotencyKey: input.idempotencyKey,
        inventoryAccountId: input.inventoryAccountId,
        counterAccountId: input.counterAccountId,
        actor,
        requestId,
        session,
      });

      bom.returnedQuantity = milliUnitsToDecimal128(returnedMilli + qtyMilli);
      bom.consumedCost = minorUnitsToDecimal128(consumedCostMinor - returnTotalCostMinor);

      recomputeWorkOrderTotals(wo);
      wo.updatedBy = actor.userId;
      await wo.save({ session });

      return toWorkOrderDto(wo);
    })
  );
}

export async function recordWorkOrderCost(
  businessId: string,
  workOrderId: string,
  input: RecordWorkOrderCostInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<WorkOrderDto> {
  return runInTransaction(async (session) => {
    const wo = await WorkOrderModel.findOne({ _id: workOrderId, businessId }).session(session ?? null);
    if (!wo) {
      throw new NotFoundError('Work order not found', 'WORK_ORDER_NOT_FOUND');
    }

    if (wo.status !== 'approved' && wo.status !== 'in_progress') {
      throw new ConflictError(
        `Operational costs can only be recorded when work order is approved or in_progress (current: "${wo.status}")`,
        'INVALID_WORK_ORDER_STATE'
      );
    }

    if (input.idempotencyKey) {
      const dup = wo.costEntries.some((c) => c.idempotencyKey === input.idempotencyKey);
      if (dup) {
        throw new ConflictError(
          `Work order cost with idempotencyKey "${input.idempotencyKey}" already exists`,
          'DUPLICATE_WORK_ORDER_COST'
        );
      }
    }

    const amountMinor = parseMoneyToMinorUnits(input.amount);
    let ledgerTransactionId: Types.ObjectId | undefined;

    if (input.expenseAccountId && input.paymentOrPayableAccountId) {
      const accounts = await FinancialAccountModel.find({
        _id: { $in: [input.expenseAccountId, input.paymentOrPayableAccountId] },
        businessId,
        isActive: true,
      }).session(session ?? null);

      const expenseAcc = accounts.find((a) => a._id.toString() === input.expenseAccountId);
      const paymentAcc = accounts.find(
        (a) => a._id.toString() === input.paymentOrPayableAccountId
      );

      if (!expenseAcc || !paymentAcc) {
        throw new BadRequestError(
          'Referenced ledger accounts do not exist, are inactive, or do not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }
      if (expenseAcc.accountType !== 'expense') {
        throw new ValidationError(
          'expenseAccountId must reference an expense account',
          'INVALID_EXPENSE_ACCOUNT'
        );
      }

      const amountStr = minorUnitsToDecimalString(amountMinor);
      const { transaction } = await createPostedLedgerEntryInSession({
        businessId,
        ownerId: wo.ownerId,
        entryType: 'work_order_cost',
        transactionDate: input.incurredDate,
        description: `WO ${wo.workOrderNumber} (${input.costType}): ${input.description}`,
        category: 'work_order_cost',
        currency: wo.currency,
        referenceNumber: input.referenceNumber,
        idempotencyKey: input.idempotencyKey ? `wo-cost-${input.idempotencyKey}` : undefined,
        lines: [
          { accountId: expenseAcc._id.toString(), side: 'debit', amount: amountStr },
          { accountId: paymentAcc._id.toString(), side: 'credit', amount: amountStr },
        ],
        actor,
        requestId,
        session,
      });

      ledgerTransactionId = transaction._id;
    }

    wo.costEntries.push({
      costType: input.costType,
      description: input.description,
      amount: minorUnitsToDecimal128(amountMinor),
      incurredDate: input.incurredDate,
      idempotencyKey: input.idempotencyKey,
      referenceNumber: input.referenceNumber,
      ledgerTransactionId,
      recordedBy: actor.userId,
      createdAt: new Date(),
    } as never);

    recomputeWorkOrderTotals(wo);
    wo.updatedBy = actor.userId;
    await wo.save({ session });

    await recordAuditEvent({
      businessId: wo.businessId,
      ownerId: wo.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'WORK_ORDER_COST_RECORDED',
      entityType: 'work_order',
      entityId: wo._id.toString(),
      newState: {
        costType: input.costType,
        amount: minorUnitsToDecimalString(amountMinor),
        totalActualCost: minorUnitsToDecimalString(decimal128ToMinorUnits(wo.totalActualCost)),
        ledgerTransactionId: ledgerTransactionId?.toString(),
      },
      requestId,
      session,
    });

    return toWorkOrderDto(wo);
  });
}
