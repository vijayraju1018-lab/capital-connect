import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_STATUSES,
  MAINTENANCE_TYPES,
  MILESTONE_STATUSES,
  PRODUCTION_BATCH_STATUSES,
  PRODUCTION_PLAN_STATUSES,
  PRODUCTION_STAGE_STATUSES,
  PROJECT_STATUSES,
  WORK_ORDER_COST_TYPES,
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
} from '../constants/phase7-operations.constants';
import { POSITIVE_QUANTITY_REGEX, parseQuantityToMilliUnits } from '../utils/inventory-math.util';
import { POSITIVE_DECIMAL_REGEX, parseMoneyToMinorUnits } from '../utils/money.util';
import { objectIdSchema } from './business-owner.validators';

const positiveQuantitySchema = z
  .string({
    required_error: 'Quantity is required as a decimal string (e.g. "10.000")',
    invalid_type_error: 'Quantity must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_QUANTITY_REGEX.test(val), {
    message: 'Quantity must be a positive decimal string with up to 3 decimal places',
  })
  .refine((val) => parseQuantityToMilliUnits(val) > 0n, {
    message: 'Quantity must be greater than 0.000',
  });

const nonNegativeQuantitySchema = z
  .string({
    invalid_type_error: 'Quantity must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_QUANTITY_REGEX.test(val), {
    message: 'Quantity must be a non-negative decimal string with up to 3 decimal places',
  });

const positiveMoneySchema = z
  .string({
    required_error: 'Monetary amount is required as a decimal string (e.g. "250.00")',
    invalid_type_error: 'Monetary amount must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_DECIMAL_REGEX.test(val), {
    message: 'Amount must be a decimal string with up to 2 decimal places',
  })
  .refine((val) => parseMoneyToMinorUnits(val) > 0n, {
    message: 'Amount must be greater than 0.00',
  });

const nonNegativeMoneySchema = z
  .string({
    invalid_type_error: 'Monetary amount must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_DECIMAL_REGEX.test(val), {
    message: 'Amount must be a non-negative decimal string with up to 2 decimal places',
  });

const pastOrPresentDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' })
  .refine((d) => d.getTime() <= Date.now() + 24 * 60 * 60 * 1000, {
    message: 'Date cannot be more than 1 day in the future',
  });

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');
const codeRegex = /^[A-Z0-9_-]{2,40}$/;

const codeSchema = (fieldLabel: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => codeRegex.test(v), {
      message: `${fieldLabel} must be 2-40 characters of A-Z, 0-9, underscore, or hyphen`,
    });

// ==========================================
// 1. Project Management Schemas
// ==========================================

export const createProjectSchema = z
  .object({
    projectCode: codeSchema('projectCode'),
    name: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    objectives: z.array(z.string().trim().min(2).max(300)).max(25).default([]),
    currency: currencySchema,
    budgetAmount: positiveMoneySchema,
    allocatedBudget: nonNegativeMoneySchema.optional(),
    startDate: anyValidDateSchema,
    targetEndDate: anyValidDateSchema,
    milestones: z
      .array(
        z.object({
          title: z.string().trim().min(2).max(160),
          description: z.string().trim().max(500).optional(),
          dueDate: anyValidDateSchema,
          weightPercent: z.number().min(0).max(100).default(0),
        })
      )
      .max(50)
      .optional(),
    assignments: z
      .array(
        z.object({
          memberName: z.string().trim().min(2).max(120),
          role: z.string().trim().min(2).max(100),
          userId: z.string().trim().min(2).max(100).optional(),
          email: z.string().trim().email().optional(),
        })
      )
      .max(50)
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.targetEndDate.getTime() < data.startDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetEndDate'],
        message: 'targetEndDate must be on or after startDate',
      });
    }
    if (data.allocatedBudget !== undefined) {
      if (parseMoneyToMinorUnits(data.allocatedBudget) > parseMoneyToMinorUnits(data.budgetAmount)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allocatedBudget'],
          message: 'allocatedBudget cannot exceed budgetAmount',
        });
      }
    }
  });

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(2000).optional(),
    objectives: z.array(z.string().trim().min(2).max(300)).max(25).optional(),
    budgetAmount: positiveMoneySchema.optional(),
    allocatedBudget: nonNegativeMoneySchema.optional(),
    startDate: anyValidDateSchema.optional(),
    targetEndDate: anyValidDateSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable project field must be provided',
  });

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const transitionProjectStatusSchema = z.object({
  status: z.enum(PROJECT_STATUSES),
  actualEndDate: anyValidDateSchema.optional(),
  reason: z.string().trim().max(500).optional(),
});

