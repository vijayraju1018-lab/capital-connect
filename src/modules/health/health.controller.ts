import { Request, Response } from 'express';
import { env, getDatabaseStatus } from '../../config';
import { sendSuccess } from '../../core/utils';

/**
 * Liveness health-check endpoint reporting service and MongoDB connection status.
 */
export function getHealth(_req: Request, res: Response): Response {
  const database = getDatabaseStatus();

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
