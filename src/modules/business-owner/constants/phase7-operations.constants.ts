export const PROJECT_STATUSES = [
  'planning',
  'active',
  'on_hold',
  'completed',
  'cancelled',
] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PROJECT_ALLOWED_TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  planning: ['active', 'cancelled'],
  active: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['active', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const MILESTONE_STATUSES = ['pending', 'in_progress', 'completed', 'delayed'] as const;

export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const WORK_ORDER_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export type WorkOrderPriority = (typeof WORK_ORDER_PRIORITIES)[number];

export const WORK_ORDER_STATUSES = [
  'draft',
  'approved',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const WORK_ORDER_ALLOWED_TRANSITIONS: Record<WorkOrderStatus, readonly WorkOrderStatus[]> = {
  draft: ['approved', 'cancelled'],
  approved: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const WORK_ORDER_COST_TYPES = [
  'labour',
  'overhead',
  'subcontract',
  'utility',
  'other',
] as const;

export type WorkOrderCostType = (typeof WORK_ORDER_COST_TYPES)[number];

export const EQUIPMENT_CATEGORIES = [
  'cnc_machine',
  'lathe',
  'press',
  'welding',
  'packaging_machine',
  'generator',
  'compressor',
  'conveyor',
  'forklift',
  'testing_equipment',
  'other',
] as const;

export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];

export const EQUIPMENT_STATUSES = [
  'operational',
  'in_use',
  'under_maintenance',
  'out_of_service',
  'retired',
] as const;

export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

export const MAINTENANCE_TYPES = [
  'preventive',
  'corrective',
  'calibration',
  'inspection',
] as const;

export type MaintenanceType = (typeof MAINTENANCE_TYPES)[number];

export const PRODUCTION_PLAN_STATUSES = [
  'draft',
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export type ProductionPlanStatus = (typeof PRODUCTION_PLAN_STATUSES)[number];

export const PRODUCTION_BATCH_STATUSES = [
  'planned',
  'in_progress',
  'quality_check',
  'completed',
  'cancelled',
] as const;

export type ProductionBatchStatus = (typeof PRODUCTION_BATCH_STATUSES)[number];

export const PRODUCTION_BATCH_ALLOWED_TRANSITIONS: Record<
  ProductionBatchStatus,
  readonly ProductionBatchStatus[]
> = {
  planned: ['in_progress', 'cancelled'],
  in_progress: ['quality_check', 'completed', 'cancelled'],
  quality_check: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const PRODUCTION_STAGE_STATUSES = ['pending', 'in_progress', 'completed'] as const;

export type ProductionStageStatus = (typeof PRODUCTION_STAGE_STATUSES)[number];

export const QUALITY_INSPECTION_STATUSES = [
  'pending',
  'passed',
  'failed',
  'conditionally_passed',
] as const;

export type QualityInspectionStatus = (typeof QUALITY_INSPECTION_STATUSES)[number];
