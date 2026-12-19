import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  PURCHASE_ORDER_STATUSES,
  PurchaseOrderStatus,
  UNITS_OF_MEASURE,
  UnitOfMeasure,
} from '../constants/industrial.constants';

export interface PurchaseOrderLine {
  _id: Types.ObjectId;
  itemId: Types.ObjectId;
  itemCode: string;
  itemName: string;
  unitOfMeasure: UnitOfMeasure;
  orderedQuantity: Types.Decimal128;
  receivedQuantity: Types.Decimal128;
  unitPrice: Types.Decimal128;
  discountAmount: Types.Decimal128;
  taxRateBps: number;
  taxAmount: Types.Decimal128;
  lineTotal: Types.Decimal128;
}

export interface PurchaseOrderDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  poNumber: string;
  supplierId: Types.ObjectId;
  orderDate: Date;
  expectedDeliveryDate?: Date;
  currency: CurrencyCode;
  status: PurchaseOrderStatus;
  lines: Types.DocumentArray<PurchaseOrderLine>;
  subtotal: Types.Decimal128;
  totalDiscount: Types.Decimal128;
  totalTax: Types.Decimal128;
  grandTotal: Types.Decimal128;
  totalReceivedValue: Types.Decimal128;
  totalPaidAmount: Types.Decimal128;
  outstandingPayableAmount: Types.Decimal128;
  approvedAt?: Date;
  approvedBy?: string;
  cancelledAt?: Date;
  cancelledBy?: string;
  cancellationReason?: string;
  notes?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseOrderLineSchema = new Schema<PurchaseOrderLine>({
  itemId: { type: Schema.Types.ObjectId, ref: 'InventoryItem', required: true },
  itemCode: { type: String, required: true, trim: true, uppercase: true },
  itemName: { type: String, required: true, trim: true },
  unitOfMeasure: { type: String, enum: UNITS_OF_MEASURE, required: true },
  orderedQuantity: { type: Schema.Types.Decimal128, required: true },
  receivedQuantity: {
    type: Schema.Types.Decimal128,
    required: true,
    default: () => Types.Decimal128.fromString('0.000'),
  },
  unitPrice: { type: Schema.Types.Decimal128, required: true },
  discountAmount: {
    type: Schema.Types.Decimal128,
    required: true,
    default: () => Types.Decimal128.fromString('0.00'),
  },
  taxRateBps: { type: Number, required: true, min: 0, max: 10000, default: 0 },
  taxAmount: {
    type: Schema.Types.Decimal128,
    required: true,
    default: () => Types.Decimal128.fromString('0.00'),
  },
  lineTotal: { type: Schema.Types.Decimal128, required: true },
});

const purchaseOrderSchema = new Schema<PurchaseOrderDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    poNumber: { type: String, required: true, trim: true, uppercase: true },
    supplierId: { type: Schema.Types.ObjectId, ref: 'Supplier', required: true },
    orderDate: { type: Date, required: true },
    expectedDeliveryDate: { type: Date },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    status: {
      type: String,
      enum: PURCHASE_ORDER_STATUSES,
      required: true,
      default: 'draft',
    },
    lines: { type: [purchaseOrderLineSchema], required: true },
    subtotal: { type: Schema.Types.Decimal128, required: true },
    totalDiscount: { type: Schema.Types.Decimal128, required: true },
    totalTax: { type: Schema.Types.Decimal128, required: true },
    grandTotal: { type: Schema.Types.Decimal128, required: true },
    totalReceivedValue: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    totalPaidAmount: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    outstandingPayableAmount: {
      type: Schema.Types.Decimal128,
      required: true,
      default: () => Types.Decimal128.fromString('0.00'),
    },
    approvedAt: { type: Date },
    approvedBy: { type: String, trim: true },
    cancelledAt: { type: Date },
    cancelledBy: { type: String, trim: true },
    cancellationReason: { type: String, trim: true },
    notes: { type: String, trim: true },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'purchase_orders',
    timestamps: true,
  }
);

purchaseOrderSchema.index({ businessId: 1, poNumber: 1 }, { unique: true });
purchaseOrderSchema.index({ businessId: 1, supplierId: 1, status: 1 });
purchaseOrderSchema.index({ businessId: 1, orderDate: -1 });

export const PurchaseOrderModel: Model<PurchaseOrderDocument> = model<PurchaseOrderDocument>(
  'PurchaseOrder',
  purchaseOrderSchema
);
