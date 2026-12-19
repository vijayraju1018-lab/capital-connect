import { Request, Response } from 'express';
import { UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import { getFinancialDashboard } from '../services/financial-dashboard.service';
import {
  closeFinancialPeriod,
  getFinancialPeriodStatus,
  listFinancialPeriods,
  postClosedPeriodAdjustment,
  reopenFinancialPeriod,
} from '../services/financial-period.service';
import { runFinancialReconciliation } from '../services/financial-reconciliation.service';
import {
  getBalanceSheetStatement,
  getCashFlowStatement,
  getProfitAndLossStatement,
} from '../services/financial-statements.service';
import {
  balanceSheetQuerySchema,
  closeFinancialPeriodSchema,
  closedPeriodAdjustmentSchema,
  dashboardQuerySchema,
  financialYearStringSchema,
  reopenFinancialPeriodSchema,
  statementPeriodQuerySchema,
} from '../validators/phase5-financial.validators';

export const getProfitAndLossStatementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = statementPeriodQuerySchema.parse(req.query);
    const data = await getProfitAndLossStatement(req.params.businessId, query);
    sendSuccess(res, { message: 'Profit & Loss statement generated successfully', data });
  }
);

export const getBalanceSheetStatementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = balanceSheetQuerySchema.parse(req.query);
    const data = await getBalanceSheetStatement(req.params.businessId, query);
    sendSuccess(res, { message: 'Balance Sheet statement generated successfully', data });
  }
);

export const getCashFlowStatementHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = statementPeriodQuerySchema.parse(req.query);
  const data = await getCashFlowStatement(req.params.businessId, query);
  sendSuccess(res, { message: 'Cash Flow statement generated successfully', data });
});

export const getFinancialReconciliationHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = statementPeriodQuerySchema.parse(req.query);
    const data = await runFinancialReconciliation(req.params.businessId, query);
    sendSuccess(res, { message: 'Financial reconciliation completed', data });
  }
);

export const getFinancialDashboardHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = dashboardQuerySchema.parse(req.query);
  const data = await getFinancialDashboard(req.params.businessId, query);
  sendSuccess(res, { message: 'Financial dashboard generated successfully', data });
});

export const listFinancialPeriodsHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await listFinancialPeriods(req.params.businessId);
  sendSuccess(res, { message: 'Financial periods retrieved successfully', data });
});

export const getFinancialPeriodStatusHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const fy = financialYearStringSchema.parse(req.params.financialYear);
    const data = await getFinancialPeriodStatus(req.params.businessId, fy);
    sendSuccess(res, { message: 'Financial period status retrieved successfully', data });
  }
);

export const closeFinancialPeriodHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const fy = financialYearStringSchema.parse(req.params.financialYear);
  const input = closeFinancialPeriodSchema.parse(req.body);
  const data = await closeFinancialPeriod(
    req.params.businessId,
    fy,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: `Financial period ${fy} closed successfully`, data });
});

export const reopenFinancialPeriodHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  const fy = financialYearStringSchema.parse(req.params.financialYear);
  const input = reopenFinancialPeriodSchema.parse(req.body);
  const data = await reopenFinancialPeriod(
    req.params.businessId,
    fy,
    input,
    req.user,
    req.requestId
  );
  sendSuccess(res, { message: `Financial period ${fy} reopened successfully`, data });
});

export const postClosedPeriodAdjustmentHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const fy = financialYearStringSchema.parse(req.params.financialYear);
    const input = closedPeriodAdjustmentSchema.parse(req.body);
    const data = await postClosedPeriodAdjustment(
      req.params.businessId,
      fy,
      input,
      req.user,
      req.requestId
    );
    sendSuccess(res, {
      statusCode: 201,
      message: `Closed period adjustment posted for ${fy}`,
      data,
    });
  }
);
