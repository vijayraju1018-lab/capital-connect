import { NextFunction, Request, Response } from 'express';
import { NotFoundError } from '../errors';

/**
 * Forwards unmatched routes to the centralized error handler as a 404 NotFoundError.
 */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
}
