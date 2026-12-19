export const INVENTORY_ITEM_TYPES = [
  'raw_material',
  'component',
  'finished_good',
  'consumable',
] as const;

export type InventoryItemType = (typeof INVENTORY_ITEM_TYPES)[number];

export const INVENTORY_CATEGORIES = [
  'metals_and_alloys',
  'plastics_and_polymers',
  'chemicals_and_solvents',
  'packaging',
  'electronics',
  'fasteners_and_hardware',
  'textiles_and_fabrics',
  'agricultural_inputs',
  'spare_parts',
  'finished_products',
  'consumables',
  'other',
] as const;

export type InventoryCategory = (typeof INVENTORY_CATEGORIES)[number];

export const UNITS_OF_MEASURE = [
  'piece',
  'kg',
  'gram',
  'ton',
  'liter',
  'ml',
  'meter',
  'sq_meter',
  'cubic_meter',
  'box',
  'pack',
  'roll',
  'set',
] as const;

export type UnitOfMeasure = (typeof UNITS_OF_MEASURE)[number];

export const INVENTORY_ITEM_STATUSES = ['active', 'inactive', 'discontinued'] as const;

export type InventoryItemStatus = (typeof INVENTORY_ITEM_STATUSES)[number];

export const STOCK_MOVEMENT_TYPES = [
  'stock_in',
  'stock_out',
  'purchase_receipt',
  'adjustment_in',
  'adjustment_out',
  'reserve',
  'release_reservation',
  'mark_damaged',
  'write_off_damaged',
  'work_order_issue',
  'work_order_return',
  'production_consumption',
  'production_output',
] as const;

export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export const SUPPLIER_STATUSES = ['active', 'inactive', 'blacklisted'] as const;

export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export const PAYMENT_TERM_TYPES = [
  'immediate',
  'net_15',
  'net_30',
  'net_45',
  'net_60',
  'custom',
] as const;

export type PaymentTermType = (typeof PAYMENT_TERM_TYPES)[number];

export const PURCHASE_ORDER_STATUSES = [
  'draft',
  'approved',
  'partially_received',
  'received',
  'cancelled',
] as const;

export type PurchaseOrderStatus = (typeof PURCHASE_ORDER_STATUSES)[number];

export const INVENTORY_VALUATION_METHODS = ['weighted_average'] as const;

export type InventoryValuationMethod = (typeof INVENTORY_VALUATION_METHODS)[number];
