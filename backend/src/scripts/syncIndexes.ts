import { connectDatabase, disconnectDatabase, syncAllModelIndexes } from '../config/database';
import { env } from '../config/env';
import { runSafeMigrations } from '../config/migrations';
import '../modules/admin/governance.models';
import '../modules/agreements/agreements.models';
import '../modules/audit/audit.models';
import '../modules/audit/securityEvent.model';
import '../modules/auth/emailVerificationToken.model';
import '../modules/auth/passwordResetToken.model';
import '../modules/auth/revokedToken.model';
import '../modules/auth/session.model';
import '../modules/business/business.models';
import '../modules/business/businessWorkspace.model';
import '../modules/finance/finance.models';
import '../modules/industrial/industrialAssets.models';
import '../modules/industrial/industrialOperations.models';
import '../modules/investor/investor.models';
import '../modules/investor/investorProfile.model';
import '../modules/investor/investorResearch.models';
import { syncPermissionDefinitions } from '../modules/rbac/permissionDefinition.model';
import { syncRoleDefinitions } from '../modules/rbac/roleDefinition.model';
import '../modules/public-website/publicWebsite.models';
import '../modules/users/user.model';
import '../modules/users/userProfile.models';

export const PHASE_2_MIGRATIONS = [
  {
    version: '2026.12.18.001',
    name: 'sync-phase2-rbac-roles-permissions-and-indexes',
    rollbackNotes:
      'Non-destructive upsert of system role/permission definitions and additive index creation; rollback requires no collection drops.',
    up: async () => {
      await syncRoleDefinitions();
      await syncPermissionDefinitions();
      await syncAllModelIndexes();
    },
  },
] as const;

async function main(): Promise<void> {
  await connectDatabase(env);
  try {
    const applied = await runSafeMigrations(PHASE_2_MIGRATIONS);
    const synced = await syncAllModelIndexes();
    console.log(
      JSON.stringify({
        event: 'database_migrations_and_indexes_synced',
        environment: env.LBI_ENV,
        targetDatabase: env.MONGODB_DB_NAME,
        appliedMigrations: applied,
        collectionCount: Object.keys(synced).length,
      }),
    );
  } finally {
    await disconnectDatabase();
  }
}

if (require.main === module) {
  void main().catch((err) => {
    console.error(
      JSON.stringify({
        event: 'database_index_sync_failed',
        message: err instanceof Error ? err.message : 'Unknown error',
      }),
    );
    process.exit(1);
  });
}
