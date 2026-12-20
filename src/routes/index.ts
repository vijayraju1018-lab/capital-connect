import { Router } from 'express';
import { AuthMiddlewareContract } from '../core/types';
import { createExtendedAdminRouter } from '../modules/admin/admin-governance.module';
import { createAgreementsRouter } from '../modules/agreements/agreements.module';
import {
  AuthEmailAdapter,
  createAuthRouter,
  createCoreAdminRouter,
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
import {
  createInvestorIntelligenceSubRouter,
  createOwnerIntelligenceSubRouter,
} from '../modules/analytics-suite/portal-intelligence.module';
import {
  createInvestorFoundationRouter,
  createOwnerInvestorRelationsSubRouter,
} from '../modules/investor/investor-foundation.module';
import { createInvestorVirtualMarketSubRouter } from '../modules/investor/investor-virtual-market.module';
import {
  createCustomerPortalRouter,
  createOwnerWebsiteSubRouter,
  createPublicWebsiteRouter,
} from '../modules/public-website/public-website.module';
import { createSupportRouter } from '../modules/support/support.module';
import { createDealsRouter } from '../modules/deals/deals.module';
import { createDocumentsRouter } from '../modules/documents';
import {
  createMasterAiRouter,
  MasterAiAgentRegistry,
  MasterAiProviderService,
} from '../modules/master-ai';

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
  documentUploadRateLimitMaxPerMinute?: number;
  riskAssessmentAdapter?: CentralRiskAssessmentAdapter;
  masterAiAgent?: MasterAiAgentAdapter;
  emailProvider?: NotificationDeliveryProvider;
  masterAiRegistry?: MasterAiAgentRegistry;
  masterAiProviderService?: MasterAiProviderService;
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
  const adminCombinedRouter = Router();
  adminCombinedRouter.use(
    createCoreAdminRouter({
      config: options.authConfig,
      emailAdapter: options.authEmailAdapter,
    }),
  );
  adminCombinedRouter.use(createExtendedAdminRouter(options.authConfig));

  const businessOwnerCombinedRouter = createBusinessOwnerRouter({
    auth: options.auth,
    storage: options.documentStorage,
    aiProvider: options.aiProvider,
    aiRateLimitMaxPerMinute: options.aiRateLimitMaxPerMinute,
    riskAssessmentAdapter: options.riskAssessmentAdapter,
    masterAiAgent: options.masterAiAgent,
    emailProvider: options.emailProvider,
  });

  // Mount Srinu owner public-website, customer-enquiry, investor-relations & intelligence-suite sub-routes only when real auth is wired
  if (options.auth) {
    businessOwnerCombinedRouter.use(createOwnerWebsiteSubRouter(options.authConfig));
    businessOwnerCombinedRouter.use(createOwnerInvestorRelationsSubRouter(options.authConfig));
    businessOwnerCombinedRouter.use(createOwnerIntelligenceSubRouter(options.authConfig));
  }

  const investorCombinedRouter = Router();
  investorCombinedRouter.use(createInvestorFoundationRouter(options.authConfig));
  investorCombinedRouter.use(createInvestorIntelligenceSubRouter(options.authConfig));
  investorCombinedRouter.use(createInvestorVirtualMarketSubRouter(options.authConfig));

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
      name: 'agreements',
      owner: 'Srinu',
      basePath: '/agreements',
      router: createAgreementsRouter(options.authConfig),
    },
    {
      name: 'support',
      owner: 'Srinu',
      basePath: '/support',
      router: createSupportRouter(options.authConfig),
    },
    {
      name: 'admin',
      owner: 'Srinu',
      basePath: '/admin',
      router: adminCombinedRouter,
    },
    {
      name: 'public',
      owner: 'Srinu',
      basePath: '/public',
      router: createPublicWebsiteRouter(),
    },
    {
      name: 'customer',
      owner: 'Srinu',
      basePath: '/customer',
      router: createCustomerPortalRouter(options.authConfig),
    },
    {
      name: 'investor',
      owner: 'Srinu + Vijay Raju',
      basePath: '/investor',
      router: investorCombinedRouter,
    },
    {
      name: 'business-owner',
      owner: 'Lasya',
      basePath: '/business-owner',
      router: businessOwnerCombinedRouter,
    },
    {
      name: 'documents',
      owner: 'Srinu',
      basePath: '/documents',
      router: createDocumentsRouter({
        authConfig: options.authConfig,
        storage: options.documentStorage,
        providerService: options.masterAiProviderService,
        uploadRateLimitMaxPerMinute: options.documentUploadRateLimitMaxPerMinute,
      }),
    },
    {
      name: 'deals',
      owner: 'Srinu + Vijay + Sahithi',
      basePath: '/deals',
      router: createDealsRouter(options.authConfig),
    },
    {
      name: 'master-ai',
      owner: 'Srinu',
      basePath: '/ai',
      router: createMasterAiRouter({
        authConfig: options.authConfig,
        registry: options.masterAiRegistry,
        providerService: options.masterAiProviderService,
        rateLimitMaxPerMinute: options.aiRateLimitMaxPerMinute,
        documentStorage: options.documentStorage,
      }),
    },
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
