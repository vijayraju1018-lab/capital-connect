import mongoose, { Schema, type Document } from 'mongoose';
import { sha256Hex } from '../shared/security';

export interface MigrationRecordDoc extends Document {
  version: string;
  name: string;
  checksum: string;
  rollbackNotes: string;
  appliedAt: Date;
}

const migrationRecordSchema = new Schema<MigrationRecordDoc>(
  {
    version: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    checksum: { type: String, required: true },
    rollbackNotes: { type: String, required: true },
    appliedAt: { type: Date, required: true, default: () => new Date() },
  },
  { timestamps: false, collection: 'schema_migrations' },
);

export const MigrationRecordModel =
  (mongoose.models.MigrationRecord as mongoose.Model<MigrationRecordDoc> | undefined) ??
  mongoose.model<MigrationRecordDoc>('MigrationRecord', migrationRecordSchema);

export interface MigrationDefinition {
  version: string;
  name: string;
  rollbackNotes: string;
  up: () => Promise<void>;
}

/**
 * Runs non-destructive forward migrations idempotently and records each applied version.
 */
export async function runSafeMigrations(
  migrations: readonly MigrationDefinition[],
): Promise<string[]> {
  const appliedNow: string[] = [];
  for (const mig of migrations) {
    const existing = await MigrationRecordModel.findOne({ version: mig.version }).lean();
    if (existing) {
      continue;
    }
    await mig.up();
    await MigrationRecordModel.create({
      version: mig.version,
      name: mig.name,
      checksum: sha256Hex(`${mig.version}:${mig.name}`),
      rollbackNotes: mig.rollbackNotes,
      appliedAt: new Date(),
    });
    appliedNow.push(mig.version);
  }
  return appliedNow;
}
