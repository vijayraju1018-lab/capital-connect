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
  PRODUCTION_BATCH_ALLOWED_TRANSITIONS,
  ProductionBatchStatus,
  ProductionPlanStatus,
  ProductionStageStatus,
  QualityInspectionStatus,
} from '../constants/phase7-operations.constants';
import {
  BusinessModel,
  FinancialAccountModel,
  InventoryItemModel,
  MachineryModel,
  ProductionBatchDocument,
  ProductionBatchModel,
  ProductionPlanDocument,
  ProductionPlanModel,
  ProjectModel,
  WorkOrderModel,
} from '../models';
import {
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
  CancelProductionBatchInput,
  CompleteProductionBatchInput,
  ConsumeBatchMaterialInput,
  CreateProductionBatchInput,
  CreateProductionPlanInput,
  RecordQualityInspectionInput,
  UpdateProductionPlanStatusInput,
  UpdateProductionStageInput,
} from '../validators/phase7-operations.validators';
import { recordAuditEvent } from './audit-log.service';
import { applyStockMutationInSession } from './inventory.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface ProductionPlanDto {
  id: string;
  businessId: string;
  ownerId: string;
  planCode: string;
  title: string;
  projectId?: string;
  finishedGoodItemId: string;
  finishedGoodItemCode: string;
  finishedGoodItemName: string;
  unitOfMeasure: string;
  plannedQuantity: string;
  producedQuantity: string;
  scheduledStartDate: Date;
  scheduledEndDate: Date;
  status: ProductionPlanStatus;
  notes?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductionBatchDto {
  id: string;
  businessId: string;
  ownerId: string;
  batchNumber: string;
  planId?: string;
  projectId?: string;
  workOrderId?: string;
  finishedGoodItemId: string;
  finishedGoodItemCode: string;
  finishedGoodItemName: string;
  unitOfMeasure: string;
  assignedEquipmentIds: string[];
  currency: CurrencyCode;
  plannedQuantity: string;
  actualOutputQuantity: string;
  goodOutputQuantity: string;
  scrapQuantity: string;
  rejectedQuantity: string;
  stages: Array<{
    id: string;
    stageName: string;
    sequence: number;
    status: ProductionStageStatus;
    startedAt?: Date;
    completedAt?: Date;
    notes?: string;
  }>;
  plannedMaterials: Array<{
    id: string;
    itemId: string;
    itemCode: string;
    itemName: string;
    unitOfMeasure: string;
    plannedQuantity: string;
  }>;
  materialConsumptions: Array<{
    id: string;
    itemId: string;
    itemCode: string;
    itemName: string;
    unitOfMeasure: string;
    consumedQuantity: string;
    unitCost: string;
    totalCost: string;
    consumedAt: Date;
    stockMovementId: string;
    idempotencyKey?: string;
  }>;
  outputStockMovementId?: string;
  outputUnitCost: string;
  totalMaterialCost: string;
  totalConversionCost: string;
  totalBatchCost: string;
  conversionLedgerTransactionId?: string;
  qualityInspection: {
    status: QualityInspectionStatus;
    inspectedBy?: string;
    inspectedAt?: Date;
    remarks?: string;
  };
  status: ProductionBatchStatus;
  startedAt?: Date;
  completedAt?: Date;
  cancellationReason?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toProductionPlanDto(doc: ProductionPlanDocument): ProductionPlanDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    planCode: doc.planCode,
    title: doc.title,
    projectId: doc.projectId?.toString(),
    finishedGoodItemId: doc.finishedGoodItemId.toString(),
    finishedGoodItemCode: doc.finishedGoodItemCode,
    finishedGoodItemName: doc.finishedGoodItemName,
    unitOfMeasure: doc.unitOfMeasure,
    plannedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.plannedQuantity)),
    producedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.producedQuantity)),
    scheduledStartDate: doc.scheduledStartDate,
    scheduledEndDate: doc.scheduledEndDate,
    status: doc.status,
    notes: doc.notes,
    createdBy: doc.createdBy,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toProductionBatchDto(doc: ProductionBatchDocument): ProductionBatchDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    batchNumber: doc.batchNumber,
    planId: doc.planId?.toString(),
    projectId: doc.projectId?.toString(),
    workOrderId: doc.workOrderId?.toString(),
    finishedGoodItemId: doc.finishedGoodItemId.toString(),
    finishedGoodItemCode: doc.finishedGoodItemCode,
    finishedGoodItemName: doc.finishedGoodItemName,
    unitOfMeasure: doc.unitOfMeasure,
    assignedEquipmentIds: doc.assignedEquipmentIds.map((id) => id.toString()),
    currency: doc.currency,
    plannedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.plannedQuantity)),
    actualOutputQuantity: milliUnitsToDecimalString(
      decimal128ToMilliUnits(doc.actualOutputQuantity)
    ),
    goodOutputQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.goodOutputQuantity)),
    scrapQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.scrapQuantity)),
    rejectedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(doc.rejectedQuantity)),
    stages: doc.stages
      .slice()
      .sort((a, b) => a.sequence - b.sequence)
      .map((s) => ({
        id: s._id.toString(),
        stageName: s.stageName,
        sequence: s.sequence,
        status: s.status,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        notes: s.notes,
      })),
    plannedMaterials: doc.plannedMaterials.map((m) => ({
      id: m._id.toString(),
      itemId: m.itemId.toString(),
      itemCode: m.itemCode,
      itemName: m.itemName,
      unitOfMeasure: m.unitOfMeasure,
      plannedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(m.plannedQuantity)),
    })),
    materialConsumptions: doc.materialConsumptions.map((c) => ({
      id: c._id.toString(),
      itemId: c.itemId.toString(),
      itemCode: c.itemCode,
      itemName: c.itemName,
      unitOfMeasure: c.unitOfMeasure,
      consumedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(c.consumedQuantity)),
      unitCost: minorUnitsToDecimalString(decimal128ToMinorUnits(c.unitCost)),
      totalCost: minorUnitsToDecimalString(decimal128ToMinorUnits(c.totalCost)),
      consumedAt: c.consumedAt,
      stockMovementId: c.stockMovementId.toString(),
      idempotencyKey: c.idempotencyKey,
    })),
    outputStockMovementId: doc.outputStockMovementId?.toString(),
    outputUnitCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.outputUnitCost)),
    totalMaterialCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalMaterialCost)),
    totalConversionCost: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.totalConversionCost)
    ),
    totalBatchCost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalBatchCost)),
    conversionLedgerTransactionId: doc.conversionLedgerTransactionId?.toString(),
    qualityInspection: {
      status: doc.qualityInspection?.status ?? 'pending',
      inspectedBy: doc.qualityInspection?.inspectedBy,
      inspectedAt: doc.qualityInspection?.inspectedAt,
      remarks: doc.qualityInspection?.remarks,
    },
    status: doc.status,
    startedAt: doc.startedAt,
    completedAt: doc.completedAt,
    cancellationReason: doc.cancellationReason,
    createdBy: doc.createdBy,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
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

