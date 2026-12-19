import { Router } from 'express';
import { AuthMiddlewareContract } from '../core/types';
import {
  AuthEmailAdapter,
  createAuthRouter,
  createCoreAdminRouter,
  SharedAuthConfig,
} from '../modules/auth';
import {
  AiProviderContract,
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
      name: 'health',
      owner: 'shared',
      basePath: '/health',
      router: healthRouter,
    },
    {
      name: 'auth',
      owner: 'Srinu',
      basePath: '/auth',
      router: createAuthRouter({
        config: options.authConfig,
        emailAdapter: options.authEmailAdapter,
      }),
    },
    {
      name: 'admin',
      owner: 'Srinu',
      basePath: '/admin',
      router: createCoreAdminRouter({
        config: options.authConfig,
        emailAdapter: options.authEmailAdapter,
      }),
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
        emailProvider: options.emailProvider,
      }),
    },
    // Future team module mount (next phase — Vijay Raju):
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
