import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import {
  assignMachinery,
  createMachinery,
  getMachineryById,
  listMachinery,
  listMaintenanceRecords,
  recordMaintenance,
  updateMachinery,
} from '../services/machinery.service';
import {
  getMachineryUtilizationReport,
  getMaintenanceHistoryAndUpcomingReport,
  getMaterialConsumptionVarianceReport,
  getProductionBatchHistoryReport,
  getProductionEfficiencyReport,
  getProjectBudgetVsActualReport,
  getProjectProgressReport,
  getScrapAndWastageReport,
  getWorkOrderAnalysisReport,
} from '../services/phase7-reports.service';
import {
  cancelProductionBatch,
  completeProductionBatch,
  consumeBatchMaterial,
  createProductionBatch,
  createProductionPlan,
  getProductionBatchById,
  getProductionPlanById,
  listProductionBatches,
  listProductionPlans,
  recordQualityInspection,
  startProductionBatch,
  updateProductionPlanStatus,
  updateProductionStage,
} from '../services/production.service';
import {
  addProjectAssignment,
  addProjectMilestone,
  createProject,
  getProjectById,
  listProjects,
  transitionProjectStatus,
  updateProject,
  updateProjectMilestone,
} from '../services/project.service';
import {
  approveWorkOrder,
  cancelWorkOrder,
  completeWorkOrder,
  createWorkOrder,
  getWorkOrderById,
  issueWorkOrderMaterial,
  listWorkOrders,
  recordWorkOrderCost,
  reserveWorkOrderMaterial,
  returnWorkOrderMaterial,
  startWorkOrder,
} from '../services/work-order.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  addAssignmentSchema,
  addMilestoneSchema,
  assignMachinerySchema,
  cancelProductionBatchSchema,
  cancelWorkOrderSchema,
  completeProductionBatchSchema,
  completeWorkOrderSchema,
  consumeBatchMaterialSchema,
  createMachinerySchema,
  createProductionBatchSchema,
  createProductionPlanSchema,
  createProjectSchema,
  createWorkOrderSchema,
  listMachineryQuerySchema,
  listMaintenanceQuerySchema,
  listProductionPlansQuerySchema,
  listProductionQuerySchema,
  listProjectsQuerySchema,
  listWorkOrdersQuerySchema,
  phase7ReportQuerySchema,
  recordMaintenanceSchema,
  recordQualityInspectionSchema,
  recordWorkOrderCostSchema,
  transitionProjectStatusSchema,
  updateMachinerySchema,
  updateMilestoneSchema,
  updateProductionPlanStatusSchema,
  updateProductionStageSchema,
  updateProjectSchema,
  workOrderMaterialActionSchema,
} from '../validators/phase7-operations.validators';

function parseParamId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

// ==========================================
// 1. Projects
// ==========================================

export const createProjectHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createProjectSchema.parse(req.body);
  const data = await createProject(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Project created successfully', data });
});

export const listProjectsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listProjectsQuerySchema.parse(req.query);
  const { items, total } = await listProjects(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Projects retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getProjectHandler = asyncHandler(async (req: Request, res: Response) => {
  const projectId = parseParamId(req.params.projectId, 'projectId');
  const data = await getProjectById(req.params.businessId, projectId);
  sendSuccess(res, { message: 'Project retrieved successfully', data });
});

export const updateProjectHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const projectId = parseParamId(req.params.projectId, 'projectId');
  const input = updateProjectSchema.parse(req.body);
  const data = await updateProject(req.params.businessId, projectId, input, req.user, req.requestId);
  sendSuccess(res, { message: 'Project updated successfully', data });
});

export const transitionProjectStatusHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const projectId = parseParamId(req.params.projectId, 'projectId');
  const input = transitionProjectStatusSchema.parse(req.body);
  const data = await transitionProjectStatus(
    req.params.businessId,
    projectId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Project status transitioned successfully', data });
});

export const addProjectMilestoneHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const projectId = parseParamId(req.params.projectId, 'projectId');
  const input = addMilestoneSchema.parse(req.body);
  const data = await addProjectMilestone(
    req.params.businessId,
    projectId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Project milestone added successfully', data });
});

export const updateProjectMilestoneHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const projectId = parseParamId(req.params.projectId, 'projectId');
  const milestoneId = parseParamId(req.params.milestoneId, 'milestoneId');
  const input = updateMilestoneSchema.parse(req.body);
  const data = await updateProjectMilestone(
    req.params.businessId,
    projectId,
    milestoneId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Project milestone updated successfully', data });
});

