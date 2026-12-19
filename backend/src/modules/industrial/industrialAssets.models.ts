import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { INDUSTRIAL_UNITS, type IndustrialUnit } from '../../shared/indianFinance';

const paiseValidator = {
  validator: (v: number) => Number.isSafeInteger(v) && v >= 0,
  message: 'Monetary value must be a non-negative safe integer in paise (minor units)',
};

// 1. IndustrialBusinessProfile
export interface IndustrialBusinessProfileDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  subSector:
    | 'FABRICATION'
    | 'MACHINING'
    | 'FOUNDRY'
    | 'BOILER_PLANT'
    | 'PIPING'
    | 'ASSEMBLY'
    | 'MAINTENANCE'
    | 'OTHER';
  plantAreaSqMetres?: number;
  powerLoadKva?: number;
  shiftCount: number;
  isoCertifications: string[];
  safetyComplianceNotes?: string;
  defaultCurrency: 'INR';
  financialYearStartMonth: number;
  createdAt: Date;
  updatedAt: Date;
}

const industrialBusinessProfileSchema = new Schema<IndustrialBusinessProfileDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, unique: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    subSector: {
      type: String,
      enum: [
        'FABRICATION',
        'MACHINING',
        'FOUNDRY',
        'BOILER_PLANT',
        'PIPING',
        'ASSEMBLY',
        'MAINTENANCE',
        'OTHER',
      ],
      required: true,
    },
    plantAreaSqMetres: { type: Number, min: 0 },
    powerLoadKva: { type: Number, min: 0 },
    shiftCount: { type: Number, required: true, min: 1, max: 3, default: 1 },
    isoCertifications: { type: [String], required: true, default: [] },
    safetyComplianceNotes: { type: String, trim: true, maxlength: 1000 },
    defaultCurrency: { type: String, enum: ['INR'], required: true, default: 'INR' },
    financialYearStartMonth: { type: Number, required: true, default: 4, min: 1, max: 12 },
  },
  { timestamps: true, collection: 'industrial_business_profiles' },
);

export const IndustrialBusinessProfileModel =
  (mongoose.models.IndustrialBusinessProfile as
    mongoose.Model<IndustrialBusinessProfileDoc> | undefined) ??
  mongoose.model<IndustrialBusinessProfileDoc>(
    'IndustrialBusinessProfile',
    industrialBusinessProfileSchema,
  );

// 2. Machine
export interface MachineDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  machineCode: string;
  name: string;
  machineType: string;
  manufacturer?: string;
  serialNumber?: string;
  capacitySpec?: string;
  purchaseCostPaise: number;
  status: 'OPERATIONAL' | 'MAINTENANCE' | 'DOWN' | 'RETIRED';
  lastServicedAt?: Date;
  nextServiceDueAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const machineSchema = new Schema<MachineDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    machineCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    machineType: { type: String, required: true, trim: true, maxlength: 80 },
    manufacturer: { type: String, trim: true, maxlength: 100 },
    serialNumber: { type: String, trim: true, maxlength: 100 },
    capacitySpec: { type: String, trim: true, maxlength: 120 },
    purchaseCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    status: {
      type: String,
      enum: ['OPERATIONAL', 'MAINTENANCE', 'DOWN', 'RETIRED'],
      required: true,
      default: 'OPERATIONAL',
    },
    lastServicedAt: { type: Date },
    nextServiceDueAt: { type: Date },
  },
  { timestamps: true, collection: 'industrial_machines' },
);

machineSchema.index({ businessId: 1, machineCode: 1 }, { unique: true });
machineSchema.index({ businessId: 1, status: 1 });

export const MachineModel =
  (mongoose.models.Machine as mongoose.Model<MachineDoc> | undefined) ??
  mongoose.model<MachineDoc>('Machine', machineSchema);

// 3. Equipment
export interface EquipmentDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  equipmentCode: string;
  name: string;
  category: string;
  quantity: number;
  unit: IndustrialUnit;
  condition: 'GOOD' | 'NEEDS_CALIBRATION' | 'REPAIR' | 'RETIRED';
  unitCostPaise: number;
  createdAt: Date;
  updatedAt: Date;
}

const equipmentSchema = new Schema<EquipmentDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    equipmentCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 140 },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true, default: 'pieces' },
    condition: {
      type: String,
      enum: ['GOOD', 'NEEDS_CALIBRATION', 'REPAIR', 'RETIRED'],
      required: true,
      default: 'GOOD',
    },
    unitCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
  },
  { timestamps: true, collection: 'industrial_equipment' },
);

equipmentSchema.index({ businessId: 1, equipmentCode: 1 }, { unique: true });