export type TransitionProjectStatusInput = z.infer<typeof transitionProjectStatusSchema>;

export const addMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
  dueDate: anyValidDateSchema,
  weightPercent: z.number().min(0).max(100).default(0),
});

export type AddMilestoneInput = z.infer<typeof addMilestoneSchema>;

export const updateMilestoneSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).optional(),
    dueDate: anyValidDateSchema.optional(),
    status: z.enum(MILESTONE_STATUSES).optional(),
    weightPercent: z.number().min(0).max(100).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one milestone field must be provided',
  });

export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;

export const addAssignmentSchema = z.object({
  memberName: z.string().trim().min(2).max(120),
  role: z.string().trim().min(2).max(100),
  userId: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().optional(),
});

export type AddAssignmentInput = z.infer<typeof addAssignmentSchema>;

export const listProjectsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(PROJECT_STATUSES).optional(),
});

// ==========================================
// 2. Work Order Schemas
// ==========================================

export const createWorkOrderSchema = z
  .object({
    workOrderNumber: codeSchema('workOrderNumber'),
    projectId: objectIdSchema.optional(),
    title: z.string().trim().min(2).max(160),
    description: z.string().trim().max(2000).optional(),
    priority: z.enum(WORK_ORDER_PRIORITIES).default('medium'),
    currency: currencySchema,
    scheduledStartDate: anyValidDateSchema.optional(),
    dueDate: anyValidDateSchema,
    plannedQuantity: positiveQuantitySchema,
    bomItems: z
      .array(
        z.object({
          itemId: objectIdSchema,
          plannedQuantity: positiveQuantitySchema,
        })
      )
      .max(100)
      .default([]),
    assignedEquipmentIds: z.array(objectIdSchema).max(50).default([]),
  })
  .superRefine((data, ctx) => {
    const seenItems = new Set<string>();
    data.bomItems.forEach((line, idx) => {
      if (seenItems.has(line.itemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['bomItems', idx, 'itemId'],
          message: 'Duplicate inventory itemId in work order BOM; combine quantities into one line',
        });
      }
      seenItems.add(line.itemId);
    });
    if (
      data.scheduledStartDate &&
      data.dueDate.getTime() < data.scheduledStartDate.getTime()
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dueDate'],
        message: 'dueDate must be on or after scheduledStartDate',
      });
    }
  });

export type CreateWorkOrderInput = z.infer<typeof createWorkOrderSchema>;

export const completeWorkOrderSchema = z.object({
  actualQuantity: nonNegativeQuantitySchema.optional(),
});

export type CompleteWorkOrderInput = z.infer<typeof completeWorkOrderSchema>;

export const cancelWorkOrderSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type CancelWorkOrderInput = z.infer<typeof cancelWorkOrderSchema>;

export const workOrderMaterialActionSchema = z
  .object({
    itemId: objectIdSchema,
    quantity: positiveQuantitySchema,
    movementDate: pastOrPresentDateSchema,
    reason: z.string().trim().min(3).max(500),
    consumeFromReserved: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    inventoryAccountId: objectIdSchema.optional(),
    counterAccountId: objectIdSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.inventoryAccountId && !data.counterAccountId) ||
      (!data.inventoryAccountId && data.counterAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['counterAccountId'],
        message: 'Both inventoryAccountId and counterAccountId must be provided together',
      });
    }
  });

