import mongoose, { Schema, type Document } from 'mongoose';
import { ROLES, ROLE_PERMISSIONS, type Permission, type Role } from './permissions';

export interface RoleDefinitionDoc extends Document {
  role: Role;
  description: string;
  permissions: Permission[];
  isSystemRole: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  SUPER_ADMIN: 'Platform-level administrator with role assignment and admin governance powers.',
  ADMIN: 'Operational platform administrator for user governance, verification, and audit review.',
  BUSINESS_VERIFIER:
    'Specialist reviewer for business onboarding, registration documents, and opportunities.',
  INVESTOR_VERIFIER: 'Specialist reviewer for investor KYC verification and identity documents.',
  COMPLIANCE_REVIEWER:
    'Compliance officer managing compliance cases, risk flags, audits, and analytics.',
  SUPPORT_ADMIN: 'Support administrator managing customer, owner, and investor support tickets.',
  BUSINESS_OWNER: 'Local business owner managing owned business workspace and operations.',
  INVESTOR: 'Registered investor managing own KYC, disclosures, watchlists, and enquiries.',
  CUSTOMER: 'Public platform customer browsing approved businesses and managing own enquiries.',
};

const roleDefinitionSchema = new Schema<RoleDefinitionDoc>(
  {
    role: {
      type: String,
      enum: ROLES,
      required: true,
      unique: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    permissions: {
      type: [String],
      required: true,
      default: [],
    },
    isSystemRole: {
      type: Boolean,
      required: true,
      default: true,
    },
  },
  {
    timestamps: true,
    collection: 'role_definitions',
  },
);

export const RoleDefinitionModel =
  (mongoose.models.RoleDefinition as mongoose.Model<RoleDefinitionDoc> | undefined) ??
  mongoose.model<RoleDefinitionDoc>('RoleDefinition', roleDefinitionSchema);

export async function syncRoleDefinitions(): Promise<void> {
  for (const role of ROLES) {
    await RoleDefinitionModel.updateOne(
      { role },
      {
        $set: {
          description: ROLE_DESCRIPTIONS[role],
          permissions: [...ROLE_PERMISSIONS[role]],
          isSystemRole: true,
        },
      },
      { upsert: true },
    );
  }
}
