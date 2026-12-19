import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import {
  connectDatabase,
  disconnectDatabase,
  syncAllModelIndexes,
} from '../../src/config/database';
import { parseEnv, type AppEnv } from '../../src/config/env';
import '../../src/modules/admin/governance.models';
import '../../src/modules/agreements/agreements.models';
import '../../src/modules/audit/audit.models';
import '../../src/modules/audit/securityEvent.model';
import '../../src/modules/auth/emailVerificationToken.model';
import '../../src/modules/auth/passwordResetToken.model';
import '../../src/modules/auth/revokedToken.model';
import '../../src/modules/auth/session.model';
import '../../src/modules/business/business.models';
import '../../src/modules/business/businessWorkspace.model';
import '../../src/modules/finance/finance.models';
import '../../src/modules/industrial/industrialAssets.models';
import '../../src/modules/industrial/industrialOperations.models';
import '../../src/modules/investor/investor.models';
import '../../src/modules/investor/investorProfile.model';
import '../../src/modules/investor/investorResearch.models';
import { syncPermissionDefinitions } from '../../src/modules/rbac/permissionDefinition.model';
import { syncRoleDefinitions } from '../../src/modules/rbac/roleDefinition.model';
import '../../src/modules/public-website/publicWebsite.models';
import '../../src/modules/users/user.model';
import '../../src/modules/users/userProfile.models';

let memoryServer: MongoMemoryServer | null = null;

export interface TestDbContext {
  config: AppEnv;
  backendMode: 'atlas_env_uri' | 'mongodb_memory_server';
  syncedIndexes: Record<string, string[]>;
}

export async function startIsolatedTestDb(
  overrides: Record<string, string | undefined> = {},
): Promise<TestDbContext> {
  const envUri = process.env.LBI_TEST_MONGODB_URI;
  let uri: string;
  let backendMode: 'atlas_env_uri' | 'mongodb_memory_server';

  if (envUri) {
    uri = envUri;
    backendMode = 'atlas_env_uri';
  } else {
    memoryServer = await MongoMemoryServer.create({
      binary: {
        version: '7.0.14',
      },
      instance: {
        dbName: 'lbi_test',
      },
    });
    uri = memoryServer.getUri();
    backendMode = 'mongodb_memory_server';
  }

  const config = parseEnv({
    NODE_ENV: 'test',
    LBI_ENV: 'test',
    MONGODB_DB_NAME: 'lbi_test',
    MONGODB_URI: uri,
    JWT_ACCESS_SECRET: 'lbi-isolated-test-access-secret-key-at-least-32-chars-01',
    JWT_REFRESH_SECRET: 'lbi-isolated-test-refresh-secret-key-at-least-32-chars-02',
    JWT_ACCESS_TTL: '15m',
    JWT_REFRESH_TTL: '7d',
    CORS_ORIGIN: 'http://localhost:3000',
    RATE_LIMIT_AUTH_MAX: '200',
    ...overrides,
  });

  await connectDatabase(config, uri);
  const syncedIndexes = await syncAllModelIndexes();
  await syncRoleDefinitions();
  await syncPermissionDefinitions();

  return { config, backendMode, syncedIndexes };
}

export async function clearTestCollections(): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  const dbName = mongoose.connection.db?.databaseName;
  if (dbName !== 'lbi_test') {
    throw new Error(`Refusing to clear non-test database: "${dbName}"`);
  }

  const preserve = new Set(['role_definitions', 'permission_definitions']);
  const collections = await mongoose.connection.db!.collections();
  for (const col of collections) {
    if (preserve.has(col.collectionName)) continue;
    await col.deleteMany({});
  }
}

export async function stopIsolatedTestDb(): Promise<void> {
  await disconnectDatabase();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
