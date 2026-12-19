import mongoose, { ConnectOptions, Connection } from 'mongoose';
import { env } from './env';
import { logger } from '../core/utils/logger';

export type DatabaseConnectionState = 'disconnected' | 'connected' | 'connecting' | 'disconnecting';

export interface DatabaseStatus {
  status: DatabaseConnectionState;
  readyState: number;
  dbName: string | null;
}

const READY_STATE_MAP: Record<number, DatabaseConnectionState> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

const RETRYABLE_MONGO_ERROR_NAMES = new Set([
  'MongooseServerSelectionError',
  'MongoServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
]);

const RETRYABLE_NETWORK_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
]);

let listenersRegistered = false;

function isRetryableConnectionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as { name?: unknown; code?: unknown };
  return (
    (typeof candidate.name === 'string' && RETRYABLE_MONGO_ERROR_NAMES.has(candidate.name)) ||
    (typeof candidate.code === 'string' && RETRYABLE_NETWORK_ERROR_CODES.has(candidate.code))
  );
}

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export async function connectWithRetries(
  uri: string,
  options: ConnectOptions,
  maxRetries: number,
  retryDelayMs: number,
  connect: (connectionUri: string, connectionOptions: ConnectOptions) => Promise<typeof mongoose> =
    mongoose.connect
): Promise<typeof mongoose> {
  for (let retry = 0; ; retry += 1) {
    try {
      return await connect(uri, options);
    } catch (error) {
      if (retry >= maxRetries || !isRetryableConnectionError(error)) {
        throw error;
      }

      const delayMs = Math.min(retryDelayMs * 2 ** retry, 30000);
      logger.warn('MongoDB initial connection failed; retrying', {
        retry: retry + 1,
        maxRetries,
        delayMs,
        errorName: error instanceof Error ? error.name : 'UnknownError',
      });
      await wait(delayMs);
    }
  }
}

function registerConnectionListeners(): void {
  if (listenersRegistered) {
    return;
  }

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connection established', {
      dbName: mongoose.connection.name || env.MONGODB_DB_NAME,
    });
  });

  mongoose.connection.on('error', (err: Error & { code?: string }) => {
    logger.error('MongoDB connection error', {
      errorName: err.name,
      errorCode: err.code,
    });
  });

  mongoose.connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected', {
      dbName: mongoose.connection.name || env.MONGODB_DB_NAME,
    });
  });

  listenersRegistered = true;
}

/**
 * Returns the current Mongoose connection status without exposing connection URIs or credentials.
 */
export function getDatabaseStatus(): DatabaseStatus {
  const readyState = mongoose.connection.readyState;
  const status = READY_STATE_MAP[readyState] ?? 'disconnected';
  const dbName = readyState === 1 ? mongoose.connection.name || env.MONGODB_DB_NAME : null;

  return {
    status,
    readyState,
    dbName,
  };
}

/**
 * Connects Mongoose to MongoDB Atlas using strict per-environment database isolation.
 */
export async function connectDatabase(): Promise<Connection> {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required to connect to MongoDB Atlas');
  }

  if (env.NODE_ENV === 'test' && env.MONGODB_DB_NAME !== 'lbi_test') {
    throw new Error('Test environment must strictly use the "lbi_test" database');
  }

  if (env.NODE_ENV === 'production' && env.MONGODB_DB_NAME !== 'lbi_prod') {
    throw new Error('Production environment must strictly use the "lbi_prod" database');
  }

  registerConnectionListeners();

  await connectWithRetries(
    env.MONGODB_URI,
    {
      dbName: env.MONGODB_DB_NAME,
      maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
      serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
      autoIndex: env.NODE_ENV !== 'production',
    },
    env.MONGODB_CONNECT_MAX_RETRIES,
    env.MONGODB_CONNECT_RETRY_DELAY_MS
  );
  return mongoose.connection;
}

/**
 * Cleanly closes the active Mongoose connection if open.
 */
export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
