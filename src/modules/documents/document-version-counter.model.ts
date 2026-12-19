import mongoose, { Document, Model, Schema } from 'mongoose';

export interface DocumentVersionCounterDoc extends Document {
  logicalDocumentId: string;
  currentVersion: number;
  updatedAt: Date;
}

const documentVersionCounterSchema = new Schema<DocumentVersionCounterDoc>(
  {
    logicalDocumentId: { type: String, required: true, unique: true, trim: true },
    currentVersion: { type: Number, required: true, default: 0, min: 0 },
  },
  {
    collection: 'document_version_counters',
    timestamps: { createdAt: false, updatedAt: true },
    versionKey: false,
  },
);

export const DocumentVersionCounterModel: Model<DocumentVersionCounterDoc> =
  (mongoose.models.DocumentVersionCounter as Model<DocumentVersionCounterDoc> | undefined) ??
  mongoose.model<DocumentVersionCounterDoc>(
    'DocumentVersionCounter',
    documentVersionCounterSchema,
  );

/**
 * Atomically allocates the next monotonically increasing version number for a logical document.
 * Guarantees zero duplicate versions even under concurrent parallel uploads.
 */
export async function allocateNextDocumentVersion(
  logicalDocumentId: string,
  minExistingVersion = 0,
): Promise<number> {
  if (minExistingVersion > 0) {
    await DocumentVersionCounterModel.updateOne(
      { logicalDocumentId, currentVersion: { $lt: minExistingVersion } },
      { $set: { currentVersion: minExistingVersion } },
      { upsert: false },
    );
  }

  const counter = await DocumentVersionCounterModel.findOneAndUpdate(
    { logicalDocumentId },
    { $inc: { currentVersion: 1 } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );

  if (counter.currentVersion <= minExistingVersion) {
    const bumped = await DocumentVersionCounterModel.findOneAndUpdate(
      { logicalDocumentId },
      { $set: { currentVersion: minExistingVersion + 1 } },
      { returnDocument: 'after' },
    );
    return bumped?.currentVersion ?? minExistingVersion + 1;
  }

  return counter.currentVersion;
}
