import { ADMIN_ROLES, PERMISSIONS } from '../../auth/permissions';
import {
  computeAdminDashboard,
  computePlatformAnalytics,
} from '../../admin/admin-governance.module';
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

const ADMIN_CAPABILITIES: readonly AgentCapability[] = [
  'admin_platform_analytics',
  'admin_registration_trends',
  'admin_verification_summaries',
  'admin_platform_activity',
  'admin_operational_statistics',
];

/**
 * Admin Intelligence Agent Adapter (Owner: Srinu).
 * Strictly PII-free platform aggregations reusing computeAdminDashboard & computePlatformAnalytics.
 */
export const adminIntelligenceAgent: RegisteredAgent = {
  agentId: 'admin_intelligence_agent',
  agentName: 'Admin Intelligence Agent',
  owner: 'Srinu',
  description:
    'Provides authorized, PII-free platform analytics, registration trends, verification workloads, and operational statistics.',
  version: '2.0.0',
  capabilities: ADMIN_CAPABILITIES,
  supportedRoles: [...ADMIN_ROLES],
  requiredPermissions: [
    PERMISSIONS.ADMIN_ANALYTICS_READ,
    PERMISSIONS.ADMIN_DASHBOARD_READ,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'AVAILABLE',
    reason: 'Connected to live MongoDB admin governance aggregations.',
  }),

  async execute(input: AgentInput): Promise<AgentOutput> {
    const { context, capability } = input;
    const nowIso = new Date().toISOString();

    const [dashboard, analytics] = await Promise.all([
      computeAdminDashboard(),
      computePlatformAnalytics(),
    ]);

    const currentMonthKey = new Date().toISOString().slice(0, 7);
    const currentMonthBusinesses =
      analytics.businessRegistrationsOverTime.find((m) => m.month === currentMonthKey)?.count ?? 0;

    const metrics: MasterAiMetric[] = [
      {
        key: 'total_users',
        label: 'Total Registered Users',
        value: dashboard.kpis.totalUsers,
        source: 'computeAdminDashboard',
      },
      {
        key: 'registered_businesses',
        label: 'Total Registered Businesses',
        value: dashboard.kpis.registeredBusinesses,
        source: 'computeAdminDashboard',
      },
      {
        key: 'businesses_registered_current_month',
        label: `Businesses Registered (${currentMonthKey})`,
        value: currentMonthBusinesses,
        period: currentMonthKey,
        source: 'computePlatformAnalytics',
      },
      {
        key: 'verified_businesses',
        label: 'Verified Businesses',
        value: dashboard.kpis.verifiedBusinesses,
        source: 'computeAdminDashboard',
      },
      {
        key: 'pending_business_verifications',
        label: 'Pending Business Verifications',
        value: dashboard.kpis.pendingBusinessVerifications,
        source: 'computeAdminDashboard',
      },
      {
        key: 'pending_investor_verifications',
        label: 'Pending Investor Verifications',
        value: dashboard.kpis.pendingInvestorVerifications,
        source: 'computeAdminDashboard',
      },
      {
        key: 'active_opportunities',
        label: 'Published Investment Opportunities',
        value: dashboard.kpis.activeOpportunities,
        source: 'computeAdminDashboard',
      },
      {
        key: 'open_support_tickets',
        label: 'Open Support Tickets',
        value: dashboard.kpis.openSupportTickets,
        source: 'computeAdminDashboard',
      },
    ];

    const findings: MasterAiFinding[] = [
      {
        category: 'platform_registrations',
        title: 'Platform user & business registration summary',
        severity: 'info',
        explanation: `${dashboard.kpis.totalUsers} users (${dashboard.kpis.businessOwners} owners, ${dashboard.kpis.investors} investors, ${dashboard.kpis.customers} customers) and ${dashboard.kpis.registeredBusinesses} businesses (${currentMonthBusinesses} registered in ${currentMonthKey}).`,
      },
      {
        category: 'verification_workload',
        title: 'Verification & governance backlog',
        severity:
          dashboard.kpis.pendingBusinessVerifications + dashboard.kpis.pendingInvestorVerifications > 10
            ? 'warning'
            : 'info',
        explanation: `${dashboard.kpis.pendingBusinessVerifications} pending business verification(s), ${dashboard.kpis.pendingInvestorVerifications} pending investor KYC review(s), and ${dashboard.kpis.pendingOpportunityReviews} pending opportunity review(s).`,
      },
    ];

    const evidence: AgentEvidence[] = [
      {
        sourceCollection: 'users,businesses,investor_verifications,investment_opportunities,support_tickets,admin_action_logs',
        serviceName: 'computeAdminDashboard + computePlatformAnalytics',
        recordIds: dashboard.recentActivity.map((a) => a.id).slice(0, 10),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      },
    ];

    const summary =
      capability === 'admin_registration_trends'
        ? `Platform has ${dashboard.kpis.registeredBusinesses} total registered businesses (${currentMonthBusinesses} registered in ${currentMonthKey}) and ${dashboard.kpis.totalUsers} total users.`
        : capability === 'admin_verification_summaries'
          ? `Verification queue: ${dashboard.kpis.pendingBusinessVerifications} pending businesses, ${dashboard.kpis.pendingInvestorVerifications} pending investors, ${dashboard.kpis.pendingOpportunityReviews} pending opportunities.`
          : `Platform overview: ${dashboard.kpis.totalUsers} users, ${dashboard.kpis.registeredBusinesses} businesses (${dashboard.kpis.verifiedBusinesses} verified), ${dashboard.kpis.activeOpportunities} active opportunities, ${dashboard.kpis.openSupportTickets} open support tickets.`;

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability,
      status: 'SUCCESS',
      summary,
      metrics,
      findings,
      risks: [],
      recommendations: [],
      chartData: [],
      evidence,
      sourceRecordIds: dashboard.recentActivity.map((a) => a.id).slice(0, 10),
      limitations: ['Strictly PII-free platform governance summary; private financial details omitted.'],
      dataAvailable: true,
    };
  },
};
