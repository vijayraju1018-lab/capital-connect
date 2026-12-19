import { Response } from 'express';

export interface ApiSuccessResponse<T> {
  success: true;
  message: string;
  data: T;
  meta?: Record<string, unknown>;
  requestId?: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface SendSuccessOptions<T> {
  statusCode?: number;
  message: string;
  data: T;
  meta?: Record<string, unknown>;
}

export interface SendPaginatedOptions<T> {
  statusCode?: number;
  message: string;
  data: T[];
  page: number;
  limit: number;
  total: number;
}

/**
 * Sends a standardized JSON success response envelope.
 */
export function sendSuccess<T>(res: Response, options: SendSuccessOptions<T>): Response {
  const { statusCode = 200, message, data, meta } = options;
  const body: ApiSuccessResponse<T> = {
    success: true,
    message,
    data,
  };

  if (meta !== undefined) {
    body.meta = meta;
  }

  if (res.req?.requestId) {
    body.requestId = res.req.requestId;
  }

  return res.status(statusCode).json(body);
}

/**
 * Sends a standardized paginated JSON success response envelope.
 */
export function sendPaginated<T>(res: Response, options: SendPaginatedOptions<T>): Response {
  const { statusCode = 200, message, data, page, limit, total } = options;
  const safeLimit = Math.max(1, limit);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.max(1, page);

  const pagination: PaginationMeta = {
    page: safePage,
    limit: safeLimit,
    total,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPrevPage: safePage > 1,
  };

  return sendSuccess(res, {
    statusCode,
    message,
    data,
    meta: { pagination },
  });
}