// ==========================================
// Production Plans
// ==========================================

export async function createProductionPlan(
  businessId: string,
  input: CreateProductionPlanInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionPlanDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('ownerId');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const dup = await ProductionPlanModel.findOne({ businessId, planCode: input.planCode }).select('_id');
  if (dup) {
    throw new ConflictError(
      `Production plan "${input.planCode}" already exists for this business`,
      'DUPLICATE_PRODUCTION_PLAN_CODE'
    );
  }

  if (input.projectId) {
    const proj = await ProjectModel.findOne({ _id: input.projectId, businessId }).select('_id');
    if (!proj) {
      throw new BadRequestError(
        'Referenced projectId does not exist or does not belong to this business',
        'INVALID_PROJECT_REFERENCE'
      );
    }
  }

  const fgItem = await InventoryItemModel.findOne({
    _id: input.finishedGoodItemId,
    businessId,
  });
  if (!fgItem) {
    throw new BadRequestError(
      'Referenced finishedGoodItemId does not exist or does not belong to this business',
      'INVALID_FINISHED_GOOD_ITEM'
    );
  }

  const plan = await ProductionPlanModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    planCode: input.planCode,
    title: input.title,
    projectId: input.projectId ? new Types.ObjectId(input.projectId) : undefined,
    finishedGoodItemId: fgItem._id,
    finishedGoodItemCode: fgItem.itemCode,
    finishedGoodItemName: fgItem.name,
    unitOfMeasure: fgItem.unitOfMeasure,
    plannedQuantity: milliUnitsToDecimal128(parseQuantityToMilliUnits(input.plannedQuantity)),
    producedQuantity: Types.Decimal128.fromString('0.000'),
    scheduledStartDate: input.scheduledStartDate,
    scheduledEndDate: input.scheduledEndDate,
    status: 'draft',
    notes: input.notes,
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_PLAN_CREATED',
    entityType: 'production_plan',
    entityId: plan._id.toString(),
    newState: { planCode: plan.planCode, finishedGoodItemCode: fgItem.itemCode },
    requestId,
  });

  return toProductionPlanDto(plan);
}

