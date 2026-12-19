import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

/**
 * Attaches a correlation requestId to each incoming request and response header.
 */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('x-request-id');
  const id = incomingId && incomingId.trim().length > 0 ? incomingId.trim() : crypto.randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  next();
}
