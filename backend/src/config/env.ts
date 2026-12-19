import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

export const EXPECTED_DB_BY_ENV = {
  dev: 'lbi_dev',
  test: 'lbi_test',
  demo: 'lbi_demo',
} as const;

export type LbiEnvironment = keyof typeof EXPECTED_DB_BY_ENV;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LBI_ENV: z.enum(['dev', 'test', 'demo']).optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    HOST: z.string().min(1).default('127.0.0.1'),
    CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
    MONGODB_URI: z.string().optional(),
    MONGODB_DB_NAME: z.enum(['lbi_dev', 'lbi_test', 'lbi_demo']).optional(),
    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_REFRESH_SECRET: z.string().optional(),
    JWT_ACCESS_TTL: z.string().min(2).default('15m'),
    JWT_REFRESH_TTL: z.string().min(2).default('7d'),
    JWT_ISSUER: z.string().min(1).default('lbi-core-auth'),
    JWT_AUDIENCE: z.string().min(1).default('lbi-platform'),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => v === 'true'),
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    EMAIL_VERIFY_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .default(15 * 60 * 1000),
    RATE_LIMIT_AUTH_MAX: z.coerce.number().int().min(3).max(500).default(25),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    AI_PROVIDER: z.enum(['none', 'openai', 'grok']).default('none'),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_MODEL: z.string().default('gpt-4o-mini'),
    GROK_API_KEY: z.string().optional(),
    GROK_MODEL: z.string().default('grok-2-latest'),
  })
  .transform((raw) => {
    const inferredEnv: LbiEnvironment = raw.LBI_ENV ?? (raw.NODE_ENV === 'test' ? 'test' : 'dev');
    const targetDb = raw.MONGODB_DB_NAME ?? EXPECTED_DB_BY_ENV[inferredEnv];

    const corsOrigins = raw.CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    // Ephemeral in-memory fallback secrets ONLY for non-production local baseline/test runs
    const isTestOrLocalDev = raw.NODE_ENV !== 'production';
    const accessSecret =
      raw.JWT_ACCESS_SECRET ??
      (isTestOrLocalDev ? 'lbi-local-dev-only-access-secret-not-for-prod-32chars' : '');
    const refreshSecret =
      raw.JWT_REFRESH_SECRET ??
      (isTestOrLocalDev ? 'lbi-local-dev-only-refresh-secret-not-for-prod-32chars' : '');

    return {
      NODE_ENV: raw.NODE_ENV,
      LBI_ENV: inferredEnv,
      PORT: raw.PORT,
      HOST: raw.HOST,
      CORS_ORIGIN: raw.CORS_ORIGIN,
      CORS_ORIGINS: corsOrigins,
      MONGODB_URI: raw.MONGODB_URI,
      MONGODB_DB_NAME: targetDb,
      JWT_ACCESS_SECRET: accessSecret,
      JWT_REFRESH_SECRET: refreshSecret,
      JWT_ACCESS_TTL: raw.JWT_ACCESS_TTL,
      JWT_REFRESH_TTL: raw.JWT_REFRESH_TTL,
      JWT_ISSUER: raw.JWT_ISSUER,
      JWT_AUDIENCE: raw.JWT_AUDIENCE,
      COOKIE_SECURE: raw.COOKIE_SECURE ?? raw.NODE_ENV === 'production',
      COOKIE_SAMESITE: raw.COOKIE_SAMESITE,
      EMAIL_VERIFY_TTL_MINUTES: raw.EMAIL_VERIFY_TTL_MINUTES,
      PASSWORD_RESET_TTL_MINUTES: raw.PASSWORD_RESET_TTL_MINUTES,
      LOGIN_MAX_ATTEMPTS: raw.LOGIN_MAX_ATTEMPTS,
      LOGIN_LOCKOUT_MINUTES: raw.LOGIN_LOCKOUT_MINUTES,
      RATE_LIMIT_WINDOW_MS: raw.RATE_LIMIT_WINDOW_MS,
      RATE_LIMIT_AUTH_MAX: raw.RATE_LIMIT_AUTH_MAX,
      LOG_LEVEL: raw.LOG_LEVEL,
      AI_PROVIDER: raw.AI_PROVIDER,
      OPENAI_API_KEY: raw.OPENAI_API_KEY,
      OPENAI_MODEL: raw.OPENAI_MODEL,
      GROK_API_KEY: raw.GROK_API_KEY,
      GROK_MODEL: raw.GROK_MODEL,
    };
  })
  .superRefine((cfg, ctx) => {
    const expectedDb = EXPECTED_DB_BY_ENV[cfg.LBI_ENV];
    if (cfg.MONGODB_DB_NAME !== expectedDb) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_DB_NAME'],
        message: `Database isolation violation: LBI_ENV="${cfg.LBI_ENV}" requires MONGODB_DB_NAME="${expectedDb}", received "${cfg.MONGODB_DB_NAME}".`,
      });
    }

    if (cfg.CORS_ORIGINS.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGIN'],
        message: 'CORS_ORIGIN must include at least one valid origin.',
      });
    }

    if (cfg.JWT_ACCESS_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET must be at least 32 characters.',
      });
    }

    if (cfg.JWT_REFRESH_SECRET.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must be at least 32 characters.',
      });
    }

    if (cfg.JWT_ACCESS_SECRET === cfg.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.',
      });
    }

    if (cfg.NODE_ENV === 'production' && !cfg.MONGODB_URI) {
      ctx.addIssue({
        code: 'custom',
        path: ['MONGODB_URI'],
        message: 'MONGODB_URI is required in production.',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(input: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(input);
}

export const env: AppEnv = parseEnv();
