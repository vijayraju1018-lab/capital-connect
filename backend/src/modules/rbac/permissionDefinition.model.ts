import mongoose, { Schema, type Document } from 'mongoose';
import { ALL_PERMISSIONS, type Permission } from './permissions';

export interface PermissionDefinitionDoc extends Document {
  code: Permission;
  domain: string;
  description: string;
  isSystemPermission: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const permissionDefinitionSchema = new Schema<PermissionDefinitionDoc>(
  {
    code: {
      type: String,
      enum: ALL_PERMISSIONS,
      required: true,
      unique: true,
    },
    domain: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    isSystemPermission: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    timestamps: true,
    collection: 'permission_definitions',
  },
);

export const PermissionDefinitionModel =
  (mongoose.models.PermissionDefinition as mongoose.Model<PermissionDefinitionDoc> | undefined) ??
  mongoose.model<PermissionDefinitionDoc>('PermissionDefinition', permissionDefinitionSchema);

export async function syncPermissionDefinitions(): Promise<void> {
  for (const code of ALL_PERMISSIONS) {
    const domain = code.split(':')[0] ?? 'core';
    await PermissionDefinitionModel.updateOne(
      { code },
      {
        $set: {
          domain,
          description: `Centralized permission ${code}`,
          isSystemPermission: true,
        },
      },
      { upsert: true },
    );
  }
}
