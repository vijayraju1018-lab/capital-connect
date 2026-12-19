import type { NextFunction, Request, Response } from 'express';
import { sanitizeNoSqlValue } from '../shared/security';

export function sanitizeInputMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeNoSqlValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    const sanitized = sanitizeNoSqlValue(req.query) as Record<string, unknown>;
    for (const key of Object.keys(req.query)) {
      if (!(key in sanitized)) {
        delete (req.query as Record<string, unknown>)[key];
      }
    }
  }
  next();
}
