import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { AppEnv } from '../../config/env';
import { createAuthenticateMiddleware } from '../../middleware/authenticate';
import { assertOwnership, requirePermission } from '../../middleware/authorize';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import {
  getFinancialYearBounds,
  getIndianFinancialYear,
  INDIAN_FY_REGEX,
} from '../../shared/indianFinance';
import { buildPaginationMeta, parsePagination } from '../../shared/pagination';
import { UserAgreementModel } from '../agreements/agreements.models';
import { type AiProvider, type AnalystFacts } from '../ai/aiProvider';
import { recordAuditLog } from '../audit/audit.models';
import {
  BusinessDocumentModel,
  BusinessModel,
  BusinessProfileModel,
  BusinessVerificationModel,
} from '../business/business.models';
import { buildFinancialSummary, type AggregateRow } from '../finance/finance.calc';
import { FinancialRecordModel, InvestorEnquiryMessageModel } from '../finance/finance.models';
import { InventoryModel, RawMaterialModel } from '../industrial/industrialAssets.models';
import { ProductionOrderModel, ProjectModel } from '../industrial/industrialOperations.models';
import { PERMISSIONS } from '../rbac/permissions';
import {
  InvestorBusinessInterestModel,
  InvestorFinancialProfileModel,
  InvestorPreferencesModel,
  InvestorVerificationModel,
  InvestorWatchlistModel,
} from './investor.models';
import { InvestorProfileModel } from './investorProfile.model';
import { InvestorComparisonModel, InvestorDueDiligenceNoteModel } from './investorResearch.models';

const oid = /^[0-9a-fA-F]{24}$/;
const bizParam = z.object({ businessId: z.string().regex(oid, 'Invalid business identifier') });
const noteParam = z.object({ noteId: z.string().regex(oid, 'Invalid due diligence note id') });
const interestParam = z.object({ interestId: z.string().regex(oid, 'Invalid interest id') });

const createNoteSchema = z.object({
  businessId: z.string().regex(oid),
  title: z.string().trim().min(2).max(160),
  category: z.enum(['FINANCIAL', 'OPERATIONAL', 'LEGAL', 'RISK', 'QUESTION']).default('FINANCIAL'),
  content: z.string().trim().min(2).max(3000),
  riskRating: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
  evidencePeriod: z.string().trim().max(40).optional(),
});

const updateNoteSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED']).optional(),
  riskRating: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  content: z.string().trim().min(2).max(3000).optional(),
});

const createComparisonSchema = z.object({
  name: z.string().trim().min(2).max(140),
  financialYear: z.string().regex(INDIAN_FY_REGEX).optional(),
  businessIds: z.array(z.string().regex(oid)).min(2).max(5),
});

const messageSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

async function loadDisclosedBusiness(businessId: string) {
  const business = await BusinessModel.findById(businessId).lean();
  if (!business || business.status !== 'ACTIVE' || business.visibilityTier === 'OWNER_PRIVATE') {
    throw new ForbiddenError(
      'BUSINESS_NOT_DISCLOSED',
      'This business is not verified or not authorized for investor disclosure',
    );
  }
  return business;
}

async function computeBusinessFinancials(businessId: mongoose.Types.ObjectId, fy: string) {
  const bounds = getFinancialYearBounds(fy);
  const rows = await FinancialRecordModel.aggregate<{
    _id: { month: string; kind: AggregateRow['kind'] };
    amountPaise: number;
    paidPaise: number;
  }>([
    { $match: { businessId, occurredOn: { $gte: bounds.start, $lte: bounds.end } } },
    {
      $group: {
        _id: { month: { $dateToString: { format: '%Y-%m', date: '$occurredOn' } }, kind: '$kind' },
        amountPaise: { $sum: '$amountPaise' },
        paidPaise: { $sum: '$paidAmountPaise' },
      },
    },
  ]);
  const mapped: AggregateRow[] = rows.map((r) => ({
    month: r._id.month,
    kind: r._id.kind,
    amountPaise: r.amountPaise,
    paidPaise: r.paidPaise,
  }));
  return buildFinancialSummary(mapped);
}

