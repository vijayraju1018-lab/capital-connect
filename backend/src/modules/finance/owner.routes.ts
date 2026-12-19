import { Router, type Request } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { NotFoundError, ValidationError } from '../../shared/errors';
import {
  getFinancialYearBounds,
  getIndianFinancialYear,
  INDIAN_FY_REGEX,
} from '../../shared/indianFinance';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { recordAuditLog } from '../audit/audit.models';
import { type AiProvider, type AnalystFacts } from '../ai/aiProvider';
import { BusinessModel } from '../business/business.models';
import { InventoryModel, RawMaterialModel } from '../industrial/industrialAssets.models';
import {
  ProductionOrderModel,
  ProjectModel,
  ProjectMilestoneModel,
} from '../industrial/industrialOperations.models';
import { InvestorBusinessInterestModel } from '../investor/investor.models';
import { PERMISSIONS } from '../rbac/permissions';
import { buildFinancialSummary, detectExpenseAnomalies, type AggregateRow } from './finance.calc';
import {
  FINANCIAL_KINDS,
  FinancialRecordModel,
  InvestorEnquiryMessageModel,
  PAYMENT_MODES,
} from './finance.models';

const oid = /^[0-9a-fA-F]{24}$/;
const bizParam = z.object({ businessId: z.string().regex(oid, 'Invalid business identifier') });
const recParam = z.object({
  businessId: z.string().regex(oid),
  recordId: z.string().regex(oid),
});
const intParam = z.object({
  businessId: z.string().regex(oid),
  interestId: z.string().regex(oid),
});

const recordSchema = z.object({
  kind: z.enum(FINANCIAL_KINDS),
  category: z.string().trim().min(2).max(80),
  counterparty: z.string().trim().max(160).optional(),
  description: z.string().trim().max(500).optional(),
  amountPaise: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  paidAmountPaise: z.number().int().min(0).default(0),
  paymentMode: z.enum(PAYMENT_MODES).default('BANK'),
  bankReference: z.string().trim().max(80).optional(),
  occurredOn: z.coerce.date(),
  dueDate: z.coerce.date().optional(),
});

const paymentSchema = z.object({
  amountPaise: z.number().int().positive(),
  paidOn: z.coerce.date().default(() => new Date()),
  mode: z.enum(PAYMENT_MODES).default('BANK'),
  bankReference: z.string().trim().max(80).optional(),
});

