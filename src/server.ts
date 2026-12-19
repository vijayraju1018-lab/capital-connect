import http from 'node:http';
import { createIntegratedApp } from './app';
import { connectDatabase, disconnectDatabase, env } from './config';
import { logger } from './core/utils';

let server: http.Server | null = null;
let isShuttingDown = false;

async function shutdown(signal: string, exitCode = 0): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info(`Received ${signal}, shutting down gracefully`);

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server!.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }

    await disconnectDatabase();
    clearTimeout(forceExitTimer);
    logger.info('Shutdown complete');
    process.exit(exitCode);
  } catch (err) {
    clearTimeout(forceExitTimer);
    logger.error('Error during graceful shutdown', {
      message: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
}

async function startServer(): Promise<void> {
  try {
    await connectDatabase();

    const app = createIntegratedApp();
    server = app.listen(env.PORT, () => {
      logger.info('LBI backend server started', {
        port: env.PORT,
        environment: env.NODE_ENV,
        apiPrefix: env.API_PREFIX,
        healthEndpoint: `${env.API_PREFIX}/health`,
      });
    });
  } catch (err) {
    logger.error('Failed to start LBI backend server', {
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT', 0);
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM', 0);
});

process.on('unhandledRejection', (reason: unknown) => {
  logger.error('Unhandled Promise Rejection', {
    reason: reason instanceof Error ? reason.message : String(reason),
  });
  void shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err: Error) => {
  logger.error('Uncaught Exception', {
    message: err.message,
    stack: err.stack,
  });
  void shutdown('uncaughtException', 1);
});

void startServer();