export type WorkOrderMaterialActionInput = z.infer<typeof workOrderMaterialActionSchema>;

export const recordWorkOrderCostSchema = z
  .object({
    costType: z.enum(WORK_ORDER_COST_TYPES),
    description: z.string().trim().min(3).max(400),
    amount: positiveMoneySchema,
    incurredDate: pastOrPresentDateSchema,
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    expenseAccountId: objectIdSchema.optional(),
    paymentOrPayableAccountId: objectIdSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.expenseAccountId && !data.paymentOrPayableAccountId) ||
      (!data.expenseAccountId && data.paymentOrPayableAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paymentOrPayableAccountId'],
        message: 'Both expenseAccountId and paymentOrPayableAccountId must be provided together for ledger posting',
      });
    }
  });

export type RecordWorkOrderCostInput = z.infer<typeof recordWorkOrderCostSchema>;

export const listWorkOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  projectId: objectIdSchema.optional(),
  status: z.enum(WORK_ORDER_STATUSES).optional(),
  priority: z.enum(WORK_ORDER_PRIORITIES).optional(),
});

// ==========================================
// 3. Machinery & Maintenance Schemas
// ==========================================

export const createMachinerySchema = z.object({
  equipmentCode: codeSchema('equipmentCode'),
  name: z.string().trim().min(2).max(160),
  category: z.enum(EQUIPMENT_CATEGORIES),
  manufacturer: z.string().trim().max(120).optional(),
  modelNumber: z.string().trim().max(80).optional(),
  serialNumber: z.string().trim().max(80).optional(),
  specifications: z
    .record(z.union([z.string().max(200), z.number(), z.boolean()]))
    .optional(),
  purchaseDate: pastOrPresentDateSchema.optional(),
  purchaseCost: nonNegativeMoneySchema.optional(),
  currency: currencySchema,
  linkedAssetId: objectIdSchema.optional(),
  location: z.string().trim().min(2).max(160),
  operationalStatus: z.enum(EQUIPMENT_STATUSES).default('operational'),
  maintenanceIntervalDays: z.number().int().min(1).max(3650).optional(),
  nextMaintenanceDueDate: anyValidDateSchema.optional(),
});

export type CreateMachineryInput = z.infer<typeof createMachinerySchema>;

export const updateMachinerySchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    category: z.enum(EQUIPMENT_CATEGORIES).optional(),
    manufacturer: z.string().trim().max(120).optional(),
    modelNumber: z.string().trim().max(80).optional(),
    serialNumber: z.string().trim().max(80).optional(),
    specifications: z
      .record(z.union([z.string().max(200), z.number(), z.boolean()]))
      .optional(),
    location: z.string().trim().min(2).max(160).optional(),
    operationalStatus: z.enum(EQUIPMENT_STATUSES).optional(),
    maintenanceIntervalDays: z.number().int().min(1).max(3650).optional(),
    nextMaintenanceDueDate: anyValidDateSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable machinery field must be provided',
  });

export type UpdateMachineryInput = z.infer<typeof updateMachinerySchema>;

export const assignMachinerySchema = z
  .object({
    projectId: objectIdSchema.optional(),
    workOrderId: objectIdSchema.optional(),
    unassign: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.unassign && !data.projectId && !data.workOrderId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['projectId'],
        message: 'Provide projectId, workOrderId, or set unassign: true',
      });
    }
  });

export type AssignMachineryInput = z.infer<typeof assignMachinerySchema>;