export async function listProductionPlans(
  businessId: string,
  query: {
    page: number;
    limit: number;
    projectId?: string;
    status?: ProductionPlanStatus;
    finishedGoodItemId?: string;
  }
): Promise<{ items: ProductionPlanDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.status) filter.status = query.status;
  if (query.finishedGoodItemId) {
    filter.finishedGoodItemId = new Types.ObjectId(query.finishedGoodItemId);
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    ProductionPlanModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    ProductionPlanModel.countDocuments(filter),
  ]);

  return { items: docs.map(toProductionPlanDto), total };
}

export async function getProductionPlanById(
  businessId: string,
  planId: string
): Promise<ProductionPlanDto> {
  const plan = await ProductionPlanModel.findOne({ _id: planId, businessId });
  if (!plan) {
    throw new NotFoundError('Production plan not found', 'PRODUCTION_PLAN_NOT_FOUND');
  }
  return toProductionPlanDto(plan);
}

export async function updateProductionPlanStatus(
  businessId: string,
  planId: string,
  input: UpdateProductionPlanStatusInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionPlanDto> {
  const plan = await ProductionPlanModel.findOne({ _id: planId, businessId });
  if (!plan) {
    throw new NotFoundError('Production plan not found', 'PRODUCTION_PLAN_NOT_FOUND');
  }

  const prevStatus = plan.status;
  plan.status = input.status;
  plan.updatedBy = actor.userId;
  await plan.save();

  await recordAuditEvent({
    businessId: plan.businessId,
    ownerId: plan.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_PLAN_STATUS_UPDATED',
    entityType: 'production_plan',
    entityId: plan._id.toString(),
    previousState: { status: prevStatus },
    newState: { status: plan.status },
    requestId,
  });

  return toProductionPlanDto(plan);
}

// ==========================================
// Production Batches
// ==========================================

export async function createProductionBatch(
  businessId: string,
  input: CreateProductionBatchInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('ownerId');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const dup = await ProductionBatchModel.findOne({
    businessId,
    batchNumber: input.batchNumber,
  }).select('_id');
  if (dup) {
    throw new ConflictError(
      `Production batch "${input.batchNumber}" already exists for this business`,
      'DUPLICATE_BATCH_NUMBER'
    );
  }

  if (input.planId) {
    const plan = await ProductionPlanModel.findOne({ _id: input.planId, businessId }).select('status');
    if (!plan) {
      throw new BadRequestError(
        'Referenced planId does not exist or does not belong to this business',
        'INVALID_PRODUCTION_PLAN_REFERENCE'
      );
    }
    if (plan.status === 'cancelled') {
      throw new ConflictError(
        'Cannot create production batch for a cancelled production plan',
        'PRODUCTION_PLAN_CANCELLED'
      );
    }
  }

  if (input.projectId) {
    const proj = await ProjectModel.findOne({ _id: input.projectId, businessId }).select('_id');
    if (!proj) {
      throw new BadRequestError(
        'Referenced projectId does not exist or does not belong to this business',
        'INVALID_PROJECT_REFERENCE'
      );
    }
  }

  if (input.workOrderId) {
    const wo = await WorkOrderModel.findOne({ _id: input.workOrderId, businessId }).select('_id');
    if (!wo) {
      throw new BadRequestError(
        'Referenced workOrderId does not exist or does not belong to this business',
        'INVALID_WORK_ORDER_REFERENCE'
      );
    }
  }

  const fgItem = await InventoryItemModel.findOne({
    _id: input.finishedGoodItemId,
    businessId,
  });
  if (!fgItem || fgItem.status !== 'active') {
    throw new BadRequestError(
      'Referenced finishedGoodItemId does not exist, is inactive, or does not belong to this business',
      'INVALID_FINISHED_GOOD_ITEM'
    );
  }

  const plannedMatIds = input.plannedMaterials.map((m) => m.itemId);
  const matItems =
    plannedMatIds.length > 0
      ? await InventoryItemModel.find({ _id: { $in: plannedMatIds }, businessId })
      : [];
  const matMap = new Map(matItems.map((m) => [m._id.toString(), m]));

  const plannedMaterialsDocs = input.plannedMaterials.map((pm) => {
    const item = matMap.get(pm.itemId);
    if (!item) {
      throw new BadRequestError(
        `Planned material item ${pm.itemId} does not exist or does not belong to this business`,
        'INVALID_PLANNED_MATERIAL'
      );
    }
    return {
      itemId: item._id,
      itemCode: item.itemCode,
      itemName: item.name,
      unitOfMeasure: item.unitOfMeasure,
      plannedQuantity: milliUnitsToDecimal128(parseQuantityToMilliUnits(pm.plannedQuantity)),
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

  const batch = await ProductionBatchModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    batchNumber: input.batchNumber,
    planId: input.planId ? new Types.ObjectId(input.planId) : undefined,
    projectId: input.projectId ? new Types.ObjectId(input.projectId) : undefined,
    workOrderId: input.workOrderId ? new Types.ObjectId(input.workOrderId) : undefined,
    finishedGoodItemId: fgItem._id,
    finishedGoodItemCode: fgItem.itemCode,
    finishedGoodItemName: fgItem.name,
    unitOfMeasure: fgItem.unitOfMeasure,
    assignedEquipmentIds: Array.from(new Set(input.assignedEquipmentIds)).map(
      (id) => new Types.ObjectId(id)
    ),
    currency: input.currency,
    plannedQuantity: milliUnitsToDecimal128(parseQuantityToMilliUnits(input.plannedQuantity)),
    stages: input.stages.map((s) => ({
      stageName: s.stageName,
      sequence: s.sequence,
      status: 'pending',
    })),
    plannedMaterials: plannedMaterialsDocs,
    materialConsumptions: [],
    qualityInspection: { status: 'pending' },
    status: 'planned',
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_BATCH_CREATED',
    entityType: 'production_batch',
    entityId: batch._id.toString(),
    newState: {
      batchNumber: batch.batchNumber,
      finishedGoodItemCode: fgItem.itemCode,
      plannedQuantity: input.plannedQuantity,
    },
    requestId,
  });

  return toProductionBatchDto(batch);
}

export async function listProductionBatches(
  businessId: string,
  query: {
    page: number;
    limit: number;
    projectId?: string;
    planId?: string;
    status?: ProductionBatchStatus;
    finishedGoodItemId?: string;
  }
): Promise<{ items: ProductionBatchDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.planId) filter.planId = new Types.ObjectId(query.planId);
  if (query.status) filter.status = query.status;
  if (query.finishedGoodItemId) {
    filter.finishedGoodItemId = new Types.ObjectId(query.finishedGoodItemId);
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    ProductionBatchModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    ProductionBatchModel.countDocuments(filter),
  ]);

  return { items: docs.map(toProductionBatchDto), total };
}

