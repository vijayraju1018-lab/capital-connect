import { Types } from 'mongoose';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  PROJECT_ALLOWED_TRANSITIONS,
  ProjectStatus,
} from '../constants/phase7-operations.constants';
import {
  BusinessModel,
  MaintenanceRecordModel,
  ProjectDocument,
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
  calculateBudgetSummary,
  calculateMilestoneProgress,
  MilestoneProgressResult,
} from '../utils/phase7-math.util';
import {
  AddAssignmentInput,
  AddMilestoneInput,
  CreateProjectInput,
  TransitionProjectStatusInput,
  UpdateMilestoneInput,
  UpdateProjectInput,
} from '../validators/phase7-operations.validators';
import { recordAuditEvent } from './audit-log.service';

export interface ProjectMilestoneDto {
  id: string;
  title: string;
  description?: string;
  dueDate: Date;
  status: string;
  weightPercent: number;
  completedAt?: Date;
}

export interface ProjectAssignmentDto {
  id: string;
  memberName: string;
  role: string;
  userId?: string;
  email?: string;
  assignedAt: Date;
  isActive: boolean;
}

export interface ProjectDto {
  id: string;
  businessId: string;
  ownerId: string;
  projectCode: string;
  name: string;
  description?: string;
  objectives: string[];
  currency: CurrencyCode;
  budgetAmount: string;
  allocatedBudget: string;
  actualCost: string;
  budgetVariance: string;
  isOverBudget: boolean;
  budgetUtilizationPercent: string | null;
  budgetNote: string;
  startDate: Date;
  targetEndDate: Date;
  actualEndDate?: Date;
  status: ProjectStatus;
  milestones: ProjectMilestoneDto[];
  milestoneProgress: MilestoneProgressResult;
  assignments: ProjectAssignmentDto[];
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export async function computeProjectActualCostMinorMap(
  businessId: string,
  projectIds: Types.ObjectId[],
  currencyFilter?: CurrencyCode
): Promise<Map<string, { workOrderMinor: bigint; maintenanceMinor: bigint; totalMinor: bigint }>> {
  const result = new Map<
    string,
    { workOrderMinor: bigint; maintenanceMinor: bigint; totalMinor: bigint }
  >();

  for (const id of projectIds) {
    result.set(id.toString(), {
      workOrderMinor: 0n,
      maintenanceMinor: 0n,
      totalMinor: 0n,
    });
  }

  if (projectIds.length === 0) {
    return result;
  }

  const woFilter: Record<string, unknown> = {
    businessId,
    projectId: { $in: projectIds },
    status: { $ne: 'cancelled' },
  };
  const maintFilter: Record<string, unknown> = {
    businessId,
    projectId: { $in: projectIds },
  };

  if (currencyFilter) {
    woFilter.currency = currencyFilter;
    maintFilter.currency = currencyFilter;
  }

  const [workOrders, maintRecords] = await Promise.all([
    WorkOrderModel.find(woFilter).select('projectId totalActualCost'),
    MaintenanceRecordModel.find(maintFilter).select('projectId cost'),
  ]);

  for (const wo of workOrders) {
    if (!wo.projectId) continue;
    const key = wo.projectId.toString();
    const bucket = result.get(key);
    if (!bucket) continue;
    const amt = decimal128ToMinorUnits(wo.totalActualCost);
    bucket.workOrderMinor += amt;
    bucket.totalMinor += amt;
  }

  for (const mr of maintRecords) {
    if (!mr.projectId) continue;
    const key = mr.projectId.toString();
    const bucket = result.get(key);
    if (!bucket) continue;
    const amt = decimal128ToMinorUnits(mr.cost);
    bucket.maintenanceMinor += amt;
    bucket.totalMinor += amt;
  }

  return result;
}

export function toProjectDto(doc: ProjectDocument, actualCostMinor: bigint = 0n): ProjectDto {
  const budgetMinor = decimal128ToMinorUnits(doc.budgetAmount);
  const allocatedMinor = decimal128ToMinorUnits(doc.allocatedBudget);
  const budgetSummary = calculateBudgetSummary(budgetMinor, actualCostMinor);

  const milestones: ProjectMilestoneDto[] = doc.milestones.map((m) => ({
    id: m._id.toString(),
    title: m.title,
    description: m.description,
    dueDate: m.dueDate,
    status: m.status,
    weightPercent: m.weightPercent,
    completedAt: m.completedAt,
  }));

  const milestoneProgress = calculateMilestoneProgress(doc.milestones);

  const assignments: ProjectAssignmentDto[] = doc.assignments.map((a) => ({
    id: a._id.toString(),
    memberName: a.memberName,
    role: a.role,
    userId: a.userId,
    email: a.email,
    assignedAt: a.assignedAt,
    isActive: a.isActive,
  }));

  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    projectCode: doc.projectCode,
    name: doc.name,
    description: doc.description,
    objectives: doc.objectives,
    currency: doc.currency,
    budgetAmount: minorUnitsToDecimalString(budgetMinor),
    allocatedBudget: minorUnitsToDecimalString(allocatedMinor),
    actualCost: minorUnitsToDecimalString(actualCostMinor),
    budgetVariance: minorUnitsToDecimalString(budgetSummary.varianceMinor),
    isOverBudget: budgetSummary.isOverBudget,
    budgetUtilizationPercent: budgetSummary.utilizationPercent,
    budgetNote:
      'Project budget is a planning limit only and is never treated as an accounting expense.',
    startDate: doc.startDate,
    targetEndDate: doc.targetEndDate,
    actualEndDate: doc.actualEndDate,
    status: doc.status,
    milestones,
    milestoneProgress,
    assignments,
    createdBy: doc.createdBy,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function createProject(
  businessId: string,
  input: CreateProjectInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProjectDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('ownerId');
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const existing = await ProjectModel.findOne({
    businessId,
    projectCode: input.projectCode,
  }).select('_id');
  if (existing) {
    throw new ConflictError(
      `Project with code "${input.projectCode}" already exists for this business`,
      'DUPLICATE_PROJECT_CODE'
    );
  }

  const budgetMinor = parseMoneyToMinorUnits(input.budgetAmount);
  const allocatedMinor =
    input.allocatedBudget !== undefined
      ? parseMoneyToMinorUnits(input.allocatedBudget, { allowZero: true })
      : 0n;

  const project = await ProjectModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    projectCode: input.projectCode,
    name: input.name,
    description: input.description,
    objectives: input.objectives ?? [],
    currency: input.currency,
    budgetAmount: minorUnitsToDecimal128(budgetMinor),
    allocatedBudget: minorUnitsToDecimal128(allocatedMinor),
    startDate: input.startDate,
    targetEndDate: input.targetEndDate,
    status: 'planning',
    milestones: (input.milestones ?? []).map((m) => ({
      title: m.title,
      description: m.description,
      dueDate: m.dueDate,
      status: 'pending',
      weightPercent: m.weightPercent ?? 0,
    })),
    assignments: (input.assignments ?? []).map((a) => ({
      memberName: a.memberName,
      role: a.role,
      userId: a.userId,
      email: a.email,
      assignedAt: new Date(),
      isActive: true,
    })),
    createdBy: actor.userId,
    updatedBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PROJECT_CREATED',
    entityType: 'project',
    entityId: project._id.toString(),
    newState: {
      projectCode: project.projectCode,
      budgetAmount: minorUnitsToDecimalString(budgetMinor),
      status: project.status,
    },
    requestId,
  });

