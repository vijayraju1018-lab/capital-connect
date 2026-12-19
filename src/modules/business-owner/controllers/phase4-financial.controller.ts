import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import {
  depreciateAsset,
  disposeAsset,
  getAssetSummary,
  getAssetWithHistory,
  listAssets,
  registerAsset,
} from '../services/asset.service';
import {
  createExpenseRecord,
  getExpenseRecordById,
  getExpenseSummary,
  listExpenseRecords,
  payPendingExpense,
} from '../services/expense.service';
import { getFinancialOverview } from '../services/financial-summary.service';
import {
  createLiability,
  getLiabilitySummary,
  getLiabilityWithRepayments,
  listLiabilities,
  recordLiabilityRepayment,
} from '../services/liability.service';
import {
  createRevenueRecord,
  getRevenueRecordById,
  getRevenueSummary,
  listRevenueRecords,
} from '../services/revenue.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  createExpenseRecordSchema,
  createLiabilitySchema,
  createRevenueRecordSchema,
  depreciateAssetSchema,
  disposeAssetSchema,
  listAssetsQuerySchema,
  listExpenseRecordsQuerySchema,
  listLiabilitiesQuerySchema,
  listRevenueRecordsQuerySchema,
  payExpenseSchema,
  periodSummaryQuerySchema,
  recordLiabilityRepaymentSchema,
  registerAssetSchema,
} from '../validators/phase4-financial.validators';

function parseParamObjectId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

// --- Revenue ---
export const createRevenueRecordHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createRevenueRecordSchema.parse(req.body);
  const data = await createRevenueRecord(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Revenue record created successfully', data });
});

export const listRevenueRecordsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listRevenueRecordsQuerySchema.parse(req.query);
  const { items, total } = await listRevenueRecords(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Revenue records retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getRevenueRecordHandler = asyncHandler(async (req: Request, res: Response) => {
  const revenueId = parseParamObjectId(req.params.revenueId, 'revenueId');
  const data = await getRevenueRecordById(req.params.businessId, revenueId);
  sendSuccess(res, { message: 'Revenue record retrieved successfully', data });
});

export const getRevenueSummaryHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = periodSummaryQuerySchema.parse(req.query);
  const data = await getRevenueSummary(req.params.businessId, query);
  sendSuccess(res, { message: 'Revenue summary computed successfully', data });
});

// --- Expenses ---
export const createExpenseRecordHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createExpenseRecordSchema.parse(req.body);
  const data = await createExpenseRecord(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Expense record created successfully', data });
});

export const listExpenseRecordsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listExpenseRecordsQuerySchema.parse(req.query);
  const { items, total } = await listExpenseRecords(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Expense records retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getExpenseRecordHandler = asyncHandler(async (req: Request, res: Response) => {
  const expenseId = parseParamObjectId(req.params.expenseId, 'expenseId');
  const data = await getExpenseRecordById(req.params.businessId, expenseId);
  sendSuccess(res, { message: 'Expense record retrieved successfully', data });
});

export const payExpenseHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const expenseId = parseParamObjectId(req.params.expenseId, 'expenseId');
  const input = payExpenseSchema.parse(req.body);
  const data = await payPendingExpense(
    req.params.businessId,
    expenseId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: 'Expense marked as paid and posted to ledger', data });
});

export const getExpenseSummaryHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = periodSummaryQuerySchema.parse(req.query);
  const data = await getExpenseSummary(req.params.businessId, query);
  sendSuccess(res, { message: 'Expense summary computed successfully', data });
});

// --- Assets ---
export const registerAssetHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = registerAssetSchema.parse(req.body);
  const data = await registerAsset(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Business asset registered successfully', data });
});

export const listAssetsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listAssetsQuerySchema.parse(req.query);
  const { items, total } = await listAssets(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Business assets retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getAssetHandler = asyncHandler(async (req: Request, res: Response) => {
  const assetId = parseParamObjectId(req.params.assetId, 'assetId');
  const data = await getAssetWithHistory(req.params.businessId, assetId);
  sendSuccess(res, { message: 'Business asset retrieved successfully', data });
});

export const depreciateAssetHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const assetId = parseParamObjectId(req.params.assetId, 'assetId');
  const input = depreciateAssetSchema.parse(req.body);
  const data = await depreciateAsset(
    req.params.businessId,
    assetId,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { statusCode: 201, message: 'Asset depreciation recorded successfully', data });
});

export const disposeAssetHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const assetId = parseParamObjectId(req.params.assetId, 'assetId');
  const input = disposeAssetSchema.parse(req.body);
  const data = await disposeAsset(req.params.businessId, assetId, input, req.user, req.requestId);
  sendSuccess(res, { message: 'Asset disposed successfully', data });
});

export const getAssetSummaryHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = periodSummaryQuerySchema.parse(req.query);
  const data = await getAssetSummary(req.params.businessId, { currency: query.currency });
  sendSuccess(res, { message: 'Asset summary computed successfully', data });
});

// --- Liabilities ---
export const createLiabilityHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const input = createLiabilitySchema.parse(req.body);
  const data = await createLiability(req.params.businessId, input, req.user, req.requestId);
  sendSuccess(res, { statusCode: 201, message: 'Business liability recorded successfully', data });
});

export const listLiabilitiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listLiabilitiesQuerySchema.parse(req.query);
  const { items, total } = await listLiabilities(req.params.businessId, query);
  sendPaginated(res, {
    message: 'Business liabilities retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getLiabilityHandler = asyncHandler(async (req: Request, res: Response) => {
  const liabilityId = parseParamObjectId(req.params.liabilityId, 'liabilityId');
  const data = await getLiabilityWithRepayments(req.params.businessId, liabilityId);
  sendSuccess(res, { message: 'Business liability retrieved successfully', data });
});

export const recordLiabilityRepaymentHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const liabilityId = parseParamObjectId(req.params.liabilityId, 'liabilityId');
    const input = recordLiabilityRepaymentSchema.parse(req.body);
    const data = await recordLiabilityRepayment(
      req.params.businessId,
      liabilityId,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, {
      statusCode: 201,
      message: 'Liability repayment recorded successfully',
      data,
    });
  }
);

export const getLiabilitySummaryHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = periodSummaryQuerySchema.parse(req.query);
  const data = await getLiabilitySummary(req.params.businessId, { currency: query.currency });
  sendSuccess(res, { message: 'Liability summary computed successfully', data });
});

// --- Financial Overview ---
export const getFinancialOverviewHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = periodSummaryQuerySchema.parse(req.query);
  const data = await getFinancialOverview(req.params.businessId, query);
  sendSuccess(res, { message: 'Financial overview computed successfully', data });
});