export const recordMaintenanceSchema = z
  .object({
    maintenanceType: z.enum(MAINTENANCE_TYPES),
    performedDate: pastOrPresentDateSchema,
    description: z.string().trim().min(3).max(1000),
    technicianOrVendor: z.string().trim().min(2).max(160),
    downtimeMinutes: z.number().int().min(0).max(525600),
    cost: nonNegativeMoneySchema,
    currency: currencySchema,
    partsReplaced: z.array(z.string().trim().min(1).max(160)).max(50).default([]),
    nextScheduledDate: anyValidDateSchema.optional(),
    projectId: objectIdSchema.optional(),
    workOrderId: objectIdSchema.optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    expenseAccountId: objectIdSchema.optional(),
    paymentOrPayableAccountId: objectIdSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.expenseAccountId && !data.paymentOrPayableAccountId) ||
      (!data.expenseAccountId && data.paymentOrPayableAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['paymentOrPayableAccountId'],
        message: 'Both expenseAccountId and paymentOrPayableAccountId must be provided together',
      });
    }
  });

export type RecordMaintenanceInput = z.infer<typeof recordMaintenanceSchema>;

export const listMachineryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  operationalStatus: z.enum(EQUIPMENT_STATUSES).optional(),
  category: z.enum(EQUIPMENT_CATEGORIES).optional(),
});

export const listMaintenanceQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  maintenanceType: z.enum(MAINTENANCE_TYPES).optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});

// ==========================================
// 4. Production Plans & Batches Schemas
// ==========================================

export const createProductionPlanSchema = z
  .object({
    planCode: codeSchema('planCode'),
    title: z.string().trim().min(2).max(160),
    projectId: objectIdSchema.optional(),
    finishedGoodItemId: objectIdSchema,
    plannedQuantity: positiveQuantitySchema,
    scheduledStartDate: anyValidDateSchema,
    scheduledEndDate: anyValidDateSchema,
    notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.scheduledEndDate.getTime() < data.scheduledStartDate.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scheduledEndDate'],
        message: 'scheduledEndDate must be on or after scheduledStartDate',
      });
    }
  });

export type CreateProductionPlanInput = z.infer<typeof createProductionPlanSchema>;

export const updateProductionPlanStatusSchema = z.object({
  status: z.enum(PRODUCTION_PLAN_STATUSES),
});

export type UpdateProductionPlanStatusInput = z.infer<typeof updateProductionPlanStatusSchema>;

export const createProductionBatchSchema = z
  .object({
    batchNumber: codeSchema('batchNumber'),
    planId: objectIdSchema.optional(),
    projectId: objectIdSchema.optional(),
    workOrderId: objectIdSchema.optional(),
    finishedGoodItemId: objectIdSchema,
    assignedEquipmentIds: z.array(objectIdSchema).max(50).default([]),
    currency: currencySchema,
    plannedQuantity: positiveQuantitySchema,
    stages: z
      .array(
        z.object({
          stageName: z.string().trim().min(2).max(120),
          sequence: z.number().int().min(1).max(100),
        })
      )
      .max(30)
      .default([
        { stageName: 'Material Preparation', sequence: 1 },
        { stageName: 'Manufacturing / Assembly', sequence: 2 },
        { stageName: 'Finishing & Packaging', sequence: 3 },
      ]),
    plannedMaterials: z
      .array(
        z.object({
          itemId: objectIdSchema,
          plannedQuantity: positiveQuantitySchema,
        })
      )
      .max(100)
      .default([]),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    data.plannedMaterials.forEach((m, idx) => {
      if (seen.has(m.itemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['plannedMaterials', idx, 'itemId'],
          message: 'Duplicate material itemId in plannedMaterials',
        });
      }
      seen.add(m.itemId);
    });
  });

export type CreateProductionBatchInput = z.infer<typeof createProductionBatchSchema>;

export const updateProductionStageSchema = z.object({
  status: z.enum(PRODUCTION_STAGE_STATUSES),
  notes: z.string().trim().max(500).optional(),
});

export type UpdateProductionStageInput = z.infer<typeof updateProductionStageSchema>;

