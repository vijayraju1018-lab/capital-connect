import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../shared/errors';

export interface ApiErrorResponse {
  status: 'error';
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export function notFoundHandler(req: Request, res: Response): void {
  const payload: ApiErrorResponse = {
    status: 'error',
    code: 'NOT_FOUND',
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    requestId: req.requestId,
  };
  res.status(404).json(payload);
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    const payload: ApiErrorResponse = {
      status: 'error',
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
      requestId: req.requestId,
    };
    res.status(err.statusCode).json(payload);
    return;
  }

  if (err instanceof ZodError) {
    const payload: ApiErrorResponse = {
      status: 'error',
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
      requestId: req.requestId,
    };
    res.status(400).json(payload);
    return;
  }

  if (err instanceof mongoose.Error.CastError) {
    const payload: ApiErrorResponse = {
      status: 'error',
      code: 'INVALID_IDENTIFIER',
      message: `Invalid identifier for field "${err.path}"`,
      requestId: req.requestId,
    };
    res.status(400).json(payload);
    return;
  }

  if (err instanceof mongoose.Error.ValidationError) {
    const payload: ApiErrorResponse = {
      status: 'error',
      code: 'DATABASE_VALIDATION_ERROR',
      message: 'Database validation failed',
      requestId: req.requestId,
    };
    res.status(400).json(payload);
    return;
  }

  if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  ) {
    const payload: ApiErrorResponse = {
      status: 'error',
      code: 'DUPLICATE_RESOURCE',
      message: 'A record with the supplied unique identifier already exists.',
      requestId: req.requestId,
    };
    res.status(409).json(payload);
    return;
  }

  const isProd = process.env.NODE_ENV === 'production';
  const fallbackMessage =
    !isProd && err instanceof Error && err.message ? err.message : 'An unexpected error occurred.';

  const payload: ApiErrorResponse = {
    status: 'error',
    code: 'INTERNAL_SERVER_ERROR',
    message: fallbackMessage,
    requestId: req.requestId,
  };
  res.status(500).json(payload);
}
