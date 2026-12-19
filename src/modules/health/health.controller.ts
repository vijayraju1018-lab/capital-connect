import { Request, Response } from 'express';
import { env, getDatabaseStatus } from '../../config';
import { sendSuccess } from '../../core/utils';

export type DependencyHealthState =
  | 'CONFIGURED'
  | 'CONNECTED'
  | 'AUTHENTICATED'
  | 'DEGRADED'
  | 'BLOCKED'
  | 'NOT_CONFIGURED'
  | 'NOT_TESTED';

function buildDependencySummary() {
  const database = getDatabaseStatus();
  const dbHealth: DependencyHealthState =
    database.readyState === 1
      ? 'CONNECTED'
      : database.readyState === 2
        ? 'DEGRADED'
        : env.MONGODB_URI
          ? 'BLOCKED'
          : 'NOT_CONFIGURED';

  return {
    express: { status: 'CONNECTED' as DependencyHealthState },
    mongodb: {
      status: dbHealth,
      connectionState: database.status,
      dbName: database.dbName ?? env.MONGODB_DB_NAME,
    },
    aiProviders: {
      activeProvider: env.AI_PROVIDER,
      gemini: {
        status: (env.GEMINI_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED') as DependencyHealthState,
        model: env.GEMINI_MODEL,
        liveVerification: 'NOT_TESTED' as DependencyHealthState,
      },
      openai: {
        status: (env.OPENAI_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED') as DependencyHealthState,
        model: env.OPENAI_MODEL,
      },
      grok: {
        status: (env.GROK_API_KEY ? 'CONFIGURED' : 'NOT_CONFIGURED') as DependencyHealthState,
        model: env.GROK_MODEL,
      },
      deterministicFallback: {
        status: 'CONNECTED' as DependencyHealthState,
      },
    },
    documentStorage: {
      status: 'CONFIGURED' as DependencyHealthState,
      mode: 'private_local_storage',
    },
    notifications: {
      inAppStatus: 'CONNECTED' as DependencyHealthState,
      emailProviderStatus: (env.EMAIL_PROVIDER === 'none'
        ? 'NOT_CONFIGURED'
        : 'CONFIGURED') as DependencyHealthState,
    },
  };
}

/**
 * Liveness health-check endpoint reporting service and MongoDB connection status.
 * Never exposes secrets, API keys, or MongoDB URIs.
 */
export function getHealth(_req: Request, res: Response): Response {
  const database = getDatabaseStatus();
  const dependencies = buildDependencySummary();

  return sendSuccess(res, {
    statusCode: 200,
    message: 'LBI backend service is healthy',
    data: {
      service: 'lbi-backend',
      status: 'ok',
      environment: env.NODE_ENV,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      database,
      dependencies,
    },
  });
}

/**
 * Dependency health endpoint returning non-sensitive configuration and runtime connectivity status.
 */
export function getDependenciesHealth(_req: Request, res: Response): Response {
  return sendSuccess(res, {
    statusCode: 200,
    message: 'LBI dependency health snapshot retrieved',
    data: {
      service: 'lbi-backend',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      dependencies: buildDependencySummary(),
    },
  });
}

/**
 * Readiness endpoint confirming MongoDB Atlas connection is active before serving traffic.
 */
export function getReadiness(req: Request, res: Response): Response {
  const database = getDatabaseStatus();

  if (database.readyState !== 1) {
    return res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connection is not ready',
        details: { database },
      },
      ...(req.requestId ? { requestId: req.requestId } : {}),
    });
  }

  return sendSuccess(res, {
    statusCode: 200,
    message: 'LBI backend service is ready',
    data: {
      service: 'lbi-backend',
      status: 'ready',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      database,
    },
  });
}
