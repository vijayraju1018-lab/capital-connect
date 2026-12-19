export const REPORT_CATEGORIES = ['financial', 'operations', 'ai'] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const PDF_REPORT_TYPES = [
  // Financial
  'profit_and_loss',
  'balance_sheet',
  'cash_flow',
  'financial_year_summary',
  'revenue_report',
  'expense_report',
  'financial_reconciliation',
  // Business Operations
  'inventory_summary',
  'inventory_valuation',
  'stock_movement',
  'supplier_purchase_summary',
  'purchase_order_summary',
  'project_progress',
  'work_order_summary',
  'production_report',
  'machinery_maintenance',
  // AI
  'ai_business_insights',
  'ai_root_cause_analysis',
] as const;

export type PdfReportType = (typeof PDF_REPORT_TYPES)[number];

export const REPORT_CATEGORY_BY_TYPE: Record<PdfReportType, ReportCategory> = {
  profit_and_loss: 'financial',
  balance_sheet: 'financial',
  cash_flow: 'financial',
  financial_year_summary: 'financial',
  revenue_report: 'financial',
  expense_report: 'financial',
  financial_reconciliation: 'financial',
  inventory_summary: 'operations',
  inventory_valuation: 'operations',
  stock_movement: 'operations',
  supplier_purchase_summary: 'operations',
  purchase_order_summary: 'operations',
  project_progress: 'operations',
  work_order_summary: 'operations',
  production_report: 'operations',
  machinery_maintenance: 'operations',
  ai_business_insights: 'ai',
  ai_root_cause_analysis: 'ai',
};

export const REPORT_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
  'expired',
] as const;

export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const NOTIFICATION_CATEGORIES = [
  'financial_reminder',
  'low_stock_alert',
  'purchase_order_update',
  'supplier_payment_reminder',
  'project_milestone_reminder',
  'work_order_update',
  'production_alert',
  'machinery_maintenance_reminder',
  'ai_business_insight',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_SEVERITIES = ['info', 'warning', 'critical'] as const;

export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

export const EMAIL_DELIVERY_STATUSES = [
  'not_requested',
  'unconfigured',
  'pending',
  'delivered',
  'failed',
] as const;

export type EmailDeliveryStatus = (typeof EMAIL_DELIVERY_STATUSES)[number];

export const REMINDER_WORKFLOW_TYPES = [
  'supplier_payments',
  'financial_period_deadlines',
  'project_milestones',
  'machinery_maintenance',
  'low_inventory',
] as const;

export type ReminderWorkflowType = (typeof REMINDER_WORKFLOW_TYPES)[number];
