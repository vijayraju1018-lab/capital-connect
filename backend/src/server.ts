import { createApp } from './app';
import {
  connectDatabase,
  disconnectDatabase,
  getDatabaseStatus,
  syncAllModelIndexes,
} from './config/database';
import { env } from './config/env';
import { syncPermissionDefinitions } from './modules/rbac/permissionDefinition.model';
import { syncRoleDefinitions } from './modules/rbac/roleDefinition.model';

async function bootstrap(): Promise<void> {
  if (env.MONGODB_URI) {
    await connectDatabase(env);
    await syncAllModelIndexes();
    await syncRoleDefinitions();
    await syncPermissionDefinitions();
  }

  const app = createApp({ config: env });
  const server = app.listen(env.PORT, env.HOST, () => {
    console.log(
      JSON.stringify({
        event: 'server_started',
        service: 'lbi-backend',
        phase: 'phase-2-domain-data-isolation',
        environment: env.LBI_ENV,
        targetDatabase: env.MONGODB_DB_NAME,
        databaseConnection: env.MONGODB_URI ? getDatabaseStatus() : 'not_configured',
        url: `http://${env.HOST}:${env.PORT}`,
        timestamp: new Date().toISOString(),
      }),
    );
  });

  const shutdown = (signal: string): void => {
    console.log(
      JSON.stringify({
        event: 'server_shutdown_requested',
        signal,
        timestamp: new Date().toISOString(),
      }),
    );
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void bootstrap().catch((err) => {
  console.error(
    JSON.stringify({
      event: 'server_bootstrap_failed',
      message: err instanceof Error ? err.message : 'Unknown error',
      timestamp: new Date().toISOString(),
    }),
  );
  process.exit(1);
});
