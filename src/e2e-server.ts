import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createIntegratedApp } from './app';
import {
  hashPassword,
  InMemoryAuthEmailAdapter,
  loadSharedAuthConfig,
  UserModel,
} from './modules/auth';
import { LocalDocumentStorageProvider } from './modules/business-owner';

if (process.env.NODE_ENV === 'production') {
  throw new Error('e2e-server.ts must NEVER run in production');
}

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'lbi_test';

async function main(): Promise<void> {
  const replSet = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' },
    replSet: { count: 1 },
  });
  await mongoose.connect(replSet.getUri(), { dbName: 'lbi_test' });

  const adminEmail = (process.env.LBI_E2E_ADMIN_EMAIL ?? 'e2e-admin@lbi.test').toLowerCase();
  const adminPassword = process.env.LBI_E2E_ADMIN_PASSWORD ?? 'E2eAdminPass#2026!';
  await UserModel.create({
    email: adminEmail,
    fullName: 'E2E Super Administrator',
    passwordHash: await hashPassword(adminPassword),
    role: 'SUPER_ADMIN',
    status: 'ACTIVE',
    emailVerified: true,
  });

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lbi-root-e2e-'));
  const emailAdapter = new InMemoryAuthEmailAdapter();

  const integratedApp = createIntegratedApp({
    routerOptions: {
      authConfig: loadSharedAuthConfig({ rateLimitAuthMax: 1000 }),
      authEmailAdapter: emailAdapter,
      documentStorage: new LocalDocumentStorageProvider(path.join(tempDir, 'docs')),
    },
  });

  // Test-only wrapper strictly in isolated lbi_test E2E runner to fetch verification token for browser E2E
  const app = express();
  app.get('/api/v1/__e2e/verification-token', (req, res) => {
    const email = String(req.query.email ?? '').trim().toLowerCase();
    const match = [...emailAdapter.verificationEmails]
      .reverse()
      .find((m) => m.toEmail === email);
    res.status(200).json({ token: match?.verificationToken ?? null });
  });
  app.use(integratedApp);

  const port = Number(process.env.PORT ?? 5000);
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(
      JSON.stringify({
        event: 'lbi_e2e_root_server_ready',
        port,
        dbName: 'lbi_test',
        healthUrl: `http://127.0.0.1:${port}/api/v1/health`,
      }),
    );
  });

  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    await replSet.stop();
    await fs.rm(tempDir, { recursive: true, force: true });
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main();