export async function getProductionBatchById(
  businessId: string,
  batchId: string
): Promise<ProductionBatchDto> {
  const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId });
  if (!batch) {
    throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
  }
  return toProductionBatchDto(batch);
}

export async function startProductionBatch(
  businessId: string,
  batchId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId });
  if (!batch) {
    throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
  }

  const allowed = PRODUCTION_BATCH_ALLOWED_TRANSITIONS[batch.status];
  if (!allowed.includes('in_progress')) {
    throw new ConflictError(
      `Cannot start production batch from "${batch.status}" status`,
      'INVALID_BATCH_TRANSITION'
    );
  }

  const prevStatus = batch.status;
  batch.status = 'in_progress';
  batch.startedAt = new Date();
  batch.updatedBy = actor.userId;
  await batch.save();

  await recordAuditEvent({
    businessId: batch.businessId,
    ownerId: batch.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_BATCH_STARTED',
    entityType: 'production_batch',
    entityId: batch._id.toString(),
    previousState: { status: prevStatus },
    newState: { status: batch.status },
    requestId,
  });

  return toProductionBatchDto(batch);
}

export async function updateProductionStage(
  businessId: string,
  batchId: string,
  stageId: string,
  input: UpdateProductionStageInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId });
  if (!batch) {
    throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
  }

  if (batch.status !== 'in_progress' && batch.status !== 'quality_check') {
    throw new ConflictError(
      `Production stages can only be updated while batch is in_progress or quality_check (current: "${batch.status}")`,
      'INVALID_BATCH_STATE'
    );
  }

  const stage = batch.stages.find((s) => s._id.toString() === stageId);
  if (!stage) {
    throw new NotFoundError('Production stage not found', 'PRODUCTION_STAGE_NOT_FOUND');
  }

  if (input.status === 'in_progress' && !stage.startedAt) {
    stage.startedAt = new Date();
  }
  if (input.status === 'completed') {
    if (!stage.startedAt) stage.startedAt = new Date();
    stage.completedAt = new Date();
  }
  stage.status = input.status;
  if (input.notes !== undefined) stage.notes = input.notes;
  batch.updatedBy = actor.userId;
  await batch.save();

  await recordAuditEvent({
    businessId: batch.businessId,
    ownerId: batch.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_STAGE_UPDATED',
    entityType: 'production_batch',
    entityId: batch._id.toString(),
    newState: { stageId, stageName: stage.stageName, status: stage.status },
    requestId,
  });

  return toProductionBatchDto(batch);
}

