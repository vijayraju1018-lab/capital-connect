import { Document, Model, Schema, model } from 'mongoose';

export interface SchedulerLockDocument extends Document {
  lockName: string;
  ownerToken: string;
  expiresAt: Date;
}

const schedulerLockSchema = new Schema<SchedulerLockDocument>(
  {
    lockName: { type: String, required: true, trim: true, maxlength: 128 },
    ownerToken: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  {
    collection: 'background_job_locks',
    timestamps: true,
  }
);

schedulerLockSchema.index(
  { lockName: 1 },
  { unique: true, name: 'background_job_lock_name_unique' }
);

export const SchedulerLockModel: Model<SchedulerLockDocument> =
  model<SchedulerLockDocument>('SchedulerLock', schedulerLockSchema);
