import { Router, type Request } from 'express';
import { z } from 'zod';
import { withOptionalTransaction } from '../../config/database';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { NotFoundError, ValidationError } from '../../shared/errors';
import {
  getIndianFinancialYear,
  INDIAN_FY_REGEX,
  INDUSTRIAL_UNITS,
} from '../../shared/indianFinance';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { recordAuditLog } from '../audit/audit.models';
import { BusinessModel } from '../business/business.models';
import { PERMISSIONS } from '../rbac/permissions';
import {
  IndustrialBusinessProfileModel,
  InventoryModel,
  MachineModel,
  ProductModel,
  RawMaterialModel,
  SupplierModel,
} from './industrialAssets.models';
import {
  MaterialConsumptionModel,
  ProductionOrderModel,
  ProjectMilestoneModel,
  ProjectModel,
  PurchaseOrderModel,
  StockMovementModel,
  WorkOrderModel,
} from './industrialOperations.models';

const oid = /^[0-9a-fA-F]{24}$/;
const bizParam = z.object({ businessId: z.string().regex(oid, 'Invalid business identifier') });
const poParam = z.object({ businessId: z.string().regex(oid), poId: z.string().regex(oid) });
const orderParam = z.object({ businessId: z.string().regex(oid), orderId: z.string().regex(oid) });
const projParam = z.object({ businessId: z.string().regex(oid), projectId: z.string().regex(oid) });
const msParam = z.object({ businessId: z.string().regex(oid), milestoneId: z.string().regex(oid) });

const industrialProfileSchema = z.object({
  subSector: z.enum([
    'FABRICATION',
    'MACHINING',
    'FOUNDRY',
    'BOILER_PLANT',
    'PIPING',
    'ASSEMBLY',
    'MAINTENANCE',
    'OTHER',
  ]),
  plantAreaSqMetres: z.number().min(0).optional(),
  powerLoadKva: z.number().min(0).optional(),
  shiftCount: z.number().int().min(1).max(3).default(1),
  isoCertifications: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  safetyComplianceNotes: z.string().trim().max(1000).optional(),
});

const rawMaterialCreateSchema = z.object({
  materialCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  gradeSpec: z.string().trim().max(120).optional(),
  unit: z.enum(INDUSTRIAL_UNITS),
  reorderLevel: z.number().min(0).default(0),
  standardUnitCostPaise: z.number().int().min(0),
  openingQuantity: z.number().min(0).default(0),
});

const supplierCreateSchema = z.object({
  supplierCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  gstinMasked: z.string().trim().max(30).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().max(20).optional(),
  state: z.string().trim().min(2).max(80).default('Andhra Pradesh'),
  district: z.string().trim().max(80).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).default(30),
});

const poCreateSchema = z.object({
  supplierId: z.string().regex(oid),
  poNumber: z.string().trim().min(2).max(40),
  financialYear: z.string().regex(INDIAN_FY_REGEX).optional(),
  expectedDeliveryDate: z.coerce.date().optional(),
  items: z
    .array(
      z.object({
        rawMaterialId: z.string().regex(oid),
        quantity: z.number().positive(),
        unit: z.enum(INDUSTRIAL_UNITS),
        unitPricePaise: z.number().int().min(0),
      }),
    )
    .min(1)
    .max(50),
});

const machineCreateSchema = z.object({
  machineCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(140),
  machineType: z.string().trim().min(2).max(80),
  manufacturer: z.string().trim().max(100).optional(),
  capacitySpec: z.string().trim().max(120).optional(),
  purchaseCostPaise: z.number().int().min(0).default(0),
});

const productCreateSchema = z.object({
  sku: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional(),
  unit: z.enum(INDUSTRIAL_UNITS).default('pieces'),
  standardPricePaise: z.number().int().min(0).default(0),
  hsnCode: z.string().trim().max(16).optional(),
});

