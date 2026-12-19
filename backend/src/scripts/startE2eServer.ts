import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../app';
import { connectDatabase, disconnectDatabase, syncAllModelIndexes } from '../config/database';
import { parseEnv } from '../config/env';
import { syncPermissionDefinitions } from '../modules/rbac/permissionDefinition.model';
import { syncRoleDefinitions } from '../modules/rbac/roleDefinition.model';
import { UserModel } from '../modules/users/user.model';
import { hashPassword } from '../shared/security';

/**
 * Dedicated isolated E2E test server strictly targeting `lbi_test`.
 * Uses local mongodb-memory-server (mongod 7.0.14) unless LBI_TEST_MONGODB_URI is explicitly provided.
 * NEVER connects to lbi_dev, lbi_demo, or production.
 */
async function main(): Promise<void> {
  let memoryServer: MongoMemoryServer | null = null;
  let mongoUri = process.env.LBI_TEST_MONGODB_URI;

  if (!mongoUri) {
    memoryServer = await MongoMemoryServer.create({
      binary: { version: '7.0.14' },
      instance: { dbName: 'lbi_test' },
    });
    mongoUri = memoryServer.getUri('lbi_test');
  }

  const e2eConfig = parseEnv({
    NODE_ENV: 'test',
    LBI_ENV: 'test',
    PORT: process.env.E2E_BACKEND_PORT ?? '5000',
    HOST: '127.0.0.1',
    CORS_ORIGIN: process.env.E2E_FRONTEND_URL ?? 'http://localhost:3000',
    MONGODB_URI: mongoUri,
    MONGODB_DB_NAME: 'lbi_test',
    JWT_ACCESS_SECRET: 'e2e-isolated-access-secret-minimum-32-chars-2026',
    JWT_REFRESH_SECRET: 'e2e-isolated-refresh-secret-minimum-32-chars-2026',
    AI_PROVIDER: 'none',
    RATE_LIMIT_AUTH_MAX: '500',
  });

  await connectDatabase(e2eConfig, mongoUri);
  await syncRoleDefinitions();
  await syncPermissionDefinitions();

  const app = createApp({ config: e2eConfig, aiProvider: null });
  await syncAllModelIndexes();

  // Seed isolated E2E test accounts strictly in lbi_test (never present in dev/prod server.ts)
  const e2eUsers: Array<{
    email: string;
    password: string;
    fullName: string;
    role: 'SUPER_ADMIN' | 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER';
  }> = [
    {
      email: (process.env.LBI_E2E_ADMIN_EMAIL ?? 'e2e-admin@lbi.test').toLowerCase(),
      password: process.env.LBI_E2E_ADMIN_PASSWORD ?? 'E2eAdminPass#2026!',
      fullName: 'E2E Governance Admin',
      role: 'SUPER_ADMIN',
    },
    {
      email: 'e2e-owner@lbi.test',
      password: process.env.LBI_E2E_USER_PASSWORD ?? 'E2eUserPass#2026!',
      fullName: 'E2E Business Owner',
      role: 'BUSINESS_OWNER',
    },
    {
      email: 'e2e-investor@lbi.test',
      password: process.env.LBI_E2E_USER_PASSWORD ?? 'E2eUserPass#2026!',
      fullName: 'E2E Verified Investor',
      role: 'INVESTOR',
    },
    {
      email: 'e2e-customer@lbi.test',
      password: process.env.LBI_E2E_USER_PASSWORD ?? 'E2eUserPass#2026!',
      fullName: 'E2E Local Customer',
      role: 'CUSTOMER',
    },
  ];

  for (const seed of e2eUsers) {
    const exists = await UserModel.findOne({ email: seed.email }).lean();
    if (!exists) {
      await UserModel.create({
        email: seed.email,
        fullName: seed.fullName,
        passwordHash: await hashPassword(seed.password),
        role: seed.role,
        status: 'ACTIVE',
        emailVerified: true,
        emailVerifiedAt: new Date(),
      });
    }
  }

  const server = app.listen(e2eConfig.PORT, e2eConfig.HOST, () => {
    console.log(
      JSON.stringify({
        event: 'e2e_server_ready',
        environment: e2eConfig.LBI_ENV,
        targetDatabase: e2eConfig.MONGODB_DB_NAME,
        url: `http://${e2eConfig.HOST}:${e2eConfig.PORT}`,
      }),
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await disconnectDatabase();
      if (memoryServer) {
        await memoryServer.stop();
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
