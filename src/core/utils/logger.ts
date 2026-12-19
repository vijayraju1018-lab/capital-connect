import { env } from '../../config/env';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LOG_LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /^(password|passwordhash|pass|pwd|token|tokenhash|accesstoken|refreshtoken|lbi_refresh_token|idtoken|jwt|secret|apikey|api_key|geminiapikey|gemini_api_key|openai_api_key|grok_api_key|authorization|cookie|set-cookie|mongodb_uri|connectionstring|privatekey|credential|credentials|panhash|extractedtext|filebuffer|buffer|documentcontent)$/i;

const SENSITIVE_STRING_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bxai-[A-Za-z0-9_-]{12,}\b/g,
  /(mongodb(?:\+srv)?:\/\/)([^:@/\s]+):([^@/\s]+)@/gi,
];

function sanitizeString(value: string): string {
  let sanitized = value;
  for (const pattern of SENSITIVE_STRING_PATTERNS) {
    if (pattern.source.startsWith('(mongodb')) {
      sanitized = sanitized.replace(pattern, '$1[REDACTED]:[REDACTED]@');
    } else if (pattern.source.startsWith('Bearer')) {
      sanitized = sanitized.replace(pattern, 'Bearer [REDACTED]');
    } else if (pattern.source.includes('eyJ')) {
      sanitized = sanitized.replace(pattern, '[REDACTED_JWT]');
    } else {
      sanitized = sanitized.replace(pattern, '[REDACTED]');
    }
  }
  return sanitized;
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (depth > 8) {
    return '[TRUNCATED]';
  }

  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
    };
  }

  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = redactValue(entryValue, depth + 1, seen);
    }
  }
  return out;
}

/**
 * Recursively redact sensitive keys and credential patterns from log metadata.
 */
export function redactLogMeta(meta: Record<string, unknown>): Record<string, unknown> {
  return redactValue(meta, 0, new WeakSet<object>()) as Record<string, unknown>;
}

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVEL_PRIORITY[level] >= LOG_LEVEL_PRIORITY[env.LOG_LEVEL];
}

function writeLog(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
  if (!shouldLog(level)) {
    return;
  }

  const entry: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    message: sanitizeString(message),
  };

  if (meta && Object.keys(meta).length > 0) {
    entry.meta = redactLogMeta(meta);
  }

  const serialized = JSON.stringify(entry);
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.log(serialized);
  }
}

export const logger = {
  debug(message: string, meta?: Record<string, unknown>): void {
    writeLog('debug', message, meta);
  },
  info(message: string, meta?: Record<string, unknown>): void {
    writeLog('info', message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    writeLog('warn', message, meta);
  },
  error(message: string, meta?: Record<string, unknown>): void {
    writeLog('error', message, meta);
  },
};
