import { Document, Model, Schema, Types, model } from 'mongoose';
import {
  INVENTORY_CATEGORIES,
  InventoryCategory,
  PAYMENT_TERM_TYPES,
  PaymentTermType,
  SUPPLIER_STATUSES,
  SupplierStatus,
} from '../constants/industrial.constants';

export interface SupplierContact {
  contactPerson: string;
  email: string;
  phone: string;
  alternatePhone?: string;
}

export interface SupplierAddress {
  line1: string;
  line2?: string;
  city: string;
  district: string;
  state: string;
  pinCode: string;
  country: string;
}

export interface SupplierPaymentTerms {
  termType: PaymentTermType;
  creditDays: number;
  notes?: string;
}

export interface SupplierDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  supplierCode: string;
  name: string;
  legalName?: string;
  gstin?: string;
  pan?: string;
  contact: SupplierContact;
  address: SupplierAddress;
  suppliedCategories: InventoryCategory[];
  suppliedItemIds: Types.ObjectId[];
  paymentTerms: SupplierPaymentTerms;
  status: SupplierStatus;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const supplierContactSchema = new Schema<SupplierContact>(
  {
    contactPerson: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, required: true, trim: true },
    alternatePhone: { type: String, trim: true },
  },
  { _id: false }
);

const supplierAddressSchema = new Schema<SupplierAddress>(
  {
    line1: { type: String, required: true, trim: true },
    line2: { type: String, trim: true },
    city: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    pinCode: { type: String, required: true, trim: true },
    country: { type: String, required: true, trim: true, default: 'India' },
  },
  { _id: false }
);

const supplierPaymentTermsSchema = new Schema<SupplierPaymentTerms>(
  {
    termType: { type: String, enum: PAYMENT_TERM_TYPES, required: true, default: 'net_30' },
    creditDays: { type: Number, required: true, min: 0, max: 365, default: 30 },
    notes: { type: String, trim: true },
  },
  { _id: false }
);

const supplierSchema = new Schema<SupplierDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    supplierCode: { type: String, required: true, trim: true, uppercase: true },
    name: { type: String, required: true, trim: true },
    legalName: { type: String, trim: true },
    gstin: { type: String, trim: true, uppercase: true },
    pan: { type: String, trim: true, uppercase: true },
    contact: { type: supplierContactSchema, required: true },
    address: { type: supplierAddressSchema, required: true },
    suppliedCategories: {
      type: [String],
      enum: INVENTORY_CATEGORIES,
      default: [],
    },
    suppliedItemIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'InventoryItem' }],
      default: [],
    },
    paymentTerms: {
      type: supplierPaymentTermsSchema,
      required: true,
      default: () => ({ termType: 'net_30', creditDays: 30 }),
    },
    status: { type: String, enum: SUPPLIER_STATUSES, required: true, default: 'active' },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'suppliers',
    timestamps: true,
  }
);

supplierSchema.index({ businessId: 1, supplierCode: 1 }, { unique: true });
supplierSchema.index({ businessId: 1, status: 1 });

export const SupplierModel: Model<SupplierDocument> = model<SupplierDocument>(
  'Supplier',
  supplierSchema
);
