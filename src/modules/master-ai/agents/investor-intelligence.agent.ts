import { PERMISSIONS } from '../../auth/permissions';
import { InvestmentOpportunityModel } from '../../admin/admin-governance.module';
import { BusinessModel } from '../../business-owner/models';
import {
  buildDiscoverableBusinessSnapshot,
  InvestorBusinessInterestModel,
  InvestorDueDiligenceNoteModel,
  InvestorPreferencesModel,
  InvestorResearchReportModel,
  InvestorWatchlistModel,
} from '../../investor/investor-foundation.module';
import {
  AgentCapability,
  AgentEvidence,
  AgentInput,
  AgentOutput,
  MasterAiFinding,
  MasterAiMetric,
  MasterAiRecommendation,
  MasterAiRisk,
  RegisteredAgent,
} from '../contracts/master-ai.types';
import {
  agentInputValidationSchema,
  agentOutputValidationSchema,
} from '../contracts/master-ai.validators';

const INVESTOR_CAPABILITIES: readonly AgentCapability[] = [
  'investor_analysis',
  'investor_business_comparison',
  'investor_opportunity_matching',
  'investor_investment_risk',
  'investor_portfolio_analysis',
  'investor_due_diligence',
  'investor_business_valuation',
  'investor_watchlist_analysis',
  'investor_paper_trading_analysis',
];

const UNAVAILABLE_INVESTOR_CAPABILITIES: readonly AgentCapability[] = [
  'investor_business_valuation',
  'investor_paper_trading_analysis',
];

const NON_ADVISORY_DISCLAIMER =
  'Informational analysis based strictly on verified LBI disclosures. Does not constitute regulated SEBI investment advice, valuation guarantee, or real-money securities execution.';

/**
 * Investor Intelligence Agent Adapter (Owner: Vijay + Srinu foundation).
 * Reuses verified investor-foundation persistence & snapshot logic while honestly reporting
 * unavailable Vijay capabilities (business valuation & paper trading) without fabricating output.
 */
