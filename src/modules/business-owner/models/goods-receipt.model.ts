import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';

export interface GoodsReceiptLine {
  poLineId: Types.ObjectId;
  itemId: Types.ObjectId;
  receivedQuantity: Types.Decimal128;
  unitCost: Types.Decimal128;
  taxAmount: Types.Decimal128;
  lineTotalCost: Types.Decimal128;
  stockMovementId: Types.ObjectId;
}

export interface GoodsReceiptDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  receiptNumber: string;
  purchaseOrderId: Types.ObjectId;
  supplierId: Types.ObjectId;
  receiptDate: Date;
  supplierInvoiceNumber?: string;
  supplierInvoiceDate?: Date;
  idempotencyKey?: string;
  currency: CurrencyCode;
  lines: GoodsReceiptLine[];
  totalReceiptValue: Types.Decimal128;
  inventoryAccountId?: Types.ObjectId;
  payableAccountId?: Types.ObjectId;
  ledgerTransactionId?: Types.ObjectId;
  notes?: string;
  receivedBy: string;
  createdAt: Date;
}

const goodsReceiptLineSchema = new Schema<GoodsReceiptLine>(
  {
    poLineId: { type: Schema.Types.ObjectId, required: true },
    itemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
    receivedQuantity: { type: Schema.Types.Decimal128, required: true },
    unitCost: { type: Schema.Types.Decimal128, required: true },
    taxAmount: { type: Schema.Types.Decimal128, required: true },
    lineTotalCost: { type: Schema.Types.Decimal128, required: true },
    stockMovementId: { type: Schema.Types.ObjectId, ref: 'StockMovement', required: true },
  },
  { _id: false }
);

const goodsReceiptSchema = new Schema<GoodsReceiptDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    receiptNumber: { type: String, required: true, trim: true, uppercase: true },
    purchaseOrderId: { type: Schema.Types.ObjectId, ref: 'PurchaseOrder', required: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    receiptDate: { type: Date, required: true },
    supplierInvoiceNumber: { type: String, trim: true },
    supplierInvoiceDate: { type: Date },
    idempotencyKey: { type: String, trim: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    lines: { type: [goodsReceiptLineSchema], required: true },
    totalReceiptValue: { type: Schema.Types.Decimal128, required: true },
    inventoryAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount' },
    payableAccountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount' },
    ledgerTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    notes: { type: String, trim: true },
    receivedBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'goods_receipts',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

goodsReceiptSchema.index({ businessId: 1, receiptNumber: 1 }, { unique: true });
goodsReceiptSchema.index({ businessId: 1, purchaseOrderId: 1, receiptDate: -1 });
goodsReceiptSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);
goodsReceiptSchema.index(
  { businessId: 1, supplierId: 1, supplierInvoiceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: { supplierInvoiceNumber: { $type: 'string' } },
  }
);

export const GoodsReceiptModel: Model<GoodsReceiptDocument> = model<GoodsReceiptDocument>(
  'GoodsReceipt',
  goodsReceiptSchema
);
