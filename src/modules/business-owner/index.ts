import {
  AuthenticatedUser,
  BusinessFinancialSummaryContract,
  CurrencyCode,
} from '../../core/types';
import {
  getDiscoverableBusinessSummary,
  getInvestorFinancialSummary,
  listInvestorApprovedDocuments,
  readInvestorApprovedDocument,
} from './services/investor-integration.service';
import { listInvestorOpenFundingRequirements } from './services/funding-requirement.service';

export { createBusinessOwnerRouter } from './routes/business-owner.routes';
export type { BusinessOwnerModuleOptions } from './routes/business-owner.routes';

export type {
  DocumentStorageProvider,
  SaveDocumentInput,
  StoredDocumentResult,
} from './storage/document-storage.interface';
export { LocalDocumentStorageProvider } from './storage/local-document-storage';

export type {
  AiProviderName,
  AiChatMessage,
  AiCompletionRequest,
  AiCompletionResponse,
  AiProviderContract,
} from './ai/ai-provider.interface';
export type {
  CentralRiskAssessmentAdapter,
  FinancialRiskAssessmentRequest,
  FinancialRiskMetric,
  FinancialRiskMetricAvailability,
  FinancialRiskMetricBasis,
  FinancialRiskDataSource,
  NormalizedCentralRiskAssessment,
} from './ai/central-risk-adapter.interface';
export type {
  MasterAiAgentAdapter,
  MasterAiFinancialAnalysisRequest,
} from './ai/master-ai-agent.interface';
export {
  GeminiAiProvider,
} from './ai/gemini-ai.provider';
export type {
  GeminiAiProviderConfig,
  GeminiModelsClient,
} from './ai/gemini-ai.provider';
export {
  OpenAiCompatibleAiProvider,
  UnconfiguredAiProvider,
  createConfiguredAiProviderFromEnv,
} from './ai/openai-compatible-ai.provider';
export {
  ROOT_CAUSE_CATEGORIES,
  AI_CONTEXT_DOMAINS,
} from './validators/phase9-ai.validators';
export type {
  RootCauseCategory,
  AiContextDomain,
} from './validators/phase9-ai.validators';
export type {
  EmailDeliveryRequest,
  EmailDeliveryResult,
  NotificationDeliveryProvider,
} from './notifications/notification-delivery.interface';
export { UnconfiguredEmailDeliveryProvider } from './notifications/notification-delivery.interface';
export { renderStructuredReportPdf } from './utils/pdf-renderer.util';
export type {
  PdfKeyValueItem,
  PdfTableBlock,
  PdfSection,
  StructuredPdfDocument,
} from './utils/pdf-renderer.util';
export {
  REPORT_CATEGORIES,
  PDF_REPORT_TYPES,
  REPORT_CATEGORY_BY_TYPE,
  REPORT_STATUSES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_SEVERITIES,
  EMAIL_DELIVERY_STATUSES,
  REMINDER_WORKFLOW_TYPES,
} from './constants/phase10-reports-notifications.constants';
export type {
  ReportCategory,
  PdfReportType,
  ReportStatus,
  NotificationCategory,
  NotificationSeverity,
  EmailDeliveryStatus,
  ReminderWorkflowType,
} from './constants/phase10-reports-notifications.constants';

export {
  FUNDING_REQUIREMENT_STATUSES,
  OWNER_FUNDING_TRANSITIONS,
  ADMIN_FUNDING_TRANSITIONS,
} from './constants/funding.constants';
export type { FundingRequirementStatus } from './constants/funding.constants';

export {
  BUSINESS_CATEGORIES,
  BUSINESS_TYPES,
  OWNERSHIP_STRUCTURES,
  VERIFICATION_STATUSES,
  DOCUMENT_TYPES,
  DOCUMENT_VERIFICATION_STATUSES,
  REPRESENTATIVE_PERMISSIONS,
  ALLOWED_DOCUMENT_MIME_TYPES,
  MANDATORY_DOCUMENTS_BY_STRUCTURE,
  INVESTOR_DISCLOSABLE_DOCUMENT_TYPES,
} from './constants/business.constants';

export {
  calculateWorkingCapitalBalances,
  getWorkingCapitalBalances,
} from './services/financial-intelligence.service';
export type {
  WorkingCapitalAccountInput,
  WorkingCapitalAmountDto,
  WorkingCapitalBalancesDto,
  WorkingCapitalLineInput,
  WorkingCapitalTransactionInput,
} from './services/financial-intelligence.service';
export type {
  BusinessCategory,
  BusinessType,
  OwnershipStructure,
  VerificationStatus,
  DocumentType,
  DocumentVerificationStatus,
  RepresentativePermission,
  AllowedDocumentMimeType,
} from './constants/business.constants';

export {
  BusinessModel,
  BusinessOwnerProfileModel,
  BusinessDocumentRecordModel,
  BusinessAuditLogModel,
  FundingRequirementModel,
  FinancialAccountModel,
  LedgerTransactionModel,
  RevenueRecordModel,
  ExpenseRecordModel,
  BusinessAssetModel,
  AssetDepreciationRecordModel,
  BusinessLiabilityModel,
  LiabilityRepaymentModel,
  FinancialPeriodModel,
  FINANCIAL_PERIOD_STATUSES,
  InventoryItemModel,
  StockMovementModel,
  SupplierModel,
  PurchaseOrderModel,
  GoodsReceiptModel,
  SupplierPaymentModel,
  ProjectModel,
  WorkOrderModel,
  MachineryModel,
  MaintenanceRecordModel,
  ProductionPlanModel,
  ProductionBatchModel,
  AiConversationModel,
  GeneratedReportModel,
  NotificationModel,
  NotificationPreferenceModel,
} from './models';

