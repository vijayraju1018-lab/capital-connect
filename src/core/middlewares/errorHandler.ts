import { ErrorRequestHandler } from 'express';
import mongoose from 'mongoose';
import { ZodError } from 'zod/v3';
import { env } from '../../config/env';
import { AppError } from '../errors';
import { ApiErrorResponse, logger } from '../utils';

interface MongoDuplicateKeyError extends Error {
  code?: number;
  keyValue?: Record<string, unknown>;
}

function isMongoDuplicateKeyError(err: unknown): err is MongoDuplicateKeyError {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function isMalformedJsonError(err: unknown): boolean {
  return (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: unknown }).status === 400 &&
    'body' in err
  );
}

function mapErrorToPayload(err: unknown): {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
} {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      details: err.details,
    };
  }

  if (err instanceof ZodError) {
    return {
      statusCode: 422,
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: err.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      })),
    };
  }

  if (err instanceof mongoose.Error.ValidationError) {
    return {
      statusCode: 400,
      code: 'DATABASE_VALIDATION_ERROR',
      message: 'Database validation failed',
      details: Object.values(err.errors).map((item) => ({
        field: item.path,
        message: item.message,
      })),
    };
  }

  if (err instanceof mongoose.Error.CastError) {
    return {
      statusCode: 400,
      code: 'INVALID_IDENTIFIER',
      message: `Invalid value for field "${err.path}"`,
      details: { field: err.path },
    };
  }

  if (isMongoDuplicateKeyError(err)) {
    return {
      statusCode: 409,
      code: 'DUPLICATE_RESOURCE',
      message: 'A resource with the provided unique value already exists',
      details: err.keyValue ? { fields: Object.keys(err.keyValue) } : undefined,
    };
  }

  if (isMalformedJsonError(err)) {
    return {
      statusCode: 400,
      code: 'INVALID_JSON',
      message: 'Malformed JSON request body',
    };
  }

  if (err instanceof Error && err.name === 'TokenExpiredError') {
    return {
      statusCode: 401,
      code: 'TOKEN_EXPIRED',
      message: 'Authentication token has expired',
    };
  }

  if (err instanceof Error && err.name === 'JsonWebTokenError') {
    return {
      statusCode: 401,
      code: 'INVALID_TOKEN',
      message: 'Invalid authentication token',
    };
  }

  if (err instanceof Error && err.name === 'NotBeforeError') {
    return {
      statusCode: 401,
      code: 'TOKEN_NOT_ACTIVE',
      message: 'Authentication token is not active yet',
    };
  }

  const rawMessage = err instanceof Error ? err.message : 'An unexpected error occurred';

  return {
    statusCode: 500,
    code: 'INTERNAL_SERVER_ERROR',
    message: env.NODE_ENV === 'production' ? 'Internal server error' : rawMessage,
  };
}

/**
 * Centralized Express error-handling middleware returning standardized error envelopes.
 */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const mapped = mapErrorToPayload(err);
  const safePath = req.originalUrl ? req.originalUrl.split('?')[0] : '/';

  const logMeta: Record<string, unknown> = {
    requestId: req.requestId,
    method: req.method,
    path: safePath,
    statusCode: mapped.statusCode,
    code: mapped.code,
  };

  if (mapped.statusCode >= 500) {
    logger.error(err instanceof Error ? err.message : 'Unhandled server error', {
      ...logMeta,
      stack: env.NODE_ENV === 'production' ? undefined : err instanceof Error ? err.stack : undefined,
    });
  } else if (env.NODE_ENV !== 'test') {
    logger.warn(mapped.message, logMeta);
  }

  const payload: ApiErrorResponse = {
    success: false,
    error: {
      code: mapped.code,
      message: mapped.message,
      ...(mapped.details !== undefined ? { details: mapped.details } : {}),
    },
    ...(req.requestId ? { requestId: req.requestId } : {}),
  };

  res.status(mapped.statusCode).json(payload);
};