export async function consumeBatchMaterial(
  businessId: string,
  batchId: string,
  input: ConsumeBatchMaterialInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  return runStockTransactionWithRetry(() =>
    runInTransaction(async (session) => {
      const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId }).session(session ?? null);
      if (!batch) {
        throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
      }

      if (batch.status !== 'in_progress') {
        throw new ConflictError(
          `Raw materials can only be consumed when batch is in_progress (current: "${batch.status}")`,
          'INVALID_BATCH_STATE'
        );
      }

      if (input.idempotencyKey) {
        const dup = batch.materialConsumptions.some(
          (c) => c.idempotencyKey === input.idempotencyKey
        );
        if (dup) {
          throw new ConflictError(
            `Material consumption with idempotencyKey "${input.idempotencyKey}" already recorded on this batch`,
            'DUPLICATE_MATERIAL_CONSUMPTION'
          );
        }
      }

      const qtyMilli = parseQuantityToMilliUnits(input.quantity);
      const { item, movement } = await applyStockMutationInSession({
        businessId,
        itemId: input.itemId,
        movementType: 'production_consumption',
        movementDate: input.movementDate,
        quantityMilli: qtyMilli,
        reason: `Batch ${batch.batchNumber} material consumption: ${input.reason}`,
        referenceType: 'production_batch',
        referenceId: batch._id.toString(),
        referenceNumber: batch.batchNumber,
        ledgerReferenceNumber: undefined,
        idempotencyKey: input.idempotencyKey,
        inventoryAccountId: input.inventoryAccountId,
        counterAccountId: input.counterAccountId,
        actor,
        requestId,
        session,
      });

      const movementTotalMinor = decimal128ToMinorUnits(movement.totalCost);
      batch.materialConsumptions.push({
        itemId: item._id,
        itemCode: item.itemCode,
        itemName: item.name,
        unitOfMeasure: item.unitOfMeasure,
        consumedQuantity: milliUnitsToDecimal128(qtyMilli),
        unitCost: movement.unitCost,
        totalCost: movement.totalCost,
        consumedAt: input.movementDate,
        stockMovementId: movement._id,
        idempotencyKey: input.idempotencyKey,
      } as never);

      const nextMatMinor = decimal128ToMinorUnits(batch.totalMaterialCost) + movementTotalMinor;
      const conversionMinor = decimal128ToMinorUnits(batch.totalConversionCost);
      batch.totalMaterialCost = minorUnitsToDecimal128(nextMatMinor);
      batch.totalBatchCost = minorUnitsToDecimal128(nextMatMinor + conversionMinor);
      batch.updatedBy = actor.userId;
      await batch.save({ session });

      await recordAuditEvent({
        businessId: batch.businessId,
        ownerId: batch.ownerId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: 'PRODUCTION_MATERIAL_CONSUMED',
        entityType: 'production_batch',
        entityId: batch._id.toString(),
        newState: {
          itemCode: item.itemCode,
          consumedQuantity: input.quantity,
          stockMovementId: movement._id.toString(),
          totalMaterialCost: minorUnitsToDecimalString(nextMatMinor),
        },
        requestId,
        session,
      });

      return toProductionBatchDto(batch);
    })
  );
}