export const addProjectAssignmentHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const projectId = parseParamId(req.params.projectId, 'projectId');
  const input = addAssignmentSchema.parse(req.body);
  const data = await addProjectAssignment(
    req.params.businessId,
    projectId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Project assignment added successfully', data });
});

// ==========================================
// 2. Work Orders
// ==========================================

export const createWorkOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createWorkOrderSchema.parse(req.body);
  const data = await createWorkOrder(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Work order created successfully', data });
});

export const listWorkOrdersHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listWorkOrdersQuerySchema.parse(req.query);
  const { items, total } = await listWorkOrders(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Work orders retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getWorkOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const data = await getWorkOrderById(req.params.businessId, workOrderId);
  sendSuccess(res, { message: 'Work order retrieved successfully', data });
});

export const approveWorkOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const data = await approveWorkOrder(req.params.businessId, workOrderId, req.user, req.requestId);
  sendSuccess(res, { message: 'Work order approved successfully', data });
});

export const startWorkOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const data = await startWorkOrder(req.params.businessId, workOrderId, req.user, req.requestId);
  sendSuccess(res, { message: 'Work order started successfully', data });
});

export const completeWorkOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const input = completeWorkOrderSchema.parse(req.body ?? {});
  const data = await completeWorkOrder(
    req.params.businessId,
    workOrderId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Work order completed successfully', data });
});

export const cancelWorkOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const input = cancelWorkOrderSchema.parse(req.body);
  const data = await cancelWorkOrder(
    req.params.businessId,
    workOrderId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Work order cancelled successfully', data });
});

export const reserveWorkOrderMaterialHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
    const input = workOrderMaterialActionSchema.parse(req.body);
    const data = await reserveWorkOrderMaterial(
      req.params.businessId,
      workOrderId,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, { statusCode: 201, message: 'Work order material reserved', data });
  }
);

export const issueWorkOrderMaterialHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const input = workOrderMaterialActionSchema.parse(req.body);
  const data = await issueWorkOrderMaterial(
    req.params.businessId,
    workOrderId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Work order material issued', data });
});

export const returnWorkOrderMaterialHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const input = workOrderMaterialActionSchema.parse(req.body);
  const data = await returnWorkOrderMaterial(
    req.params.businessId,
    workOrderId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Work order material returned to inventory', data });
});

export const recordWorkOrderCostHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const workOrderId = parseParamId(req.params.workOrderId, 'workOrderId');
  const input = recordWorkOrderCostSchema.parse(req.body);
  const data = await recordWorkOrderCost(
    req.params.businessId,
    workOrderId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Work order operational cost recorded', data });
});

// ==========================================
// 3. Machinery & Maintenance
// ==========================================

export const createMachineryHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createMachinerySchema.parse(req.body);
  const data = await createMachinery(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Machinery registered successfully', data });
});

export const listMachineryHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listMachineryQuerySchema.parse(req.query);
  const { items, total } = await listMachinery(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Machinery retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getMachineryHandler = asyncHandler(async (req: Request, res: Response) => {
  const machineryId = parseParamId(req.params.machineryId, 'machineryId');
  const data = await getMachineryById(req.params.businessId, machineryId);
  sendSuccess(res, { message: 'Machinery retrieved successfully', data });
});

export const updateMachineryHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const machineryId = parseParamId(req.params.machineryId, 'machineryId');
  const input = updateMachinerySchema.parse(req.body);
  const data = await updateMachinery(
    req.params.businessId,
    machineryId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Machinery updated successfully', data });
});

export const assignMachineryHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const machineryId = parseParamId(req.params.machineryId, 'machineryId');
  const input = assignMachinerySchema.parse(req.body);
  const data = await assignMachinery(
    req.params.businessId,
    machineryId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Machinery assignment updated successfully', data });
});

export const recordMaintenanceHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const machineryId = parseParamId(req.params.machineryId, 'machineryId');
  const input = recordMaintenanceSchema.parse(req.body);
  const data = await recordMaintenance(
    req.params.businessId,
    machineryId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Maintenance record created successfully', data });
});