const rangeQuery = z.object({
  fy: z.string().regex(INDIAN_FY_REGEX).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const messageSchema = z.object({ body: z.string().trim().min(1).max(2000) });

function derivePaymentStatus(amount: number, paid: number): 'UNPAID' | 'PARTIAL' | 'PAID' {
  if (paid <= 0) return 'UNPAID';
  return paid >= amount ? 'PAID' : 'PARTIAL';
}

function resolveRange(q: Record<string, unknown>): { from: Date; to: Date; label: string } {
  const parsed = rangeQuery.safeParse(q);
  if (!parsed.success) throw new ValidationError('Invalid date range filter');
  const { fy, from, to } = parsed.data;
  if (from && to) {
    if (from > to) throw new ValidationError('`from` must be on or before `to`');
    return {
      from,
      to,
      label: `${from.toISOString().slice(0, 10)}..${to.toISOString().slice(0, 10)}`,
    };
  }
  const useFy = fy ?? getIndianFinancialYear();
  const b = getFinancialYearBounds(useFy);
  return { from: b.start, to: b.end, label: useFy };
}

async function loadOwnedBusiness(req: Request) {
  const businessId = req.params.businessId as string;
  const business = await BusinessModel.findById(businessId);
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  await assertOwnership(req, business.ownerUserId.toString(), 'Business', businessId);
  return business;
}

async function aggregateRows(businessId: mongoose.Types.ObjectId, from: Date, to: Date) {
  const rows = await FinancialRecordModel.aggregate<{
    _id: { month: string; kind: AggregateRow['kind'] };
    amountPaise: number;
    paidPaise: number;
  }>([
    { $match: { businessId, occurredOn: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: { month: { $dateToString: { format: '%Y-%m', date: '$occurredOn' } }, kind: '$kind' },
        amountPaise: { $sum: '$amountPaise' },
        paidPaise: { $sum: '$paidAmountPaise' },
      },
    },
  ]);
  return rows.map<AggregateRow>((r) => ({
    month: r._id.month,
    kind: r._id.kind,
    amountPaise: r.amountPaise,
    paidPaise: r.paidPaise,
  }));
}

async function operationsSnapshot(businessId: mongoose.Types.ObjectId) {
  const [materials, inventory, projects, orders, milestones] = await Promise.all([
    RawMaterialModel.find({ businessId }).limit(500).lean(),
    InventoryModel.find({ businessId }).limit(500).lean(),
    ProjectModel.find({ businessId }).limit(500).lean(),
    ProductionOrderModel.find({ businessId }).limit(500).lean(),
    ProjectMilestoneModel.find({ businessId }).limit(1000).lean(),
  ]);
  const invByMaterial = new Map(inventory.map((i) => [i.rawMaterialId.toString(), i]));
  const lowStock = materials
    .map((m) => ({ m, inv: invByMaterial.get(m._id.toString()) }))
    .filter(({ m, inv }) => inv && inv.closingQuantity <= m.reorderLevel)
    .map(({ m, inv }) => ({
      materialCode: m.materialCode,
      name: m.name,
      unit: m.unit,
      closingQuantity: inv!.closingQuantity,
      reorderLevel: m.reorderLevel,
    }));
  const now = Date.now();
  const projectVariance = projects.map((p) => ({
    projectCode: p.projectCode,
    name: p.name,
    status: p.status,
    budgetPaise: p.budgetPaise,
    actualCostPaise: p.actualCostPaise,
    variancePaise: p.actualCostPaise - p.budgetPaise,
    overBudget: p.actualCostPaise > p.budgetPaise,
  }));
  const delayedMilestones = milestones
    .filter((x) => x.status !== 'COMPLETED' && x.dueDate.getTime() < now)
    .map((x) => ({ title: x.title, dueDate: x.dueDate.toISOString(), status: x.status }));
  const production = {
    total: orders.length,
    byStatus: orders.reduce<Record<string, number>>((acc, o) => {
      acc[o.status] = (acc[o.status] ?? 0) + 1;
      return acc;
    }, {}),
    plannedQuantity: orders.reduce((s, o) => s + o.plannedQuantity, 0),
    completedQuantity: orders.reduce((s, o) => s + o.completedQuantity, 0),
  };
  return { lowStock, projectVariance, delayedMilestones, production };
}

export function createOwnerRouter(config: AppEnv, aiProvider: AiProvider | null): Router {
  const router = Router();
  router.use(createAuthenticateMiddleware(config));

  // ---------- Financial records ----------
  router.post(
    '/:businessId/finance/records',
    requirePermission(PERMISSIONS.BUSINESS_FINANCE_WRITE_OWN),
    validateParams(bizParam),
    validateBody(recordSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const b = req.body as z.infer<typeof recordSchema>;
        if (b.paidAmountPaise > b.amountPaise) {
          throw new ValidationError('paidAmountPaise cannot exceed amountPaise');
        }
        const rec = await FinancialRecordModel.create({
          ...b,
          businessId: business._id,
          ownerUserId: business.ownerUserId,
          paymentStatus: derivePaymentStatus(b.amountPaise, b.paidAmountPaise),
          financialYear: getIndianFinancialYear(b.occurredOn),
          payments:
            b.paidAmountPaise > 0
              ? [
                  {
                    amountPaise: b.paidAmountPaise,
                    paidOn: b.occurredOn,
                    mode: b.paymentMode,
                    bankReference: b.bankReference,
                    recordedBy: req.auth!.userId,
                  },
                ]
              : [],
        });
        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'FINANCIAL_RECORD_CREATED',
          resourceType: 'FinancialRecord',
          resourceId: rec._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { kind: rec.kind, amountPaise: rec.amountPaise },
        });
        res.status(201).json({ status: 'ok', data: { record: rec }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/finance/records',
    requirePermission(PERMISSIONS.BUSINESS_FINANCE_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = { businessId: business._id };
        const q = req.query;
        if (typeof q.kind === 'string' && (FINANCIAL_KINDS as readonly string[]).includes(q.kind)) {
          filter.kind = q.kind;
        }
        if (typeof q.fy === 'string' && INDIAN_FY_REGEX.test(q.fy)) filter.financialYear = q.fy;
        if (q.outstanding === 'true') {
          filter.paymentStatus = mongoose.trusted({ $in: ['UNPAID', 'PARTIAL'] });
        }
        const [items, total] = await Promise.all([
          FinancialRecordModel.find(filter).sort({ occurredOn: -1 }).skip(skip).limit(limit),
          FinancialRecordModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { records: items, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/finance/records/:recordId/payments',
    requirePermission(PERMISSIONS.BUSINESS_FINANCE_WRITE_OWN),
    validateParams(recParam),
    validateBody(paymentSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const rec = await FinancialRecordModel.findOne({
          _id: req.params.recordId,
          businessId: business._id, // record must belong to this business
        });
        if (!rec) throw new NotFoundError('Financial record not found', 'RECORD_NOT_FOUND');
        const p = req.body as z.infer<typeof paymentSchema>;
        if (rec.paidAmountPaise + p.amountPaise > rec.amountPaise) {
          throw new ValidationError('Payment exceeds outstanding balance');
        }
        rec.payments.push({ ...p, recordedBy: req.auth!.userId as never });
        rec.paidAmountPaise += p.amountPaise;
        rec.paymentStatus = derivePaymentStatus(rec.amountPaise, rec.paidAmountPaise);
        await rec.save();
        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'FINANCIAL_PAYMENT_RECORDED',
          resourceType: 'FinancialRecord',
          resourceId: rec._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { amountPaise: p.amountPaise },
        });
        res.status(200).json({ status: 'ok', data: { record: rec }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- Analytics (all computed from persisted records) ----------
  router.get(
    '/:businessId/analytics/financial-summary',
    requirePermission(PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const range = resolveRange(req.query as Record<string, unknown>);
        const summary = buildFinancialSummary(
          await aggregateRows(business._id, range.from, range.to),
        );
        res.status(200).json({
          status: 'ok',
          data: { period: range.label, currency: 'INR', unit: 'paise', ...summary },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/:businessId/analytics/operations',
    requirePermission(PERMISSIONS.BUSINESS_ANALYTICS_READ_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        res.status(200).json({
          status: 'ok',
          data: await operationsSnapshot(business._id),
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- AI Business Analyst (deterministic facts first; AI only narrates) ----------
  router.post(
    '/:businessId/ai/analysis',
    requirePermission(PERMISSIONS.BUSINESS_AI_ANALYST_USE_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const range = resolveRange((req.body ?? {}) as Record<string, unknown>);
        const summary = buildFinancialSummary(
          await aggregateRows(business._id, range.from, range.to),
        );
        const ops = await operationsSnapshot(business._id);
        const anomalies = detectExpenseAnomalies(summary.months);

        const findings: string[] = [];
        const dataGaps: string[] = [];
        if (summary.months.length === 0)
          dataGaps.push('No financial records in the selected period.');
        if (summary.months.length < 3) {
          dataGaps.push(
            'Fewer than 3 months of data: anomaly detection and trends are unreliable.',
          );
        }
        if (summary.totals.netProfitPaise < 0)
          findings.push('Net result is a loss for the period.');
        for (const a of anomalies) {
          findings.push(`Expenses in ${a.month} were ${a.ratio}x the average of other months.`);
        }
        for (const s of ops.lowStock) {
          findings.push(
            `Low stock: ${s.materialCode} at ${s.closingQuantity} ${s.unit} (reorder ${s.reorderLevel}).`,
          );
        }
        for (const p of ops.projectVariance.filter((x) => x.overBudget)) {
          findings.push(`Project ${p.projectCode} is over budget by ${p.variancePaise} paise.`);
        }
        for (const m of ops.delayedMilestones) findings.push(`Milestone "${m.title}" is past due.`);
        if (summary.receivablesPaise > 0) {
          findings.push(`Outstanding receivables: ${summary.receivablesPaise} paise.`);
        }

        const facts: AnalystFacts = {
          periodLabel: range.label,
          currency: 'INR',
          figuresInPaise: {
            ...summary.totals,
            receivablesPaise: summary.receivablesPaise,
            payablesPaise: summary.payablesPaise,
          },
          findings,
          dataGaps,
        };

        let ai: {
          available: boolean;
          narrative?: string;
          provider?: string;
          model?: string;
          reason?: string;
        } = {
          available: false,
          reason: 'AI provider is not configured on the server. Deterministic analytics are shown.',
        };
        if (aiProvider?.isConfigured()) {
          try {
            const r = await aiProvider.explain(facts); // only aggregates for THIS business are sent
            ai = { available: true, narrative: r.narrative, provider: r.provider, model: r.model };
          } catch {
            ai = {
              available: false,
              reason: 'AI provider is temporarily unavailable. Deterministic analytics are shown.',
            };
          }
        }

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'AI_ANALYSIS_REQUESTED',
          resourceType: 'Business',
          resourceId: business._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { aiAvailable: ai.available, provider: ai.provider },
        });

        res.status(200).json({
          status: 'ok',
          data: {
            deterministic: { facts, anomalies, formulaNotes: summary.formulaNotes },
            ai,
            disclaimer:
              'AI text is generated from the figures above, may be incomplete, and is not audited or professional advice.',
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------- Investor relations (communication only; no funds movement) ----------
  router.get(
    '/:businessId/investor-interests',
    requirePermission(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { businessId: business._id };
        const [items, total] = await Promise.all([
          InvestorBusinessInterestModel.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
          InvestorBusinessInterestModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: {
            interests: items.map((i) => ({
              id: i._id.toString(),
              interestType: i.interestType,
              proposedAmountPaise: i.proposedAmountPaise,
              status: i.status,
              note: i.note,
              createdAt: i.createdAt,
            })), // investor identity deliberately not exposed in this phase
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/:businessId/investor-interests/:interestId/messages',
    requirePermission(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    validateParams(intParam),
    validateBody(messageSchema),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const interest = await InvestorBusinessInterestModel.findOne({
          _id: req.params.interestId,
          businessId: business._id,
        });
        if (!interest) throw new NotFoundError('Investor interest not found', 'INTEREST_NOT_FOUND');
        const msg = await InvestorEnquiryMessageModel.create({
          interestId: interest._id,
          businessId: business._id,
          investorUserId: interest.investorUserId,
          senderUserId: req.auth!.userId,
          senderRole: 'BUSINESS_OWNER',
          body: (req.body as z.infer<typeof messageSchema>).body,
        });
        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_ENQUIRY_RESPONDED',
          resourceType: 'InvestorEnquiryMessage',
          resourceId: msg._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });
        res.status(201).json({ status: 'ok', data: { message: msg }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/:businessId/investor-interests/:interestId/decision',
    requirePermission(PERMISSIONS.BUSINESS_INVESTOR_RELATIONS_MANAGE_OWN),
    validateParams(intParam),
    validateBody(z.object({ status: z.enum(['UNDER_REVIEW', 'ACCEPTED', 'DECLINED']) })),
    async (req, res, next) => {
      try {
        const business = await loadOwnedBusiness(req);
        const interest = await InvestorBusinessInterestModel.findOne({
          _id: req.params.interestId,
          businessId: business._id,
        });
        if (!interest) throw new NotFoundError('Investor interest not found', 'INTEREST_NOT_FOUND');
        interest.status = req.body.status;
        await interest.save();
        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_INTEREST_DECISION_RECORDED',
          resourceType: 'InvestorBusinessInterest',
          resourceId: interest._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { status: interest.status },
        });
        res.status(200).json({ status: 'ok', data: { interest }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
