import { z } from 'zod/v3';
import { SUPPORTED_CURRENCIES } from '../../../core/types';
import { PAYMENT_METHODS } from '../constants/financial.constants';
import {
  INVENTORY_CATEGORIES,
  INVENTORY_ITEM_STATUSES,
  INVENTORY_ITEM_TYPES,
  PAYMENT_TERM_TYPES,
  PURCHASE_ORDER_STATUSES,
  STOCK_MOVEMENT_TYPES,
  SUPPLIER_STATUSES,
  UNITS_OF_MEASURE,
} from '../constants/industrial.constants';
import {
  POSITIVE_QUANTITY_REGEX,
  parseQuantityToMilliUnits,
} from '../utils/inventory-math.util';
import {
  PERCENTAGE_REGEX,
  POSITIVE_DECIMAL_REGEX,
  parseMoneyToMinorUnits,
} from '../utils/money.util';
import {
  GSTIN_REGEX,
  PAN_REGEX,
  PHONE_REGEX,
  PIN_CODE_REGEX,
  objectIdSchema,
} from './business-owner.validators';

const positiveQuantitySchema = z
  .string({
    required_error: 'Quantity is required as a decimal string (e.g. "10.000")',
    invalid_type_error: 'Quantity must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_QUANTITY_REGEX.test(val), {
    message: 'Quantity must be a positive decimal string with up to 3 decimal places',
  })
  .refine((val) => parseQuantityToMilliUnits(val) > 0n, {
    message: 'Quantity must be greater than 0.000',
  });

const nonNegativeQuantitySchema = z
  .string({
    invalid_type_error: 'Quantity must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_QUANTITY_REGEX.test(val), {
    message: 'Quantity must be a non-negative decimal string with up to 3 decimal places',
  });

const positiveMoneySchema = z
  .string({
    required_error: 'Monetary amount is required as a decimal string (e.g. "250.00")',
    invalid_type_error: 'Monetary amount must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_DECIMAL_REGEX.test(val), {
    message: 'Amount must be a decimal string with up to 2 decimal places',
  })
  .refine((val) => parseMoneyToMinorUnits(val) > 0n, {
    message: 'Amount must be greater than 0.00',
  });

const nonNegativeMoneySchema = z
  .string({
    invalid_type_error: 'Monetary amount must be passed as a decimal string, not a float',
  })
  .trim()
  .refine((val) => POSITIVE_DECIMAL_REGEX.test(val), {
    message: 'Amount must be a non-negative decimal string with up to 2 decimal places',
  });

const percentageStringSchema = z
  .string({
    invalid_type_error: 'Percentage must be passed as a decimal string (e.g. "18.00")',
  })
  .trim()
  .refine((val) => PERCENTAGE_REGEX.test(val), {
    message: 'Percentage must be between "0.00" and "100.00"',
  });

const pastOrPresentDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' })
  .refine((d) => d.getTime() <= Date.now() + 24 * 60 * 60 * 1000, {
    message: 'Date cannot be more than 1 day in the future',
  });

const anyValidDateSchema = z.coerce
  .date({ invalid_type_error: 'Date must be a valid ISO date string' })
  .refine((d) => !Number.isNaN(d.getTime()), { message: 'Invalid date' });

const currencySchema = z.enum(SUPPORTED_CURRENCIES).default('INR');
const codeRegex = /^[A-Z0-9_-]{2,24}$/;

// --- Inventory Items ---
export const createInventoryItemSchema = z.object({
  itemCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => codeRegex.test(v), {
      message: 'itemCode must be 2-24 characters of A-Z, 0-9, underscore, or hyphen',
    }),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(500).optional(),
  itemType: z.enum(INVENTORY_ITEM_TYPES),
  category: z.enum(INVENTORY_CATEGORIES),
  unitOfMeasure: z.enum(UNITS_OF_MEASURE),
  specifications: z.record(z.string().trim().min(1).max(200)).optional(),
  minimumStockQuantity: nonNegativeQuantitySchema.default('0.000'),
  allowNegativeStock: z.boolean().default(false),
  currency: currencySchema,
  inventoryAccountId: objectIdSchema.optional(),
});

export type CreateInventoryItemInput = z.infer<typeof createInventoryItemSchema>;