export const consumeBatchMaterialSchema = z
  .object({
    itemId: objectIdSchema,
    quantity: positiveQuantitySchema,
    movementDate: pastOrPresentDateSchema,
    reason: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    inventoryAccountId: objectIdSchema.optional(),
    counterAccountId: objectIdSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.inventoryAccountId && !data.counterAccountId) ||
      (!data.inventoryAccountId && data.counterAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['counterAccountId'],
        message: 'Both inventoryAccountId and counterAccountId must be provided together',
      });
    }
  });

export type ConsumeBatchMaterialInput = z.infer<typeof consumeBatchMaterialSchema>;

export const recordQualityInspectionSchema = z.object({
  status: z.enum(['passed', 'failed', 'conditionally_passed']),
  remarks: z.string().trim().min(2).max(1000).optional(),
});

export type RecordQualityInspectionInput = z.infer<typeof recordQualityInspectionSchema>;

export const completeProductionBatchSchema = z
  .object({
    actualOutputQuantity: positiveQuantitySchema,
    goodOutputQuantity: nonNegativeQuantitySchema,
    scrapQuantity: nonNegativeQuantitySchema.default('0.000'),
    rejectedQuantity: nonNegativeQuantitySchema.default('0.000'),
    completionDate: pastOrPresentDateSchema,
    conversionCost: nonNegativeMoneySchema.optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    finishedGoodsInventoryAccountId: objectIdSchema.optional(),
    wipOrCounterAccountId: objectIdSchema.optional(),
    conversionExpenseAccountId: objectIdSchema.optional(),
    conversionPaymentAccountId: objectIdSchema.optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    const actualMilli = parseQuantityToMilliUnits(data.actualOutputQuantity);
    const goodMilli = parseQuantityToMilliUnits(data.goodOutputQuantity);
    const scrapMilli = parseQuantityToMilliUnits(data.scrapQuantity);
    const rejectedMilli = parseQuantityToMilliUnits(data.rejectedQuantity);
    if (goodMilli + scrapMilli + rejectedMilli !== actualMilli) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['actualOutputQuantity'],
        message:
          'goodOutputQuantity + scrapQuantity + rejectedQuantity must equal actualOutputQuantity',
      });
    }
    if (
      (data.finishedGoodsInventoryAccountId && !data.wipOrCounterAccountId) ||
      (!data.finishedGoodsInventoryAccountId && data.wipOrCounterAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['wipOrCounterAccountId'],
        message:
          'Both finishedGoodsInventoryAccountId and wipOrCounterAccountId must be provided together',
      });
    }
    if (
      (data.conversionExpenseAccountId && !data.conversionPaymentAccountId) ||
      (!data.conversionExpenseAccountId && data.conversionPaymentAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['conversionPaymentAccountId'],
        message:
          'Both conversionExpenseAccountId and conversionPaymentAccountId must be provided together',
      });
    }
  });

export type CompleteProductionBatchInput = z.infer<typeof completeProductionBatchSchema>;

export const cancelProductionBatchSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type CancelProductionBatchInput = z.infer<typeof cancelProductionBatchSchema>;

export const listProductionQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  projectId: objectIdSchema.optional(),
  planId: objectIdSchema.optional(),
  status: z.enum(PRODUCTION_BATCH_STATUSES).optional(),
  finishedGoodItemId: objectIdSchema.optional(),
});

export const listProductionPlansQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  projectId: objectIdSchema.optional(),
  status: z.enum(PRODUCTION_PLAN_STATUSES).optional(),
  finishedGoodItemId: objectIdSchema.optional(),
});

// ==========================================
// 5. Phase 7 Reports Query Schema
// ==========================================

export const phase7ReportQuerySchema = z.object({
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
  projectId: objectIdSchema.optional(),
  machineryId: objectIdSchema.optional(),
  finishedGoodItemId: objectIdSchema.optional(),
  status: z.string().trim().max(40).optional(),
  upcomingDays: z.coerce.number().int().min(1).max(365).default(30),
});

export type Phase7ReportQueryInput = z.infer<typeof phase7ReportQuerySchema>;
