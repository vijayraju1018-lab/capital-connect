import { NextFunction, Request, Response } from 'express';
import { BadRequestError } from '../errors';

const BLOCKED_PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_INSPECTION_DEPTH = 20;

function hasUnsafeKey(value: unknown, depth: number, seen: WeakSet<object>): string | null {
  if (depth > MAX_INSPECTION_DEPTH) {
    return 'Request payload exceeds maximum nesting depth';
  }

  if (value === null || typeof value !== 'object') {
    return null;
  }

  if (seen.has(value)) {
    return null;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const reason = hasUnsafeKey(item, depth + 1, seen);
      if (reason) {
        return reason;
      }
    }
    return null;
  }

  for (const key of Object.keys(value as Record<string, unknown>)) {
    if (BLOCKED_PROTOTYPE_KEYS.has(key)) {
      return `Disallowed property key "${key}"`;
    }
    if (key.startsWith('$')) {
      return `Disallowed query/operator key "${key}"`;
    }
    const reason = hasUnsafeKey((value as Record<string, unknown>)[key], depth + 1, seen);
    if (reason) {
      return reason;
    }
  }

  return null;
}

/**
 * Rejects MongoDB operator injection (`$...`) and prototype-pollution keys
 * in request body, query parameters, and route params.
 */
export function nosqlSanitizer(req: Request, _res: Response, next: NextFunction): void {
  const seen = new WeakSet<object>();
  const targets: unknown[] = [req.body, req.query, req.params];

  for (const target of targets) {
    const reason = hasUnsafeKey(target, 0, seen);
    if (reason) {
      next(new BadRequestError(`Invalid request input: ${reason}`, 'NOSQL_INJECTION_BLOCKED'));
      return;
    }
  }

  next();
}