export const updateInventoryItemSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(500).optional(),
    category: z.enum(INVENTORY_CATEGORIES).optional(),
    specifications: z.record(z.string().trim().min(1).max(200)).optional(),
    minimumStockQuantity: nonNegativeQuantitySchema.optional(),
    allowNegativeStock: z.boolean().optional(),
    status: z.enum(INVENTORY_ITEM_STATUSES).optional(),
    inventoryAccountId: objectIdSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type UpdateInventoryItemInput = z.infer<typeof updateInventoryItemSchema>;

export const listInventoryItemsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  itemType: z.enum(INVENTORY_ITEM_TYPES).optional(),
  category: z.enum(INVENTORY_CATEGORIES).optional(),
  status: z.enum(INVENTORY_ITEM_STATUSES).optional(),
  lowStockOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

// --- Stock Movements ---
export const recordStockMovementSchema = z
  .object({
    movementType: z.enum([
      'stock_in',
      'stock_out',
      'adjustment_in',
      'adjustment_out',
      'reserve',
      'release_reservation',
      'mark_damaged',
      'write_off_damaged',
    ]),
    movementDate: pastOrPresentDateSchema,
    quantity: positiveQuantitySchema,
    unitCost: nonNegativeMoneySchema.optional(),
    reason: z.string().trim().min(3, 'Mandatory reason (at least 3 chars) is required').max(500),
    referenceNumber: z.string().trim().min(2).max(100).optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    inventoryAccountId: objectIdSchema.optional(),
    counterAccountId: objectIdSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (
      (data.movementType === 'stock_in' || data.movementType === 'adjustment_in') &&
      data.unitCost === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['unitCost'],
        message: `unitCost is required for "${data.movementType}"`,
      });
    }
    if (
      (data.inventoryAccountId && !data.counterAccountId) ||
      (!data.inventoryAccountId && data.counterAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['counterAccountId'],
        message: 'Both inventoryAccountId and counterAccountId must be provided together for ledger posting',
      });
    }
  });

export type RecordStockMovementInput = z.infer<typeof recordStockMovementSchema>;

export const listStockMovementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  itemId: objectIdSchema.optional(),
  movementType: z.enum(STOCK_MOVEMENT_TYPES).optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});

// --- Suppliers ---
export const createSupplierSchema = z.object({
  supplierCode: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => codeRegex.test(v), {
      message: 'supplierCode must be 2-24 characters of A-Z, 0-9, underscore, or hyphen',
    }),
  name: z.string().trim().min(2).max(160),
  legalName: z.string().trim().min(2).max(200).optional(),
  gstin: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid GSTIN format' })
    .optional(),
  pan: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => PAN_REGEX.test(v), { message: 'Invalid PAN format' })
    .optional(),
  contact: z.object({
    contactPerson: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().email('Invalid supplier email'),
    phone: z.string().trim().regex(PHONE_REGEX, 'Invalid supplier phone number'),
    alternatePhone: z.string().trim().regex(PHONE_REGEX, 'Invalid alternate phone').optional(),
  }),
  address: z.object({
    line1: z.string().trim().min(3).max(200),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(2).max(100),
    district: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    pinCode: z.string().trim().regex(PIN_CODE_REGEX, 'Invalid 6-digit Indian PIN code'),
    country: z.string().trim().min(2).max(80).default('India'),
  }),
  suppliedCategories: z.array(z.enum(INVENTORY_CATEGORIES)).default([]),
  suppliedItemIds: z.array(objectIdSchema).default([]),
  paymentTerms: z
    .object({
      termType: z.enum(PAYMENT_TERM_TYPES).default('net_30'),
      creditDays: z.coerce.number().int().min(0).max(365).default(30),
      notes: z.string().trim().max(300).optional(),
    })
    .default({ termType: 'net_30', creditDays: 30 }),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;

export const updateSupplierSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    legalName: z.string().trim().min(2).max(200).optional(),
    gstin: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase())
      .refine((v) => GSTIN_REGEX.test(v), { message: 'Invalid GSTIN format' })
      .optional(),
    contact: z
      .object({
        contactPerson: z.string().trim().min(2).max(120),
        email: z.string().trim().toLowerCase().email(),
        phone: z.string().trim().regex(PHONE_REGEX),
        alternatePhone: z.string().trim().regex(PHONE_REGEX).optional(),
      })
      .partial()
      .optional(),
    suppliedCategories: z.array(z.enum(INVENTORY_CATEGORIES)).optional(),
    suppliedItemIds: z.array(objectIdSchema).optional(),
    paymentTerms: z
      .object({
        termType: z.enum(PAYMENT_TERM_TYPES),
        creditDays: z.coerce.number().int().min(0).max(365),
        notes: z.string().trim().max(300).optional(),
      })
      .partial()
      .optional(),
    status: z.enum(SUPPLIER_STATUSES).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one supplier field must be provided',
  });