export const listMaintenanceRecordsHandler = asyncHandler(async (req: Request, res: Response) => {
  const machineryId = parseParamId(req.params.machineryId, 'machineryId');
  const query = listMaintenanceQuerySchema.parse(req.query);
  const { items, total } = await listMaintenanceRecords(req.params.businessId, machineryId, query);
  sendPaginated(res, {
    message: 'Maintenance history retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

// ==========================================
// 4. Production Plans & Batches
// ==========================================

export const createProductionPlanHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createProductionPlanSchema.parse(req.body);
  const data = await createProductionPlan(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Production plan created successfully', data });
});

export const listProductionPlansHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listProductionPlansQuerySchema.parse(req.query);
  const { items, total } = await listProductionPlans(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Production plans retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getProductionPlanHandler = asyncHandler(async (req: Request, res: Response) => {
  const planId = parseParamId(req.params.planId, 'planId');
  const data = await getProductionPlanById(req.params.businessId, planId);
  sendSuccess(res, { message: 'Production plan retrieved successfully', data });
});

export const updateProductionPlanStatusHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const planId = parseParamId(req.params.planId, 'planId');
    const input = updateProductionPlanStatusSchema.parse(req.body);
    const data = await updateProductionPlanStatus(
      req.params.businessId,
      planId,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, { message: 'Production plan status updated successfully', data });
  }
);

export const createProductionBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createProductionBatchSchema.parse(req.body);
  const data = await createProductionBatch(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Production batch created successfully', data });
});

export const listProductionBatchesHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listProductionQuerySchema.parse(req.query);
  const { items, total } = await listProductionBatches(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Production batches retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getProductionBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  const batchId = parseParamId(req.params.batchId, 'batchId');
  const data = await getProductionBatchById(req.params.businessId, batchId);
  sendSuccess(res, { message: 'Production batch retrieved successfully', data });
});

export const startProductionBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const batchId = parseParamId(req.params.batchId, 'batchId');
  const data = await startProductionBatch(
    req.params.businessId,
    batchId,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Production batch started successfully', data });
});

export const updateProductionStageHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const batchId = parseParamId(req.params.batchId, 'batchId');
  const stageId = parseParamId(req.params.stageId, 'stageId');
  const input = updateProductionStageSchema.parse(req.body);
  const data = await updateProductionStage(
    req.params.businessId,
    batchId,
    stageId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Production stage updated successfully', data });
});

export const consumeBatchMaterialHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const batchId = parseParamId(req.params.batchId, 'batchId');
  const input = consumeBatchMaterialSchema.parse(req.body);
  const data = await consumeBatchMaterial(
    req.params.businessId,
    batchId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Batch material consumption recorded', data });
});

export const recordQualityInspectionHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const batchId = parseParamId(req.params.batchId, 'batchId');
    const input = recordQualityInspectionSchema.parse(req.body);
    const data = await recordQualityInspection(
      req.params.businessId,
      batchId,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, { message: 'Quality inspection recorded successfully', data });
  }
);

export const completeProductionBatchHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const batchId = parseParamId(req.params.batchId, 'batchId');
    const input = completeProductionBatchSchema.parse(req.body);
    const data = await completeProductionBatch(
      req.params.businessId,
      batchId,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, { message: 'Production batch completed and output recorded', data });
  }
);

export const cancelProductionBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const batchId = parseParamId(req.params.batchId, 'batchId');
  const input = cancelProductionBatchSchema.parse(req.body);
  const data = await cancelProductionBatch(
    req.params.businessId,
    batchId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Production batch cancelled successfully', data });
});

// ==========================================
// 5. Phase 7 Reports & Analytics
// ==========================================

export const getProjectProgressReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getProjectProgressReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Project progress report generated', data });
  }
);

export const getProjectBudgetVsActualReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getProjectBudgetVsActualReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Project budget-vs-actual report generated', data });
  }
);

export const getWorkOrderAnalysisReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getWorkOrderAnalysisReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Work order analysis report generated', data });
  }
);

export const getMaterialConsumptionVarianceReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getMaterialConsumptionVarianceReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Material consumption & variance report generated', data });
  }
);

export const getProductionEfficiencyReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getProductionEfficiencyReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Production efficiency report generated', data });
  }
);

export const getScrapAndWastageReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getScrapAndWastageReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Scrap and wastage report generated', data });
  }
);

export const getMachineryUtilizationReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getMachineryUtilizationReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Machinery utilization report generated', data });
  }
);

export const getMaintenanceHistoryAndUpcomingReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getMaintenanceHistoryAndUpcomingReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Maintenance history & schedule report generated', data });
  }
);

export const getProductionBatchHistoryReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = phase7ReportQuerySchema.parse(req.query);
    const data = await getProductionBatchHistoryReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Production batch history report generated', data });
  }
);
