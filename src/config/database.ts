import mongoose, { Connection } from 'mongoose';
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

let listenersRegistered = false;

function registerConnectionListeners(): void {
  if (listenersRegistered) {
    return;
  }

  mongoose.connection.on('connected', () => {
    logger.info('MongoDB connection established', {
      dbName: mongoose.connection.name || env.MONGODB_DB_NAME,
    });
  });

  mongoose.connection.on('error', (err: Error) => {
    logger.error('MongoDB connection error', { message: err.message });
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

  registerConnectionListeners();

  await mongoose.connect(env.MONGODB_URI, {
    dbName: env.MONGODB_DB_NAME,
    maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
    serverSelectionTimeoutMS: env.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
    autoIndex: env.NODE_ENV !== 'production',
  });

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
