import { COMPLETE_DEMO_ACCOUNTS } from './seed-demo-complete';

const BASE_URL = process.env.LBI_DEMO_VERIFY_URL ?? 'http://localhost:3000';

async function apiJson<T = unknown>(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; headers: Headers; json: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json: json as T };
}

async function main(): Promise<void> {
  // Wait for backend readiness
  let ready = false;
  for (let i = 0; i < 20; i += 1) {
    try {
      const h = await apiJson<{ success?: boolean; data?: { database?: { dbName?: string } } }>(
        '/api/v1/health',
      );
      if (h.status === 200 && h.json.success) {
        ready = true;
        console.log(
          JSON.stringify({
            check: 'HEALTH',
            status: h.status,
            dbName: h.json.data?.database?.dbName,
          }),
        );
        break;
      }
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  if (!ready) throw new Error('Live server not ready at ' + BASE_URL);

  const tokensByKey = new Map<string, string>();
  const ownerBusinessesByKey = new Map<string, Array<{ id: string; name: string; status: string }>>();
  const accountResults: Array<Record<string, unknown>> = [];

  // 1. Sign in separately as EVERY ONE of the 10 demo accounts and verify portal data
  for (const acct of COMPLETE_DEMO_ACCOUNTS) {
    const login = await apiJson<{
      success?: boolean;
      data?: { accessToken?: string; user?: { role?: string; email?: string } };
    }>('/api/v1/auth/login', {
      method: 'POST',
      body: { email: acct.email, password: acct.password, deviceName: 'Demo Verification Script' },
    });

    if (login.status !== 200 || !login.json.data?.accessToken) {
      throw new Error(`Login failed for ${acct.email}: HTTP ${login.status}`);
    }
    const token = login.json.data.accessToken;
    tokensByKey.set(acct.key, token);

    const record: Record<string, unknown> = {
      account: acct.label,
      email: acct.email,
      role: login.json.data.user?.role,
      loginStatus: 'PASS',
    };

    if (acct.role === 'SUPER_ADMIN') {
      const dash = await apiJson<{ data?: { kpis?: Record<string, unknown> } }>(
        '/api/v1/admin/dashboard',
        { token },
      );
      const audits = await apiJson<{ data?: { events?: unknown[]; items?: unknown[] } }>(
        '/api/v1/admin/compliance/audit-stream',
        { token },
      );
      const docs = await apiJson<{ data?: { items?: unknown[] } }>('/api/v1/documents', { token });
      record.adminDashboardHttp = dash.status;
      record.kpis = dash.json.data?.kpis;
      record.auditLogsHttp = audits.status;
      record.centralDocsVisible = docs.json.data?.items?.length ?? 0;
    } else if (acct.role === 'BUSINESS_OWNER') {
      const bizRes = await apiJson<{
        data?:
          | Array<{ id?: string; _id?: string; businessName: string; verificationStatus: string }>
          | {
              items?: Array<{ id?: string; _id?: string; businessName: string; verificationStatus: string }>;
              businesses?: Array<{ id?: string; _id?: string; businessName: string; verificationStatus: string }>;
            };
      }>('/api/v1/business-owner/businesses', { token });
      const rawList = Array.isArray(bizRes.json.data)
        ? bizRes.json.data
        : bizRes.json.data?.items ?? bizRes.json.data?.businesses ?? [];
      const list = rawList.map((b) => ({
        id: String(b.id ?? b._id),
        name: b.businessName,
        status: b.verificationStatus,
      }));
      ownerBusinessesByKey.set(acct.key, list);

      const firstId = list[0]?.id;
      const fin = firstId
        ? await apiJson<{ data?: { trend?: unknown[]; monthlySeries?: unknown[] } }>(
            `/api/v1/business-owner/businesses/${firstId}/analytics/financial?fy=FY2025-26`,
            { token },
          )
        : null;
      const risk = firstId
        ? await apiJson<{ data?: { riskScore?: number; riskBand?: string; topReasons?: unknown[] } }>(
            `/api/v1/ai/master/risk-score/${firstId}`,
            { token },
          )
        : null;
      const deals = await apiJson<{ data?: { deals?: Array<{ dealCode: string; status: string; milestones?: unknown[] }> } }>(
        '/api/v1/deals',
        { token },
      );
      const docs = firstId
        ? await apiJson<{ data?: { items?: unknown[] } }>(
            `/api/v1/documents?businessId=${firstId}`,
            { token },
          )
        : null;

      record.ownedBusinesses = list.length;
      record.statuses = list.map((b) => b.status);
      record.financialAnalyticsHttp = fin?.status;
      record.sampleRiskScore = risk?.json.data?.riskScore;
      record.sampleRiskBand = risk?.json.data?.riskBand;
      record.dealsVisible = deals.json.data?.deals?.length ?? 0;
      record.docsOnFirstBiz = docs?.json.data?.items?.length ?? 0;
    } else if (acct.role === 'INVESTOR') {
      const portfolio = await apiJson<{ data?: Record<string, unknown> }>('/api/v1/investor/portfolio', { token });
      const opps = await apiJson<{ data?: { opportunities?: unknown[]; items?: unknown[] } }>(
        '/api/v1/investor/opportunities',
        { token },
      );
      const watch = await apiJson<{ data?: { items?: unknown[]; watchlist?: unknown[] } }>(
        '/api/v1/investor/watchlist',
        { token },
      );
      const comps = await apiJson<{ data?: { comparisons?: unknown[]; items?: unknown[] } }>(
        '/api/v1/investor/comparisons',
        { token },
      );
      const dd = await apiJson<{ data?: { notes?: unknown[]; items?: unknown[] } }>(
        '/api/v1/investor/due-diligence',
        { token },
      );
      const deals = await apiJson<{
        data?: { deals?: Array<{ dealCode: string; status: string; milestones?: unknown[]; termSheets?: unknown[]; documents?: unknown[] }> };
      }>('/api/v1/deals', { token });
      const convs = await apiJson<{ data?: { conversations?: unknown[] } }>(
        '/api/v1/ai/master/conversations',
        { token },
      );

      record.portfolioHttp = portfolio.status;
      record.discoverableOpportunities =
        opps.json.data?.opportunities?.length ?? opps.json.data?.items?.length ?? 0;
      record.watchlistCount =
        watch.json.data?.items?.length ?? watch.json.data?.watchlist?.length ?? 0;
      record.comparisonsCount =
        comps.json.data?.comparisons?.length ?? comps.json.data?.items?.length ?? 0;
      record.dueDiligenceCount =
        dd.json.data?.notes?.length ?? dd.json.data?.items?.length ?? 0;
      record.deals = (deals.json.data?.deals ?? []).map((d) => ({
        code: d.dealCode,
        status: d.status,
        milestones: d.milestones?.length ?? 0,
        termSheets: d.termSheets?.length ?? 0,
        docs: d.documents?.length ?? 0,
      }));
      record.aiConversations = convs.json.data?.conversations?.length ?? 0;
    } else if (acct.role === 'CUSTOMER') {
      const dir = await apiJson<{ data?: { businesses?: unknown[]; websites?: unknown[]; items?: unknown[] } }>(
        '/api/v1/public/directory',
      );
      const profile = await apiJson('/api/v1/customer/profile', { token });
      record.publicDirectoryHttp = dir.status;
      record.publicBusinessesCount =
        dir.json.data?.businesses?.length ??
        dir.json.data?.websites?.length ??
        dir.json.data?.items?.length ??
        0;
      record.customerProfileHttp = profile.status;
    }

    accountResults.push(record);
  }

  // 2. Verify R2 live risk scores across Low / Moderate / High / Critical businesses + 100-business ROC-AUC
  const adminToken = tokensByKey.get('admin')!;
  const r2Val = await apiJson<{
    data?: {
      sampleSize?: number;
      rocAuc?: number;
      precision?: number;
      recall?: number;
      heldOutSplit?: { rocAuc?: number; sampleSize?: number };
    };
  }>('/api/v1/ai/master/risk-validation', { token: adminToken });

  const riskBandChecks: Array<Record<string, unknown>> = [];
  for (const [ownerKey, list] of ownerBusinessesByKey.entries()) {
    const ownerToken = tokensByKey.get(ownerKey)!;
    for (const biz of list) {
      const r = await apiJson<{ data?: { riskScore?: number; riskBand?: string; topReasons?: unknown[] } }>(
        `/api/v1/ai/master/risk-score/${biz.id}`,
        { token: ownerToken },
      );
      riskBandChecks.push({
        business: biz.name,
        verificationStatus: biz.status,
        riskScore: r.json.data?.riskScore,
        riskBand: r.json.data?.riskBand,
        topReasonsCount: r.json.data?.topReasons?.length ?? 0,
      });
    }
  }

  // 3. Verify all R4 security isolation scenarios LIVE
  const mfgToken = tokensByKey.get('owner_mfg')!;
  const invIndToken = tokensByKey.get('investor_ind')!;
  const invAgriToken = tokensByKey.get('investor_agri')!;
  const custToken = tokensByKey.get('customer_1')!;

  const mfgBizId = ownerBusinessesByKey.get('owner_mfg')![0].id;
  const agriBizId = ownerBusinessesByKey.get('owner_agri')![0].id;

  const r4OwnAccess = await apiJson(`/api/v1/business-owner/businesses/${mfgBizId}`, { token: mfgToken });
  const r4CrossOwner = await apiJson(`/api/v1/business-owner/businesses/${agriBizId}`, { token: mfgToken });
  const r4CrossOwnerFin = await apiJson(
    `/api/v1/business-owner/businesses/${agriBizId}/analytics/financial`,
    { token: mfgToken },
  );
  const r4InvAdmin = await apiJson('/api/v1/admin/dashboard', { token: invIndToken });
  const r4CustFin = await apiJson(
    `/api/v1/business-owner/businesses/${mfgBizId}/analytics/financial`,
    { token: custToken },
  );
  const r4Unauth = await apiJson('/api/v1/deals');

  // Cross-investor deal isolation: Investor 1 tries to open Investor 2's deal
  const inv2DealsRes = await apiJson<{ data?: { deals?: Array<{ _id?: string; id?: string }> } }>(
    '/api/v1/deals',
    { token: invAgriToken },
  );
  const inv2DealId = String(inv2DealsRes.json.data?.deals?.[0]?._id ?? inv2DealsRes.json.data?.deals?.[0]?.id ?? '');
  const r4CrossInvestorDeal = inv2DealId
    ? await apiJson(`/api/v1/deals/${inv2DealId}`, { token: invIndToken })
    : { status: 0, headers: new Headers(), json: {} };

  const rateLimitHeaderPresent =
    r4OwnAccess.headers.has('ratelimit-limit') || r4OwnAccess.headers.has('x-ratelimit-limit');

  // 4. Verify Phase 2 capabilities LIVE: 10 Master AI agents, Provider Status, Structured Analytics, Workspace & Virtual Market
  const agentsCheck = await apiJson<{ data?: { totalAgents?: number } }>('/api/v1/ai/master/agents', {
    token: adminToken,
  });
  const providerStatusCheck = await apiJson<{
    data?: { deterministicFallbackAvailable?: boolean; healthStatus?: string };
  }>('/api/v1/ai/master/providers/status', { token: mfgToken });
  const structuredAnalyticsCheck = await apiJson<{
    data?: { executiveSummary?: string; chartData?: unknown[]; riskIndicators?: unknown[] };
  }>('/api/v1/ai/master/analytics/structured', {
    method: 'POST',
    token: mfgToken,
    body: { businessId: mfgBizId, reportingPeriod: 'FY2025-26', focus: 'OVERVIEW' },
  });
  const workspaceCheck = await apiJson<{
    data?: { agentExecutionTrace?: unknown[]; riskProfile?: { overallRiskScore?: number } };
  }>('/api/v1/ai/master/workspace/analyze', {
    method: 'POST',
    token: mfgToken,
    body: {
      question: 'Analyze my business financial health and active deals',
      businessId: mfgBizId,
      analysisType: 'COMPREHENSIVE',
    },
  });
  const virtualWalletCheck = await apiJson<{
    data?: { simulationMode?: string; isRealMoney?: boolean; holdings?: unknown[] };
  }>('/api/v1/investor/market/wallet', { token: invIndToken });
  const r4CustVirtualMarket = await apiJson('/api/v1/investor/market/wallet', { token: custToken });

  // 5. Verify Phase 3 Deal Intelligence AI, Term-Sheet Version Comparison, Milestone Intelligence & Multi-Opportunity Comparison LIVE
  const inv1DealsRes = await apiJson<{ data?: { deals?: Array<{ _id?: string; termSheets?: unknown[] }> } }>(
    '/api/v1/deals',
    { token: invIndToken },
  );
  const inv1DealId = String(
    inv1DealsRes.json.data?.deals?.find((d) => (d.termSheets?.length ?? 0) >= 2)?._id ??
      inv1DealsRes.json.data?.deals?.[0]?._id ??
      '',
  );
  const dealAiCheck = inv1DealId
    ? await apiJson<{
        data?: { calculatedMetrics?: { dealAttractivenessScore?: number }; safeguards?: { guaranteedReturns?: boolean } };
      }>(`/api/v1/deals/${inv1DealId}/ai-analysis`, { token: invIndToken })
    : { status: 0, headers: new Headers(), json: {} };
  const termSheetIntelCheck = inv1DealId
    ? await apiJson<{ data?: { totalVersions?: number; safeguards?: { draftOnly?: boolean } } }>(
        `/api/v1/deals/${inv1DealId}/term-sheet/intelligence`,
        { token: invIndToken },
      )
    : { status: 0, headers: new Headers(), json: {} };
  const milestoneIntelCheck = inv1DealId
    ? await apiJson<{ data?: { dealProgress?: { totalMilestones?: number } } }>(
        `/api/v1/deals/${inv1DealId}/milestones/intelligence`,
        { token: invIndToken },
      )
    : { status: 0, headers: new Headers(), json: {} };
  const invOppsList = await apiJson<{ data?: { opportunities?: Array<{ id?: string; businessId?: string }> } }>(
    '/api/v1/investor/opportunities',
    { token: invIndToken },
  );
  const compareBizIds = (invOppsList.json.data?.opportunities ?? [])
    .map((o) => String(o.businessId ?? o.id ?? ''))
    .filter((id) => /^[0-9a-fA-F]{24}$/.test(id))
    .slice(0, 3);
  const dealCompareCheck =
    compareBizIds.length >= 2
      ? await apiJson<{ data?: { comparedCount?: number; comparisonRows?: unknown[]; chartData?: unknown[] } }>(
          '/api/v1/ai/master/deals/compare',
          { method: 'POST', token: invIndToken, body: { businessIds: compareBizIds } },
        )
      : { status: 0, headers: new Headers(), json: {} };

  // Phase 4 Live Document Intelligence & OCR checks on existing demo documents (non-destructive)
  const mfgDocsList = await apiJson<{ data?: { items?: Array<{ id?: string }> } }>(
    `/api/v1/documents?businessId=${mfgBizId}`,
    { token: mfgToken },
  );
  const demoDocId = String(mfgDocsList.json.data?.items?.[0]?.id ?? '');
  const phase4Analyze = demoDocId
    ? await apiJson<{
        data?: {
          analysis?: {
            documentCategory?: string;
            safeguards?: { autoApproved?: boolean; financialRecordsModified?: boolean };
          };
        };
      }>(`/api/v1/documents/${demoDocId}/analyze`, { method: 'POST', token: mfgToken, body: {} })
    : { status: 0, headers: new Headers(), json: {} };
  const phase4Status = demoDocId
    ? await apiJson<{ data?: { status?: { ocrRuntime?: { available?: boolean } } } }>(
        `/api/v1/documents/${demoDocId}/status`,
        { token: mfgToken },
      )
    : { status: 0, headers: new Headers(), json: {} };
  const phase4Class = demoDocId
    ? await apiJson<{ data?: { classification?: { documentCategory?: string } } }>(
        `/api/v1/documents/${demoDocId}/classification`,
        { token: mfgToken },
      )
    : { status: 0, headers: new Headers(), json: {} };
  const phase4Fin = demoDocId
    ? await apiJson<{
        data?: {
          financials?: { financialExtraction?: { safeguards?: { autoOverwritesFinancialLedger?: boolean } } };
        };
      }>(`/api/v1/documents/${demoDocId}/financials`, { token: mfgToken })
    : { status: 0, headers: new Headers(), json: {} };
  const phase4Summary = demoDocId
    ? await apiJson<{
        data?: { aiSummary?: { promptInjectionDefenseApplied?: boolean; executiveSummary?: string } };
      }>('/api/v1/ai/master/documents/summarize', {
        method: 'POST',
        token: mfgToken,
        body: { documentId: demoDocId, refresh: false },
      })
    : { status: 0, headers: new Headers(), json: {} };
  const agriOwnerToken = tokensByKey.get('owner_agri')!;
  const phase4CrossDocBlocked = demoDocId
    ? await apiJson(`/api/v1/documents/${demoDocId}/financials`, { token: agriOwnerToken })
    : { status: 0, headers: new Headers(), json: {} };

  const securityChecks = {
    ownerOwnBusinessAccess: { expected: 200, actual: r4OwnAccess.status, pass: r4OwnAccess.status === 200 },
    ownerCrossBusinessBlocked: {
      expected: '403|404',
      actual: r4CrossOwner.status,
      pass: r4CrossOwner.status === 403 || r4CrossOwner.status === 404,
    },
    ownerCrossFinancialsBlocked: {
      expected: '403|404',
      actual: r4CrossOwnerFin.status,
      pass: r4CrossOwnerFin.status === 403 || r4CrossOwnerFin.status === 404,
    },
    investorCrossDealBlocked: {
      expected: '403|404',
      actual: r4CrossInvestorDeal.status,
      pass: r4CrossInvestorDeal.status === 403 || r4CrossInvestorDeal.status === 404,
    },
    investorAdminActionBlocked: { expected: 403, actual: r4InvAdmin.status, pass: r4InvAdmin.status === 403 },
    customerPrivateFinancialsBlocked: { expected: 403, actual: r4CustFin.status, pass: r4CustFin.status === 403 },
    customerVirtualMarketBlocked: {
      expected: 403,
      actual: r4CustVirtualMarket.status,
      pass: r4CustVirtualMarket.status === 403,
    },
    unauthenticatedBlocked: { expected: 401, actual: r4Unauth.status, pass: r4Unauth.status === 401 },
    rateLimitHeadersActive: { expected: true, actual: rateLimitHeaderPresent, pass: rateLimitHeaderPresent },
    masterAiTenAgentsRegistered: {
      expected: 10,
      actual: agentsCheck.json.data?.totalAgents ?? 0,
      pass: agentsCheck.status === 200 && agentsCheck.json.data?.totalAgents === 10,
    },
    masterAiProviderStatusActive: {
      expected: true,
      actual: providerStatusCheck.json.data?.deterministicFallbackAvailable === true,
      pass:
        providerStatusCheck.status === 200 &&
        providerStatusCheck.json.data?.deterministicFallbackAvailable === true,
    },
    masterAiStructuredAnalyticsActive: {
      expected: true,
      actual:
        structuredAnalyticsCheck.status === 200 &&
        Boolean(structuredAnalyticsCheck.json.data?.executiveSummary) &&
        (structuredAnalyticsCheck.json.data?.chartData?.length ?? 0) >= 1,
      pass:
        structuredAnalyticsCheck.status === 200 &&
        Boolean(structuredAnalyticsCheck.json.data?.executiveSummary) &&
        (structuredAnalyticsCheck.json.data?.chartData?.length ?? 0) >= 1,
    },
    masterAiWorkspaceActive: {
      expected: true,
      actual: (workspaceCheck.json.data?.agentExecutionTrace?.length ?? 0) >= 5,
      pass:
        workspaceCheck.status === 200 &&
        (workspaceCheck.json.data?.agentExecutionTrace?.length ?? 0) >= 5 &&
        typeof workspaceCheck.json.data?.riskProfile?.overallRiskScore === 'number',
    },
    investorVirtualMarketSimulatedOnly: {
      expected: 'PAPER_TRADE_VIRTUAL_INVESTMENT',
      actual: virtualWalletCheck.json.data?.simulationMode ?? 'MISSING',
      pass:
        virtualWalletCheck.status === 200 &&
        virtualWalletCheck.json.data?.simulationMode === 'PAPER_TRADE_VIRTUAL_INVESTMENT' &&
        virtualWalletCheck.json.data?.isRealMoney === false,
    },
    phase3DealAiAnalysisActive: {
      expected: 200,
      actual: dealAiCheck.status,
      pass:
        dealAiCheck.status === 200 &&
        typeof dealAiCheck.json.data?.calculatedMetrics?.dealAttractivenessScore === 'number' &&
        dealAiCheck.json.data?.safeguards?.guaranteedReturns === false,
    },
    phase3TermSheetIntelligenceDraftOnly: {
      expected: true,
      actual: termSheetIntelCheck.json.data?.safeguards?.draftOnly === true,
      pass:
        termSheetIntelCheck.status === 200 &&
        (termSheetIntelCheck.json.data?.totalVersions ?? 0) >= 2 &&
        termSheetIntelCheck.json.data?.safeguards?.draftOnly === true,
    },
    phase3MilestoneIntelligenceActive: {
      expected: true,
      actual: (milestoneIntelCheck.json.data?.dealProgress?.totalMilestones ?? 0) >= 3,
      pass:
        milestoneIntelCheck.status === 200 &&
        (milestoneIntelCheck.json.data?.dealProgress?.totalMilestones ?? 0) >= 3,
    },
    phase3DealComparisonActive: {
      expected: true,
      actual: (dealCompareCheck.json.data?.comparedCount ?? 0) >= 2,
      pass:
        dealCompareCheck.status === 200 &&
        (dealCompareCheck.json.data?.comparedCount ?? 0) >= 2 &&
        (dealCompareCheck.json.data?.chartData?.length ?? 0) >= 2,
    },
    phase4DocAnalyzeAndOcrRuntimeActive: {
      expected: true,
      actual:
        phase4Analyze.status === 200 &&
        phase4Status.json.data?.status?.ocrRuntime?.available === true,
      pass:
        phase4Analyze.status === 200 &&
        phase4Analyze.json.data?.analysis?.safeguards?.autoApproved === false &&
        phase4Analyze.json.data?.analysis?.safeguards?.financialRecordsModified === false &&
        phase4Status.status === 200 &&
        phase4Status.json.data?.status?.ocrRuntime?.available === true,
    },
    phase4DocClassificationAndFinancialsActive: {
      expected: true,
      actual:
        phase4Class.status === 200 &&
        phase4Fin.status === 200 &&
        phase4Fin.json.data?.financials?.financialExtraction?.safeguards?.autoOverwritesFinancialLedger === false,
      pass:
        phase4Class.status === 200 &&
        Boolean(phase4Class.json.data?.classification?.documentCategory) &&
        phase4Fin.status === 200 &&
        phase4Fin.json.data?.financials?.financialExtraction?.safeguards?.autoOverwritesFinancialLedger === false,
    },
    phase4DocAiSummarySandboxActive: {
      expected: true,
      actual: phase4Summary.json.data?.aiSummary?.promptInjectionDefenseApplied === true,
      pass:
        phase4Summary.status === 200 &&
        phase4Summary.json.data?.aiSummary?.promptInjectionDefenseApplied === true &&
        Boolean(phase4Summary.json.data?.aiSummary?.executiveSummary),
    },
    phase4DocCrossOwnerBlocked: {
      expected: 403,
      actual: phase4CrossDocBlocked.status,
      pass: phase4CrossDocBlocked.status === 403,
    },
  };

  console.log(
    JSON.stringify(
      {
        accountsVerified: accountResults.length,
        accountResults,
        r2Benchmark: {
          sampleSize: r2Val.json.data?.sampleSize,
          fullRocAuc: r2Val.json.data?.rocAuc,
          heldOutRocAuc: r2Val.json.data?.heldOutSplit?.rocAuc,
          precision: r2Val.json.data?.precision,
          recall: r2Val.json.data?.recall,
        },
        riskBandDistribution: riskBandChecks,
        securityChecks,
      },
      null,
      2,
    ),
  );

  const failedSec = Object.entries(securityChecks).filter(([, v]) => !v.pass);
  if (failedSec.length > 0) {
    throw new Error(`Security checks failed: ${JSON.stringify(failedSec)}`);
  }
}

main().catch((err) => {
  console.error('DEMO_VERIFY_FAILED:', err);
  process.exit(1);
});