async function computeBusinessOpsRisks(businessId: mongoose.Types.ObjectId) {
  const [materials, inventory, projects, productionOrders] = await Promise.all([
    RawMaterialModel.find({ businessId }).limit(300).lean(),
    InventoryModel.find({ businessId }).limit(300).lean(),
    ProjectModel.find({ businessId }).limit(300).lean(),
    ProductionOrderModel.find({ businessId }).limit(300).lean(),
  ]);
  const invMap = new Map(inventory.map((i) => [i.rawMaterialId.toString(), i]));
  const lowStockCount = materials.filter((m) => {
    const inv = invMap.get(m._id.toString());
    return inv && inv.closingQuantity <= m.reorderLevel;
  }).length;
  const overBudgetProjects = projects.filter((p) => p.actualCostPaise > p.budgetPaise).length;
  return {
    lowStockAlerts: lowStockCount,
    totalProjects: projects.length,
    overBudgetProjects,
    totalProductionOrders: productionOrders.length,
  };
}

export function createInvestorPortalRouter(config: AppEnv, aiProvider: AiProvider | null): Router {
  const router = Router();
  router.use(createAuthenticateMiddleware(config));

  // --- 1. Investor Onboarding Checklist (derived strictly from persisted records) ---
  router.get(
    '/onboarding-status',
    requirePermission(PERMISSIONS.INVESTOR_PROFILE_READ_OWN),
    async (req, res, next) => {
      try {
        const userId = req.auth!.userId;
        const [profile, prefs, finProf, kyc, agreementsCount] = await Promise.all([
          InvestorProfileModel.findOne({ investorUserId: userId }).lean(),
          InvestorPreferencesModel.findOne({ investorUserId: userId }).lean(),
          InvestorFinancialProfileModel.findOne({ investorUserId: userId }).lean(),
          InvestorVerificationModel.findOne({ investorUserId: userId }).lean(),
          UserAgreementModel.countDocuments({ userId, status: 'ACCEPTED' }),
        ]);
        const steps = {
          profileCompleted: Boolean(profile),
          preferencesCompleted: Boolean(prefs),
          financialSuitabilityDeclared: Boolean(finProf),
          kycSubmitted: Boolean(kyc && kyc.kycStatus !== 'NOT_STARTED'),
          kycStatus: kyc?.kycStatus ?? 'NOT_STARTED',
          agreementsAcceptedCount: agreementsCount,
        };
        res.status(200).json({
          status: 'ok',
          data: {
            steps,
            verificationNotice:
              'Identity and financial suitability records are manually reviewed. LBI does not claim automated government or SEBI/RBI verification.',
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 2. Verified Business Opportunity Discovery (strictly ACTIVE + disclosed only) ---
  router.get(
    '/opportunities',
    requirePermission(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const q = req.query;
        const filter: Record<string, unknown> = {
          status: 'ACTIVE',
          visibilityTier: mongoose.trusted({ $in: ['INVESTOR_DISCLOSED', 'PUBLIC'] }),
        };
        if (typeof q.category === 'string' && q.category.trim()) {
          filter.categoryName = q.category.trim();
        }
        if (typeof q.state === 'string' && q.state.trim()) filter.state = q.state.trim();
        if (typeof q.district === 'string' && q.district.trim())
          filter.district = q.district.trim();
        if (typeof q.city === 'string' && q.city.trim()) filter.city = q.city.trim();
        if (q.isIndustrial === 'true') filter.isIndustrial = true;
        if (q.isIndustrial === 'false') filter.isIndustrial = false;
        if (typeof q.search === 'string' && q.search.trim()) {
          const escaped = q.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          filter.legalName = mongoose.trusted({ $regex: escaped, $options: 'i' });
        }

        const [items, total] = await Promise.all([
          BusinessModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
          BusinessModel.countDocuments(filter),
        ]);

        res.status(200).json({
          status: 'ok',
          data: {
            opportunities: items.map((b) => ({
              id: b._id.toString(),
              legalName: b.legalName,
              tradeName: b.tradeName,
              slug: b.slug,
              categoryName: b.categoryName,
              entityType: b.entityType,
              state: b.state,
              district: b.district,
              city: b.city,
              isIndustrial: b.isIndustrial,
              visibilityTier: b.visibilityTier,
            })),
            pagination: buildPaginationMeta(total, page, limit),
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 3. Authorized Business Research & Due Diligence Dossier ---
  router.get(
    '/opportunities/:businessId',
    requirePermission(PERMISSIONS.INVESTOR_DISCOVERY_READ),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const businessId = req.params.businessId as string;
        const business = await loadDisclosedBusiness(businessId);
        const fy =
          typeof req.query.fy === 'string' && INDIAN_FY_REGEX.test(req.query.fy)
            ? req.query.fy
            : getIndianFinancialYear();

        const [profile, verification, authorizedDocs, financials, opsRisks, myNotes] =
          await Promise.all([
            BusinessProfileModel.findOne({ businessId: business._id }).lean(),
            BusinessVerificationModel.findOne({ businessId: business._id }).lean(),
            BusinessDocumentModel.find({
              businessId: business._id,
              accessLevel: mongoose.trusted({ $in: ['INVESTOR_AUTHORIZED', 'PUBLIC'] }),
            }).lean(),
            computeBusinessFinancials(business._id, fy),
            computeBusinessOpsRisks(business._id),
            InvestorDueDiligenceNoteModel.find({
              investorUserId: req.auth!.userId,
              businessId: business._id,
            })
              .sort({ createdAt: -1 })
              .lean(),
          ]);

        res.status(200).json({
          status: 'ok',
          data: {
            business: {
              id: business._id.toString(),
              legalName: business.legalName,
              tradeName: business.tradeName,
              slug: business.slug,
              categoryName: business.categoryName,
              entityType: business.entityType,
              state: business.state,
              district: business.district,
              city: business.city,
              isIndustrial: business.isIndustrial,
              visibilityTier: business.visibilityTier,
              verificationStatus: verification?.status ?? 'VERIFIED',
            },
            profile: profile
              ? {
                  tagline: profile.tagline,
                  description: profile.description,
                  establishedYear: profile.establishedYear,
                  employeeCount: profile.employeeCount,
                  services: profile.services,
                }
              : null,
            financialPerformance: {
              financialYear: fy,
              currency: 'INR',
              unit: 'paise',
              ...financials,
            },
            operationalIndicators: opsRisks,
            authorizedDocuments: authorizedDocs.map((d) => ({
              id: d._id.toString(),
              documentType: d.documentType,
              fileName: d.fileName,
              accessLevel: d.accessLevel,
              status: d.status,
            })),
            myDueDiligenceNotes: myNotes,
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 4. Due Diligence Notes & Tasks (strictly investor-isolated) ---
  router.post(
    '/due-diligence',
    requirePermission(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    validateBody(createNoteSchema),
    async (req, res, next) => {
      try {
        const business = await loadDisclosedBusiness(req.body.businessId);
        const note = await InvestorDueDiligenceNoteModel.create({
          ...req.body,
          investorUserId: req.auth!.userId,
          businessId: business._id,
        });
        res.status(201).json({ status: 'ok', data: { note }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/due-diligence',
    requirePermission(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter: Record<string, unknown> = { investorUserId: req.auth!.userId };
        if (typeof req.query.businessId === 'string' && oid.test(req.query.businessId)) {
          filter.businessId = req.query.businessId;
        }
        const [notes, total] = await Promise.all([
          InvestorDueDiligenceNoteModel.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit),
          InvestorDueDiligenceNoteModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { notes, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/due-diligence/:noteId',
    requirePermission(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    validateParams(noteParam),
    validateBody(updateNoteSchema),
    async (req, res, next) => {
      try {
        const noteId = req.params.noteId as string;
        const note = await InvestorDueDiligenceNoteModel.findById(noteId);
        if (!note) throw new NotFoundError('Due diligence note not found', 'NOTE_NOT_FOUND');
        await assertOwnership(
          req,
          note.investorUserId.toString(),
          'InvestorDueDiligenceNote',
          noteId,
        );
        if (req.body.status) note.status = req.body.status;
        if (req.body.riskRating) note.riskRating = req.body.riskRating;
        if (req.body.content) note.content = req.body.content;
        await note.save();
        res.status(200).json({ status: 'ok', data: { note }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 5. Side-by-Side Business Comparison & Saved History ---
  router.post(
    '/comparisons',
    requirePermission(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    validateBody(createComparisonSchema),
    async (req, res, next) => {
      try {
        const uniqueIds = [...new Set(req.body.businessIds as string[])];
        if (uniqueIds.length < 2) {
          throw new ValidationError('Select at least 2 distinct disclosed businesses to compare');
        }
        const fy = req.body.financialYear ?? getIndianFinancialYear();
        const snapshot = [];
        for (const id of uniqueIds) {
          const b = await loadDisclosedBusiness(id);
          const [fin, ops] = await Promise.all([
            computeBusinessFinancials(b._id, fy),
            computeBusinessOpsRisks(b._id),
          ]);
          snapshot.push({
            businessId: b._id.toString(),
            legalName: b.legalName,
            categoryName: b.categoryName,
            state: b.state,
            district: b.district,
            revenuePaise: fin.totals.revenuePaise,
            netProfitPaise: fin.totals.netProfitPaise,
            netCashFlowPaise: fin.totals.netCashFlowPaise,
            lowStockAlerts: ops.lowStockAlerts,
            overBudgetProjects: ops.overBudgetProjects,
            hasFinancialData: fin.months.length > 0,
          });
        }

        const comparison = await InvestorComparisonModel.create({
          investorUserId: req.auth!.userId,
          name: req.body.name,
          financialYear: fy,
          businessIds: uniqueIds,
          snapshot,
        });

        res.status(201).json({ status: 'ok', data: { comparison }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/comparisons',
    requirePermission(PERMISSIONS.INVESTOR_RESEARCH_MANAGE_OWN),
    async (req, res, next) => {
      try {
        const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
        const filter = { investorUserId: req.auth!.userId };
        const [comparisons, total] = await Promise.all([
          InvestorComparisonModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
          InvestorComparisonModel.countDocuments(filter),
        ]);
        res.status(200).json({
          status: 'ok',
          data: { comparisons, pagination: buildPaginationMeta(total, page, limit) },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 6. Investor-Owner Secure Conversation Thread ---
  router.get(
    '/interests/:interestId/messages',
    requirePermission(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    validateParams(interestParam),
    async (req, res, next) => {
      try {
        const interestId = req.params.interestId as string;
        const interest = await InvestorBusinessInterestModel.findById(interestId);
        if (!interest) throw new NotFoundError('Interest record not found', 'INTEREST_NOT_FOUND');
        await assertOwnership(
          req,
          interest.investorUserId.toString(),
          'InvestorBusinessInterest',
          interestId,
        );
        const messages = await InvestorEnquiryMessageModel.find({ interestId: interest._id }).sort({
          createdAt: 1,
        });
        res.status(200).json({ status: 'ok', data: { messages }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/interests/:interestId/messages',
    requirePermission(PERMISSIONS.INVESTOR_INTEREST_MANAGE_OWN),
    validateParams(interestParam),
    validateBody(messageSchema),
    async (req, res, next) => {
      try {
        const interestId = req.params.interestId as string;
        const interest = await InvestorBusinessInterestModel.findById(interestId);
        if (!interest) throw new NotFoundError('Interest record not found', 'INTEREST_NOT_FOUND');
        await assertOwnership(
          req,
          interest.investorUserId.toString(),
          'InvestorBusinessInterest',
          interestId,
        );

        const message = await InvestorEnquiryMessageModel.create({
          interestId: interest._id,
          businessId: interest.businessId,
          investorUserId: interest.investorUserId,
          senderUserId: req.auth!.userId,
          senderRole: 'INVESTOR',
          body: req.body.body,
        });

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_MESSAGE_SENT',
          resourceType: 'InvestorEnquiryMessage',
          resourceId: message._id.toString(),
          businessId: interest.businessId,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
        });

        res.status(201).json({ status: 'ok', data: { message }, requestId: req.requestId });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 7. Investor Portfolio & Indicative Commitments Summary ---
  router.get(
    '/portfolio',
    requirePermission(PERMISSIONS.INVESTOR_PORTFOLIO_READ_OWN),
    async (req, res, next) => {
      try {
        const userId = req.auth!.userId;
        const [interests, watchlistCount, openDdCount, comparisonCount] = await Promise.all([
          InvestorBusinessInterestModel.find({ investorUserId: userId })
            .sort({ updatedAt: -1 })
            .lean(),
          InvestorWatchlistModel.countDocuments({ investorUserId: userId }),
          InvestorDueDiligenceNoteModel.countDocuments({
            investorUserId: userId,
            status: mongoose.trusted({ $in: ['OPEN', 'IN_PROGRESS'] }),
          }),
          InvestorComparisonModel.countDocuments({ investorUserId: userId }),
        ]);

        const totalIndicativePaise = interests.reduce(
          (sum, i) => sum + (i.proposedAmountPaise ?? 0),
          0,
        );
        const acceptedIndicativePaise = interests
          .filter((i) => i.status === 'ACCEPTED')
          .reduce((sum, i) => sum + (i.proposedAmountPaise ?? 0), 0);

        res.status(200).json({
          status: 'ok',
          data: {
            summary: {
              totalInterests: interests.length,
              totalIndicativeCommitmentPaise: totalIndicativePaise,
              acceptedIndicativeCommitmentPaise: acceptedIndicativePaise,
              watchlistCount,
              openDueDiligenceTasks: openDdCount,
              savedComparisonsCount: comparisonCount,
              mode: 'NON_BINDING_INDICATIVE_ONLY',
            },
            interests: interests.map((i) => ({
              id: i._id.toString(),
              businessId: i.businessId.toString(),
              interestType: i.interestType,
              proposedAmountPaise: i.proposedAmountPaise,
              status: i.status,
              isNonBindingExpressionOnly: i.isNonBindingExpressionOnly,
              updatedAt: i.updatedAt,
            })),
            legalNotice:
              'All commitment figures are non-binding indicative expressions of interest only. LBI does not execute securities trades, hold custody of funds, or guarantee returns.',
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // --- 8. Investor AI Research Analyst (authorized disclosed business data only) ---
  router.post(
    '/opportunities/:businessId/ai-research',
    requirePermission(PERMISSIONS.INVESTOR_AI_ANALYST_USE_OWN),
    validateParams(bizParam),
    async (req, res, next) => {
      try {
        const business = await loadDisclosedBusiness(req.params.businessId as string);
        const fy =
          typeof req.body?.fy === 'string' && INDIAN_FY_REGEX.test(req.body.fy)
            ? req.body.fy
            : getIndianFinancialYear();

        const [fin, ops] = await Promise.all([
          computeBusinessFinancials(business._id, fy),
          computeBusinessOpsRisks(business._id),
        ]);

        const findings: string[] = [];
        const dataGaps: string[] = [];
        const dueDiligenceQuestions: string[] = [];

        if (fin.months.length === 0) {
          dataGaps.push(`No persisted financial records disclosed for ${fy}.`);
          dueDiligenceQuestions.push(
            `Request audited/provisional financial statements for ${fy} before evaluating valuation.`,
          );
        } else {
          if (fin.totals.netProfitPaise < 0) {
            findings.push(
              `Disclosed records show a net loss of ${fin.totals.netProfitPaise} paise in ${fy}.`,
            );
            dueDiligenceQuestions.push(
              'What operational drivers caused the net loss and what is the breakeven plan?',
            );
          }
          if (fin.receivablesPaise > 0) {
            findings.push(`Outstanding receivables total ${fin.receivablesPaise} paise.`);
            dueDiligenceQuestions.push(
              'What is the aging schedule and customer concentration of receivables?',
            );
          }
        }
        if (ops.lowStockAlerts > 0) {
          findings.push(
            `${ops.lowStockAlerts} industrial raw material(s) are at or below reorder level.`,
          );
          dueDiligenceQuestions.push(
            'How are supplier lead times and working capital managed for critical materials?',
          );
        }
        if (ops.overBudgetProjects > 0) {
          findings.push(`${ops.overBudgetProjects} active industrial project(s) exceed budget.`);
          dueDiligenceQuestions.push(
            'What caused project cost overruns and are escalation clauses in place?',
          );
        }

        const facts: AnalystFacts = {
          periodLabel: fy,
          currency: 'INR',
          figuresInPaise: {
            ...fin.totals,
            receivablesPaise: fin.receivablesPaise,
            payablesPaise: fin.payablesPaise,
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
          reason:
            'AI provider is not configured on the server. Deterministic research facts are shown.',
        };

        if (aiProvider?.isConfigured()) {
          try {
            const out = await aiProvider.explain(facts);
            ai = {
              available: true,
              narrative: out.narrative,
              provider: out.provider,
              model: out.model,
            };
          } catch {
            ai = {
              available: false,
              reason:
                'AI provider is temporarily unavailable. Deterministic research facts are shown.',
            };
          }
        }

        await recordAuditLog({
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.role,
          action: 'INVESTOR_AI_RESEARCH_REQUESTED',
          resourceType: 'Business',
          resourceId: business._id.toString(),
          businessId: business._id,
          outcome: 'SUCCESS',
          ipAddress: req.ip,
          requestId: req.requestId,
          metadata: { aiAvailable: ai.available, financialYear: fy },
        });

        res.status(200).json({
          status: 'ok',
          data: {
            businessId: business._id.toString(),
            legalName: business.legalName,
            reportingPeriod: fy,
            deterministicFacts: facts,
            dueDiligenceQuestions,
            ai,
            disclaimer:
              'Facts are computed from owner-disclosed database records. AI commentary is opinion only, not investment advice or a guarantee of returns.',
          },
          requestId: req.requestId,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