export const EquipmentModel =
  (mongoose.models.Equipment as mongoose.Model<EquipmentDoc> | undefined) ??
  mongoose.model<EquipmentDoc>('Equipment', equipmentSchema);

// 4. Product
export interface ProductDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  sku: string;
  name: string;
  description?: string;
  unit: IndustrialUnit;
  standardPricePaise: number;
  hsnCode?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const productSchema = new Schema<ProductDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sku: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 1000 },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true, default: 'pieces' },
    standardPricePaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    hsnCode: { type: String, trim: true, maxlength: 16 },
    isActive: { type: Boolean, required: true, default: true },
  },
  { timestamps: true, collection: 'industrial_products' },
);

productSchema.index({ businessId: 1, sku: 1 }, { unique: true });

export const ProductModel =
  (mongoose.models.Product as mongoose.Model<ProductDoc> | undefined) ??
  mongoose.model<ProductDoc>('Product', productSchema);

// 5. RawMaterial
export interface RawMaterialDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  materialCode: string;
  name: string;
  gradeSpec?: string;
  unit: IndustrialUnit;
  reorderLevel: number;
  standardUnitCostPaise: number;
  createdAt: Date;
  updatedAt: Date;
}

const rawMaterialSchema = new Schema<RawMaterialDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    materialCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    gradeSpec: { type: String, trim: true, maxlength: 120 },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true },
    reorderLevel: { type: Number, required: true, min: 0, default: 0 },
    standardUnitCostPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
  },
  { timestamps: true, collection: 'industrial_raw_materials' },
);

rawMaterialSchema.index({ businessId: 1, materialCode: 1 }, { unique: true });

export const RawMaterialModel =
  (mongoose.models.RawMaterial as mongoose.Model<RawMaterialDoc> | undefined) ??
  mongoose.model<RawMaterialDoc>('RawMaterial', rawMaterialSchema);

// 6. Inventory
export interface InventoryDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  rawMaterialId: Types.ObjectId;
  unit: IndustrialUnit;
  openingQuantity: number;
  closingQuantity: number;
  reservedQuantity: number;
  weightedAvgUnitCostPaise: number;
  valuationPaise: number;
  lastMovementAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const inventorySchema = new Schema<InventoryDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    rawMaterialId: { type: Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
    unit: { type: String, enum: INDUSTRIAL_UNITS, required: true },
    openingQuantity: { type: Number, required: true, min: 0, default: 0 },
    closingQuantity: { type: Number, required: true, min: 0, default: 0 },
    reservedQuantity: { type: Number, required: true, min: 0, default: 0 },
    weightedAvgUnitCostPaise: {
      type: Number,
      required: true,
      default: 0,
      validate: paiseValidator,
    },
    valuationPaise: { type: Number, required: true, default: 0, validate: paiseValidator },
    lastMovementAt: { type: Date },
  },
  { timestamps: true, collection: 'industrial_inventory' },
);

inventorySchema.index({ businessId: 1, rawMaterialId: 1 }, { unique: true });
inventorySchema.index({ businessId: 1, closingQuantity: 1 });

export const InventoryModel =
  (mongoose.models.Inventory as mongoose.Model<InventoryDoc> | undefined) ??
  mongoose.model<InventoryDoc>('Inventory', inventorySchema);

// 7. Supplier
export interface SupplierDoc extends Document {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  ownerUserId: Types.ObjectId;
  supplierCode: string;
  name: string;
  gstinMasked?: string;
  contactName?: string;
  contactPhone?: string;
  state: string;
  district?: string;
  paymentTermsDays: number;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: Date;
  updatedAt: Date;
}

const supplierSchema = new Schema<SupplierDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    supplierCode: { type: String, required: true, trim: true, uppercase: true, maxlength: 40 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    gstinMasked: { type: String, trim: true, maxlength: 30 },
    contactName: { type: String, trim: true, maxlength: 120 },
    contactPhone: { type: String, trim: true, maxlength: 20 },
    state: { type: String, required: true, trim: true, default: 'Andhra Pradesh', maxlength: 80 },
    district: { type: String, trim: true, maxlength: 80 },
    paymentTermsDays: { type: Number, required: true, min: 0, max: 365, default: 30 },
    status: { type: String, enum: ['ACTIVE', 'INACTIVE'], required: true, default: 'ACTIVE' },
  },
  { timestamps: true, collection: 'industrial_suppliers' },
);

supplierSchema.index({ businessId: 1, supplierCode: 1 }, { unique: true });

export const SupplierModel =
  (mongoose.models.CoreIndustrialSupplier as mongoose.Model<SupplierDoc> | undefined) ??
  mongoose.model<SupplierDoc>('CoreIndustrialSupplier', supplierSchema);
