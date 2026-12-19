export const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'revenue', 'expense'] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_SIDES = ['debit', 'credit'] as const;

export type AccountSide = (typeof ACCOUNT_SIDES)[number];

export const ACCOUNT_NORMAL_BALANCE: Record<AccountType, AccountSide> = {
  asset: 'debit',
  expense: 'debit',
  liability: 'credit',
  equity: 'credit',
  revenue: 'credit',
};

export const ACCOUNT_SUB_TYPES = [
  'cash',
  'bank',
  'accounts_receivable',
  'inventory',
  'fixed_asset',
  'accumulated_depreciation',
  'accounts_payable',
  'loan',
  'owner_equity',
  'operating_revenue',
  'other_income',
  'gain_on_disposal',
  'cost_of_goods_sold',
  'operating_expense',
  'tax_expense',
  'loss_on_disposal',
  'other',
] as const;

export type AccountSubType = (typeof ACCOUNT_SUB_TYPES)[number];

export const CASH_EQUIVALENT_SUB_TYPES: readonly AccountSubType[] = ['cash', 'bank'];

export const LEDGER_ENTRY_TYPES = [
  'journal',
  'revenue',
  'expense',
  'adjustment',
  'reversal',
  'asset_acquisition',
  'depreciation',
  'asset_disposal',
  'liability_origination',
  'liability_repayment',
  'inventory_receipt',
  'inventory_issue',
  'inventory_adjustment',
  'supplier_payment',
  'work_order_cost',
  'maintenance_expense',
  'production_cost',
] as const;

export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

export const TRANSACTION_STATUSES = ['draft', 'posted', 'reversed', 'voided'] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const PAYMENT_METHODS = [
  'cash',
  'bank_transfer',
  'upi',
  'cheque',
  'card',
  'credit_account',
  'other',
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const REVENUE_CATEGORIES = [
  'product_sales',
  'service_revenue',
  'commission_income',
  'interest_income',
  'other_revenue',
] as const;

export type RevenueCategory = (typeof REVENUE_CATEGORIES)[number];

export const EXPENSE_CATEGORIES = [
  'raw_materials',
  'inventory_purchase',
  'salaries_and_wages',
  'rent_and_utilities',
  'equipment_and_maintenance',
  'marketing_and_sales',
  'logistics_and_freight',
  'professional_fees',
  'taxes_and_duties',
  'interest_expense',
  'depreciation_expense',
  'other_expense',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const TRANSACTION_CATEGORIES = [
  ...REVENUE_CATEGORIES,
  ...EXPENSE_CATEGORIES,
  'asset_acquisition',
  'asset_disposal',
  'loan_origination',
  'loan_repayment',
  'inventory_receipt',
  'inventory_adjustment',
  'supplier_payment',
  'work_order_cost',
  'maintenance_expense',
  'production_cost',
  'capital_injection',
  'owner_drawings',
  'general_journal',
] as const;

export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number];

export const REVENUE_SOURCES = [
  'direct_sales',
  'online_store',
  'wholesale',
  'b2b_contract',
  'subscription',
  'service_contract',
  'commission',
  'franchise',
  'other',
] as const;

export type RevenueSource = (typeof REVENUE_SOURCES)[number];

export const EXPENSE_PAYMENT_STATUSES = ['pending', 'paid', 'overdue', 'cancelled'] as const;

export type ExpensePaymentStatus = (typeof EXPENSE_PAYMENT_STATUSES)[number];

export const RECURRENCE_FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'annually'] as const;

export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

export const ASSET_CATEGORIES = [
  'machinery_and_equipment',
  'vehicles',
  'land_and_buildings',
  'furniture_and_fixtures',
  'computers_and_it',
  'tools_and_molds',
  'intangible_asset',
  'other',
] as const;

export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_STATUSES = ['active', 'fully_depreciated', 'disposed'] as const;

export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const DEPRECIATION_METHODS = ['straight_line', 'written_down_value'] as const;

export type DepreciationMethod = (typeof DEPRECIATION_METHODS)[number];

export const LIABILITY_TYPES = [
  'term_loan',
  'working_capital_loan',
  'equipment_finance',
  'vendor_payable',
  'tax_liability',
  'credit_line',
  'other',
] as const;

export type LiabilityType = (typeof LIABILITY_TYPES)[number];

export const LIABILITY_STATUSES = [
  'active',
  'partially_paid',
  'paid_off',
  'overdue',
  'defaulted',
] as const;

export type LiabilityStatus = (typeof LIABILITY_STATUSES)[number];

export const SUMMARY_GROUP_BY = ['day', 'month', 'quarter', 'financial_year'] as const;

export type SummaryGroupBy = (typeof SUMMARY_GROUP_BY)[number];
