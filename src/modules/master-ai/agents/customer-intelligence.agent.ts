import { PERMISSIONS, ROLES } from '../../auth/permissions';
import { BusinessWebsiteModel } from '../../public-website/public-website.module';
import {
  AgentCapability,
  AgentEvidence,
  AgentInput,
  AgentOutput,
  MasterAiFinding,
  MasterAiMetric,
  RegisteredAgent,
} from '../contracts/master-ai.types';
import {
  agentInputValidationSchema,
  agentOutputValidationSchema,
} from '../contracts/master-ai.validators';

const CUSTOMER_CAPABILITIES: readonly AgentCapability[] = [
  'customer_public_business_discovery',
  'customer_service_discovery',
  'customer_business_information',
  'customer_public_business_comparison',
  'customer_general_assistance',
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Customer Intelligence Agent Adapter (Owner: Srinu).
 * STRICT ISOLATION: Only queries published `business_websites` records (`status: 'published'`).
 * Private financial, ledger, inventory, investor, and unpublished business collections are NEVER imported or accessed.
 */
export const customerIntelligenceAgent: RegisteredAgent = {
  agentId: 'customer_intelligence_agent',
  agentName: 'Customer Intelligence Agent',
  owner: 'Srinu',
  description:
    'Discovers published local businesses, public services, opening hours, and contact information strictly from published public websites.',
  version: '2.0.0',
  capabilities: CUSTOMER_CAPABILITIES,
  supportedRoles: [...ROLES],
  requiredPermissions: [PERMISSIONS.CUSTOMER_PUBLIC_BROWSE],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    reason: 'Connected to published public business websites directory.',
  }),

  async execute(input: AgentInput): Promise<AgentOutput> {
    const { context, capability, parameters } = input;
    const nowIso = new Date().toISOString();

    const filter: Record<string, unknown> = { status: 'PUBLISHED' };
    const cityHint = typeof parameters.cityHint === 'string' ? parameters.cityHint.trim() : '';
    if (cityHint) {
      const rx = new RegExp(escapeRegex(cityHint), 'i');
      filter.$or = [{ city: rx }, { district: rx }, { state: rx }];
    }
    if (context.authorizedBusinessId) {
      filter.businessId = context.authorizedBusinessId;
    }

    const websites = await BusinessWebsiteModel.find(filter)
      .select(
        '_id businessId slug displayName tagline city district state services products phone whatsappNumber email openingHours',
      )
      .sort({ publishedAt: -1 })
      .limit(10)
      .lean();

    const sourceRecordIds = websites.map((w) => w._id.toString());
    const metrics: MasterAiMetric[] = [
      {
        key: 'published_businesses_found',
        label: 'Published Local Businesses Found',
        value: websites.length,
        source: 'BusinessWebsiteModel',
      },
    ];

    const findings: MasterAiFinding[] = websites.map((site) => {
      const serviceNames = (site.services ?? []).slice(0, 4).map((s) => s.name).join(', ');
      return {
        category: 'public_business',
        title: `${site.displayName} (${site.city}, ${site.state})`,
        severity: 'info',
        explanation: `${site.tagline ? `${site.tagline}. ` : ''}Public URL: /b/${site.slug}.${serviceNames ? ` Services: ${serviceNames}.` : ''}`,
        evidenceRefs: [site._id.toString()],
      };
    });

    const evidence: AgentEvidence[] = [
      {
        sourceCollection: 'business_websites',
        serviceName: 'BusinessWebsiteModel.find({ status: "PUBLISHED" })',
        recordIds: sourceRecordIds,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      },
    ];

    const hasData = websites.length > 0;
    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability,
      status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
      summary: hasData
        ? `Found ${websites.length} published local business(es)${cityHint ? ` matching "${cityHint}"` : ''}: ${websites
            .slice(0, 3)
            .map((w) => `${w.displayName} (${w.city})`)
            .join(', ')}.`
        : `No published local businesses matched your public search${cityHint ? ` in "${cityHint}"` : ''}.`,
      metrics,
      findings,
      risks: [],
      recommendations: [],
      chartData: [],
      evidence,
      sourceRecordIds,
      limitations: [
        'Customer discovery strictly returns published public business profiles; private business financials and investor data are never exposed.',
      ],
      dataAvailable: hasData,
    };
  },
};
