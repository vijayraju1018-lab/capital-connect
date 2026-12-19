import { Router } from 'express';
import { AuthMiddlewareContract } from '../core/types';
import {
  AuthEmailAdapter,
  createAuthRouter,
  SharedAuthConfig,
} from '../modules/auth';
import {
  AiProviderContract,
  CentralRiskAssessmentAdapter,
  MasterAiAgentAdapter,
  DocumentStorageProvider,
  NotificationDeliveryProvider,
  createBusinessOwnerRouter,
} from '../modules/business-owner';
import { healthRouter } from '../modules/health';

export interface ModuleRouteRegistration {
  name: string;
  owner: string;
  basePath: string;
  router: Router;
}

export interface ApiRouterOptions {
  auth?: AuthMiddlewareContract;
  authConfig?: SharedAuthConfig;
  authEmailAdapter?: AuthEmailAdapter;
  documentStorage?: DocumentStorageProvider;
  aiProvider?: AiProviderContract;
  aiRateLimitMaxPerMinute?: number;
  riskAssessmentAdapter?: CentralRiskAssessmentAdapter;
  masterAiAgent?: MasterAiAgentAdapter;
  emailProvider?: NotificationDeliveryProvider;
}

/**
 * Mounts module routers onto the central API router after validating each basePath.
 */
export function registerModuleRoutes(
  parentRouter: Router,
  registrations: readonly ModuleRouteRegistration[]
): void {
  for (const registration of registrations) {
    if (!registration.basePath.startsWith('/')) {
      throw new Error(
        `Invalid module basePath "${registration.basePath}" for module "${registration.name}": must start with "/"`
      );
    }

    parentRouter.use(registration.basePath, registration.router);
  }
}

export function buildModuleRegistrations(
  options: ApiRouterOptions = {}
): readonly ModuleRouteRegistration[] {
  return [
    {
      name: 'auth',
      owner: 'shared',
      basePath: '/auth',
      router: createAuthRouter({
        config: options.authConfig,
        emailAdapter: options.authEmailAdapter,
      }),
    },
    {
      name: 'health',
      owner: 'shared',
      basePath: '/health',
      router: healthRouter,
    },
    {
      name: 'business-owner',
      owner: 'Lasya',
      basePath: '/business-owner',
      router: createBusinessOwnerRouter({
        auth: options.auth,
        storage: options.documentStorage,
        aiProvider: options.aiProvider,
        aiRateLimitMaxPerMinute: options.aiRateLimitMaxPerMinute,
        riskAssessmentAdapter: options.riskAssessmentAdapter,
        masterAiAgent: options.masterAiAgent,
        emailProvider: options.emailProvider,
      }),
    },
    // Future team module mounts (to be enabled as each module is implemented):
    // { name: 'auth', owner: 'Srinu', basePath: '/auth', router: authRouter },
    // { name: 'investor', owner: 'Vijay Raju', basePath: '/investor', router: investorRouter },
  ];
}

export function createApiRouter(options: ApiRouterOptions = {}): Router {
  const router = Router();
  registerModuleRoutes(router, buildModuleRegistrations(options));
  return router;
}

export const moduleRegistrations: readonly ModuleRouteRegistration[] = buildModuleRegistrations();

const apiRouter = createApiRouter();

export { apiRouter };
