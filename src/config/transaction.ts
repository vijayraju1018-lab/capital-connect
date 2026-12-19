import mongoose, { ClientSession } from 'mongoose';
import { logger } from '../core/utils';

let standaloneFallbackWarned = false;

function isUnsupportedTransactionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }

  const mongoErr = err as { code?: number; message?: string };
  if (mongoErr.code === 20) {
    return true;
  }

  const msg = mongoErr.message ?? '';
  return (
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('does not support transactions')
  );
}

/**
 * Runs database operations inside a MongoDB ACID transaction when supported (replica set / Atlas).
 * Falls back safely without a session on standalone MongoDB instances with a one-time warning.
 */
export async function runInTransaction<T>(
  work: (session?: ClientSession) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    if (isUnsupportedTransactionError(err)) {
      if (!standaloneFallbackWarned) {
        logger.warn(
          'MongoDB transactions are not supported on this topology; executing without session'
        );
        standaloneFallbackWarned = true;
      }
      return work(undefined);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
