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
  EquipmentCategory,
  EquipmentStatus,
  MaintenanceType,
} from '../constants/phase7-operations.constants';
import {
  BusinessAssetModel,
  BusinessModel,
  FinancialAccountModel,
  MachineryDocument,
  MachineryModel,
  MaintenanceRecordDocument,
  MaintenanceRecordModel,
  ProjectModel,
  WorkOrderModel,
} from '../models';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import {
  AssignMachineryInput,
  CreateMachineryInput,
  RecordMaintenanceInput,
  UpdateMachineryInput,
} from '../validators/phase7-operations.validators';
import { recordAuditEvent } from './audit-log.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface MachineryDto {
  id: string;
  businessId: string;
  ownerId: string;
  equipmentCode: string;
  name: string;
  category: EquipmentCategory;
  manufacturer?: string;
  modelNumber?: string;
  serialNumber?: string;
  specifications?: Record<string, string | number | boolean>;
  purchaseDate?: Date;
  purchaseCost?: string;
  currency: CurrencyCode;
  linkedAssetId?: string;
  location: string;
  operationalStatus: EquipmentStatus;
  maintenanceSchedule: {
    intervalDays?: number;
    lastMaintenanceDate?: Date;
    nextMaintenanceDueDate?: Date;
  };
  currentAssignment?: {
    projectId?: string;
    workOrderId?: string;
    assignedAt?: Date;
    assignedBy?: string;
  };
  totalDowntimeMinutes: number;
  totalMaintenanceCost: string;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MaintenanceRecordDto {
  id: string;
  businessId: string;
  machineryId: string;
  projectId?: string;
  workOrderId?: string;
  maintenanceType: MaintenanceType;
  performedDate: Date;
  description: string;
  technicianOrVendor: string;
  downtimeMinutes: number;
  cost: string;
  currency: CurrencyCode;
  partsReplaced: string[];
  nextScheduledDate?: Date;
  idempotencyKey?: string;
  referenceNumber?: string;
  ledgerTransactionId?: string;
  recordedBy: string;
  createdAt: Date;
}

export function toMachineryDto(doc: MachineryDocument): MachineryDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    equipmentCode: doc.equipmentCode,
    name: doc.name,
    category: doc.category,
    manufacturer: doc.manufacturer,
    modelNumber: doc.modelNumber,
    serialNumber: doc.serialNumber,
    specifications: doc.specifications,
    purchaseDate: doc.purchaseDate,
    purchaseCost:
      doc.purchaseCost !== undefined
        ? minorUnitsToDecimalString(decimal128ToMinorUnits(doc.purchaseCost))
        : undefined,
    currency: doc.currency,
    linkedAssetId: doc.linkedAssetId?.toString(),
    location: doc.location,
    operationalStatus: doc.operationalStatus,
    maintenanceSchedule: {
      intervalDays: doc.maintenanceSchedule?.intervalDays,
      lastMaintenanceDate: doc.maintenanceSchedule?.lastMaintenanceDate,
      nextMaintenanceDueDate: doc.maintenanceSchedule?.nextMaintenanceDueDate,
    },
    currentAssignment: doc.currentAssignment?.assignedAt
      ? {
          projectId: doc.currentAssignment.projectId?.toString(),
          workOrderId: doc.currentAssignment.workOrderId?.toString(),
          assignedAt: doc.currentAssignment.assignedAt,
          assignedBy: doc.currentAssignment.assignedBy,
        }
      : undefined,
    totalDowntimeMinutes: doc.totalDowntimeMinutes,
    totalMaintenanceCost: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.totalMaintenanceCost)
    ),
    createdBy: doc.createdBy,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toMaintenanceRecordDto(doc: MaintenanceRecordDocument): MaintenanceRecordDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    machineryId: doc.machineryId.toString(),
    projectId: doc.projectId?.toString(),
    workOrderId: doc.workOrderId?.toString(),
    maintenanceType: doc.maintenanceType,
    performedDate: doc.performedDate,
    description: doc.description,
    technicianOrVendor: doc.technicianOrVendor,
    downtimeMinutes: doc.downtimeMinutes,
    cost: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.cost)),
    currency: doc.currency,
    partsReplaced: doc.partsReplaced,
    nextScheduledDate: doc.nextScheduledDate,
    idempotencyKey: doc.idempotencyKey,
    referenceNumber: doc.referenceNumber,
    ledgerTransactionId: doc.ledgerTransactionId?.toString(),
    recordedBy: doc.recordedBy,
    createdAt: doc.createdAt,
  };
}

