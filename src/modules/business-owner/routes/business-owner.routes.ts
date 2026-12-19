import { Router } from 'express';
import { AuthMiddlewareContract } from '../../../core/types';
import {
  getBusinessAuditLogsHandler,
  getBusinessByIdHandler,
  getBusinessCompletionHandler,
  listMyBusinessesHandler,
  registerBusinessHandler,
  updateBusinessHandler,
} from '../controllers/business.controller';
import { createDocumentControllers } from '../controllers/document.controller';
import {
  addRepresentativeHandler,
  getOwnerProfileHandler,
  removeRepresentativeHandler,
  updateRepresentativeHandler,
  upsertOwnerProfileHandler,
} from '../controllers/owner-profile.controller';
import {
  adminReviewBusinessHandler,
  adminVerifyDocumentHandler,
  getVerificationStatusHandler,
  submitForVerificationHandler,
} from '../controllers/verification.controller';
import {
  adjustPostedTransactionHandler,
  createFinancialAccountHandler,
  createLedgerTransactionHandler,
  deactivateFinancialAccountHandler,
  getFinancialAccountHandler,
  getFinancialSummaryHandler,
  getLedgerTransactionHandler,
  getTrialBalanceHandler,
  listFinancialAccountsHandler,
  listLedgerTransactionsHandler,
  postDraftTransactionHandler,
  recordExpenseHandler,
  recordRevenueHandler,
  reversePostedTransactionHandler,
  updateDraftTransactionHandler,
  updateFinancialAccountHandler,
  voidDraftTransactionHandler,
} from '../controllers/financial.controller';
import {
  createExpenseRecordHandler,
  createLiabilityHandler,
  createRevenueRecordHandler,
  depreciateAssetHandler,
  disposeAssetHandler,
  getAssetHandler,
  getAssetSummaryHandler,
  getExpenseRecordHandler,
  getExpenseSummaryHandler,
  getFinancialOverviewHandler,
  getLiabilityHandler,
  getLiabilitySummaryHandler,
  getRevenueRecordHandler,
  getRevenueSummaryHandler,
  listAssetsHandler,
  listExpenseRecordsHandler,
  listLiabilitiesHandler,
  listRevenueRecordsHandler,
  payExpenseHandler,
  recordLiabilityRepaymentHandler,
  registerAssetHandler,
} from '../controllers/phase4-financial.controller';
import {
  closeFinancialPeriodHandler,
  getBalanceSheetStatementHandler,
  getCashFlowStatementHandler,
  getFinancialDashboardHandler,
  getFinancialPeriodStatusHandler,
  getFinancialReconciliationHandler,
  getProfitAndLossStatementHandler,
  listFinancialPeriodsHandler,
  postClosedPeriodAdjustmentHandler,
  reopenFinancialPeriodHandler,
} from '../controllers/phase5-financial.controller';
import {
  approvePurchaseOrderHandler,
  cancelPurchaseOrderHandler,
  createInventoryItemHandler,
  createPurchaseOrderHandler,
  createSupplierHandler,
  getInventoryItemHandler,
  getInventoryValuationReportHandler,
  getLowStockAlertsReportHandler,
  getPurchaseOrderHandler,
  getPurchaseOrderStatusReportHandler,
  getStockSummaryReportHandler,
  getSupplierHandler,
  getSupplierPurchaseSummaryReportHandler,
  listInventoryItemsHandler,
  listPurchaseOrdersHandler,
  listStockMovementsHandler,
  listSuppliersHandler,
  recordGoodsReceiptHandler,
  recordStockMovementHandler,
  recordSupplierPaymentHandler,
  updateDraftPurchaseOrderHandler,
  updateInventoryItemHandler,
  updateSupplierHandler,
} from '../controllers/phase6-industrial.controller';
import {
  addProjectAssignmentHandler,
  addProjectMilestoneHandler,
  approveWorkOrderHandler,
  assignMachineryHandler,
  cancelProductionBatchHandler,
  cancelWorkOrderHandler,
  completeProductionBatchHandler,
  completeWorkOrderHandler,
  consumeBatchMaterialHandler,
  createMachineryHandler,
  createProductionBatchHandler,
  createProductionPlanHandler,
  createProjectHandler,
  createWorkOrderHandler,
  getMachineryHandler,
  getMachineryUtilizationReportHandler,
  getMaintenanceHistoryAndUpcomingReportHandler,
  getMaterialConsumptionVarianceReportHandler,
  getProductionBatchHandler,
  getProductionBatchHistoryReportHandler,
  getProductionEfficiencyReportHandler,
  getProductionPlanHandler,
  getProjectBudgetVsActualReportHandler,
  getProjectHandler,
  getProjectProgressReportHandler,
  getScrapAndWastageReportHandler,
  getWorkOrderAnalysisReportHandler,
  getWorkOrderHandler,
  issueWorkOrderMaterialHandler,
  listMachineryHandler,
  listMaintenanceRecordsHandler,
  listProductionBatchesHandler,
  listProductionPlansHandler,
  listProjectsHandler,
  listWorkOrdersHandler,
  recordMaintenanceHandler,
  recordQualityInspectionHandler,
  recordWorkOrderCostHandler,
  reserveWorkOrderMaterialHandler,
  returnWorkOrderMaterialHandler,
  startProductionBatchHandler,
  startWorkOrderHandler,
  transitionProjectStatusHandler,
  updateMachineryHandler,
  updateProductionPlanStatusHandler,
  updateProductionStageHandler,
  updateProjectHandler,
  updateProjectMilestoneHandler,
} from '../controllers/phase7-operations.controller';
import {
  getBusinessPerformanceAnalyticsHandler,
  getCashFlowAnalyticsHandler,
  getExecutiveDashboardOverviewHandler,
  getExpenseAnalyticsHandler,
  getFinancialAnalyticsHandler,
  getInventoryAnalyticsHandler,
  getOperationsAnalyticsHandler,
  getProductionAnalyticsHandler,
  getProjectsAnalyticsHandler,
  getRevenueAnalyticsHandler,
} from '../controllers/phase8-analytics.controller';
import { createPhase9AiControllers } from '../controllers/phase9-ai.controller';
import { createBusinessRiskAssessmentHandler } from '../controllers/business-risk.controller';
import { createPhase10Controllers } from '../controllers/phase10-reports-notifications.controller';
import {
  cancelFundingRequirementHandler,
  changeFundingRequirementStatusHandler,
  createFundingRequirementHandler,
  getFundingRequirementHandler,
  listFundingRequirementsHandler,
  submitFundingRequirementHandler,
  updateFundingRequirementHandler,
} from '../controllers/funding-requirement.controller';
import {
  getInvestorDisclosureHandler,
  getInvestorDisclosureHistoryHandler,
  updateInvestorDisclosureHandler,
  updateInvestorDocumentDisclosureHandler,
} from '../controllers/investor-disclosure.controller';
import { env } from '../../../config';
import { AiProviderContract } from '../ai/ai-provider.interface';
import { CentralRiskAssessmentAdapter } from '../ai/central-risk-adapter.interface';
import { MasterAiAgentAdapter } from '../ai/master-ai-agent.interface';
import { createConfiguredAiProviderFromEnv } from '../ai/openai-compatible-ai.provider';
import { createAiRateLimitMiddleware } from '../middlewares/ai-rate-limit.middleware';
import { createFailClosedAuthContract } from '../middlewares/auth-integration.middleware';
import { requireBusinessAccess } from '../middlewares/business-ownership.middleware';
import { uploadSingleDocument } from '../middlewares/document-upload.middleware';
import {
  NotificationDeliveryProvider,
  UnconfiguredEmailDeliveryProvider,
} from '../notifications/notification-delivery.interface';
import { DocumentStorageProvider } from '../storage/document-storage.interface';
import { LocalDocumentStorageProvider } from '../storage/local-document-storage';

