import { NextFunction, Request, RequestHandler, Response } from 'express';
import { TooManyRequestsError } from '../../../core/errors';

/**
 * In-memory per-business-per-user sliding-window rate limiter for AI endpoints.
 * Keys strictly include both businessId and actor userId so no cross-business state leaks.
 */
export function createAiRateLimitMiddleware(
  maxRequestsPerMinute: number,
  windowMs: number = 60_000
): RequestHandler {
  const hitsByKey = new Map<string, number[]>();

  return (req: Request, _res: Response, next: NextFunction) => {
    const userId = req.user?.userId ?? 'anonymous';
    const businessId = req.params.businessId ?? 'global';
    const bucketKey = `${businessId}:${userId}`;
    const now = Date.now();
    const windowStart = now - windowMs;

    const existing = hitsByKey.get(bucketKey) ?? [];
    const recent = existing.filter((ts) => ts > windowStart);

    if (recent.length >= maxRequestsPerMinute) {
      hitsByKey.set(bucketKey, recent);
      next(
        new TooManyRequestsError(
          `AI request rate limit exceeded (max ${maxRequestsPerMinute} requests per minute).`,
          'AI_RATE_LIMIT_EXCEEDED'
        )
      );
      return;
    }

    recent.push(now);
    hitsByKey.set(bucketKey, recent);

    // Occasional lightweight cleanup to avoid unbounded key growth
    if (hitsByKey.size > 5000) {
      for (const [k, timestamps] of hitsByKey.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= windowStart) {
          hitsByKey.delete(k);
        }
      }
    }

    next();
  };
}