export {
  INVENTORY_ITEM_TYPES,
  INVENTORY_CATEGORIES,
  UNITS_OF_MEASURE,
  INVENTORY_ITEM_STATUSES,
  STOCK_MOVEMENT_TYPES,
  SUPPLIER_STATUSES,
  PAYMENT_TERM_TYPES,
  PURCHASE_ORDER_STATUSES,
  INVENTORY_VALUATION_METHODS,
} from './constants/industrial.constants';
export {
  PROJECT_STATUSES,
  PROJECT_ALLOWED_TRANSITIONS,
  MILESTONE_STATUSES,
  WORK_ORDER_PRIORITIES,
  WORK_ORDER_STATUSES,
  WORK_ORDER_ALLOWED_TRANSITIONS,
  WORK_ORDER_COST_TYPES,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_STATUSES,
  MAINTENANCE_TYPES,
  PRODUCTION_PLAN_STATUSES,
  PRODUCTION_BATCH_STATUSES,
  PRODUCTION_BATCH_ALLOWED_TRANSITIONS,
  PRODUCTION_STAGE_STATUSES,
  QUALITY_INSPECTION_STATUSES,
} from './constants/phase7-operations.constants';
export type {
  ProjectStatus,
  MilestoneStatus,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderCostType,
  EquipmentCategory,
  EquipmentStatus,
  MaintenanceType,
  ProductionPlanStatus,
  ProductionBatchStatus,
  ProductionStageStatus,
  QualityInspectionStatus,
} from './constants/phase7-operations.constants';
export type {
  InventoryItemType,
  InventoryCategory,
  UnitOfMeasure,
  InventoryItemStatus,
  StockMovementType,
  SupplierStatus,
  PaymentTermType,
  PurchaseOrderStatus,
  InventoryValuationMethod,
} from './constants/industrial.constants';

export {
  parseFinancialYear,
  getFinancialYearForDate,
  getFinancialYearQuarterForDate,
  getFinancialYearQuarterRange,
  getFinancialYearMonths,
  resolveReportingPeriod,
} from './utils/financial-year.util';
export {
  CHART_TYPES,
  resolveBiPeriod,
  getComparablePriorPeriod,
  computePeriodComparison,
  buildChartPayload,
} from './utils/chart-response.util';
export type {
  ChartType,
  ChartPayloadDto,
  ChartSeriesDataset,
  PeriodComparisonDto,
  ChartMetadataDto,
  BiReportingPeriodDto,
  ResolvedBiPeriod,
  ComparablePriorPeriod,
} from './utils/chart-response.util';

export {
  ACCOUNT_TYPES,
  ACCOUNT_SIDES,
  ACCOUNT_NORMAL_BALANCE,
  ACCOUNT_SUB_TYPES,
  CASH_EQUIVALENT_SUB_TYPES,
  LEDGER_ENTRY_TYPES,
  TRANSACTION_STATUSES,
  PAYMENT_METHODS,
  REVENUE_CATEGORIES,
  EXPENSE_CATEGORIES,
  TRANSACTION_CATEGORIES,
  REVENUE_SOURCES,
  EXPENSE_PAYMENT_STATUSES,
  RECURRENCE_FREQUENCIES,
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  DEPRECIATION_METHODS,
  LIABILITY_TYPES,
  LIABILITY_STATUSES,
  SUMMARY_GROUP_BY,
} from './constants/financial.constants';
export type {
  AccountType,
  AccountSide,
  AccountSubType,
  LedgerEntryType,
  TransactionStatus,
  PaymentMethod,
  RevenueCategory,
  ExpenseCategory,
  TransactionCategory,
  RevenueSource,
  ExpensePaymentStatus,
  RecurrenceFrequency,
  AssetCategory,
  AssetStatus,
  DepreciationMethod,
  LiabilityType,
  LiabilityStatus,
  SummaryGroupBy,
} from './constants/financial.constants';

/**
 * Read-only query helpers exposed for cross-module integration (e.g., Investor discovery).
 */
export const businessReadService = {
  async getApprovedBusinessSummary(businessId: string) {
    return getDiscoverableBusinessSummary(businessId);
  },
};

/**
 * Read-only financial summary contract exposed for Vijay Raju's Investor Backend.
 * Strictly restricted to approved businesses.
 */
export const businessFinancialReadService = {
  async getApprovedBusinessFinancialSummary(
    businessId: string,
    actor: AuthenticatedUser,
    options: { currency?: CurrencyCode; fromDate?: Date; toDate?: Date } = {}
  ): Promise<BusinessFinancialSummaryContract> {
    return getInvestorFinancialSummary({
      businessId,
      actor,
      options,
    });
  },
};

export const businessInvestorReadService = {
  listApprovedDocuments: listInvestorApprovedDocuments,
  readApprovedDocument: readInvestorApprovedDocument,
  listOpenFundingRequirements: listInvestorOpenFundingRequirements,
};

export type {
  InvestorBusinessProfileDto,
  OwnerInvestorDisclosureDto,
  InvestorDocumentMetadataDto,
  InvestorDocumentContentDto,
  InvestorDisclosureHistoryEntryDto,
} from './services/investor-integration.service';
export type {
  FundingRequirementDto,
  InvestorFundingRequirementDto,
} from './services/funding-requirement.service';
