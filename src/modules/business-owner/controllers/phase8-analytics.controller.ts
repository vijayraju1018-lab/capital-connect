import { Request, Response } from 'express';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import {
  getCashFlowAnalytics,
  getExecutiveDashboardOverview,
  getExpenseAnalytics,
  getFinancialAnalytics,
  getRevenueAnalytics,
} from '../services/bi-financial-analytics.service';
import {
  getInventoryAnalytics,
  getOperationsAnalytics,
  getProductionAnalytics,
  getProjectsAnalytics,
} from '../services/bi-industrial-analytics.service';
import { getBusinessPerformanceAnalytics } from '../services/bi-performance-analytics.service';
import {
  cashFlowAnalyticsQuerySchema,
  dashboardOverviewQuerySchema,
  expenseAnalyticsQuerySchema,
  financialAnalyticsQuerySchema,
  inventoryAnalyticsQuerySchema,
  operationsAnalyticsQuerySchema,
  performanceAnalyticsQuerySchema,
  productionAnalyticsQuerySchema,
  projectsAnalyticsQuerySchema,
  revenueAnalyticsQuerySchema,
} from '../validators/phase8-analytics.validators';

export const getExecutiveDashboardOverviewHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = dashboardOverviewQuerySchema.parse(req.query);
    const data = await getExecutiveDashboardOverview(req.params.businessId, query);
    sendSuccess(res, { message: 'Executive dashboard overview retrieved', data });
  }
);

export const getFinancialAnalyticsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = financialAnalyticsQuerySchema.parse(req.query);
  const data = await getFinancialAnalytics(req.params.businessId, query);
  sendSuccess(res, { message: 'Financial analytics retrieved', data });
});

export const getRevenueAnalyticsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = revenueAnalyticsQuerySchema.parse(req.query);
  const data = await getRevenueAnalytics(req.params.businessId, query);
  sendSuccess(res, { message: 'Revenue analytics retrieved', data });
});

export const getExpenseAnalyticsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = expenseAnalyticsQuerySchema.parse(req.query);
  const data = await getExpenseAnalytics(req.params.businessId, query);
  sendSuccess(res, { message: 'Expense analytics retrieved', data });
});

export const getCashFlowAnalyticsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = cashFlowAnalyticsQuerySchema.parse(req.query);
  const data = await getCashFlowAnalytics(req.params.businessId, query);
  sendSuccess(res, { message: 'Cash flow analytics retrieved', data });
});

export const getInventoryAnalyticsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = inventoryAnalyticsQuerySchema.parse(req.query);
  const data = await getInventoryAnalytics(req.params.businessId, query);
  sendSuccess(res, { message: 'Inventory analytics retrieved', data });
});

export const getOperationsAnalyticsHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = operationsAnalyticsQuerySchema.parse(req.query);
    const data = await getOperationsAnalytics(req.params.businessId, query);
    sendSuccess(res, { message: 'Operations analytics retrieved', data });
  }
);

export const getProductionAnalyticsHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = productionAnalyticsQuerySchema.parse(req.query);
    const data = await getProductionAnalytics(req.params.businessId, query);
    sendSuccess(res, { message: 'Production analytics retrieved', data });
  }
);

export const getProjectsAnalyticsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = projectsAnalyticsQuerySchema.parse(req.query);
  const data = await getProjectsAnalytics(req.params.businessId, query);
  sendSuccess(res, { message: 'Projects analytics retrieved', data });
});

export const getBusinessPerformanceAnalyticsHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = performanceAnalyticsQuerySchema.parse(req.query);
    const data = await getBusinessPerformanceAnalytics(req.params.businessId, query);
    sendSuccess(res, { message: 'Business performance analytics retrieved', data });
  }
);
