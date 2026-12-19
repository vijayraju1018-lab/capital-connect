import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
  supportsTransactions,
} from '../config/database';
import { env } from '../config/env';

/**
 * Non-destructive MongoDB connectivity & isolation guard verification script.
 * Never logs MONGODB_URI or credentials.
 */
async function main(): Promise<void> {
  if (!env.MONGODB_URI) {
    console.error(
      JSON.stringify({
        event: 'db_check_blocked',
        environment: env.LBI_ENV,
        targetDatabase: env.MONGODB_DB_NAME,
        configured: false,
        message:
          'MONGODB_URI is not configured. Copy backend/.env.example to backend/.env and set MONGODB_URI for your target environment.',
      }),
    );
    process.exit(2);
  }

  await connectDatabase(env);
  try {
    const transactional = await supportsTransactions();
    console.log(
      JSON.stringify({
        event: 'db_check_passed',
        environment: env.LBI_ENV,
        targetDatabase: env.MONGODB_DB_NAME,
        connectionState: getDatabaseStatus(),
        supportsTransactions: transactional,
        timestamp: new Date().toISOString(),
      }),
    );
  } finally {
    await disconnectDatabase();
  }
}

void main().catch((err) => {
  console.error(
    JSON.stringify({
      event: 'db_check_failed',
      environment: env.LBI_ENV,
      targetDatabase: env.MONGODB_DB_NAME,
      message: err instanceof Error ? err.message : 'Database connection check failed',
    }),
  );
  process.exit(1);
});
