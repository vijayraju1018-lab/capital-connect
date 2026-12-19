import { Types } from 'mongoose';
import { NotFoundError } from '../../../core/errors';
import {
  BusinessModel,
  MachineryModel,
  MaintenanceRecordModel,
  ProductionBatchModel,
  ProjectModel,
  WorkOrderModel,
} from '../models';
import {
  decimal128ToMilliUnits,
  milliUnitsToDecimalString,
} from '../utils/inventory-math.util';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
} from '../utils/money.util';
import {
  calculateBudgetSummary,
  calculateMilestoneProgress,
  calculatePercentageString,
  calculateProductionEfficiency,
} from '../utils/phase7-math.util';
import { Phase7ReportQueryInput } from '../validators/phase7-operations.validators';
import { computeProjectActualCostMinorMap } from './project.service';

async function assertBusinessExists(businessId: string): Promise<void> {
  const biz = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!biz) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }
}

export async function getProjectProgressReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter._id = new Types.ObjectId(query.projectId);
  if (query.status) filter.status = query.status;

  const projects = await ProjectModel.find(filter).sort({ createdAt: -1 });
  const now = Date.now();
  const statusCounts: Record<string, number> = {};

  const items = projects.map((p) => {
    statusCounts[p.status] = (statusCounts[p.status] ?? 0) + 1;
    const progress = calculateMilestoneProgress(p.milestones);
    const activeAssignmentsCount = p.assignments.filter((a) => a.isActive).length;
    const isOverdue =
      p.status !== 'completed' && p.status !== 'cancelled' && p.targetEndDate.getTime() < now;

    return {
      projectId: p._id.toString(),
      projectCode: p.projectCode,
      name: p.name,
      status: p.status,
      startDate: p.startDate,
      targetEndDate: p.targetEndDate,
      actualEndDate: p.actualEndDate,
      isOverdue,
      activeAssignmentsCount,
      milestoneProgress: progress,
    };
  });

  return {
    generatedAt: new Date(),
    totalProjects: items.length,
    statusBreakdown: statusCounts,
    projects: items,
  };
}

export async function getProjectBudgetVsActualReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter._id = new Types.ObjectId(query.projectId);
  if (query.status) filter.status = query.status;

  const projects = await ProjectModel.find(filter).sort({ createdAt: -1 });
  const costMap = await computeProjectActualCostMinorMap(
    businessId,
    projects.map((p) => p._id)
  );

  let grandTotalBudgetMinor = 0n;
  let grandTotalActualMinor = 0n;

  const items = projects.map((p) => {
    const budgetMinor = decimal128ToMinorUnits(p.budgetAmount);
    const allocatedMinor = decimal128ToMinorUnits(p.allocatedBudget);
    const costs = costMap.get(p._id.toString()) ?? {
      workOrderMinor: 0n,
      maintenanceMinor: 0n,
      totalMinor: 0n,
    };
    const summary = calculateBudgetSummary(budgetMinor, costs.totalMinor);
    grandTotalBudgetMinor += budgetMinor;
    grandTotalActualMinor += costs.totalMinor;

    return {
      projectId: p._id.toString(),
      projectCode: p.projectCode,
      name: p.name,
      currency: p.currency,
      status: p.status,
      budgetAmount: minorUnitsToDecimalString(budgetMinor),
      allocatedBudget: minorUnitsToDecimalString(allocatedMinor),
      workOrderActualCost: minorUnitsToDecimalString(costs.workOrderMinor),
      maintenanceActualCost: minorUnitsToDecimalString(costs.maintenanceMinor),
      totalActualCost: minorUnitsToDecimalString(costs.totalMinor),
      varianceAmount: minorUnitsToDecimalString(summary.varianceMinor),
      isOverBudget: summary.isOverBudget,
      utilizationPercent: summary.utilizationPercent,
    };
  });

  const overall = calculateBudgetSummary(grandTotalBudgetMinor, grandTotalActualMinor);

  return {
    generatedAt: new Date(),
    accountingNote:
      'Project budgets represent planning limits only and are never recorded or treated as financial expenses.',
    summary: {
      totalProjects: items.length,
      totalBudgetAmount: minorUnitsToDecimalString(grandTotalBudgetMinor),
      totalActualCost: minorUnitsToDecimalString(grandTotalActualMinor),
      totalVarianceAmount: minorUnitsToDecimalString(overall.varianceMinor),
      overallUtilizationPercent: overall.utilizationPercent,
    },
    projects: items,
  };
}

export async function getWorkOrderAnalysisReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.status) filter.status = query.status;
  if (query.fromDate || query.toDate) {
    filter.createdAt = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const workOrders = await WorkOrderModel.find(filter).sort({ createdAt: -1 });
  const now = Date.now();
  const statusBreakdown: Record<string, number> = {};
  let overdueCount = 0;
  let totalMaterialCostMinor = 0n;
  let totalLabourCostMinor = 0n;
  let totalActualCostMinor = 0n;

  const items = workOrders.map((wo) => {
    statusBreakdown[wo.status] = (statusBreakdown[wo.status] ?? 0) + 1;
    const isOverdue =
      wo.status !== 'completed' && wo.status !== 'cancelled' && wo.dueDate.getTime() < now;
    if (isOverdue) overdueCount += 1;

    const matMinor = decimal128ToMinorUnits(wo.totalMaterialCost);
    const labMinor = decimal128ToMinorUnits(wo.totalLabourAndOperationalCost);
    const actMinor = decimal128ToMinorUnits(wo.totalActualCost);
    totalMaterialCostMinor += matMinor;
    totalLabourCostMinor += labMinor;
    totalActualCostMinor += actMinor;

    const plannedMilli = decimal128ToMilliUnits(wo.plannedQuantity);
    const actualMilli = decimal128ToMilliUnits(wo.actualQuantity);

    return {
      workOrderId: wo._id.toString(),
      workOrderNumber: wo.workOrderNumber,
      title: wo.title,
      projectId: wo.projectId?.toString(),
      status: wo.status,
      priority: wo.priority,
      dueDate: wo.dueDate,
      isOverdue,
      plannedQuantity: milliUnitsToDecimalString(plannedMilli),
      actualQuantity: milliUnitsToDecimalString(actualMilli),
      completionPercent: calculatePercentageString(actualMilli, plannedMilli),
      materialCost: minorUnitsToDecimalString(matMinor),
      labourAndOperationalCost: minorUnitsToDecimalString(labMinor),
      totalActualCost: minorUnitsToDecimalString(actMinor),
    };
  });

  return {
    generatedAt: new Date(),
    summary: {
      totalWorkOrders: items.length,
      overdueWorkOrders: overdueCount,
      statusBreakdown,
      totalMaterialCost: minorUnitsToDecimalString(totalMaterialCostMinor),
      totalLabourAndOperationalCost: minorUnitsToDecimalString(totalLabourCostMinor),
      totalActualCost: minorUnitsToDecimalString(totalActualCostMinor),
    },
    workOrders: items,
  };
}

export async function getMaterialConsumptionVarianceReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const woFilter: Record<string, unknown> = { businessId, status: { $ne: 'cancelled' } };
  const batchFilter: Record<string, unknown> = { businessId, status: { $ne: 'cancelled' } };
  if (query.projectId) {
    woFilter.projectId = new Types.ObjectId(query.projectId);
    batchFilter.projectId = new Types.ObjectId(query.projectId);
  }

  const [workOrders, batches] = await Promise.all([
    WorkOrderModel.find(woFilter).select('bomItems'),
    ProductionBatchModel.find(batchFilter).select('plannedMaterials materialConsumptions'),
  ]);

  const byItem = new Map<
    string,
    {
      itemId: string;
      itemCode: string;
      itemName: string;
      unitOfMeasure: string;
      plannedMilli: bigint;
      consumedMilli: bigint;
      consumedCostMinor: bigint;
    }
  >();

  const getOrInit = (meta: {
    itemId: Types.ObjectId;
    itemCode: string;
    itemName: string;
    unitOfMeasure: string;
  }) => {
    const key = meta.itemId.toString();
    let entry = byItem.get(key);
    if (!entry) {
      entry = {
        itemId: key,
        itemCode: meta.itemCode,
        itemName: meta.itemName,
        unitOfMeasure: meta.unitOfMeasure,
        plannedMilli: 0n,
        consumedMilli: 0n,
        consumedCostMinor: 0n,
      };
      byItem.set(key, entry);
    }
    return entry;
  };

  for (const wo of workOrders) {
    for (const b of wo.bomItems) {
      const entry = getOrInit(b);
      const netIssued =
        decimal128ToMilliUnits(b.issuedQuantity) - decimal128ToMilliUnits(b.returnedQuantity);
      entry.plannedMilli += decimal128ToMilliUnits(b.plannedQuantity);
      entry.consumedMilli += netIssued;
      entry.consumedCostMinor += decimal128ToMinorUnits(b.consumedCost);
    }
  }

  for (const batch of batches) {
    for (const pm of batch.plannedMaterials) {
      const entry = getOrInit(pm);
      entry.plannedMilli += decimal128ToMilliUnits(pm.plannedQuantity);
    }
    for (const mc of batch.materialConsumptions) {
      const entry = getOrInit(mc);
      entry.consumedMilli += decimal128ToMilliUnits(mc.consumedQuantity);
      entry.consumedCostMinor += decimal128ToMinorUnits(mc.totalCost);
    }
  }

  const items = Array.from(byItem.values()).map((entry) => {
    const varianceMilli = entry.consumedMilli - entry.plannedMilli;
    return {
      itemId: entry.itemId,
      itemCode: entry.itemCode,
      itemName: entry.itemName,
      unitOfMeasure: entry.unitOfMeasure,
      plannedQuantity: milliUnitsToDecimalString(entry.plannedMilli),
      actualConsumedQuantity: milliUnitsToDecimalString(entry.consumedMilli),
      varianceQuantity: milliUnitsToDecimalString(varianceMilli),
      variancePercent: calculatePercentageString(varianceMilli, entry.plannedMilli),
      totalConsumedCost: minorUnitsToDecimalString(entry.consumedCostMinor),
    };
  });

  return {
    generatedAt: new Date(),
    totalItemsTracked: items.length,
    items,
  };
}

export async function getProductionEfficiencyReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.finishedGoodItemId) {
    filter.finishedGoodItemId = new Types.ObjectId(query.finishedGoodItemId);
  }
  if (query.status) filter.status = query.status;
  if (query.fromDate || query.toDate) {
    filter.createdAt = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const batches = await ProductionBatchModel.find(filter).sort({ createdAt: -1 });

  let sumPlannedMilli = 0n;
  let sumActualMilli = 0n;
  let sumGoodMilli = 0n;
  let sumScrapMilli = 0n;
  let sumRejectedMilli = 0n;
  let sumTotalCostMinor = 0n;

  const items = batches.map((b) => {
    const plannedMilli = decimal128ToMilliUnits(b.plannedQuantity);
    const actualMilli = decimal128ToMilliUnits(b.actualOutputQuantity);
    const goodMilli = decimal128ToMilliUnits(b.goodOutputQuantity);
    const scrapMilli = decimal128ToMilliUnits(b.scrapQuantity);
    const rejectedMilli = decimal128ToMilliUnits(b.rejectedQuantity);
    const totalCostMinor = decimal128ToMinorUnits(b.totalBatchCost);

    if (b.status !== 'cancelled') {
      sumPlannedMilli += plannedMilli;
      sumActualMilli += actualMilli;
      sumGoodMilli += goodMilli;
      sumScrapMilli += scrapMilli;
      sumRejectedMilli += rejectedMilli;
      sumTotalCostMinor += totalCostMinor;
    }

    const eff = calculateProductionEfficiency(
      plannedMilli,
      actualMilli,
      goodMilli,
      scrapMilli,
      rejectedMilli
    );

    return {
      batchId: b._id.toString(),
      batchNumber: b.batchNumber,
      finishedGoodItemCode: b.finishedGoodItemCode,
      finishedGoodItemName: b.finishedGoodItemName,
      status: b.status,
      plannedQuantity: milliUnitsToDecimalString(plannedMilli),
      actualOutputQuantity: milliUnitsToDecimalString(actualMilli),
      goodOutputQuantity: milliUnitsToDecimalString(goodMilli),
      yieldPercent: eff.yieldPercent,
      planAchievementPercent: eff.planAchievementPercent,
      outputUnitCost: minorUnitsToDecimalString(decimal128ToMinorUnits(b.outputUnitCost)),
      totalBatchCost: minorUnitsToDecimalString(totalCostMinor),
    };
  });

  const aggEff = calculateProductionEfficiency(
    sumPlannedMilli,
    sumActualMilli,
    sumGoodMilli,
    sumScrapMilli,
    sumRejectedMilli
  );

  return {
    generatedAt: new Date(),
    summary: {
      totalBatches: items.length,
      totalPlannedQuantity: milliUnitsToDecimalString(sumPlannedMilli),
      totalActualOutputQuantity: milliUnitsToDecimalString(sumActualMilli),
      totalGoodOutputQuantity: milliUnitsToDecimalString(sumGoodMilli),
      overallYieldPercent: aggEff.yieldPercent,
      overallPlanAchievementPercent: aggEff.planAchievementPercent,
      totalProductionCost: minorUnitsToDecimalString(sumTotalCostMinor),
    },
    batches: items,
  };
}