const productionOrderSchema = z.object({
  productId: z.string().regex(oid),
  orderNumber: z.string().trim().min(2).max(40),
  plannedQuantity: z.number().positive(),
  unit: z.enum(INDUSTRIAL_UNITS).default('pieces'),
  labourCostPaise: z.number().int().min(0).default(0),
  materialCostPaise: z.number().int().min(0).default(0),
  overheadCostPaise: z.number().int().min(0).default(0),
  financialYear: z.string().regex(INDIAN_FY_REGEX).optional(),
});

const productionProgressSchema = z.object({
  completedQuantity: z.number().min(0).optional(),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'ON_HOLD', 'CANCELLED']).optional(),
});

const projectCreateSchema = z.object({
  projectCode: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(180),
  clientName: z.string().trim().min(2).max(160),
  budgetPaise: z.number().int().min(0),
  contractValuePaise: z.number().int().min(0).default(0),
  targetEndDate: z.coerce.date().optional(),
  financialYear: z.string().regex(INDIAN_FY_REGEX).optional(),
});

const milestoneCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  dueDate: z.coerce.date(),
  workOrderId: z.string().regex(oid).optional(),
  weightPercent: z.number().min(0).max(100).default(0),
});

const milestoneUpdateSchema = z.object({
  status: z.enum(['PENDING', 'IN_PROGRESS', 'DELAYED', 'COMPLETED']),
});

const workOrderCreateSchema = z.object({
  projectId: z.string().regex(oid),
  machineId: z.string().regex(oid).optional(),
  workOrderNumber: z.string().trim().min(2).max(40),
  title: z.string().trim().min(2).max(180),
  estimatedCostPaise: z.number().int().min(0).default(0),
  dueDate: z.coerce.date().optional(),
  financialYear: z.string().regex(INDIAN_FY_REGEX).optional(),
});

const consumptionCreateSchema = z.object({
  rawMaterialId: z.string().regex(oid),
  workOrderId: z.string().regex(oid),
  quantity: z.number().positive(),
  financialYear: z.string().regex(INDIAN_FY_REGEX).optional(),
});

async function loadOwnedBusiness(req: Request) {
  const businessId = req.params.businessId as string;
  const business = await BusinessModel.findById(businessId);
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  await assertOwnership(req, business.ownerUserId.toString(), 'Business', businessId);
  return business;
}