export const investorIntelligenceAgent: RegisteredAgent = {
  agentId: 'investor_intelligence_agent',
  agentName: 'Investor Intelligence Agent',
  owner: 'Vijay',
  description:
    'Adapts LBI investor opportunity discovery, side-by-side comparison, risk scoring, portfolio, watchlist, and due diligence services.',
  version: '2.0.0',
  capabilities: INVESTOR_CAPABILITIES,
  supportedRoles: ['INVESTOR'],
  requiredPermissions: [
    PERMISSIONS.INVESTOR_DISCOVERY_READ,
    PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN,
    PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN,
    PERMISSIONS.INVESTOR_AI_ANALYST_USE_OWN,
  ],
  inputSchema: agentInputValidationSchema,
  outputSchema: agentOutputValidationSchema,
  availability: () => ({
    available: true,
    status: 'PARTIALLY_AVAILABLE',
    unavailableCapabilities: UNAVAILABLE_INVESTOR_CAPABILITIES,
    missingDependency:
      'Vijay standalone business valuation engine and simulated paper-trading engine are not yet implemented in vijay-backend.',
    reason:
      'Opportunity matching, comparison, risk assessment, portfolio, watchlist, and due diligence are live. Business valuation and paper trading analysis are unavailable pending Vijay module delivery.',
  }),

  async execute(input: AgentInput): Promise<AgentOutput> {
    const { context, capability } = input;
    const nowIso = new Date().toISOString();

    if (UNAVAILABLE_INVESTOR_CAPABILITIES.includes(capability)) {
      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: 'UNAVAILABLE',
        summary: `Capability "${capability}" is currently unavailable pending Vijay's Investor Intelligence module implementation.`,
        metrics: [],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [],
        sourceRecordIds: [],
        limitations: [
          `${capability} is not implemented on vijay-backend yet (capital-connect-investor contains placeholder routes only).`,
          NON_ADVISORY_DISCLAIMER,
        ],
        dataAvailable: false,
        error: {
          code: 'INVESTOR_CAPABILITY_UNAVAILABLE',
          message: `Vijay module dependency missing for capability "${capability}".`,
          retryable: false,
        },
      };
    }

    const investorUserId = context.authorizedInvestorId ?? context.authenticatedUserId;
    const metrics: MasterAiMetric[] = [];
    const findings: MasterAiFinding[] = [];
    const risks: MasterAiRisk[] = [];
    const recommendations: MasterAiRecommendation[] = [];
    const evidence: AgentEvidence[] = [];
    const sourceRecordIds = new Set<string>();
    const limitations: string[] = [NON_ADVISORY_DISCLAIMER];

    if (capability === 'investor_business_comparison') {
      if (context.compareBusinessIds.length < 2) {
        return {
          agentId: this.agentId,
          agentName: this.agentName,
          capability,
          status: 'INSUFFICIENT_DATA',
          summary:
            'Please provide at least two approved, investor-discoverable business IDs in compareBusinessIds to run a side-by-side comparison.',
          metrics: [],
          findings: [],
          risks: [],
          recommendations: [
            {
              priority: 'MEDIUM',
              action: 'Pass 2 to 5 approved business IDs in compareBusinessIds',
              rationale: 'Comparison strictly evaluates verified LBI disclosures without inventing businesses.',
            },
          ],
          chartData: [],
          evidence: [],
          sourceRecordIds: [],
          limitations: [...limitations, 'Fewer than 2 compareBusinessIds supplied.'],
          dataAvailable: false,
        };
      }

      const snapshots = await Promise.all(
        context.compareBusinessIds.map((id) => buildDiscoverableBusinessSnapshot(id)),
      );

      for (const snap of snapshots) {
        sourceRecordIds.add(snap.businessId);
        metrics.push(
          {
            key: `revenue_${snap.businessId}`,
            label: `${snap.businessName} Revenue`,
            value: (snap.financialsPaise.revenuePaise / 100).toFixed(2),
            minorUnits: snap.financialsPaise.revenuePaise,
            currency: 'INR',
            source: 'buildDiscoverableBusinessSnapshot',
          },
          {
            key: `risk_score_${snap.businessId}`,
            label: `${snap.businessName} Risk Score`,
            value: snap.riskAssessment.riskScore,
            unit: '/100',
            source: 'buildDiscoverableBusinessSnapshot',
          },
        );
        findings.push({
          category: 'business_comparison',
          title: `${snap.businessName} (${snap.industry}, ${snap.city})`,
          severity: snap.riskAssessment.riskBand === 'HIGH' ? 'critical' : 'info',
          explanation: `Risk Band: ${snap.riskAssessment.riskBand} (${snap.riskAssessment.riskScore}/100); Disclosed Revenue: ₹${(snap.financialsPaise.revenuePaise / 100).toLocaleString('en-IN')}; Net Profit: ₹${(snap.financialsPaise.netProfitPaise / 100).toLocaleString('en-IN')}.`,
          evidenceRefs: [snap.businessId],
        });
      }

      evidence.push({
        sourceCollection: 'businesses,investment_opportunities,revenue_records,expense_records',
        serviceName: 'buildDiscoverableBusinessSnapshot',
        recordIds: Array.from(sourceRecordIds),
        reportingPeriod: context.analysisPeriod.label,
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: 'SUCCESS',
        summary: `Compared ${snapshots.length} approved businesses: ${snapshots
          .map((s) => `${s.businessName} (Risk: ${s.riskAssessment.riskBand} ${s.riskAssessment.riskScore}/100)`)
          .join(' vs ')}.`,
        metrics,
        findings,
        risks,
        recommendations,
        chartData: [],
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations,
        dataAvailable: true,
      };
    }

    if (capability === 'investor_portfolio_analysis' || capability === 'investor_watchlist_analysis') {
      const [watchlists, interests, notes, researchReports] = await Promise.all([
        InvestorWatchlistModel.find({ investorUserId }).lean(),
        InvestorBusinessInterestModel.find({ investorUserId }).lean(),
        InvestorDueDiligenceNoteModel.find({ investorUserId }).lean(),
        InvestorResearchReportModel.find({ investorUserId })
          .select('_id businessName riskBand riskScore')
          .lean(),
      ]);

      for (const w of watchlists) sourceRecordIds.add(w._id.toString());
      for (const i of interests) sourceRecordIds.add(i._id.toString());
      for (const rep of researchReports) sourceRecordIds.add(rep._id.toString());

      const totalCommittedPaise = interests.reduce(
        (sum, item) => sum + (item.proposedAmountPaise ?? 0),
        0,
      );
      const acceptedCount = interests.filter((i) => i.status === 'ACCEPTED').length;
      const pendingCount = interests.filter((i) => i.status === 'SUBMITTED' || i.status === 'UNDER_REVIEW').length;
      const highRiskReports = researchReports.filter((r) => r.riskBand === 'HIGH');

      metrics.push(
        {
          key: 'watchlist_count',
          label: 'Saved Watchlist Items',
          value: watchlists.length,
          source: 'InvestorWatchlistModel',
        },
        {
          key: 'eoi_total_count',
          label: 'Expressions of Interest',
          value: interests.length,
          source: 'InvestorBusinessInterestModel',
        },
        {
          key: 'eoi_proposed_commitment',
          label: 'Total Proposed EOI Amount',
          value: (totalCommittedPaise / 100).toFixed(2),
          minorUnits: totalCommittedPaise,
          currency: 'INR',
          source: 'InvestorBusinessInterestModel',
        },
        {
          key: 'due_diligence_notes_count',
          label: 'Due Diligence Notes',
          value: notes.length,
          source: 'InvestorDueDiligenceNoteModel',
        },
        {
          key: 'research_reports_count',
          label: 'Persisted Investor Research Reports',
          value: researchReports.length,
          source: 'InvestorResearchReportModel',
        },
        {
          key: 'high_risk_researched_businesses',
          label: 'Researched Businesses in HIGH Risk Band',
          value: highRiskReports.length,
          source: 'InvestorResearchReportModel',
        },
      );

      if (highRiskReports.length > 0) {
        findings.push({
          category: 'investor_research_risk_distribution',
          title: `${highRiskReports.length} of ${researchReports.length} researched business(es) fall in HIGH risk band`,
          severity: 'warning',
          explanation: `Persisted investor research reports identify HIGH-band risk indicators for: ${highRiskReports
            .slice(0, 5)
            .map((r) => `${r.businessName} (${r.riskScore}/100)`)
            .join(', ')}.`,
          isProvenRootCause: false,
          evidenceRefs: highRiskReports.map((r) => r._id.toString()),
        });
      }

      const highRiskNotes = notes.filter((n) => n.riskRating === 'HIGH' && n.status !== 'CLOSED');
      if (highRiskNotes.length > 0) {
        risks.push({
          category: 'portfolio_due_diligence',
          title: `${highRiskNotes.length} open HIGH-risk due diligence note(s)`,
          level: 'HIGH',
          description: 'Unresolved high-risk diligence items exist in your private research workspace.',
          mitigation: 'Request owner clarification or verification documents before advancing EOIs.',
        });
      }

      const hasData =
        watchlists.length > 0 ||
        interests.length > 0 ||
        notes.length > 0 ||
        researchReports.length > 0;
      evidence.push({
        sourceCollection:
          'investor_watchlists,investor_business_interests,investor_due_diligence_notes,investor_research_reports',
        serviceName:
          'InvestorWatchlistModel + InvestorBusinessInterestModel + InvestorResearchReportModel',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: hasData ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary: hasData
          ? `Portfolio overview: ${watchlists.length} watchlist item(s), ${interests.length} EOI(s) (${acceptedCount} accepted, ${pendingCount} pending) totaling ₹${(totalCommittedPaise / 100).toLocaleString('en-IN')}, and ${notes.length} due diligence note(s).`
          : 'Your investor portfolio currently has no watchlist entries, expressions of interest, or due diligence notes.',
        metrics,
        findings,
        risks,
        recommendations,
        chartData: [],
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: hasData ? limitations : [...limitations, 'No investor portfolio records found yet.'],
        dataAvailable: hasData,
      };
    }

    if (capability === 'investor_opportunity_matching') {
      const [prefs, publishedOpps] = await Promise.all([
        InvestorPreferencesModel.findOne({ investorUserId }).lean(),
        InvestmentOpportunityModel.find({ publicationStatus: 'PUBLISHED' })
          .sort({ updatedAt: -1 })
          .limit(20)
          .lean(),
      ]);

      const bizIds = publishedOpps.map((o) => o.businessId);
      const approvedBusinesses = await BusinessModel.find({
        _id: { $in: bizIds },
        isActive: true,
        verificationStatus: 'approved',
        'investorDisclosure.profileDiscoverable': true,
      })
        .select('_id businessName industry category location')
        .lean();
      const bizMap = new Map(approvedBusinesses.map((b) => [b._id.toString(), b]));

      const matched = publishedOpps
        .filter((opp) => bizMap.has(opp.businessId.toString()))
        .map((opp) => {
          const biz = bizMap.get(opp.businessId.toString())!;
          sourceRecordIds.add(opp._id.toString());
          sourceRecordIds.add(biz._id.toString());
          const sectorMatch = prefs?.preferredSectors?.length
            ? prefs.preferredSectors.some(
                (s) => s.toLowerCase() === (biz.industry ?? '').toLowerCase(),
              )
            : false;
          const ticketMatch =
            prefs &&
            (prefs.minTicketPaise ?? 0) <= opp.targetAmountPaise &&
            (prefs.maxTicketPaise ? opp.targetAmountPaise <= prefs.maxTicketPaise : true);
          return { opp, biz, sectorMatch, ticketMatch };
        });

      metrics.push({
        key: 'published_opportunities_count',
        label: 'Verified Published Opportunities',
        value: matched.length,
        source: 'InvestmentOpportunityModel',
      });

      for (const item of matched.slice(0, 5)) {
        findings.push({
          category: 'opportunity_match',
          title: `${item.biz.businessName} — ${item.opp.title}`,
          severity: 'info',
          explanation: `Industry: ${item.biz.industry}; Target: ₹${(item.opp.targetAmountPaise / 100).toLocaleString('en-IN')}; Purpose: ${item.opp.fundingPurpose}.`,
          evidenceRefs: [item.opp._id.toString(), item.biz._id.toString()],
        });
      }

      evidence.push({
        sourceCollection: 'investment_opportunities,businesses,investor_preferences',
        serviceName: 'InvestmentOpportunityModel',
        recordIds: Array.from(sourceRecordIds).slice(0, 25),
        computedAt: nowIso,
        syntheticData: context.syntheticDataFlag,
      });

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: matched.length > 0 ? 'SUCCESS' : 'INSUFFICIENT_DATA',
        summary:
          matched.length > 0
            ? `Found ${matched.length} admin-approved, published investment opportunity(ies) matching discoverability rules.`
            : 'No published, admin-approved investment opportunities are currently available.',
        metrics,
        findings,
        risks,
        recommendations,
        chartData: [],
        evidence,
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: matched.length > 0 ? limitations : [...limitations, 'No published opportunities found.'],
        dataAvailable: matched.length > 0,
      };
    }

    // investor_analysis | investor_investment_risk | investor_due_diligence
    if (!context.authorizedBusinessId) {
      const notes = await InvestorDueDiligenceNoteModel.find({ investorUserId })
        .sort({ createdAt: -1 })
        .limit(15)
        .lean();
      for (const n of notes) sourceRecordIds.add(n._id.toString());

      return {
        agentId: this.agentId,
        agentName: this.agentName,
        capability,
        status: notes.length > 0 ? 'PARTIAL_SUCCESS' : 'INSUFFICIENT_DATA',
        summary:
          notes.length > 0
            ? `Loaded ${notes.length} personal due diligence note(s). Specify an approved businessId for business-specific risk assessment.`
            : 'Specify an approved discoverable businessId to run investor risk or due diligence analysis.',
        metrics: [
          {
            key: 'due_diligence_notes_count',
            label: 'Personal Due Diligence Notes',
            value: notes.length,
            source: 'InvestorDueDiligenceNoteModel',
          },
        ],
        findings: [],
        risks: [],
        recommendations: [],
        chartData: [],
        evidence: [
          {
            sourceCollection: 'investor_due_diligence_notes',
            serviceName: 'InvestorDueDiligenceNoteModel',
            recordIds: Array.from(sourceRecordIds),
            computedAt: nowIso,
            syntheticData: context.syntheticDataFlag,
          },
        ],
        sourceRecordIds: Array.from(sourceRecordIds),
        limitations: [...limitations, 'No specific businessId was provided for business-level snapshot analysis.'],
        dataAvailable: notes.length > 0,
      };
    }

    const [snapshot, notes] = await Promise.all([
      buildDiscoverableBusinessSnapshot(context.authorizedBusinessId),
      InvestorDueDiligenceNoteModel.find({
        investorUserId,
        businessId: context.authorizedBusinessId,
      }).lean(),
    ]);

    sourceRecordIds.add(snapshot.businessId);
    for (const n of notes) sourceRecordIds.add(n._id.toString());

    metrics.push(
      {
        key: 'disclosed_revenue',
        label: 'Disclosed Revenue',
        value: (snapshot.financialsPaise.revenuePaise / 100).toFixed(2),
        minorUnits: snapshot.financialsPaise.revenuePaise,
        currency: 'INR',
        source: 'buildDiscoverableBusinessSnapshot',
      },
      {
        key: 'disclosed_net_profit',
        label: 'Disclosed Net Profit',
        value: (snapshot.financialsPaise.netProfitPaise / 100).toFixed(2),
        minorUnits: snapshot.financialsPaise.netProfitPaise,
        currency: 'INR',
        source: 'buildDiscoverableBusinessSnapshot',
      },
      {
        key: 'investor_risk_score',
        label: 'Deterministic Risk Score',
        value: snapshot.riskAssessment.riskScore,
        unit: '/100',
        source: 'buildDiscoverableBusinessSnapshot',
      },
    );

    for (const f of snapshot.riskAssessment.factors) {
      findings.push({
        category: 'investor_risk_factor',
        title: snapshot.businessName,
        severity: snapshot.riskAssessment.riskBand === 'HIGH' ? 'critical' : 'info',
        explanation: f,
        evidenceRefs: [snapshot.businessId],
      });
    }

    risks.push({
      category: 'investment_risk',
      title: `${snapshot.businessName} Risk Band: ${snapshot.riskAssessment.riskBand}`,
      level: snapshot.riskAssessment.riskBand,
      description:
        snapshot.riskAssessment.dataGaps.length > 0
          ? `Data gaps noted: ${snapshot.riskAssessment.dataGaps.join(' ')}`
          : 'Risk band calculated deterministically from disclosed financials and operational indicators.',
    });

    evidence.push({
      sourceCollection: 'businesses,investment_opportunities,investor_due_diligence_notes',
      serviceName: 'buildDiscoverableBusinessSnapshot',
      recordIds: Array.from(sourceRecordIds),
      reportingPeriod: context.analysisPeriod.label,
      computedAt: nowIso,
      syntheticData: context.syntheticDataFlag,
    });

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      capability,
      status: 'SUCCESS',
      summary: `${snapshot.businessName}: Risk Band ${snapshot.riskAssessment.riskBand} (${snapshot.riskAssessment.riskScore}/100), Disclosed Revenue ₹${(snapshot.financialsPaise.revenuePaise / 100).toLocaleString('en-IN')}, ${notes.length} personal due diligence note(s).`,
      metrics,
      findings,
      risks,
      recommendations,
      chartData: [],
      evidence,
      sourceRecordIds: Array.from(sourceRecordIds),
      limitations: [...limitations, ...snapshot.riskAssessment.dataGaps],
      dataAvailable: true,
    };
  },
};
