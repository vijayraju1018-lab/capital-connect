import 'dotenv/config';
import { z } from 'zod/v3';

const DEFAULT_DB_BY_ENV = {
  development: 'lbi_dev',
  demo: 'lbi_demo',
  test: 'lbi_test',
  production: 'lbi_prod',
} as const;

const PLACEHOLDER_SECRET_PATTERN = /^(your_[a-z0-9_]+|replace_me|change_me|<[^>]+>)$/i;

const emptyStringToUndefined = (val: unknown): unknown =>
  typeof val === 'string' && (val.trim() === '' || PLACEHOLDER_SECRET_PATTERN.test(val.trim()))
    ? undefined
    : val;

const optionalTrimmedString = z.preprocess(
  emptyStringToUndefined,
  z.string().trim().min(1).optional()
);

const DEFAULT_CORS_ORIGINS = ['http://localhost:3000', 'http://localhost:5173'];

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'demo', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    API_PREFIX: z
      .string()
      .trim()
      .min(1)
      .refine((val) => val.startsWith('/'), {
        message: 'API_PREFIX must start with "/"',
      })
      .default('/api/v1'),
    CORS_ORIGINS: z.string().optional(),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    MONGODB_URI: z.preprocess(
      emptyStringToUndefined,
      z
        .string()
        .trim()
        .optional()
        .refine(
          (val) => !val || val.startsWith('mongodb://') || val.startsWith('mongodb+srv://'),
          {
            message: 'MONGODB_URI must start with "mongodb://" or "mongodb+srv://"',
          }
        )
    ),
    MONGODB_DB_NAME: optionalTrimmedString,
    MONGODB_MAX_POOL_SIZE: z.coerce.number().int().min(1).max(100).default(10),
    MONGODB_SERVER_SELECTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
    MONGODB_CONNECT_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(3),
    MONGODB_CONNECT_RETRY_DELAY_MS: z.coerce.number().int().min(100).max(10000).default(1000),
    UPLOAD_DIR: z.string().trim().min(1).default('uploads/business-documents'),
    MAX_DOCUMENT_SIZE_MB: z.coerce.number().int().min(1).max(25).default(5),
    AI_PROVIDER: z.enum(['gemini', 'openai', 'grok', 'none']).default('none'),
    GEMINI_API_KEY: optionalTrimmedString,
    GEMINI_MODEL: z.preprocess(
      emptyStringToUndefined,
      z.string().trim().min(1).default('gemini-2.5-flash')
    ),
    OPENAI_API_KEY: optionalTrimmedString,
    OPENAI_BASE_URL: z.string().trim().url().default('https://api.openai.com/v1'),
    OPENAI_MODEL: z.string().trim().min(1).default('gpt-4o-mini'),
    GROK_API_KEY: optionalTrimmedString,
    GROK_BASE_URL: z.string().trim().url().default('https://api.x.ai/v1'),
    GROK_MODEL: z.string().trim().min(1).default('grok-2-latest'),
    AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(128).max(4096).default(1024),
    AI_RATE_LIMIT_MAX_PER_MINUTE: z.coerce.number().int().min(1).max(120).default(20),
    REPORT_EXPIRY_HOURS: z.coerce.number().int().min(1).max(720).default(72),
    DEFAULT_BUSINESS_TIMEZONE: z.string().trim().min(1).default('Asia/Kolkata'),
    EMAIL_PROVIDER: z.enum(['none', 'smtp', 'api']).default('none'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'test' && data.MONGODB_DB_NAME && data.MONGODB_DB_NAME !== 'lbi_test') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MONGODB_DB_NAME'],
        message: 'When NODE_ENV is "test", MONGODB_DB_NAME must be "lbi_test"',
      });
    }

    if (data.NODE_ENV === 'production') {
      if (!data.MONGODB_URI) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_URI'],
          message: 'MONGODB_URI is required when NODE_ENV is "production"',
        });
      }

      if (data.MONGODB_DB_NAME && data.MONGODB_DB_NAME !== 'lbi_prod') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_DB_NAME'],
          message: 'MONGODB_DB_NAME must be "lbi_prod" in production',
        });
      }

      const origins = (data.CORS_ORIGINS ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0);

      if (origins.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS must contain at least one approved HTTPS origin in production',
        });
      }

      for (const origin of origins) {
        let parsedOrigin: URL | undefined;
        try {
          parsedOrigin = new URL(origin);
        } catch {
          parsedOrigin = undefined;
        }

        const hostname = parsedOrigin?.hostname.toLowerCase();
        const isLocalOrigin =
          hostname === 'localhost' ||
          hostname === '127.0.0.1' ||
          hostname === '[::1]' ||
          hostname?.endsWith('.localhost') === true;

        if (
          !parsedOrigin ||
          parsedOrigin.origin !== origin ||
          parsedOrigin.protocol !== 'https:' ||
          isLocalOrigin
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['CORS_ORIGINS'],
            message: 'Production CORS origins must be exact HTTPS origins and cannot be localhost',
          });
        }
      }
    }
  });

export function parseEnvironment(environment: NodeJS.ProcessEnv) {
  const parsed = envSchema.safeParse(environment);

  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }

  const rawEnv = parsed.data;
  const resolvedDbName = rawEnv.MONGODB_DB_NAME ?? DEFAULT_DB_BY_ENV[rawEnv.NODE_ENV];
  const corsOrigins = (rawEnv.CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS.join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  return Object.freeze({
    ...rawEnv,
    MONGODB_DB_NAME: resolvedDbName,
    corsOrigins: Object.freeze(corsOrigins),
  });
}

/**
 * Validated, immutable application environment configuration.
 */
export const env = parseEnvironment(process.env);
export type Env = typeof env;
