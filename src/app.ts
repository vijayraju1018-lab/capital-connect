import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config';
import { ForbiddenError } from './core/errors';
import { errorHandler, nosqlSanitizer, notFoundHandler, requestId } from './core/middlewares';
import { createSharedAuthContract } from './modules/auth';
import { ApiRouterOptions, createApiRouter } from './routes';

export interface CreateAppOptions {
  routerOptions?: ApiRouterOptions;
  apiRateLimitMaxPerMinute?: number;
}

/**
 * Builds and configures the Express application instance without binding a network port.
 */
export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestId);
  app.use(
    helmet({
      frameguard: { action: 'deny' },
      referrerPolicy: { policy: 'no-referrer' },
      noSniff: true,
    })
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow server-to-server, curl, and Postman requests without an Origin header.
        if (!origin) {
          callback(null, true);
          return;
        }

        if (env.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }

        callback(new ForbiddenError(`CORS origin not allowed: ${origin}`, 'CORS_ORIGIN_FORBIDDEN'));
      },
      credentials: true,
    })
  );
  app.use(compression());
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(nosqlSanitizer);

  if (env.NODE_ENV !== 'test') {
    app.use(morgan(env.NODE_ENV === 'development' ? 'dev' : 'combined'));
  }

  if (options.apiRateLimitMaxPerMinute !== undefined || env.NODE_ENV !== 'test') {
    const apiLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: options.apiRateLimitMaxPerMinute ?? 300,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path === '/health' || req.path === '/health/live',
      handler: (req, res) => {
        res.status(429).json({
          success: false,
          error: {
            code: 'API_RATE_LIMIT_EXCEEDED',
            message: 'Too many API requests. Please slow down and try again shortly.',
          },
          requestId: req.requestId,
        });
      },
    });
    app.use(env.API_PREFIX, apiLimiter);
  }

  app.use(env.API_PREFIX, createApiRouter(options.routerOptions));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

/**
 * Builds the combined Srinu Core Auth + RBAC + Admin + Lasya Business Owner Express app
 * wired with real JWT authentication and session revocation by default.
 */
export function createIntegratedApp(options: CreateAppOptions = {}): Express {
  const routerOptions: ApiRouterOptions = {
    ...options.routerOptions,
    auth:
      options.routerOptions?.auth ??
      createSharedAuthContract(options.routerOptions?.authConfig),
  };
  return createApp({ ...options, routerOptions });
}