export async function getScrapAndWastageReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId, status: 'completed' };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.finishedGoodItemId) {
    filter.finishedGoodItemId = new Types.ObjectId(query.finishedGoodItemId);
  }
  if (query.fromDate || query.toDate) {
    filter.completedAt = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const batches = await ProductionBatchModel.find(filter).sort({ completedAt: -1 });
  let sumActualMilli = 0n;
  let sumGoodMilli = 0n;
  let sumScrapMilli = 0n;
  let sumRejectedMilli = 0n;

  const items = batches.map((b) => {
    const actualMilli = decimal128ToMilliUnits(b.actualOutputQuantity);
    const goodMilli = decimal128ToMilliUnits(b.goodOutputQuantity);
    const scrapMilli = decimal128ToMilliUnits(b.scrapQuantity);
    const rejectedMilli = decimal128ToMilliUnits(b.rejectedQuantity);
    sumActualMilli += actualMilli;
    sumGoodMilli += goodMilli;
    sumScrapMilli += scrapMilli;
    sumRejectedMilli += rejectedMilli;

    const eff = calculateProductionEfficiency(
      decimal128ToMilliUnits(b.plannedQuantity),
      actualMilli,
      goodMilli,
      scrapMilli,
      rejectedMilli
    );

    return {
      batchId: b._id.toString(),
      batchNumber: b.batchNumber,
      finishedGoodItemCode: b.finishedGoodItemCode,
      finishedGoodItemName: b.finishedGoodItemName,
      completedAt: b.completedAt,
      actualOutputQuantity: milliUnitsToDecimalString(actualMilli),
      goodOutputQuantity: milliUnitsToDecimalString(goodMilli),
      scrapQuantity: milliUnitsToDecimalString(scrapMilli),
      rejectedQuantity: milliUnitsToDecimalString(rejectedMilli),
      totalWastageQuantity: milliUnitsToDecimalString(eff.totalWastageMilli),
      scrapRatePercent: eff.scrapRatePercent,
      rejectionRatePercent: eff.rejectionRatePercent,
    };
  });

  const aggEff = calculateProductionEfficiency(
    0n,
    sumActualMilli,
    sumGoodMilli,
    sumScrapMilli,
    sumRejectedMilli
  );

  return {
    generatedAt: new Date(),
    summary: {
      completedBatches: items.length,
      totalActualOutputQuantity: milliUnitsToDecimalString(sumActualMilli),
      totalGoodOutputQuantity: milliUnitsToDecimalString(sumGoodMilli),
      totalScrapQuantity: milliUnitsToDecimalString(sumScrapMilli),
      totalRejectedQuantity: milliUnitsToDecimalString(sumRejectedMilli),
      totalWastageQuantity: milliUnitsToDecimalString(aggEff.totalWastageMilli),
      overallScrapRatePercent: aggEff.scrapRatePercent,
      overallRejectionRatePercent: aggEff.rejectionRatePercent,
    },
    batches: items,
  };
}

