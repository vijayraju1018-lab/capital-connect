import mongoose, { Document, Model, Schema, Types } from 'mongoose';

export interface StoredHealthComponent {
  key: string;
  label: string;
  available: boolean;
  score: number | null;
  baseWeight: number;
  effectiveWeight: number;
}

export interface BusinessHealthSnapshotDoc extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  financialYear: string;
  overallScore: number;
  band: 'STRONG' | 'MODERATE' | 'WATCH' | 'CRITICAL';
  dataCoveragePercent: number;
  componentScores: StoredHealthComponent[];
  syntheticDataFlag: boolean;
  computedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const storedHealthComponentSchema = new Schema<StoredHealthComponent>(
  {
    key: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    available: { type: Boolean, required: true },
    score: { type: Number, default: null },
    baseWeight: { type: Number, required: true },
    effectiveWeight: { type: Number, required: true },
  },
  { _id: false },
);

const businessHealthSnapshotSchema = new Schema<BusinessHealthSnapshotDoc>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    ownerId: { type: String, required: true, trim: true },
    financialYear: { type: String, required: true, trim: true },
    overallScore: { type: Number, required: true, min: 0, max: 100 },
    band: {
      type: String,
      enum: ['STRONG', 'MODERATE', 'WATCH', 'CRITICAL'],
      required: true,
    },
    dataCoveragePercent: { type: Number, required: true, min: 0, max: 100 },
    componentScores: { type: [storedHealthComponentSchema], default: [] },
    syntheticDataFlag: { type: Boolean, required: true, default: false },
    computedAt: { type: Date, required: true, default: () => new Date() },
  },
  {
    collection: 'business_health_snapshots',
    timestamps: true,
    versionKey: false,
  },
);

businessHealthSnapshotSchema.index({ businessId: 1, computedAt: -1 });

export const BusinessHealthSnapshotModel: Model<BusinessHealthSnapshotDoc> =
  (mongoose.models.BusinessHealthSnapshot as Model<BusinessHealthSnapshotDoc> | undefined) ??
  mongoose.model<BusinessHealthSnapshotDoc>(
    'BusinessHealthSnapshot',
    businessHealthSnapshotSchema,
  );