export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;

export const listSuppliersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(SUPPLIER_STATUSES).optional(),
  category: z.enum(INVENTORY_CATEGORIES).optional(),
});

// --- Purchase Orders, Goods Receipts & Supplier Payments ---
export const purchaseOrderLineInputSchema = z.object({
  itemId: objectIdSchema,
  orderedQuantity: positiveQuantitySchema,
  unitPrice: positiveMoneySchema,
  discountAmount: nonNegativeMoneySchema.default('0.00'),
  taxRatePercent: percentageStringSchema.default('0.00'),
});

export type PurchaseOrderLineInput = z.infer<typeof purchaseOrderLineInputSchema>;

export const createPurchaseOrderSchema = z.object({
  poNumber: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase())
    .refine((v) => codeRegex.test(v), {
      message: 'poNumber must be 2-24 characters of A-Z, 0-9, underscore, or hyphen',
    }),
  supplierId: objectIdSchema,
  orderDate: pastOrPresentDateSchema,
  expectedDeliveryDate: anyValidDateSchema.optional(),
  currency: currencySchema,
  lines: z.array(purchaseOrderLineInputSchema).min(1, 'At least one PO line item is required'),
  notes: z.string().trim().max(500).optional(),
});

export type CreatePurchaseOrderInput = z.infer<typeof createPurchaseOrderSchema>;

export const updatePurchaseOrderSchema = z
  .object({
    expectedDeliveryDate: anyValidDateSchema.optional(),
    lines: z.array(purchaseOrderLineInputSchema).min(1).optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for PO update',
  });

export type UpdatePurchaseOrderInput = z.infer<typeof updatePurchaseOrderSchema>;

export const cancelPurchaseOrderSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const listPurchaseOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  supplierId: objectIdSchema.optional(),
  status: z.enum(PURCHASE_ORDER_STATUSES).optional(),
  currency: z.enum(SUPPORTED_CURRENCIES).optional(),
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});

export const recordGoodsReceiptSchema = z
  .object({
    receiptDate: pastOrPresentDateSchema,
    supplierInvoiceNumber: z.string().trim().min(2).max(100).optional(),
    supplierInvoiceDate: anyValidDateSchema.optional(),
    idempotencyKey: z.string().trim().min(4).max(120).optional(),
    inventoryAccountId: objectIdSchema.optional(),
    payableAccountId: objectIdSchema.optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z
      .array(
        z.object({
          poLineId: objectIdSchema,
          receivedQuantity: positiveQuantitySchema,
        })
      )
      .min(1, 'At least one receipt line is required'),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (const line of data.lines) {
      if (seen.has(line.poLineId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['lines'],
          message: `Duplicate poLineId "${line.poLineId}" in goods receipt`,
        });
        break;
      }
      seen.add(line.poLineId);
    }

    if (
      (data.inventoryAccountId && !data.payableAccountId) ||
      (!data.inventoryAccountId && data.payableAccountId)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['payableAccountId'],
        message: 'Both inventoryAccountId and payableAccountId must be provided together for ledger posting',
      });
    }
  });

export type RecordGoodsReceiptInput = z.infer<typeof recordGoodsReceiptSchema>;

export const recordSupplierPaymentSchema = z.object({
  paymentDate: pastOrPresentDateSchema,
  amount: positiveMoneySchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  payableAccountId: objectIdSchema,
  paymentAccountId: objectIdSchema,
  referenceNumber: z.string().trim().min(2).max(100).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
  notes: z.string().trim().max(400).optional(),
});

export type RecordSupplierPaymentInput = z.infer<typeof recordSupplierPaymentSchema>;

export const industrialReportQuerySchema = z.object({
  currency: currencySchema,
  fromDate: anyValidDateSchema.optional(),
  toDate: anyValidDateSchema.optional(),
});