  return toProjectDto(project, 0n);
}

export async function listProjects(
  businessId: string,
  query: { page: number; limit: number; status?: ProjectStatus }
): Promise<{ items: ProjectDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.status) filter.status = query.status;

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    ProjectModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(query.limit),
    ProjectModel.countDocuments(filter),
  ]);

  const actualCostMap = await computeProjectActualCostMinorMap(
    businessId,
    docs.map((d) => d._id)
  );

  return {
    items: docs.map((doc) =>
      toProjectDto(doc, actualCostMap.get(doc._id.toString())?.totalMinor ?? 0n)
    ),
    total,
  };
}

export async function getProjectById(businessId: string, projectId: string): Promise<ProjectDto> {
  const project = await ProjectModel.findOne({ _id: projectId, businessId });
  if (!project) {
    throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
  }

  const actualCostMap = await computeProjectActualCostMinorMap(businessId, [project._id]);
  return toProjectDto(project, actualCostMap.get(project._id.toString())?.totalMinor ?? 0n);
}

export async function updateProject(
  businessId: string,
  projectId: string,
  input: UpdateProjectInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProjectDto> {
  const project = await ProjectModel.findOne({ _id: projectId, businessId });
  if (!project) {
    throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
  }

  if (project.status === 'completed' || project.status === 'cancelled') {
    throw new ConflictError(
      `Cannot update project in "${project.status}" status`,
      'PROJECT_IMMUTABLE_STATUS'
    );
  }

  const nextStart = input.startDate ?? project.startDate;
  const nextEnd = input.targetEndDate ?? project.targetEndDate;
  if (nextEnd.getTime() < nextStart.getTime()) {
    throw new ValidationError(
      'targetEndDate must be on or after startDate',
      'VALIDATION_ERROR'
    );
  }

  const nextBudgetMinor =
    input.budgetAmount !== undefined
      ? parseMoneyToMinorUnits(input.budgetAmount)
      : decimal128ToMinorUnits(project.budgetAmount);
  const nextAllocatedMinor =
    input.allocatedBudget !== undefined
      ? parseMoneyToMinorUnits(input.allocatedBudget, { allowZero: true })
      : decimal128ToMinorUnits(project.allocatedBudget);

  if (nextAllocatedMinor > nextBudgetMinor) {
    throw new ValidationError(
      'allocatedBudget cannot exceed budgetAmount',
      'VALIDATION_ERROR'
    );
  }

  if (input.name !== undefined) project.name = input.name;
  if (input.description !== undefined) project.description = input.description;
  if (input.objectives !== undefined) project.objectives = input.objectives;
  if (input.startDate !== undefined) project.startDate = input.startDate;
  if (input.targetEndDate !== undefined) project.targetEndDate = input.targetEndDate;
  project.budgetAmount = minorUnitsToDecimal128(nextBudgetMinor);
  project.allocatedBudget = minorUnitsToDecimal128(nextAllocatedMinor);
  project.updatedBy = actor.userId;

  await project.save();

  await recordAuditEvent({
    businessId: project.businessId,
    ownerId: project.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PROJECT_UPDATED',
    entityType: 'project',
    entityId: project._id.toString(),
    newState: {
      name: project.name,
      budgetAmount: minorUnitsToDecimalString(nextBudgetMinor),
      allocatedBudget: minorUnitsToDecimalString(nextAllocatedMinor),
    },
    requestId,
  });

  const actualCostMap = await computeProjectActualCostMinorMap(businessId, [project._id]);
  return toProjectDto(project, actualCostMap.get(project._id.toString())?.totalMinor ?? 0n);
}

export async function transitionProjectStatus(
  businessId: string,
  projectId: string,
  input: TransitionProjectStatusInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProjectDto> {
  const project = await ProjectModel.findOne({ _id: projectId, businessId });
  if (!project) {
    throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
  }

  const allowed = PROJECT_ALLOWED_TRANSITIONS[project.status];
  if (!allowed.includes(input.status)) {
    throw new ConflictError(
      `Invalid project status transition from "${project.status}" to "${input.status}"`,
      'INVALID_PROJECT_TRANSITION'
    );
  }

  const prevStatus = project.status;
  project.status = input.status;
  if (input.status === 'completed') {
    project.actualEndDate = input.actualEndDate ?? new Date();
  }
  project.updatedBy = actor.userId;
  await project.save();

  await recordAuditEvent({
    businessId: project.businessId,
    ownerId: project.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PROJECT_STATUS_TRANSITIONED',
    entityType: 'project',
    entityId: project._id.toString(),
    previousState: { status: prevStatus },
    newState: { status: project.status, actualEndDate: project.actualEndDate },
    notes: input.reason,
    requestId,
  });

  const actualCostMap = await computeProjectActualCostMinorMap(businessId, [project._id]);
  return toProjectDto(project, actualCostMap.get(project._id.toString())?.totalMinor ?? 0n);
}

export async function addProjectMilestone(
  businessId: string,
  projectId: string,
  input: AddMilestoneInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProjectDto> {
  const project = await ProjectModel.findOne({ _id: projectId, businessId });
  if (!project) {
    throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
  }

  if (project.status === 'completed' || project.status === 'cancelled') {
    throw new ConflictError(
      `Cannot add milestones to a project in "${project.status}" status`,
      'PROJECT_IMMUTABLE_STATUS'
    );
  }

  project.milestones.push({
    title: input.title,
    description: input.description,
    dueDate: input.dueDate,
    status: 'pending',
    weightPercent: input.weightPercent ?? 0,
  } as never);
  project.updatedBy = actor.userId;
  await project.save();

  await recordAuditEvent({
    businessId: project.businessId,
    ownerId: project.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PROJECT_MILESTONE_ADDED',
    entityType: 'project',
    entityId: project._id.toString(),
    newState: { title: input.title, dueDate: input.dueDate },
    requestId,
  });

  const actualCostMap = await computeProjectActualCostMinorMap(businessId, [project._id]);
  return toProjectDto(project, actualCostMap.get(project._id.toString())?.totalMinor ?? 0n);
}

export async function updateProjectMilestone(
  businessId: string,
  projectId: string,
  milestoneId: string,
  input: UpdateMilestoneInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProjectDto> {
  const project = await ProjectModel.findOne({ _id: projectId, businessId });
  if (!project) {
    throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
  }

  const milestone = project.milestones.find((m) => m._id.toString() === milestoneId);
  if (!milestone) {
    throw new NotFoundError('Project milestone not found', 'MILESTONE_NOT_FOUND');
  }

  if (input.title !== undefined) milestone.title = input.title;
  if (input.description !== undefined) milestone.description = input.description;
  if (input.dueDate !== undefined) milestone.dueDate = input.dueDate;
  if (input.weightPercent !== undefined) milestone.weightPercent = input.weightPercent;
  if (input.status !== undefined) {
    milestone.status = input.status;
    milestone.completedAt = input.status === 'completed' ? new Date() : undefined;
  }

  project.updatedBy = actor.userId;
  await project.save();

  await recordAuditEvent({
    businessId: project.businessId,
    ownerId: project.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PROJECT_MILESTONE_UPDATED',
    entityType: 'project',
    entityId: project._id.toString(),
    newState: { milestoneId, status: milestone.status },
    requestId,
  });

  const actualCostMap = await computeProjectActualCostMinorMap(businessId, [project._id]);
  return toProjectDto(project, actualCostMap.get(project._id.toString())?.totalMinor ?? 0n);
}

export async function addProjectAssignment(
  businessId: string,
  projectId: string,
  input: AddAssignmentInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<ProjectDto> {
  const project = await ProjectModel.findOne({ _id: projectId, businessId });
  if (!project) {
    throw new NotFoundError('Project not found', 'PROJECT_NOT_FOUND');
  }

  project.assignments.push({
    memberName: input.memberName,
    role: input.role,
    userId: input.userId,
    email: input.email,
    assignedAt: new Date(),
    isActive: true,
  } as never);
  project.updatedBy = actor.userId;
  await project.save();

  await recordAuditEvent({
    businessId: project.businessId,
    ownerId: project.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PROJECT_ASSIGNMENT_ADDED',
    entityType: 'project',
    entityId: project._id.toString(),
    newState: { memberName: input.memberName, role: input.role },
    requestId,
  });

  const actualCostMap = await computeProjectActualCostMinorMap(businessId, [project._id]);
  return toProjectDto(project, actualCostMap.get(project._id.toString())?.totalMinor ?? 0n);
}