export async function getMachineryUtilizationReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId };
  if (query.machineryId) filter._id = new Types.ObjectId(query.machineryId);
  if (query.status) filter.operationalStatus = query.status;

  const [machines, maintCounts] = await Promise.all([
    MachineryModel.find(filter).sort({ equipmentCode: 1 }),
    MaintenanceRecordModel.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { businessId: new Types.ObjectId(businessId) } },
      { $group: { _id: '$machineryId', count: { $sum: 1 } } },
    ]),
  ]);

  const maintCountMap = new Map(maintCounts.map((c) => [c._id.toString(), c.count]));
  const statusBreakdown: Record<string, number> = {};
  let totalDowntimeMinutes = 0;
  let totalMaintenanceCostMinor = 0n;
  let assignedCount = 0;

  const items = machines.map((m) => {
    statusBreakdown[m.operationalStatus] = (statusBreakdown[m.operationalStatus] ?? 0) + 1;
    const isAssigned = Boolean(m.currentAssignment?.assignedAt);
    if (isAssigned) assignedCount += 1;
    totalDowntimeMinutes += m.totalDowntimeMinutes;
    const mCostMinor = decimal128ToMinorUnits(m.totalMaintenanceCost);
    totalMaintenanceCostMinor += mCostMinor;

    return {
      machineryId: m._id.toString(),
      equipmentCode: m.equipmentCode,
      name: m.name,
      category: m.category,
      location: m.location,
      operationalStatus: m.operationalStatus,
      isAssigned,
      currentAssignment: m.currentAssignment?.assignedAt
        ? {
            projectId: m.currentAssignment.projectId?.toString(),
            workOrderId: m.currentAssignment.workOrderId?.toString(),
            assignedAt: m.currentAssignment.assignedAt,
          }
        : null,
      totalDowntimeMinutes: m.totalDowntimeMinutes,
      totalMaintenanceCost: minorUnitsToDecimalString(mCostMinor),
      maintenanceEventCount: maintCountMap.get(m._id.toString()) ?? 0,
      nextMaintenanceDueDate: m.maintenanceSchedule?.nextMaintenanceDueDate,
    };
  });

  return {
    generatedAt: new Date(),
    summary: {
      totalEquipment: items.length,
      assignedEquipment: assignedCount,
      unassignedEquipment: items.length - assignedCount,
      statusBreakdown,
      totalDowntimeMinutes,
      totalMaintenanceCost: minorUnitsToDecimalString(totalMaintenanceCostMinor),
    },
    equipment: items,
  };
}

export async function getMaintenanceHistoryAndUpcomingReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const recordFilter: Record<string, unknown> = { businessId };
  if (query.machineryId) recordFilter.machineryId = new Types.ObjectId(query.machineryId);
  if (query.projectId) recordFilter.projectId = new Types.ObjectId(query.projectId);
  if (query.fromDate || query.toDate) {
    recordFilter.performedDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const now = new Date();
  const upcomingCutoff = new Date(now.getTime() + query.upcomingDays * 24 * 60 * 60 * 1000);

  const [records, machines] = await Promise.all([
    MaintenanceRecordModel.find(recordFilter).sort({ performedDate: -1, createdAt: -1 }),
    MachineryModel.find({
      businessId,
      operationalStatus: { $ne: 'retired' },
      ...(query.machineryId ? { _id: new Types.ObjectId(query.machineryId) } : {}),
    }).select('equipmentCode name operationalStatus maintenanceSchedule'),
  ]);

  const machineMap = new Map(machines.map((m) => [m._id.toString(), m]));

  let totalCostMinor = 0n;
  let totalDowntimeMinutes = 0;

  const history = records.map((r) => {
    const costMinor = decimal128ToMinorUnits(r.cost);
    totalCostMinor += costMinor;
    totalDowntimeMinutes += r.downtimeMinutes;
    const machine = machineMap.get(r.machineryId.toString());
    return {
      maintenanceRecordId: r._id.toString(),
      machineryId: r.machineryId.toString(),
      equipmentCode: machine?.equipmentCode,
      equipmentName: machine?.name,
      maintenanceType: r.maintenanceType,
      performedDate: r.performedDate,
      description: r.description,
      technicianOrVendor: r.technicianOrVendor,
      downtimeMinutes: r.downtimeMinutes,
      cost: minorUnitsToDecimalString(costMinor),
      currency: r.currency,
      nextScheduledDate: r.nextScheduledDate,
    };
  });

  const overdueMaintenance: Array<{
    machineryId: string;
    equipmentCode: string;
    name: string;
    nextMaintenanceDueDate: Date;
  }> = [];

  const upcomingMaintenance: Array<{
    machineryId: string;
    equipmentCode: string;
    name: string;
    nextMaintenanceDueDate: Date;
  }> = [];

  for (const m of machines) {
    const due = m.maintenanceSchedule?.nextMaintenanceDueDate;
    if (!due) continue;
    if (due.getTime() < now.getTime()) {
      overdueMaintenance.push({
        machineryId: m._id.toString(),
        equipmentCode: m.equipmentCode,
        name: m.name,
        nextMaintenanceDueDate: due,
      });
    } else if (due.getTime() <= upcomingCutoff.getTime()) {
      upcomingMaintenance.push({
        machineryId: m._id.toString(),
        equipmentCode: m.equipmentCode,
        name: m.name,
        nextMaintenanceDueDate: due,
      });
    }
  }

  return {
    generatedAt: now,
    upcomingWindowDays: query.upcomingDays,
    summary: {
      totalMaintenanceRecords: history.length,
      totalMaintenanceCost: minorUnitsToDecimalString(totalCostMinor),
      totalDowntimeMinutes,
      overdueCount: overdueMaintenance.length,
      upcomingCount: upcomingMaintenance.length,
    },
    overdueMaintenance,
    upcomingMaintenance,
    history,
  };
}

export async function getProductionBatchHistoryReport(
  businessId: string,
  query: Phase7ReportQueryInput
) {
  await assertBusinessExists(businessId);
  const filter: Record<string, unknown> = { businessId };
  if (query.projectId) filter.projectId = new Types.ObjectId(query.projectId);
  if (query.finishedGoodItemId) {
    filter.finishedGoodItemId = new Types.ObjectId(query.finishedGoodItemId);
  }
  if (query.status) filter.status = query.status;
  if (query.fromDate || query.toDate) {
    filter.createdAt = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const batches = await ProductionBatchModel.find(filter).sort({ createdAt: -1 });

  const history = batches.map((b) => {
    const completedStages = b.stages.filter((s) => s.status === 'completed').length;
    return {
      batchId: b._id.toString(),
      batchNumber: b.batchNumber,
      planId: b.planId?.toString(),
      projectId: b.projectId?.toString(),
      finishedGoodItemCode: b.finishedGoodItemCode,
      finishedGoodItemName: b.finishedGoodItemName,
      status: b.status,
      qualityStatus: b.qualityInspection?.status ?? 'pending',
      stagesCompleted: completedStages,
      totalStages: b.stages.length,
      consumptionEventsCount: b.materialConsumptions.length,
      plannedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(b.plannedQuantity)),
      goodOutputQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(b.goodOutputQuantity)),
      scrapQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(b.scrapQuantity)),
      rejectedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(b.rejectedQuantity)),
      totalBatchCost: minorUnitsToDecimalString(decimal128ToMinorUnits(b.totalBatchCost)),
      outputUnitCost: minorUnitsToDecimalString(decimal128ToMinorUnits(b.outputUnitCost)),
      startedAt: b.startedAt,
      completedAt: b.completedAt,
      createdAt: b.createdAt,
    };
  });

  return {
    generatedAt: new Date(),
    totalBatches: history.length,
    batches: history,
  };
}