export function createIndustrialRouter(config: AppEnv): Router {
  const router = Router();
  router.use(createAuthenticateMiddleware(config));

  // --- Industrial Business Profile ---
  router.put(
    '/:businessId/profile',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(industrialProfileSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const profile = await IndustrialBusinessProfileModel.findOneAndUpdate(
          { businessId: business._id },
          {
            $set: {
              ...req.body,
              businessId: business._id,
              ownerUserId: business.ownerUserId,
              defaultCurrency: 'INR',
              financialYearStartMonth: 4,
            },
          },
          { upsert: true, returnDocument: 'after', runValidators: true },
        );
        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INDUSTRIAL_PROFILE_UPSERTED',
          resourceType: 'IndustrialBusinessProfile',
          resourceId: profile._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });
        res.status(200).json({ status: 'ok', data: { profile }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/profile',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const profile = await IndustrialBusinessProfileModel.findOne({ businessId: business._id });
        res.status(200).json({ status: 'ok', data: { profile }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Raw Materials, Inventory & Stock Movements ---
  router.post(
    '/:businessId/raw-materials',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(rawMaterialCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { result } = await withOptionalTransaction(async (session) => {
          const [material] = await RawMaterialModel.create(
            [
              {
                businessId: business._id,
                ownerUserId: business.ownerUserId,
                materialCode: req.body.materialCode,
                name: req.body.name,
                gradeSpec: req.body.gradeSpec,
                unit: req.body.unit,
                reorderLevel: req.body.reorderLevel,
                standardUnitCostPaise: req.body.standardUnitCostPaise,
              },
            ],
            { session },
          );
          const valuationPaise = Math.round(
            req.body.openingQuantity * req.body.standardUnitCostPaise,
          );
          const [inventory] = await InventoryModel.create(
            [
              {
                businessId: business._id,
                ownerUserId: business.ownerUserId,
                rawMaterialId: material!._id,
                unit: req.body.unit,
                openingQuantity: req.body.openingQuantity,
                closingQuantity: req.body.openingQuantity,
                reservedQuantity: 0,
                weightedAvgUnitCostPaise: req.body.standardUnitCostPaise,
                valuationPaise,
                lastMovementAt: new Date(),
              },
            ],
            { session },
          );
          return { material: material!, inventory: inventory! };
        });

        res.status(201).json({
          status: 'ok',
          data: {
            rawMaterial: {
              id: result.material._id.toString(),
              materialCode: result.material.materialCode,
              name: result.material.name,
              unit: result.material.unit,
              reorderLevel: result.material.reorderLevel,
              standardUnitCostPaise: result.material.standardUnitCostPaise,
            },
            inventory: {
              id: result.inventory._id.toString(),
              closingQuantity: result.inventory.closingQuantity,
              valuationPaise: result.inventory.valuationPaise,
            },
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/inventory',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id, ownerUserId: req.auth!.userId };
        const [items, total, materials] = await Promise.all([
          InventoryModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
          InventoryModel.countDocuments(filter),
          RawMaterialModel.find({ businessId: business._id }).lean(),
        ]);
        const matMap = new Map(materials.map((m) => [m._id.toString(), m]));
        res.status(200).json({
          status: 'ok',
          data: {
            inventory: items.map((inv) => {
              const mat = matMap.get(inv.rawMaterialId.toString());
              return {
                ...inv,
                materialCode: mat?.materialCode,
                materialName: mat?.name,
                reorderLevel: mat?.reorderLevel ?? 0,
                isLowStock: mat ? inv.closingQuantity <= mat.reorderLevel : false,
              };
            }),
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/stock-movements',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id };
        const [movements, total] = await Promise.all([
          StockMovementModel.find(filter).sort({ movementDate: -1 }).skip(skip).limit(limit),
          StockMovementModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { movements, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Suppliers & Purchase Orders (with Approval & Goods Receipt) ---
  router.post(
    '/:businessId/suppliers',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(supplierCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const supplier = await SupplierModel.create({
          ...req.body,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
        });
        res.status(201).json({ status: 'ok', data: { supplier }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/suppliers',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id };
        const [suppliers, total] = await Promise.all([
          SupplierModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          SupplierModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { suppliers, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/purchase-orders',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(poCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const supplier = await SupplierModel.findOne({
          _id: req.body.supplierId,
          businessId: business._id,
        });
        if (!supplier)
          throw new NotFoundError('Supplier not found in business', 'SUPPLIER_NOT_FOUND');

        const computedItems = [];
        let totalAmountPaise = 0;
        for (const item of req.body.items) {
          const mat = await RawMaterialModel.findOne({
            _id: item.rawMaterialId,
            businessId: business._id,
          });
          if (!mat) {
            throw new NotFoundError('Raw material not found in business', 'RAW_MATERIAL_NOT_FOUND');
          }
          const lineTotalPaise = Math.round(item.quantity * item.unitPricePaise);
          totalAmountPaise += lineTotalPaise;
          computedItems.push({ ...item, lineTotalPaise });
        }

        const po = await PurchaseOrderModel.create({
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          supplierId: supplier._id,
          poNumber: req.body.poNumber,
          financialYear: req.body.financialYear ?? getIndianFinancialYear(),
          expectedDeliveryDate: req.body.expectedDeliveryDate,
          status: 'DRAFT',
          items: computedItems,
          totalAmountPaise,
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PURCHASE_ORDER_CREATED',
          resourceType: 'PurchaseOrder',
          resourceId: po._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { poNumber: po.poNumber, totalAmountPaise },
        });
        res
          .status(201)
          .json({ status: 'ok', data: { purchaseOrder: po }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/purchase-orders',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id };
        const [purchaseOrders, total] = await Promise.all([
          PurchaseOrderModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          PurchaseOrderModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { purchaseOrders, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/purchase-orders/:poId/approve',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(poParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const po = await PurchaseOrderModel.findOne({
          _id: req.params.poId,
          businessId: business._id,
        });
        if (!po) throw new NotFoundError('Purchase order not found', 'PO_NOT_FOUND');
        if (po.status !== 'DRAFT') {
          throw new ValidationError(
            `Only DRAFT purchase orders can be approved (current: ${po.status})`,
          );
        }
        po.status = 'ISSUED';
        await po.save();
        res
          .status(200)
          .json({ status: 'ok', data: { purchaseOrder: po }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/purchase-orders/:poId/receive',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(poParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { result } = await withOptionalTransaction(async (session) => {
          const po = await PurchaseOrderModel.findOne({
            _id: req.params.poId,
            businessId: business._id,
          }).session(session ?? null);
          if (!po) throw new NotFoundError('Purchase order not found', 'PO_NOT_FOUND');
          if (po.status !== 'ISSUED') {
            throw new ValidationError(
              `Purchase order must be ISSUED before goods receipt (current: ${po.status})`,
            );
          }

          const now = new Date();
          for (const item of po.items) {
            const inv = await InventoryModel.findOne({
              businessId: business._id,
              rawMaterialId: item.rawMaterialId,
            }).session(session ?? null);
            if (!inv) {
              throw new NotFoundError(
                'Inventory record missing for PO material',
                'INVENTORY_NOT_FOUND',
              );
            }
            const nextQty = Number((inv.closingQuantity + item.quantity).toFixed(4));
            const nextVal = inv.valuationPaise + item.lineTotalPaise;
            inv.closingQuantity = nextQty;
            inv.valuationPaise = nextVal;
            inv.weightedAvgUnitCostPaise =
              nextQty > 0 ? Math.round(nextVal / nextQty) : item.unitPricePaise;
            inv.lastMovementAt = now;
            await inv.save({ session });

            await StockMovementModel.create(
              [
                {
                  businessId: business._id,
                  ownerUserId: business.ownerUserId,
                  rawMaterialId: item.rawMaterialId,
                  movementType: 'RECEIPT',
                  quantity: item.quantity,
                  unit: item.unit,
                  unitCostPaise: item.unitPricePaise,
                  totalCostPaise: item.lineTotalPaise,
                  referenceType: 'PURCHASE_ORDER',
                  referenceId: po._id,
                  financialYear: po.financialYear,
                  movementDate: now,
                },
              ],
              { session },
            );
          }
          po.status = 'RECEIVED';
          await po.save({ session });
          return po;
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'PURCHASE_ORDER_RECEIVED',
          resourceType: 'PurchaseOrder',
          resourceId: result._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });
        res
          .status(200)
          .json({ status: 'ok', data: { purchaseOrder: result }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Machines, Products & Production Orders ---
  router.post(
    '/:businessId/machines',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(machineCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const machine = await MachineModel.create({
          ...req.body,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
        });
        res.status(201).json({ status: 'ok', data: { machine }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/machines',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const machines = await MachineModel.find({ businessId: business._id }).sort({
          createdAt: -1,
        });
        res.status(200).json({ status: 'ok', data: { machines }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/products',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(productCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const product = await ProductModel.create({
          ...req.body,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
        });
        res.status(201).json({ status: 'ok', data: { product }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/products',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const products = await ProductModel.find({ businessId: business._id }).sort({
          createdAt: -1,
        });
        res.status(200).json({ status: 'ok', data: { products }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/production-orders',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(productionOrderSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const product = await ProductModel.findOne({
          _id: req.body.productId,
          businessId: business._id,
        });
        if (!product) throw new NotFoundError('Product not found in business', 'PRODUCT_NOT_FOUND');
        const totalCostPaise =
          req.body.labourCostPaise + req.body.materialCostPaise + req.body.overheadCostPaise;
        const order = await ProductionOrderModel.create({
          ...req.body,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          totalCostPaise,
          financialYear: req.body.financialYear ?? getIndianFinancialYear(),
        });
        res
          .status(201)
          .json({ status: 'ok', data: { productionOrder: order }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/production-orders',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const orders = await ProductionOrderModel.find({ businessId: business._id }).sort({
          createdAt: -1,
        });
        res
          .status(200)
          .json({ status: 'ok', data: { productionOrders: orders }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:businessId/production-orders/:orderId/progress',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(orderParam),
    validateBody(productionProgressSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const order = await ProductionOrderModel.findOne({
          _id: req.params.orderId,
          businessId: business._id,
        });
        if (!order)
          throw new NotFoundError('Production order not found', 'PRODUCTION_ORDER_NOT_FOUND');
        if (req.body.completedQuantity !== undefined) {
          if (req.body.completedQuantity > order.plannedQuantity) {
            throw new ValidationError('completedQuantity cannot exceed plannedQuantity');
          }
          order.completedQuantity = req.body.completedQuantity;
        }
        if (req.body.status) order.status = req.body.status;
        await order.save();
        res
          .status(200)
          .json({ status: 'ok', data: { productionOrder: order }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- Projects, Milestones & Work Orders ---
  router.post(
    '/:businessId/projects',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(projectCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const project = await ProjectModel.create({
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          projectCode: req.body.projectCode,
          name: req.body.name,
          clientName: req.body.clientName,
          budgetPaise: req.body.budgetPaise,
          contractValuePaise: req.body.contractValuePaise,
          targetEndDate: req.body.targetEndDate,
          financialYear: req.body.financialYear ?? getIndianFinancialYear(),
        });
        res.status(201).json({
          status: 'ok',
          data: {
            id: project._id.toString(),
            projectCode: project.projectCode,
            name: project.name,
            budgetPaise: project.budgetPaise,
            actualCostPaise: project.actualCostPaise,
            financialYear: project.financialYear,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/projects',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id };
        const [projects, total] = await Promise.all([
          ProjectModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
          ProjectModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: {
            projects: projects.map((p) => ({
              ...p,
              variancePaise: p.actualCostPaise - p.budgetPaise,
            })),
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/projects/:projectId/milestones',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(projParam),
    validateBody(milestoneCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const project = await ProjectModel.findOne({
          _id: req.params.projectId,
          businessId: business._id,
        });
        if (!project) throw new NotFoundError('Project not found in business', 'PROJECT_NOT_FOUND');
        const milestone = await ProjectMilestoneModel.create({
          ...req.body,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          projectId: project._id,
        });
        res.status(201).json({ status: 'ok', data: { milestone }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:businessId/milestones/:milestoneId',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(msParam),
    validateBody(milestoneUpdateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const milestone = await ProjectMilestoneModel.findOne({
          _id: req.params.milestoneId,
          businessId: business._id,
        });
        if (!milestone) throw new NotFoundError('Milestone not found', 'MILESTONE_NOT_FOUND');
        milestone.status = req.body.status;
        if (req.body.status === 'COMPLETED') milestone.completedAt = new Date();
        await milestone.save();
        res.status(200).json({ status: 'ok', data: { milestone }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/work-orders',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(workOrderCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const project = await ProjectModel.findOne({
          _id: req.body.projectId,
          businessId: business._id,
        });
        if (!project) {
          throw new NotFoundError(
            'Project not found within this business',
            'PROJECT_NOT_FOUND_IN_BUSINESS',
          );
        }
        if (req.body.machineId) {
          const machine = await MachineModel.findOne({
            _id: req.body.machineId,
            businessId: business._id,
          });
          if (!machine)
            throw new NotFoundError('Machine not found in business', 'MACHINE_NOT_FOUND');
        }
        const workOrder = await WorkOrderModel.create({
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          projectId: project._id,
          machineId: req.body.machineId,
          workOrderNumber: req.body.workOrderNumber,
          title: req.body.title,
          estimatedCostPaise: req.body.estimatedCostPaise,
          dueDate: req.body.dueDate,
          financialYear: req.body.financialYear ?? project.financialYear,
        });
        res.status(201).json({
          status: 'ok',
          data: {
            id: workOrder._id.toString(),
            projectId: workOrder.projectId.toString(),
            workOrderNumber: workOrder.workOrderNumber,
            title: workOrder.title,
            actualCostPaise: workOrder.actualCostPaise,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/work-orders',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const workOrders = await WorkOrderModel.find({ businessId: business._id }).sort({
          createdAt: -1,
        });
        res.status(200).json({ status: 'ok', data: { workOrders }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/consumptions',
    requirePermission(PERMISSIONS.BUSINESS_INDUSTRIAL_WRITE_OWN),
    validateParams(bizParam),
    validateBody(consumptionCreateSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const fy = req.body.financialYear ?? getIndianFinancialYear();
        const { result } = await withOptionalTransaction(async (session) => {
          const workOrder = await WorkOrderModel.findOne({
            _id: req.body.workOrderId,
            businessId: business._id,
          }).session(session ?? null);
          if (!workOrder) {
            throw new NotFoundError(
              'Work order not found within this business',
              'WORK_ORDER_NOT_FOUND',
            );
          }
          const inventory = await InventoryModel.findOne({
            rawMaterialId: req.body.rawMaterialId,
            businessId: business._id,
          }).session(session ?? null);
          if (!inventory) {
            throw new NotFoundError(
              'Inventory record not found for material',
              'INVENTORY_NOT_FOUND',
            );
          }
          if (inventory.closingQuantity < req.body.quantity) {
            throw new ValidationError(
              `Insufficient stock: available ${inventory.closingQuantity} ${inventory.unit}, requested ${req.body.quantity} ${inventory.unit}`,
            );
          }
          const unitCostPaise = inventory.weightedAvgUnitCostPaise;
          const totalCostPaise = Math.round(req.body.quantity * unitCostPaise);
          const now = new Date();
          const [movement] = await StockMovementModel.create(
            [
              {
                businessId: business._id,
                ownerUserId: business.ownerUserId,
                rawMaterialId: inventory.rawMaterialId,
                movementType: 'CONSUMPTION',
                quantity: req.body.quantity,
                unit: inventory.unit,
                unitCostPaise,
                totalCostPaise,
                referenceType: 'WORK_ORDER',
                referenceId: workOrder._id,
                financialYear: fy,
                movementDate: now,
              },
            ],
            { session },
          );
          const [consumption] = await MaterialConsumptionModel.create(
            [
              {
                businessId: business._id,
                ownerUserId: business.ownerUserId,
                rawMaterialId: inventory.rawMaterialId,
                projectId: workOrder.projectId,
                workOrderId: workOrder._id,
                stockMovementId: movement!._id,
                quantity: req.body.quantity,
                unit: inventory.unit,
                unitCostPaise,
                totalCostPaise,
                consumedAt: now,
                financialYear: fy,
              },
            ],
            { session },
          );
          inventory.closingQuantity = Number(
            (inventory.closingQuantity - req.body.quantity).toFixed(4),
          );
          inventory.valuationPaise = Math.round(
            inventory.closingQuantity * inventory.weightedAvgUnitCostPaise,
          );
          inventory.lastMovementAt = now;
          await inventory.save({ session });

          workOrder.actualCostPaise += totalCostPaise;
          await workOrder.save({ session });

          await ProjectModel.updateOne(
            { _id: workOrder.projectId, businessId: business._id },
            { $inc: { actualCostPaise: totalCostPaise } },
            { session },
          );
          return { consumption: consumption!, inventory, workOrder };
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INDUSTRIAL_MATERIAL_CONSUMED',
          resourceType: 'MaterialConsumption',
          resourceId: result.consumption._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: {
            workOrderId: result.workOrder._id.toString(),
            quantity: result.consumption.quantity,
            totalCostPaise: result.consumption.totalCostPaise,
          },
        });

        res.status(201).json({
          status: 'ok',
          data: {
            consumptionId: result.consumption._id.toString(),
            totalCostPaise: result.consumption.totalCostPaise,
            remainingClosingQuantity: result.inventory.closingQuantity,
            workOrderActualCostPaise: result.workOrder.actualCostPaise,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
