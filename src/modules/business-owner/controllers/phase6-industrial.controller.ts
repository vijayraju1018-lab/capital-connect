import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import {
  getInventoryValuationReport,
  getLowStockAlertsReport,
  getPurchaseOrderStatusReport,
  getStockSummaryReport,
  getSupplierPurchaseSummaryReport,
} from '../services/industrial-reports.service';
import {
  createInventoryItem,
  getInventoryItemById,
  listInventoryItems,
  listStockMovements,
  recordStockMovement,
  updateInventoryItem,
} from '../services/inventory.service';
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  createPurchaseOrder,
  getPurchaseOrderDetail,
  listPurchaseOrders,
  recordGoodsReceipt,
  recordSupplierPayment,
  updateDraftPurchaseOrder,
} from '../services/purchase-order.service';
import {
  createSupplier,
  getSupplierWithSummary,
  listSuppliers,
  updateSupplier,
} from '../services/supplier.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  cancelPurchaseOrderSchema,
  createInventoryItemSchema,
  createPurchaseOrderSchema,
  createSupplierSchema,
  industrialReportQuerySchema,
  listInventoryItemsQuerySchema,
  listPurchaseOrdersQuerySchema,
  listStockMovementsQuerySchema,
  listSuppliersQuerySchema,
  recordGoodsReceiptSchema,
  recordStockMovementSchema,
  recordSupplierPaymentSchema,
  updateInventoryItemSchema,
  updatePurchaseOrderSchema,
  updateSupplierSchema,
} from '../validators/phase6-industrial.validators';

function parseParamId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

// --- Inventory Items & Stock Movements ---
export const createInventoryItemHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createInventoryItemSchema.parse(req.body);
  const data = await createInventoryItem(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Inventory item created successfully', data });
});

export const listInventoryItemsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listInventoryItemsQuerySchema.parse(req.query);
  const { items, total } = await listInventoryItems(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Inventory items retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getInventoryItemHandler = asyncHandler(async (req: Request, res: Response) => {
  const itemId = parseParamId(req.params.itemId, 'itemId');
  const data = await getInventoryItemById(req.params.businessId, itemId);
  sendSuccess(res, { message: 'Inventory item retrieved successfully', data });
});

export const updateInventoryItemHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const itemId = parseParamId(req.params.itemId, 'itemId');
  const input = updateInventoryItemSchema.parse(req.body);
  const data = await updateInventoryItem(
    req.params.businessId,
    itemId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Inventory item updated successfully', data });
});

export const recordStockMovementHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const itemId = parseParamId(req.params.itemId, 'itemId');
  const input = recordStockMovementSchema.parse(req.body);
  const data = await recordStockMovement(
    req.params.businessId,
    itemId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Stock movement recorded successfully', data });
});

export const listStockMovementsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listStockMovementsQuerySchema.parse(req.query);
  const { items, total } = await listStockMovements(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Stock movements retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

// --- Suppliers ---
export const createSupplierHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createSupplierSchema.parse(req.body);
  const data = await createSupplier(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Supplier registered successfully', data });
});

export const listSuppliersHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listSuppliersQuerySchema.parse(req.query);
  const { items, total } = await listSuppliers(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Suppliers retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getSupplierHandler = asyncHandler(async (req: Request, res: Response) => {
  const supplierId = parseParamId(req.params.supplierId, 'supplierId');
  const data = await getSupplierWithSummary(req.params.businessId, supplierId);
  sendSuccess(res, { message: 'Supplier details retrieved successfully', data });
});

export const updateSupplierHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const supplierId = parseParamId(req.params.supplierId, 'supplierId');
  const input = updateSupplierSchema.parse(req.body);
  const data = await updateSupplier(
    req.params.businessId,
    supplierId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Supplier updated successfully', data });
});

// --- Purchase Orders, Receipts & Payments ---
export const createPurchaseOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createPurchaseOrderSchema.parse(req.body);
  const data = await createPurchaseOrder(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Purchase order created successfully', data });
});

export const listPurchaseOrdersHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listPurchaseOrdersQuerySchema.parse(req.query);
  const { items, total } = await listPurchaseOrders(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Purchase orders retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getPurchaseOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  const poId = parseParamId(req.params.poId, 'poId');
  const data = await getPurchaseOrderDetail(req.params.businessId, poId);
  sendSuccess(res, { message: 'Purchase order retrieved successfully', data });
});

export const updateDraftPurchaseOrderHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const poId = parseParamId(req.params.poId, 'poId');
    const input = updatePurchaseOrderSchema.parse(req.body);
    const data = await updateDraftPurchaseOrder(
      req.params.businessId,
      poId,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, { message: 'Draft purchase order updated successfully', data });
  }
);

export const approvePurchaseOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const poId = parseParamId(req.params.poId, 'poId');
  const data = await approvePurchaseOrder(req.params.businessId, poId, req.user, req.requestId);
  sendSuccess(res, { message: 'Purchase order approved successfully', data });
});

export const cancelPurchaseOrderHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const poId = parseParamId(req.params.poId, 'poId');
  const input = cancelPurchaseOrderSchema.parse(req.body);
  const data = await cancelPurchaseOrder(
    req.params.businessId,
    poId,
    input.reason,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Purchase order cancelled successfully', data });
});

export const recordGoodsReceiptHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const poId = parseParamId(req.params.poId, 'poId');
  const input = recordGoodsReceiptSchema.parse(req.body);
  const data = await recordGoodsReceipt(
    req.params.businessId,
    poId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Goods receipt recorded successfully', data });
});

export const recordSupplierPaymentHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const poId = parseParamId(req.params.poId, 'poId');
  const input = recordSupplierPaymentSchema.parse(req.body);
  const data = await recordSupplierPayment(
    req.params.businessId,
    poId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Supplier payment recorded successfully', data });
});

// --- Industrial Reports ---
export const getStockSummaryReportHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = industrialReportQuerySchema.parse(req.query);
  const data = await getStockSummaryReport(req.params.businessId, { currency: query.currency });
  sendSuccess(res, { message: 'Stock summary report generated successfully', data });
});

export const getLowStockAlertsReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const data = await getLowStockAlertsReport(req.params.businessId);
    sendSuccess(res, { message: 'Low-stock alerts retrieved successfully', data });
  }
);

export const getInventoryValuationReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = industrialReportQuerySchema.parse(req.query);
    const data = await getInventoryValuationReport(req.params.businessId, {
      currency: query.currency,
    });
    sendSuccess(res, { message: 'Inventory valuation report generated successfully', data });
  }
);

export const getSupplierPurchaseSummaryReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = industrialReportQuerySchema.parse(req.query);
    const data = await getSupplierPurchaseSummaryReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Supplier purchase summary generated successfully', data });
  }
);

export const getPurchaseOrderStatusReportHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = industrialReportQuerySchema.parse(req.query);
    const data = await getPurchaseOrderStatusReport(req.params.businessId, query);
    sendSuccess(res, { message: 'Purchase order status report generated successfully', data });
  }
);