export async function recordQualityInspection(
  businessId: string,
  batchId: string,
  input: RecordQualityInspectionInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId });
  if (!batch) {
    throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
  }

  if (batch.status !== 'in_progress' && batch.status !== 'quality_check') {
    throw new ConflictError(
      `Quality inspection can only be recorded when batch is in_progress or quality_check (current: "${batch.status}")`,
      'INVALID_BATCH_STATE'
    );
  }

  batch.qualityInspection = {
    status: input.status,
    inspectedBy: actor.userId,
    inspectedAt: new Date(),
    remarks: input.remarks,
  };
  batch.status = 'quality_check';
  batch.updatedBy = actor.userId;
  await batch.save();

  await recordAuditEvent({
    businessId: batch.businessId,
    ownerId: batch.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_QUALITY_INSPECTED',
    entityType: 'production_batch',
    entityId: batch._id.toString(),
    newState: {
      qualityStatus: input.status,
      remarks: input.remarks,
    },
    requestId,
  });

  return toProductionBatchDto(batch);
}

/**
 * Completes a production batch and records finished-goods stock-in via Phase 6 inventory service
 * strictly ONCE per batch (guarded by outputStockMovementId and status === 'completed').
 */
export async function completeProductionBatch(
  businessId: string,
  batchId: string,
  input: CompleteProductionBatchInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  return runStockTransactionWithRetry(() =>
    runInTransaction(async (session) => {
      const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId }).session(session ?? null);
      if (!batch) {
        throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
      }

      if (batch.outputStockMovementId || batch.status === 'completed') {
        throw new ConflictError(
          `Production output has already been recorded for batch "${batch.batchNumber}"`,
          'PRODUCTION_OUTPUT_ALREADY_RECORDED'
        );
      }

      const allowed = PRODUCTION_BATCH_ALLOWED_TRANSITIONS[batch.status];
      if (!allowed.includes('completed')) {
        throw new ConflictError(
          `Cannot complete production batch from "${batch.status}" status`,
          'INVALID_BATCH_TRANSITION'
        );
      }

      const actualMilli = parseQuantityToMilliUnits(input.actualOutputQuantity);
      const goodMilli = parseQuantityToMilliUnits(input.goodOutputQuantity);
      const scrapMilli = parseQuantityToMilliUnits(input.scrapQuantity);
      const rejectedMilli = parseQuantityToMilliUnits(input.rejectedQuantity);

      if (batch.qualityInspection?.status === 'failed' && goodMilli > 0n) {
        throw new ConflictError(
          'Cannot record good finished-goods output for a batch whose quality inspection failed',
          'QUALITY_INSPECTION_FAILED'
        );
      }

      const conversionMinor =
        input.conversionCost !== undefined
          ? parseMoneyToMinorUnits(input.conversionCost, { allowZero: true })
          : 0n;

      const matMinor = decimal128ToMinorUnits(batch.totalMaterialCost);
      const totalConversionMinor = decimal128ToMinorUnits(batch.totalConversionCost) + conversionMinor;
      const totalBatchMinor = matMinor + totalConversionMinor;

      let conversionLedgerTransactionId = batch.conversionLedgerTransactionId;
      if (
        conversionMinor > 0n &&
        input.conversionExpenseAccountId &&
        input.conversionPaymentAccountId
      ) {
        const accounts = await FinancialAccountModel.find({
          _id: { $in: [input.conversionExpenseAccountId, input.conversionPaymentAccountId] },
          businessId,
          isActive: true,
        }).session(session ?? null);

        const expAcc = accounts.find((a) => a._id.toString() === input.conversionExpenseAccountId);
        const payAcc = accounts.find((a) => a._id.toString() === input.conversionPaymentAccountId);

        if (!expAcc || !payAcc) {
          throw new BadRequestError(
            'Referenced conversion ledger accounts do not exist, are inactive, or do not belong to this business',
            'INVALID_LEDGER_ACCOUNT'
          );
        }
        if (expAcc.accountType !== 'expense') {
          throw new ValidationError(
            'conversionExpenseAccountId must reference an expense account',
            'INVALID_EXPENSE_ACCOUNT'
          );
        }

        const convStr = minorUnitsToDecimalString(conversionMinor);
        const { transaction } = await createPostedLedgerEntryInSession({
          businessId,
          ownerId: batch.ownerId,
          entryType: 'production_cost',
          transactionDate: input.completionDate,
          description: `Production conversion cost for batch ${batch.batchNumber}`,
          category: 'production_cost',
          currency: batch.currency,
          idempotencyKey: input.idempotencyKey ? `conv-${input.idempotencyKey}` : undefined,
          lines: [
            { accountId: expAcc._id.toString(), side: 'debit', amount: convStr },
            { accountId: payAcc._id.toString(), side: 'credit', amount: convStr },
          ],
          actor,
          requestId,
          session,
        });
        conversionLedgerTransactionId = transaction._id;
      }

      let outputStockMovementId: Types.ObjectId | undefined;
      let outputUnitCostMinor = 0n;

      if (goodMilli > 0n) {
        outputUnitCostMinor = calculateUnitCostFromTotalMinor(totalBatchMinor, goodMilli);
        const { movement } = await applyStockMutationInSession({
          businessId,
          itemId: batch.finishedGoodItemId.toString(),
          movementType: 'production_output',
          movementDate: input.completionDate,
          quantityMilli: goodMilli,
          incomingUnitCostMinor: outputUnitCostMinor,
          incomingTotalCostMinor: totalBatchMinor,
          reason: input.remarks
            ? `Production output for batch ${batch.batchNumber}: ${input.remarks}`
            : `Production output completed for batch ${batch.batchNumber}`,
          referenceType: 'production_batch',
          referenceId: batch._id.toString(),
          referenceNumber: batch.batchNumber,
          ledgerReferenceNumber: undefined,
          idempotencyKey: input.idempotencyKey ?? `prod-out-${batch._id.toString()}`,
          inventoryAccountId: input.finishedGoodsInventoryAccountId,
          counterAccountId: input.wipOrCounterAccountId,
          actor,
          requestId,
          session,
        });
        outputStockMovementId = movement._id;
      }

      batch.actualOutputQuantity = milliUnitsToDecimal128(actualMilli);
      batch.goodOutputQuantity = milliUnitsToDecimal128(goodMilli);
      batch.scrapQuantity = milliUnitsToDecimal128(scrapMilli);
      batch.rejectedQuantity = milliUnitsToDecimal128(rejectedMilli);
      batch.totalConversionCost = minorUnitsToDecimal128(totalConversionMinor);
      batch.totalBatchCost = minorUnitsToDecimal128(totalBatchMinor);
      batch.outputUnitCost = minorUnitsToDecimal128(outputUnitCostMinor);
      batch.outputStockMovementId = outputStockMovementId;
      batch.conversionLedgerTransactionId = conversionLedgerTransactionId;
      batch.status = 'completed';
      batch.completedAt = input.completionDate;
      batch.updatedBy = actor.userId;
      await batch.save({ session });

      if (batch.planId && goodMilli > 0n) {
        const plan = await ProductionPlanModel.findOne({
          _id: batch.planId,
          businessId,
        }).session(session ?? null);
        if (plan && plan.status !== 'cancelled') {
          const nextProduced = decimal128ToMilliUnits(plan.producedQuantity) + goodMilli;
          const plannedQty = decimal128ToMilliUnits(plan.plannedQuantity);
          plan.producedQuantity = milliUnitsToDecimal128(nextProduced);
          plan.status = nextProduced >= plannedQty ? 'completed' : 'in_progress';
          plan.updatedBy = actor.userId;
          await plan.save({ session });
        }
      }

      await recordAuditEvent({
        businessId: batch.businessId,
        ownerId: batch.ownerId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: 'PRODUCTION_BATCH_COMPLETED',
        entityType: 'production_batch',
        entityId: batch._id.toString(),
        newState: {
          status: batch.status,
          goodOutputQuantity: input.goodOutputQuantity,
          scrapQuantity: input.scrapQuantity,
          rejectedQuantity: input.rejectedQuantity,
          outputUnitCost: minorUnitsToDecimalString(outputUnitCostMinor),
          outputStockMovementId: outputStockMovementId?.toString(),
        },
        requestId,
        session,
      });

      return toProductionBatchDto(batch);
    })
  );
}

export async function cancelProductionBatch(
  businessId: string,
  batchId: string,
  input: CancelProductionBatchInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProductionBatchDto> {
  const batch = await ProductionBatchModel.findOne({ _id: batchId, businessId });
  if (!batch) {
    throw new NotFoundError('Production batch not found', 'PRODUCTION_BATCH_NOT_FOUND');
  }

  const allowed = PRODUCTION_BATCH_ALLOWED_TRANSITIONS[batch.status];
  if (!allowed.includes('cancelled')) {
    throw new ConflictError(
      `Cannot cancel production batch in "${batch.status}" status`,
      'INVALID_BATCH_TRANSITION'
    );
  }

  const prevStatus = batch.status;
  batch.status = 'cancelled';
  batch.cancellationReason = input.reason;
  batch.updatedBy = actor.userId;
  await batch.save();

  await recordAuditEvent({
    businessId: batch.businessId,
    ownerId: batch.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PRODUCTION_BATCH_CANCELLED',
    entityType: 'production_batch',
    entityId: batch._id.toString(),
    previousState: { status: prevStatus },
    newState: { status: batch.status },
    notes: input.reason,
    requestId,
  });

  return toProductionBatchDto(batch);
}
