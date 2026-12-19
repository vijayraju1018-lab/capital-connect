import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import { getDatabaseStatus, type DatabaseConnectionState } from './config/database';
import { type AppEnv, env as defaultEnv } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { requestIdMiddleware } from './middleware/requestId';
import { sanitizeInputMiddleware } from './middleware/sanitize';
import { createAdminRouter } from './modules/admin/admin.routes';
import { createAgreementsRouter } from './modules/agreements/agreements.routes';
import { createAuthRouter } from './modules/auth/auth.routes';
import { SafeNoopEmailAdapter, type EmailDeliveryAdapter } from './modules/auth/email.adapter';
import { createBusinessRouter } from './modules/business/business.routes';
import { createIndustrialRouter } from './modules/industrial/industrial.routes';
import { createOwnerRouter } from './modules/finance/owner.routes';
import { createAiProvider, type AiProvider } from './modules/ai/aiProvider';
import { createInvestorRouter } from './modules/investor/investor.routes';
import { createInvestorPortalRouter } from './modules/investor/investorPortal.routes';
import { createCustomerPortalRouter } from './modules/public-website/customerPortal.routes';
import { createOwnerWebsiteRouter } from './modules/public-website/ownerWebsite.routes';
import { createPublicWebsiteRouter } from './modules/public-website/publicWebsite.routes';
import { createSupportRouter } from './modules/support/support.routes';

export interface HealthResponse {
  status: 'ok';
  service: 'lbi-backend';
  phase: 'phase-2-domain-data-isolation';
  environment: AppEnv['LBI_ENV'];
  targetDatabase: AppEnv['MONGODB_DB_NAME'];
  databaseConnection: DatabaseConnectionState;
  uptimeSeconds: number;
  timestamp: string;
  requestId?: string;
}

export interface CreateAppOptions {
  config?: AppEnv;
  emailAdapter?: EmailDeliveryAdapter;
  aiProvider?: AiProvider | null;
}

export function createApp(optionsOrConfig?: CreateAppOptions | AppEnv): Express {
  const isOptions =
    optionsOrConfig !== undefined &&
    ('config' in optionsOrConfig ||
      'emailAdapter' in optionsOrConfig ||
      'aiProvider' in optionsOrConfig);
  const config: AppEnv = isOptions
    ? (optionsOrConfig.config ?? defaultEnv)
    : ((optionsOrConfig as AppEnv | undefined) ?? defaultEnv);
  const emailAdapter: EmailDeliveryAdapter = isOptions
    ? (optionsOrConfig.emailAdapter ?? new SafeNoopEmailAdapter())
    : new SafeNoopEmailAdapter();

  const app = express();

  app.disable('x-powered-by');
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-origin' },
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }
        if (config.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not allowed by CORS policy'));
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestIdMiddleware);
  app.use(sanitizeInputMiddleware);

  const handleHealth = (req: Request, res: Response): void => {
    const dbState: DatabaseConnectionState = config.MONGODB_URI
      ? getDatabaseStatus()
      : getDatabaseStatus() === 'connected'
        ? 'connected'
        : 'not_configured';

    const payload: HealthResponse = {
      status: 'ok',
      service: 'lbi-backend',
      phase: 'phase-2-domain-data-isolation',
      environment: config.LBI_ENV,
      targetDatabase: config.MONGODB_DB_NAME,
      databaseConnection: dbState,
      uptimeSeconds: Math.round(process.uptime() * 100) / 100,
      timestamp: new Date().toISOString(),
      requestId: req.requestId,
    };
    res.status(200).json(payload);
  };

  app.get('/health', handleHealth);
  app.get('/api/v1/health', handleHealth);

  const aiProvider =
    isOptions && optionsOrConfig.aiProvider !== undefined
      ? optionsOrConfig.aiProvider
      : createAiProvider(config);

  app.use('/api/v1/auth', createAuthRouter(config, emailAdapter));
  app.use('/api/v1/businesses', createBusinessRouter(config));
  app.use('/api/v1/investors', createInvestorRouter(config));
  app.use('/api/v1/investors', createInvestorPortalRouter(config, aiProvider));
  app.use('/api/v1/agreements', createAgreementsRouter(config));
  app.use('/api/v1/industrial', createIndustrialRouter(config));
  app.use('/api/v1/public', createPublicWebsiteRouter());
  app.use('/api/v1/customer', createCustomerPortalRouter(config));
  app.use('/api/v1/owner', createOwnerRouter(config, aiProvider));
  app.use('/api/v1/owner', createOwnerWebsiteRouter(config));
  app.use('/api/v1/support', createSupportRouter(config));
  app.use('/api/v1/admin', createAdminRouter(config, aiProvider));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