export interface BusinessOwnerModuleOptions {
  auth?: AuthMiddlewareContract;
  storage?: DocumentStorageProvider;
  aiProvider?: AiProviderContract;
  aiRateLimitMaxPerMinute?: number;
  riskAssessmentAdapter?: CentralRiskAssessmentAdapter;
  masterAiAgent?: MasterAiAgentAdapter;
  emailProvider?: NotificationDeliveryProvider;
}

/**
 * Builds the Business Owner module router using injected auth/RBAC, storage, AI, and email providers.
 */
export function createBusinessOwnerRouter(options: BusinessOwnerModuleOptions = {}): Router {
  const auth = options.auth ?? createFailClosedAuthContract();
  const storage = options.storage ?? new LocalDocumentStorageProvider();
  const aiProvider = options.aiProvider ?? createConfiguredAiProviderFromEnv();
  const emailProvider = options.emailProvider ?? new UnconfiguredEmailDeliveryProvider();
  const aiControllers = createPhase9AiControllers(aiProvider, options.masterAiAgent);
  const businessRiskAssessmentHandler = createBusinessRiskAssessmentHandler(
    options.riskAssessmentAdapter
  );
  const phase10Controllers = createPhase10Controllers({ storage, emailProvider });
  const aiRateLimiter = createAiRateLimitMiddleware(
    options.aiRateLimitMaxPerMinute ?? env.AI_RATE_LIMIT_MAX_PER_MINUTE
  );
  const documentControllers = createDocumentControllers(storage);

  const router = Router();
  router.use(auth.authenticate);

  const ownerOnly = auth.authorizeRoles('business_owner');
  const ownerOrAdmin = auth.authorizeRoles('business_owner', 'admin', 'super_admin');
  const adminOnly = auth.authorizeRoles('admin', 'super_admin');

  // Business Owner Profile & Authorized Representatives
  router.get('/profile', ownerOnly, getOwnerProfileHandler);
  router.put('/profile', ownerOnly, upsertOwnerProfileHandler);
  router.post('/profile/representatives', ownerOnly, addRepresentativeHandler);
  router.patch('/profile/representatives/:representativeId', ownerOnly, updateRepresentativeHandler);
  router.delete('/profile/representatives/:representativeId', ownerOnly, removeRepresentativeHandler);

  // Business Registration & Management
  router.post('/businesses', ownerOnly, registerBusinessHandler);
  router.get('/businesses', ownerOnly, listMyBusinessesHandler);
  router.get(
    '/businesses/:businessId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    getBusinessByIdHandler
  );
  router.patch(
    '/businesses/:businessId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'edit_profile' }),
    updateBusinessHandler
  );
  router.get(
    '/businesses/:businessId/completion',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    getBusinessCompletionHandler
  );
  router.get(
    '/businesses/:businessId/audit-logs',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    getBusinessAuditLogsHandler
  );
  router.get(
    '/businesses/:businessId/investor-disclosure',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    getInvestorDisclosureHandler
  );
  router.get(
    '/businesses/:businessId/investor-disclosure/history',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    getInvestorDisclosureHistoryHandler
  );
  router.patch(
    '/businesses/:businessId/investor-disclosure',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    updateInvestorDisclosureHandler
  );
  router.patch(
    '/businesses/:businessId/documents/:documentId/investor-disclosure',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    updateInvestorDocumentDisclosureHandler
  );
  router.post(
    '/businesses/:businessId/funding-requirements',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    createFundingRequirementHandler
  );
  router.get(
    '/businesses/:businessId/funding-requirements',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    listFundingRequirementsHandler
  );
  router.get(
    '/businesses/:businessId/funding-requirements/:fundingRequirementId',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    getFundingRequirementHandler
  );
  router.patch(
    '/businesses/:businessId/funding-requirements/:fundingRequirementId',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    updateFundingRequirementHandler
  );
  router.post(
    '/businesses/:businessId/funding-requirements/:fundingRequirementId/submit',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    submitFundingRequirementHandler
  );
  router.post(
    '/businesses/:businessId/funding-requirements/:fundingRequirementId/cancel',
    ownerOnly,
    requireBusinessAccess({ primaryOwnerOnly: true }),
    cancelFundingRequirementHandler
  );
  router.patch(
    '/businesses/:businessId/funding-requirements/:fundingRequirementId/status',
    adminOnly,
    requireBusinessAccess({ allowAdmin: true }),
    changeFundingRequirementStatusHandler
  );

  // Document Management
  router.post(
    '/businesses/:businessId/documents',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_documents' }),
    uploadSingleDocument,
    documentControllers.uploadDocumentHandler
  );
  router.get(
    '/businesses/:businessId/documents',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    documentControllers.listDocumentsHandler
  );
  router.get(
    '/businesses/:businessId/documents/versions',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    documentControllers.listDocumentVersionsHandler
  );
  router.get(
    '/businesses/:businessId/documents/:documentId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    documentControllers.getDocumentMetadataHandler
  );
  router.get(
    '/businesses/:businessId/documents/:documentId/download',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    documentControllers.downloadDocumentHandler
  );
  router.delete(
    '/businesses/:businessId/documents/:documentId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_documents' }),
    documentControllers.deleteDocumentHandler
  );

  // Verification Workflow
  router.get(
    '/businesses/:businessId/verification',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    getVerificationStatusHandler
  );
  router.post(
    '/businesses/:businessId/verification/submit',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'submit_verification' }),
    submitForVerificationHandler
  );
  router.patch(
    '/businesses/:businessId/verification/review',
    adminOnly,
    adminReviewBusinessHandler
  );
  router.patch(
    '/businesses/:businessId/documents/:documentId/verify',
    adminOnly,
    adminVerifyDocumentHandler
  );

  // Financial Accounts & Chart of Accounts
  router.post(
    '/businesses/:businessId/financial-accounts',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    createFinancialAccountHandler
  );
  router.get(
    '/businesses/:businessId/financial-accounts',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listFinancialAccountsHandler
  );
  router.get(
    '/businesses/:businessId/financial-accounts/:accountId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialAccountHandler
  );
  router.patch(
    '/businesses/:businessId/financial-accounts/:accountId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    updateFinancialAccountHandler
  );
  router.delete(
    '/businesses/:businessId/financial-accounts/:accountId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    deactivateFinancialAccountHandler
  );

  // Ledger Transactions, Revenue & Expense Recording, Reversals & Adjustments
  router.post(
    '/businesses/:businessId/ledger/transactions',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    createLedgerTransactionHandler
  );
  router.post(
    '/businesses/:businessId/ledger/revenue',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    recordRevenueHandler
  );
  router.post(
    '/businesses/:businessId/ledger/expenses',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    recordExpenseHandler
  );
  router.get(
    '/businesses/:businessId/ledger/transactions',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listLedgerTransactionsHandler
  );
  router.get(
    '/businesses/:businessId/ledger/transactions/:transactionId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getLedgerTransactionHandler
  );
  router.patch(
    '/businesses/:businessId/ledger/transactions/:transactionId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    updateDraftTransactionHandler
  );
  router.post(
    '/businesses/:businessId/ledger/transactions/:transactionId/post',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    postDraftTransactionHandler
  );
  router.post(
    '/businesses/:businessId/ledger/transactions/:transactionId/void',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    voidDraftTransactionHandler
  );
  router.post(
    '/businesses/:businessId/ledger/transactions/:transactionId/reverse',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    reversePostedTransactionHandler
  );
  router.post(
    '/businesses/:businessId/ledger/transactions/:transactionId/adjust',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    adjustPostedTransactionHandler
  );

  // Financial Reports (Trial Balance & Profit vs Cash Flow Summary)
  router.get(
    '/businesses/:businessId/financials/trial-balance',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getTrialBalanceHandler
  );
  router.get(
    '/businesses/:businessId/financials/summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialSummaryHandler
  );
  router.get(
    '/businesses/:businessId/financials/overview',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialOverviewHandler
  );

  // Phase 4: Revenue Management
  router.post(
    '/businesses/:businessId/revenues',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    createRevenueRecordHandler
  );
  router.get(
    '/businesses/:businessId/revenues/summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getRevenueSummaryHandler
  );
  router.get(
    '/businesses/:businessId/revenues',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listRevenueRecordsHandler
  );
  router.get(
    '/businesses/:businessId/revenues/:revenueId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getRevenueRecordHandler
  );

  // Phase 4: Expense Management
  router.post(
    '/businesses/:businessId/expenses',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    createExpenseRecordHandler
  );
  router.get(
    '/businesses/:businessId/expenses/summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getExpenseSummaryHandler
  );
  router.get(
    '/businesses/:businessId/expenses',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listExpenseRecordsHandler
  );
  router.get(
    '/businesses/:businessId/expenses/:expenseId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getExpenseRecordHandler
  );
  router.post(
    '/businesses/:businessId/expenses/:expenseId/pay',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    payExpenseHandler
  );

  // Phase 4: Asset Management & Depreciation
  router.post(
    '/businesses/:businessId/assets',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    registerAssetHandler
  );
  router.get(
    '/businesses/:businessId/assets/summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getAssetSummaryHandler
  );
  router.get(
    '/businesses/:businessId/assets',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listAssetsHandler
  );
  router.get(
    '/businesses/:businessId/assets/:assetId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getAssetHandler
  );
  router.post(
    '/businesses/:businessId/assets/:assetId/depreciate',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    depreciateAssetHandler
  );
  router.post(
    '/businesses/:businessId/assets/:assetId/dispose',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    disposeAssetHandler
  );

  // Phase 4: Liability Management & Repayments
  router.post(
    '/businesses/:businessId/liabilities',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    createLiabilityHandler
  );
  router.get(
    '/businesses/:businessId/liabilities/summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getLiabilitySummaryHandler
  );
  router.get(
    '/businesses/:businessId/liabilities',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listLiabilitiesHandler
  );
  router.get(
    '/businesses/:businessId/liabilities/:liabilityId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getLiabilityHandler
  );
  router.post(
    '/businesses/:businessId/liabilities/:liabilityId/repayments',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    recordLiabilityRepaymentHandler
  );

  // Phase 5: Financial Statements, Reconciliation, Dashboard & Period Closing
  router.get(
    '/businesses/:businessId/financials/statements/profit-and-loss',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getProfitAndLossStatementHandler
  );
  router.get(
    '/businesses/:businessId/financials/statements/balance-sheet',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getBalanceSheetStatementHandler
  );
  router.get(
    '/businesses/:businessId/financials/statements/cash-flow',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getCashFlowStatementHandler
  );
  router.get(
    '/businesses/:businessId/financials/reconciliation',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialReconciliationHandler
  );
  router.get(
    '/businesses/:businessId/financials/dashboard',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialDashboardHandler
  );
  router.get(
    '/businesses/:businessId/financial-periods',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    listFinancialPeriodsHandler
  );
  router.get(
    '/businesses/:businessId/financial-periods/:financialYear',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialPeriodStatusHandler
  );
  router.post(
    '/businesses/:businessId/financial-periods/:financialYear/close',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'manage_financials' }),
    closeFinancialPeriodHandler
  );
  router.post(
    '/businesses/:businessId/financial-periods/:financialYear/reopen',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'manage_financials' }),
    reopenFinancialPeriodHandler
  );
  router.post(
    '/businesses/:businessId/financial-periods/:financialYear/adjustments',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'manage_financials' }),
    postClosedPeriodAdjustmentHandler
  );

  // Phase 6: Industrial Inventory, Materials, Suppliers, Purchase Orders & Reports
  router.get(
    '/businesses/:businessId/inventory/reports/stock-summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getStockSummaryReportHandler
  );
  router.get(
    '/businesses/:businessId/inventory/reports/low-stock',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getLowStockAlertsReportHandler
  );
  router.get(
    '/businesses/:businessId/inventory/reports/valuation',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getInventoryValuationReportHandler
  );
  router.post(
    '/businesses/:businessId/inventory/items',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createInventoryItemHandler
  );
  router.get(
    '/businesses/:businessId/inventory/items',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listInventoryItemsHandler
  );
  router.get(
    '/businesses/:businessId/inventory/items/:itemId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getInventoryItemHandler
  );
  router.patch(
    '/businesses/:businessId/inventory/items/:itemId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateInventoryItemHandler
  );
  router.post(
    '/businesses/:businessId/inventory/items/:itemId/movements',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    recordStockMovementHandler
  );
  router.get(
    '/businesses/:businessId/inventory/movements',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listStockMovementsHandler
  );

  router.get(
    '/businesses/:businessId/suppliers/reports/purchase-summary',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getSupplierPurchaseSummaryReportHandler
  );
  router.post(
    '/businesses/:businessId/suppliers',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createSupplierHandler
  );
  router.get(
    '/businesses/:businessId/suppliers',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listSuppliersHandler
  );
  router.get(
    '/businesses/:businessId/suppliers/:supplierId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getSupplierHandler
  );
  router.patch(
    '/businesses/:businessId/suppliers/:supplierId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateSupplierHandler
  );

  router.get(
    '/businesses/:businessId/purchase-orders/reports/status',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getPurchaseOrderStatusReportHandler
  );
  router.post(
    '/businesses/:businessId/purchase-orders',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createPurchaseOrderHandler
  );
  router.get(
    '/businesses/:businessId/purchase-orders',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listPurchaseOrdersHandler
  );
  router.get(
    '/businesses/:businessId/purchase-orders/:poId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getPurchaseOrderHandler
  );
  router.patch(
    '/businesses/:businessId/purchase-orders/:poId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateDraftPurchaseOrderHandler
  );
  router.post(
    '/businesses/:businessId/purchase-orders/:poId/approve',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    approvePurchaseOrderHandler
  );
  router.post(
    '/businesses/:businessId/purchase-orders/:poId/cancel',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    cancelPurchaseOrderHandler
  );
  router.post(
    '/businesses/:businessId/purchase-orders/:poId/receipts',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    recordGoodsReceiptHandler
  );
  router.post(
    '/businesses/:businessId/purchase-orders/:poId/payments',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    recordSupplierPaymentHandler
  );

  // Phase 7: Projects, Work Orders, Machinery, Production & Analytics
  router.get(
    '/businesses/:businessId/operations/reports/material-variance',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getMaterialConsumptionVarianceReportHandler
  );

  // Projects
  router.get(
    '/businesses/:businessId/projects/reports/progress',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProjectProgressReportHandler
  );
  router.get(
    '/businesses/:businessId/projects/reports/budget-vs-actual',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProjectBudgetVsActualReportHandler
  );
  router.post(
    '/businesses/:businessId/projects',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createProjectHandler
  );
  router.get(
    '/businesses/:businessId/projects',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listProjectsHandler
  );
  router.get(
    '/businesses/:businessId/projects/:projectId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProjectHandler
  );
  router.patch(
    '/businesses/:businessId/projects/:projectId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateProjectHandler
  );
  router.post(
    '/businesses/:businessId/projects/:projectId/status',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    transitionProjectStatusHandler
  );
  router.post(
    '/businesses/:businessId/projects/:projectId/milestones',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    addProjectMilestoneHandler
  );
  router.patch(
    '/businesses/:businessId/projects/:projectId/milestones/:milestoneId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateProjectMilestoneHandler
  );
  router.post(
    '/businesses/:businessId/projects/:projectId/assignments',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    addProjectAssignmentHandler
  );

  // Work Orders
  router.get(
    '/businesses/:businessId/work-orders/reports/analysis',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getWorkOrderAnalysisReportHandler
  );
  router.post(
    '/businesses/:businessId/work-orders',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createWorkOrderHandler
  );
  router.get(
    '/businesses/:businessId/work-orders',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listWorkOrdersHandler
  );
  router.get(
    '/businesses/:businessId/work-orders/:workOrderId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getWorkOrderHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/approve',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    approveWorkOrderHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/start',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    startWorkOrderHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/complete',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    completeWorkOrderHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/cancel',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    cancelWorkOrderHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/materials/reserve',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    reserveWorkOrderMaterialHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/materials/issue',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    issueWorkOrderMaterialHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/materials/return',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    returnWorkOrderMaterialHandler
  );
  router.post(
    '/businesses/:businessId/work-orders/:workOrderId/costs',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    recordWorkOrderCostHandler
  );

  // Machinery & Equipment
  router.get(
    '/businesses/:businessId/machinery/reports/utilization',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getMachineryUtilizationReportHandler
  );
  router.get(
    '/businesses/:businessId/machinery/reports/maintenance',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getMaintenanceHistoryAndUpcomingReportHandler
  );
  router.post(
    '/businesses/:businessId/machinery',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createMachineryHandler
  );
  router.get(
    '/businesses/:businessId/machinery',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listMachineryHandler
  );
  router.get(
    '/businesses/:businessId/machinery/:machineryId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getMachineryHandler
  );
  router.patch(
    '/businesses/:businessId/machinery/:machineryId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateMachineryHandler
  );
  router.post(
    '/businesses/:businessId/machinery/:machineryId/assign',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    assignMachineryHandler
  );
  router.post(
    '/businesses/:businessId/machinery/:machineryId/maintenance',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    recordMaintenanceHandler
  );
  router.get(
    '/businesses/:businessId/machinery/:machineryId/maintenance',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listMaintenanceRecordsHandler
  );

  // Production Plans & Batches
  router.get(
    '/businesses/:businessId/production/reports/efficiency',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProductionEfficiencyReportHandler
  );
  router.get(
    '/businesses/:businessId/production/reports/scrap-analysis',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getScrapAndWastageReportHandler
  );
  router.get(
    '/businesses/:businessId/production/reports/batch-history',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProductionBatchHistoryReportHandler
  );
  router.post(
    '/businesses/:businessId/production/plans',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createProductionPlanHandler
  );
  router.get(
    '/businesses/:businessId/production/plans',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listProductionPlansHandler
  );
  router.get(
    '/businesses/:businessId/production/plans/:planId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProductionPlanHandler
  );
  router.post(
    '/businesses/:businessId/production/plans/:planId/status',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateProductionPlanStatusHandler
  );
  router.post(
    '/businesses/:businessId/production/batches',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    createProductionBatchHandler
  );
  router.get(
    '/businesses/:businessId/production/batches',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    listProductionBatchesHandler
  );
  router.get(
    '/businesses/:businessId/production/batches/:batchId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProductionBatchHandler
  );
  router.post(
    '/businesses/:businessId/production/batches/:batchId/start',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    startProductionBatchHandler
  );
  router.patch(
    '/businesses/:businessId/production/batches/:batchId/stages/:stageId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    updateProductionStageHandler
  );
  router.post(
    '/businesses/:businessId/production/batches/:batchId/materials/consume',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    consumeBatchMaterialHandler
  );
  router.post(
    '/businesses/:businessId/production/batches/:batchId/quality-inspection',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    recordQualityInspectionHandler
  );
  router.post(
    '/businesses/:businessId/production/batches/:batchId/complete',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    completeProductionBatchHandler
  );
  router.post(
    '/businesses/:businessId/production/batches/:batchId/cancel',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_operations' }),
    cancelProductionBatchHandler
  );

  // Phase 8: Business Intelligence, Executive Dashboard & Chart APIs
  router.get(
    '/businesses/:businessId/dashboard/overview',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getExecutiveDashboardOverviewHandler
  );
  router.get(
    '/businesses/:businessId/analytics/financial',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getFinancialAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/revenue',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getRevenueAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/expenses',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getExpenseAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/cash-flow',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getCashFlowAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/inventory',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getInventoryAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/operations',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getOperationsAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/production',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProductionAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/projects',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_operations' }),
    getProjectsAnalyticsHandler
  );
  router.get(
    '/businesses/:businessId/analytics/performance',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    getBusinessPerformanceAnalyticsHandler
  );

  // Phase 9: AI Business Analyst, Insights & Root-Cause Analysis (Read-Only, Rate-Limited)
  router.post(
    '/businesses/:businessId/ai/chat',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiRateLimiter,
    aiControllers.chatWithAiAnalystHandler
  );
  router.get(
    '/businesses/:businessId/ai/conversations',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiControllers.listAiConversationsHandler
  );
  router.get(
    '/businesses/:businessId/ai/conversations/:conversationId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiControllers.getAiConversationHandler
  );
  router.delete(
    '/businesses/:businessId/ai/conversations/:conversationId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiControllers.deleteAiConversationHandler
  );
  router.get(
    '/businesses/:businessId/ai/insights',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiRateLimiter,
    aiControllers.getAiInsightsHandler
  );
  router.post(
    '/businesses/:businessId/ai/root-cause-analysis',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiRateLimiter,
    aiControllers.runRootCauseAnalysisHandler
  );
  router.post(
    '/businesses/:businessId/ai/financial-risk-assessment',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    aiRateLimiter,
    businessRiskAssessmentHandler
  );

  // Phase 10: PDF Reports, Notifications, Preferences & Scheduled Reminders
  router.post(
    '/businesses/:businessId/reports/generate',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    phase10Controllers.generateReportHandler
  );
  router.post(
    '/businesses/:businessId/reports/cleanup-expired',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'manage_financials' }),
    phase10Controllers.cleanupExpiredReportsHandler
  );
  router.get(
    '/businesses/:businessId/reports',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    phase10Controllers.listReportsHandler
  );
  router.get(
    '/businesses/:businessId/reports/:reportId',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    phase10Controllers.getReportMetadataHandler
  );
  router.get(
    '/businesses/:businessId/reports/:reportId/download',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    phase10Controllers.downloadReportHandler
  );
  router.delete(
    '/businesses/:businessId/reports/:reportId',
    ownerOnly,
    requireBusinessAccess({ allowAdmin: false, requiredRepPermission: 'manage_financials' }),
    phase10Controllers.deleteReportHandler
  );

  router.get(
    '/businesses/:businessId/notifications/preferences',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    phase10Controllers.getNotificationPreferencesHandler
  );
  router.patch(
    '/businesses/:businessId/notifications/preferences',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    phase10Controllers.updateNotificationPreferencesHandler
  );
  router.post(
    '/businesses/:businessId/notifications/read-all',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    phase10Controllers.markAllNotificationsReadHandler
  );
  router.post(
    '/businesses/:businessId/notifications',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'manage_operations' }),
    phase10Controllers.createNotificationHandler
  );
  router.get(
    '/businesses/:businessId/notifications',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    phase10Controllers.listNotificationsHandler
  );
  router.patch(
    '/businesses/:businessId/notifications/:notificationId/read',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view' }),
    phase10Controllers.markNotificationReadHandler
  );

  router.post(
    '/businesses/:businessId/reminders/run',
    ownerOrAdmin,
    requireBusinessAccess({ allowAdmin: true, requiredRepPermission: 'view_financials' }),
    phase10Controllers.runBusinessRemindersHandler
  );

  return router;
}