export async function createMachinery(
  businessId: string,
  input: CreateMachineryInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<MachineryDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('ownerId');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const dup = await MachineryModel.findOne({
    businessId,
    equipmentCode: input.equipmentCode,
  }).select('_id');
  if (dup) {
    throw new ConflictError(
      `Machinery with code "${input.equipmentCode}" already exists for this business`,
      'DUPLICATE_EQUIPMENT_CODE'
    );
  }

  if (input.linkedAssetId) {
    const asset = await BusinessAssetModel.findOne({
      _id: input.linkedAssetId,
      businessId,
    }).select('_id');
    if (!asset) {
      throw new BadRequestError(
        'Referenced linkedAssetId does not exist or does not belong to this business',
        'INVALID_ASSET_REFERENCE'
      );
    }
  }

  const purchaseCostMinor =
    input.purchaseCost !== undefined
      ? parseMoneyToMinorUnits(input.purchaseCost, { allowZero: true })
      : undefined;

  const machine = await MachineryModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    equipmentCode: input.equipmentCode,
    name: input.name,
    category: input.category,
    manufacturer: input.manufacturer,
    modelNumber: input.modelNumber,
    serialNumber: input.serialNumber,
    specifications: input.specifications,
    purchaseDate: input.purchaseDate,
    purchaseCost:
      purchaseCostMinor !== undefined ? minorUnitsToDecimal128(purchaseCostMinor) : undefined,
    currency: input.currency,
    linkedAssetId: input.linkedAssetId ? new Types.ObjectId(input.linkedAssetId) : undefined,
    location: input.location,
    operationalStatus: input.operationalStatus,
    maintenanceSchedule: {
      intervalDays: input.maintenanceIntervalDays,
      nextMaintenanceDueDate: input.nextMaintenanceDueDate,
    },
    totalDowntimeMinutes: 0,
    totalMaintenanceCost: Types.Decimal128.fromString('0.00'),
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'MACHINERY_REGISTERED',
    entityType: 'machinery',
    entityId: machine._id.toString(),
    newState: {
      equipmentCode: machine.equipmentCode,
      category: machine.category,
      operationalStatus: machine.operationalStatus,
    },
    requestId,
  });

  return toMachineryDto(machine);
}

export async function listMachinery(
  businessId: string,
  query: {
    page: number;
    limit: number;
    operationalStatus?: EquipmentStatus;
    category?: EquipmentCategory;
  }
): Promise<{ items: MachineryDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.operationalStatus) filter.operationalStatus = query.operationalStatus;
  if (query.category) filter.category = query.category;

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    MachineryModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    MachineryModel.countDocuments(filter),
  ]);

  return { items: docs.map(toMachineryDto), total };
}

export async function getMachineryById(
  businessId: string,
  machineryId: string
): Promise<MachineryDto> {
  const machine = await MachineryModel.findOne({ _id: machineryId, businessId });
  if (!machine) {
    throw new NotFoundError('Machinery equipment not found', 'MACHINERY_NOT_FOUND');
  }
  return toMachineryDto(machine);
}

