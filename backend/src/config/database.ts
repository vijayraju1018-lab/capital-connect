import mongoose, { type ClientSession } from 'mongoose';
import { EXPECTED_DB_BY_ENV, type AppEnv } from './env';

export type DatabaseConnectionState =
  'disconnected' | 'connected' | 'connecting' | 'disconnecting' | 'not_configured';

const READY_STATE_MAP: Record<number, DatabaseConnectionState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function getDatabaseStatus(): DatabaseConnectionState {
  return READY_STATE_MAP[mongoose.connection.readyState] ?? 'disconnected';
}

/**
 * Hard safety check ensuring a test or demo process can NEVER connect accidentally
 * to lbi_dev (or any mismatched database name embedded in MONGODB_URI).
 */
export function assertSafeDatabaseTarget(config: AppEnv, uri: string): void {
  const expectedDb = EXPECTED_DB_BY_ENV[config.LBI_ENV];
  if (config.MONGODB_DB_NAME !== expectedDb) {
    throw new Error(
      `Database isolation guard blocked connection: LBI_ENV="${config.LBI_ENV}" requires "${expectedDb}", got "${config.MONGODB_DB_NAME}".`,
    );
  }

  // Inspect URI path segment if explicitly present (e.g. mongodb+srv://.../lbi_dev)
  const pathMatch = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i.exec(uri.trim());
  if (pathMatch && pathMatch[1]) {
    const uriDb = decodeURIComponent(pathMatch[1]).trim();
    if (uriDb.length > 0 && uriDb !== expectedDb) {
      throw new Error(
        `Database URI isolation guard blocked connection: URI targets "${uriDb}" but LBI_ENV="${config.LBI_ENV}" only allows "${expectedDb}".`,
      );
    }
  }
}

export async function connectDatabase(config: AppEnv, uriOverride?: string): Promise<void> {
  const uri = uriOverride ?? config.MONGODB_URI;
  if (!uri) {
    throw new Error(
      `MONGODB_URI is not configured for environment "${config.LBI_ENV}" (target DB: "${config.MONGODB_DB_NAME}").`,
    );
  }

  assertSafeDatabaseTarget(config, uri);

  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', true);

  await mongoose.connect(uri, {
    dbName: config.MONGODB_DB_NAME,
    autoIndex: config.NODE_ENV !== 'production',
    serverSelectionTimeoutMS: 10000,
  });

  const activeDbName = mongoose.connection.db?.databaseName;
  if (activeDbName && activeDbName !== config.MONGODB_DB_NAME) {
    await mongoose.disconnect();
    throw new Error(
      `Post-connect isolation guard disconnected: expected "${config.MONGODB_DB_NAME}", connected to "${activeDbName}".`,
    );
  }
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export async function supportsTransactions(): Promise<boolean> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    return Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    return false;
  }
}

/**
 * Executes work inside a MongoDB multi-document transaction when supported
 * (Atlas / Replica Set / Sharded cluster), falling back cleanly on standalone mongod.
 */
export async function withOptionalTransaction<T>(
  work: (session: ClientSession | undefined) => Promise<T>,
): Promise<{ result: T; transactional: boolean }> {
  if (!(await supportsTransactions())) {
    const result = await work(undefined);
    return { result, transactional: false };
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return { result, transactional: true };
  } finally {
    await session.endSession();
  }
}

export async function syncAllModelIndexes(): Promise<Record<string, string[]>> {
  const synced: Record<string, string[]> = {};
  for (const modelName of mongoose.modelNames()) {
    const model = mongoose.model(modelName);
    await model.syncIndexes();
    const indexes = await model.collection.indexes();
    synced[modelName] = indexes.map((idx) => idx.name ?? 'unnamed');
  }
  return synced;
}