export async function updateMachinery(
  businessId: string,
  machineryId: string,
  input: UpdateMachineryInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<MachineryDto> {
  const machine = await MachineryModel.findOne({ _id: machineryId, businessId });
  if (!machine) {
    throw new NotFoundError('Machinery equipment not found', 'MACHINERY_NOT_FOUND');
  }

  if (input.name !== undefined) machine.name = input.name;
  if (input.category !== undefined) machine.category = input.category;
  if (input.manufacturer !== undefined) machine.manufacturer = input.manufacturer;
  if (input.modelNumber !== undefined) machine.modelNumber = input.modelNumber;
  if (input.serialNumber !== undefined) machine.serialNumber = input.serialNumber;
  if (input.specifications !== undefined) machine.specifications = input.specifications;
  if (input.location !== undefined) machine.location = input.location;
  if (input.operationalStatus !== undefined) machine.operationalStatus = input.operationalStatus;
  if (input.maintenanceIntervalDays !== undefined) {
    machine.maintenanceSchedule.intervalDays = input.maintenanceIntervalDays;
  }
  if (input.nextMaintenanceDueDate !== undefined) {
    machine.maintenanceSchedule.nextMaintenanceDueDate = input.nextMaintenanceDueDate;
  }

  machine.updatedBy = actor.userId;
  await machine.save();

  await recordAuditEvent({
    businessId: machine.businessId,
    ownerId: machine.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'MACHINERY_UPDATED',
    entityType: 'machinery',
    entityId: machine._id.toString(),
    newState: {
      location: machine.location,
      operationalStatus: machine.operationalStatus,
    },
    requestId,
  });

  return toMachineryDto(machine);
}

export async function assignMachinery(
  businessId: string,
  machineryId: string,
  input: AssignMachineryInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<MachineryDto> {
  const machine = await MachineryModel.findOne({ _id: machineryId, businessId });
  if (!machine) {
    throw new NotFoundError('Machinery equipment not found', 'MACHINERY_NOT_FOUND');
  }

  if (input.unassign) {
    machine.currentAssignment = undefined;
    if (machine.operationalStatus === 'in_use') {
      machine.operationalStatus = 'operational';
    }
    machine.updatedBy = actor.userId;
    await machine.save();

    await recordAuditEvent({
      businessId: machine.businessId,
      ownerId: machine.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'MACHINERY_UNASSIGNED',
      entityType: 'machinery',
      entityId: machine._id.toString(),
      newState: { operationalStatus: machine.operationalStatus },
      requestId,
    });

    return toMachineryDto(machine);
  }

  if (
    machine.operationalStatus === 'under_maintenance' ||
    machine.operationalStatus === 'out_of_service' ||
    machine.operationalStatus === 'retired'
  ) {
    throw new ConflictError(
      `Cannot assign machinery in "${machine.operationalStatus}" status`,
      'MACHINERY_UNAVAILABLE'
    );
  }

  if (input.projectId) {
    const project = await ProjectModel.findOne({ _id: input.projectId, businessId }).select('_id');
    if (!project) {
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

  machine.currentAssignment = {
    projectId: input.projectId ? new Types.ObjectId(input.projectId) : undefined,
    workOrderId: input.workOrderId ? new Types.ObjectId(input.workOrderId) : undefined,
    assignedAt: new Date(),
    assignedBy: actor.userId,
  };
  machine.operationalStatus = 'in_use';
  machine.updatedBy = actor.userId;
  await machine.save();

  await recordAuditEvent({
    businessId: machine.businessId,
    ownerId: machine.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'MACHINERY_ASSIGNED',
    entityType: 'machinery',
    entityId: machine._id.toString(),
    newState: {
      projectId: input.projectId,
      workOrderId: input.workOrderId,
      operationalStatus: machine.operationalStatus,
    },
    requestId,
  });

  return toMachineryDto(machine);
}

/**
 * Records an immutable maintenance & downtime record for a machine, updating its cumulative
 * downtime/maintenance spend and optionally posting a balanced maintenance expense ledger entry.
 */
export async function recordMaintenance(
  businessId: string,
  machineryId: string,
  input: RecordMaintenanceInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<MaintenanceRecordDto> {
  return runInTransaction(async (session) => {
    const machine = await MachineryModel.findOne({ _id: machineryId, businessId }).session(session ?? null);
    if (!machine) {
      throw new NotFoundError('Machinery equipment not found', 'MACHINERY_NOT_FOUND');
    }

    if (input.idempotencyKey) {
      const dup = await MaintenanceRecordModel.findOne({
        businessId,
        idempotencyKey: input.idempotencyKey,
      })
        .select('_id')
        .session(session ?? null);
      if (dup) {
        throw new ConflictError(
          `Maintenance record with idempotencyKey "${input.idempotencyKey}" already exists`,
          'DUPLICATE_MAINTENANCE_RECORD'
        );
      }
    }

    if (input.projectId) {
      const project = await ProjectModel.findOne({ _id: input.projectId, businessId })
        .select('_id')
        .session(session ?? null);
      if (!project) {
        throw new BadRequestError(
          'Referenced projectId does not exist or does not belong to this business',
          'INVALID_PROJECT_REFERENCE'
        );
      }
    }

    if (input.workOrderId) {
      const wo = await WorkOrderModel.findOne({ _id: input.workOrderId, businessId })
        .select('_id')
        .session(session ?? null);
      if (!wo) {
        throw new BadRequestError(
          'Referenced workOrderId does not exist or does not belong to this business',
          'INVALID_WORK_ORDER_REFERENCE'
        );
      }
    }

    const costMinor = parseMoneyToMinorUnits(input.cost, { allowZero: true });
    let ledgerTransactionId: Types.ObjectId | undefined;

    if (costMinor > 0n && input.expenseAccountId && input.paymentOrPayableAccountId) {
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

      const costStr = minorUnitsToDecimalString(costMinor);
      const { transaction } = await createPostedLedgerEntryInSession({
        businessId,
        ownerId: machine.ownerId,
        entryType: 'maintenance_expense',
        transactionDate: input.performedDate,
        description: `Machinery ${machine.equipmentCode} (${input.maintenanceType}): ${input.description}`,
        category: 'maintenance_expense',
        currency: input.currency,
        referenceNumber: input.referenceNumber,
        idempotencyKey: input.idempotencyKey ? `maint-${input.idempotencyKey}` : undefined,
        lines: [
          { accountId: expenseAcc._id.toString(), side: 'debit', amount: costStr },
          { accountId: paymentAcc._id.toString(), side: 'credit', amount: costStr },
        ],
        actor,
        requestId,
        session,
      });

      ledgerTransactionId = transaction._id;
    }

    const computedNextDate =
      input.nextScheduledDate ??
      (machine.maintenanceSchedule?.intervalDays
        ? new Date(
            input.performedDate.getTime() +
              machine.maintenanceSchedule.intervalDays * 24 * 60 * 60 * 1000
          )
        : undefined);

    const [record] = await MaintenanceRecordModel.create(
      [
        {
          businessId: machine.businessId,
          ownerId: machine.ownerId,
          machineryId: machine._id,
          projectId: input.projectId ? new Types.ObjectId(input.projectId) : undefined,
          workOrderId: input.workOrderId ? new Types.ObjectId(input.workOrderId) : undefined,
          maintenanceType: input.maintenanceType,
          performedDate: input.performedDate,
          description: input.description,
          technicianOrVendor: input.technicianOrVendor,
          downtimeMinutes: input.downtimeMinutes,
          cost: minorUnitsToDecimal128(costMinor),
          currency: input.currency,
          partsReplaced: input.partsReplaced ?? [],
          nextScheduledDate: computedNextDate,
          idempotencyKey: input.idempotencyKey,
          referenceNumber: input.referenceNumber,
          ledgerTransactionId,
          recordedBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    const prevMaintCostMinor = decimal128ToMinorUnits(machine.totalMaintenanceCost);
    machine.totalDowntimeMinutes += input.downtimeMinutes;
    machine.totalMaintenanceCost = minorUnitsToDecimal128(prevMaintCostMinor + costMinor);
    machine.maintenanceSchedule.lastMaintenanceDate = input.performedDate;
    if (computedNextDate) {
      machine.maintenanceSchedule.nextMaintenanceDueDate = computedNextDate;
    }
    machine.updatedBy = actor.userId;
    await machine.save({ session });

    await recordAuditEvent({
      businessId: machine.businessId,
      ownerId: machine.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'MAINTENANCE_RECORDED',
      entityType: 'maintenance_record',
      entityId: record._id.toString(),
      newState: {
        machineryId: machine._id.toString(),
        maintenanceType: record.maintenanceType,
        downtimeMinutes: record.downtimeMinutes,
        cost: minorUnitsToDecimalString(costMinor),
        ledgerTransactionId: ledgerTransactionId?.toString(),
      },
      requestId,
      session,
    });

    return toMaintenanceRecordDto(record);
  });
}

export async function listMaintenanceRecords(
  businessId: string,
  machineryId: string,
  query: {
    page: number;
    limit: number;
    maintenanceType?: MaintenanceType;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<{ items: MaintenanceRecordDto[]; total: number }> {
  const machine = await MachineryModel.findOne({ _id: machineryId, businessId }).select('_id');
  if (!machine) {
    throw new NotFoundError('Machinery equipment not found', 'MACHINERY_NOT_FOUND');
  }

  const filter: Record<string, unknown> = {
    businessId,
    machineryId: machine._id,
  };
  if (query.maintenanceType) filter.maintenanceType = query.maintenanceType;
  if (query.fromDate || query.toDate) {
    filter.performedDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    MaintenanceRecordModel.find(filter)
      .sort({ performedDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit),
    MaintenanceRecordModel.countDocuments(filter),
  ]);

  return { items: docs.map(toMaintenanceRecordDto), total };
}
