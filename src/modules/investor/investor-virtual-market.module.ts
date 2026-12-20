import { Router } from 'express';
import mongoose, { Document, Model, Schema, Types } from 'mongoose';
import { z } from 'zod/v3';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../core/errors';
import { asyncHandler, sendSuccess } from '../../core/utils';
import {
  createAuthenticateMiddleware,
  SecurityEventModel,
  SharedAuthConfig,
} from '../auth';
import {
  BusinessModel,
  ExpenseRecordModel,
  RevenueRecordModel,
} from '../business-owner';

export const INITIAL_VIRTUAL_WALLET_PAISE = 100_000_000; // ₹10,00,000.00 (10 Lakhs virtual INR)
export const PAPER_TRADE_SIMULATION_TAG = 'PAPER_TRADE_VIRTUAL_INVESTMENT' as const;
export const PAPER_TRADE_DISCLAIMER =
  'PAPER TRADE / VIRTUAL INVESTMENT — SIMULATED ONLY. Virtual ₹10,00,000 balance and simulated unit valuations are strictly for educational analysis and portfolio simulation. No real-money settlement, securities brokerage, custody, or live exchange trading is performed.';

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const placePaperOrderSchema = z.object({
  businessId: z.string().trim().regex(OBJECT_ID_REGEX, 'Valid businessId is required'),
  side: z.enum(['BUY', 'SELL']),
  units: z.number().int().min(1).max(10000),
  note: z.string().trim().max(240).optional(),
});

/* ============================================================================
 * MONGOOSE MODELS (Strictly Isolated Per Investor)
 * ========================================================================== */

export interface InvestorVirtualWalletDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  initialBalancePaise: number;
  cashBalancePaise: number;
  realizedPnlPaise: number;
  currency: 'INR';
  simulationMode: typeof PAPER_TRADE_SIMULATION_TAG;
  createdAt: Date;
  updatedAt: Date;
}

const investorVirtualWalletSchema = new Schema<InvestorVirtualWalletDoc>(
  {
    investorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    initialBalancePaise: {
      type: Number,
      required: true,
      default: INITIAL_VIRTUAL_WALLET_PAISE,
    },
    cashBalancePaise: {
      type: Number,
      required: true,
      default: INITIAL_VIRTUAL_WALLET_PAISE,
      min: 0,
    },
    realizedPnlPaise: {
      type: Number,
      required: true,
      default: 0,
    },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    simulationMode: {
      type: String,
      enum: [PAPER_TRADE_SIMULATION_TAG],
      default: PAPER_TRADE_SIMULATION_TAG,
    },
  },
  { collection: 'investor_virtual_wallets', timestamps: true },
);

export const InvestorVirtualWalletModel: Model<InvestorVirtualWalletDoc> =
  (mongoose.models.InvestorVirtualWallet as Model<InvestorVirtualWalletDoc> | undefined) ??
  mongoose.model<InvestorVirtualWalletDoc>('InvestorVirtualWallet', investorVirtualWalletSchema);

export interface InvestorPaperHoldingDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  businessName: string;
  tickerCode: string;
  sector: string;
  units: number;
  avgUnitCostPaise: number;
  totalInvestedPaise: number;
  simulationMode: typeof PAPER_TRADE_SIMULATION_TAG;
  createdAt: Date;
  updatedAt: Date;
}

const investorPaperHoldingSchema = new Schema<InvestorPaperHoldingDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    businessName: { type: String, required: true, trim: true },
    tickerCode: { type: String, required: true, trim: true },
    sector: { type: String, required: true, trim: true },
    units: { type: Number, required: true, min: 0 },
    avgUnitCostPaise: { type: Number, required: true, min: 0 },
    totalInvestedPaise: { type: Number, required: true, min: 0 },
    simulationMode: {
      type: String,
      enum: [PAPER_TRADE_SIMULATION_TAG],
      default: PAPER_TRADE_SIMULATION_TAG,
    },
  },
  { collection: 'investor_paper_holdings', timestamps: true },
);

investorPaperHoldingSchema.index({ investorUserId: 1, businessId: 1 }, { unique: true });

export const InvestorPaperHoldingModel: Model<InvestorPaperHoldingDoc> =
  (mongoose.models.InvestorPaperHolding as Model<InvestorPaperHoldingDoc> | undefined) ??
  mongoose.model<InvestorPaperHoldingDoc>('InvestorPaperHolding', investorPaperHoldingSchema);

export interface InvestorPaperOrderDoc extends Document {
  _id: Types.ObjectId;
  investorUserId: Types.ObjectId;
  businessId: Types.ObjectId;
  businessName: string;
  tickerCode: string;
  side: 'BUY' | 'SELL';
  units: number;
  unitPricePaise: number;
  totalAmountPaise: number;
  realizedPnlPaise?: number;
  status: 'EXECUTED_SIMULATED';
  simulationMode: typeof PAPER_TRADE_SIMULATION_TAG;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const investorPaperOrderSchema = new Schema<InvestorPaperOrderDoc>(
  {
    investorUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    businessName: { type: String, required: true, trim: true },
    tickerCode: { type: String, required: true, trim: true },
    side: { type: String, enum: ['BUY', 'SELL'], required: true },
    units: { type: Number, required: true, min: 1 },
    unitPricePaise: { type: Number, required: true, min: 100 },
    totalAmountPaise: { type: Number, required: true, min: 100 },
    realizedPnlPaise: { type: Number },
    status: { type: String, enum: ['EXECUTED_SIMULATED'], default: 'EXECUTED_SIMULATED' },
    simulationMode: {
      type: String,
      enum: [PAPER_TRADE_SIMULATION_TAG],
      default: PAPER_TRADE_SIMULATION_TAG,
    },
    note: { type: String, trim: true, maxlength: 240 },
  },
  { collection: 'investor_paper_orders', timestamps: true },
);

investorPaperOrderSchema.index({ investorUserId: 1, createdAt: -1 });

export const InvestorPaperOrderModel: Model<InvestorPaperOrderDoc> =
  (mongoose.models.InvestorPaperOrder as Model<InvestorPaperOrderDoc> | undefined) ??
  mongoose.model<InvestorPaperOrderDoc>('InvestorPaperOrder', investorPaperOrderSchema);

/* ============================================================================
 * DETERMINISTIC SIMULATED COMPANY VALUATION HELPER (DB-DERIVED ONLY)
 * ========================================================================== */

export interface SimulatedMarketCompany {
  businessId: string;
  businessName: string;
  tickerCode: string;
  industry: string;
  category: string;
  city: string;
  state: string;
  verificationStatus: string;
  revenue24mPaise: number;
  expenses24mPaise: number;
  netProfit24mPaise: number;
  profitMarginPct: number;
  recentMomentumPct: number;
  simulatedUnitPricePaise: number;
  simulatedBaselinePricePaise: number;
  simulatedChangePct: number;
  riskTier: 'LOW' | 'MODERATE' | 'ELEVATED';
  simulationTag: typeof PAPER_TRADE_SIMULATION_TAG;
  pricingBasis: string;
}

function buildTickerCode(businessName: string, businessId: string): string {
  const letters = businessName
    .replace(/[^A-Za-z ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((w) => w[0]!.toUpperCase())
    .join('');
  const suffix = businessId.slice(-3).toUpperCase();
  return `LBI-${(letters || 'BIZ').padEnd(3, 'X').slice(0, 3)}${suffix}`;
}

export async function listSimulatedMarketCompanies(): Promise<SimulatedMarketCompany[]> {
  const businesses = await BusinessModel.find({
    verificationStatus: 'approved',
    isActive: true,
    'investorDisclosure.profileDiscoverable': true,
  })
    .select('businessName industry category address verificationStatus')
    .sort({ businessName: 1 })
    .lean();

  if (businesses.length === 0) return [];

  const businessIds = businesses.map((b) => b._id);
  const [revenues, expenses] = await Promise.all([
    RevenueRecordModel.find({ businessId: { $in: businessIds }, status: 'posted' })
      .select('businessId amount revenueDate')
      .lean(),
    ExpenseRecordModel.find({ businessId: { $in: businessIds } })
      .select('businessId amount expenseDate')
      .lean(),
  ]);

  const toPaise = (val: unknown): number => {
    if (val === null || val === undefined) return 0;
    const n = Number(val.toString());
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  };

  const revByBiz = new Map<string, Array<{ amountPaise: number; date: Date }>>();
  for (const r of revenues) {
    const key = r.businessId.toString();
    const list = revByBiz.get(key) ?? [];
    list.push({ amountPaise: toPaise(r.amount), date: new Date(r.revenueDate) });
    revByBiz.set(key, list);
  }

  const expByBiz = new Map<string, number>();
  for (const e of expenses) {
    const key = e.businessId.toString();
    expByBiz.set(key, (expByBiz.get(key) ?? 0) + toPaise(e.amount));
  }

  return businesses.map((biz) => {
    const id = biz._id.toString();
    const revRows = (revByBiz.get(id) ?? []).sort((a, b) => a.date.getTime() - b.date.getTime());
    const revenue24mPaise = revRows.reduce((s, r) => s + r.amountPaise, 0);
    const expenses24mPaise = expByBiz.get(id) ?? 0;
    const netProfit24mPaise = revenue24mPaise - expenses24mPaise;
    const profitMarginPct =
      revenue24mPaise > 0 ? Math.round((netProfit24mPaise / revenue24mPaise) * 1000) / 10 : 0;

    // Compare last 6 records vs prior 6 records for deterministic simulated momentum
    const recentSlice = revRows.slice(-6);
    const priorSlice = revRows.slice(-12, -6);
    const recentAvg =
      recentSlice.length > 0
        ? recentSlice.reduce((s, r) => s + r.amountPaise, 0) / recentSlice.length
        : 0;
    const priorAvg =
      priorSlice.length > 0
        ? priorSlice.reduce((s, r) => s + r.amountPaise, 0) / priorSlice.length
        : recentAvg;
    const recentMomentumPct =
      priorAvg > 0 ? Math.round(((recentAvg - priorAvg) / priorAvg) * 1000) / 10 : 0;

    // Deterministic simulated unit price derived from annualised revenue / 10,000 units adjusted by margin
    const annualizedRevPaise = revenue24mPaise > 0 ? Math.round(revenue24mPaise / 2) : 5_000_000_00;
    const baseUnitPaise = Math.max(
      10_000, // min ₹100.00
      Math.min(2_500_000, Math.round(annualizedRevPaise / 12000)),
    );
    const marginMultiplier = 1 + Math.max(-0.2, Math.min(0.35, profitMarginPct / 100));
    const momentumMultiplier = 1 + Math.max(-0.12, Math.min(0.18, recentMomentumPct / 100));
    const simulatedUnitPricePaise = Math.max(
      10_000,
      Math.round(baseUnitPaise * marginMultiplier * momentumMultiplier),
    );
    const simulatedBaselinePricePaise = Math.max(10_000, Math.round(baseUnitPaise * marginMultiplier));
    const simulatedChangePct =
      simulatedBaselinePricePaise > 0
        ? Math.round(
            ((simulatedUnitPricePaise - simulatedBaselinePricePaise) / simulatedBaselinePricePaise) *
              1000,
          ) / 10
        : 0;

    const riskTier: SimulatedMarketCompany['riskTier'] =
      profitMarginPct >= 14 && recentMomentumPct >= -2
        ? 'LOW'
        : profitMarginPct >= 5
          ? 'MODERATE'
          : 'ELEVATED';

    return {
      businessId: id,
      businessName: biz.businessName,
      tickerCode: buildTickerCode(biz.businessName, id),
      industry: biz.industry,
      category: biz.category,
      city: biz.address?.city ?? 'Andhra Pradesh',
      state: biz.address?.state ?? 'Andhra Pradesh',
      verificationStatus: biz.verificationStatus,
      revenue24mPaise,
      expenses24mPaise,
      netProfit24mPaise,
      profitMarginPct,
      recentMomentumPct,
      simulatedUnitPricePaise,
      simulatedBaselinePricePaise,
      simulatedChangePct,
      riskTier,
      simulationTag: PAPER_TRADE_SIMULATION_TAG,
      pricingBasis:
        'Deterministic simulated unit benchmark derived from verified 24-month LBI revenue, margin, and recent 6-month trend (NOT a live market quote).',
    };
  });
}

export async function getOrCreateVirtualWallet(
  investorUserId: Types.ObjectId,
): Promise<InvestorVirtualWalletDoc> {
  const existing = await InvestorVirtualWalletModel.findOne({ investorUserId });
  if (existing) return existing;
  return InvestorVirtualWalletModel.create({
    investorUserId,
    initialBalancePaise: INITIAL_VIRTUAL_WALLET_PAISE,
    cashBalancePaise: INITIAL_VIRTUAL_WALLET_PAISE,
    realizedPnlPaise: 0,
    currency: 'INR',
    simulationMode: PAPER_TRADE_SIMULATION_TAG,
  });
}

export async function executePaperOrderForInvestor(params: {
  investorUserId: Types.ObjectId;
  businessId: string;
  side: 'BUY' | 'SELL';
  units: number;
  note?: string;
  requestId?: string;
  ipAddress?: string;
}): Promise<{
  order: InvestorPaperOrderDoc;
  wallet: InvestorVirtualWalletDoc;
  holdingUnitsRemaining: number;
}> {
  const companies = await listSimulatedMarketCompanies();
  const target = companies.find((c) => c.businessId === params.businessId);
  if (!target) {
    throw new NotFoundError(
      'Approved discoverable business not found in simulated virtual market',
      'MARKET_COMPANY_NOT_FOUND',
    );
  }

  const wallet = await getOrCreateVirtualWallet(params.investorUserId);
  const totalAmountPaise = target.simulatedUnitPricePaise * params.units;
  const bizObjId = new Types.ObjectId(target.businessId);

  let holding = await InvestorPaperHoldingModel.findOne({
    investorUserId: params.investorUserId,
    businessId: bizObjId,
  });

  let realizedPnlPaise: number | undefined;

  if (params.side === 'BUY') {
    if (wallet.cashBalancePaise < totalAmountPaise) {
      throw new BadRequestError(
        `Insufficient virtual cash balance. Required ₹${(totalAmountPaise / 100).toLocaleString('en-IN')}, available ₹${(wallet.cashBalancePaise / 100).toLocaleString('en-IN')}.`,
        'INSUFFICIENT_VIRTUAL_BALANCE',
      );
    }

    wallet.cashBalancePaise -= totalAmountPaise;
    await wallet.save();

    if (!holding) {
      holding = await InvestorPaperHoldingModel.create({
        investorUserId: params.investorUserId,
        businessId: bizObjId,
        businessName: target.businessName,
        tickerCode: target.tickerCode,
        sector: target.industry,
        units: params.units,
        avgUnitCostPaise: target.simulatedUnitPricePaise,
        totalInvestedPaise: totalAmountPaise,
        simulationMode: PAPER_TRADE_SIMULATION_TAG,
      });
    } else {
      const nextUnits = holding.units + params.units;
      const nextInvested = holding.totalInvestedPaise + totalAmountPaise;
      holding.units = nextUnits;
      holding.totalInvestedPaise = nextInvested;
      holding.avgUnitCostPaise = Math.round(nextInvested / nextUnits);
      await holding.save();
    }
  } else {
    if (!holding || holding.units < params.units) {
      throw new BadRequestError(
        `Insufficient paper units to sell. Requested ${params.units}, held ${holding?.units ?? 0}.`,
        'INSUFFICIENT_PAPER_HOLDINGS',
      );
    }

    const costBasisSoldPaise = holding.avgUnitCostPaise * params.units;
    realizedPnlPaise = totalAmountPaise - costBasisSoldPaise;
    wallet.cashBalancePaise += totalAmountPaise;
    wallet.realizedPnlPaise += realizedPnlPaise;
    await wallet.save();

    const remainingUnits = holding.units - params.units;
    if (remainingUnits === 0) {
      await InvestorPaperHoldingModel.deleteOne({ _id: holding._id });
      holding = null;
    } else {
      holding.units = remainingUnits;
      holding.totalInvestedPaise = Math.max(0, holding.avgUnitCostPaise * remainingUnits);
      await holding.save();
    }
  }

  const order = await InvestorPaperOrderModel.create({
    investorUserId: params.investorUserId,
    businessId: bizObjId,
    businessName: target.businessName,
    tickerCode: target.tickerCode,
    side: params.side,
    units: params.units,
    unitPricePaise: target.simulatedUnitPricePaise,
    totalAmountPaise,
    realizedPnlPaise,
    status: 'EXECUTED_SIMULATED',
    simulationMode: PAPER_TRADE_SIMULATION_TAG,
    note: params.note,
  });

  await SecurityEventModel.create({
    eventType: 'PAPER_TRADE_ORDER_EXECUTED',
    outcome: 'SUCCESS',
    userId: params.investorUserId,
    actorUserId: params.investorUserId,
    actorRole: 'INVESTOR',
    requestId: params.requestId,
    ipAddress: params.ipAddress,
    metadata: {
      simulationMode: PAPER_TRADE_SIMULATION_TAG,
      isRealMoney: false,
      orderId: order._id.toString(),
      businessId: target.businessId,
      side: params.side,
      units: params.units,
      totalAmountPaise,
    },
  });

  return {
    order,
    wallet,
    holdingUnitsRemaining: holding?.units ?? 0,
  };
}

/* ============================================================================
 * INVESTOR VIRTUAL MARKET EXPRESS SUB-ROUTER (/api/v1/investor/market/*)
 * ========================================================================== */

export function createInvestorVirtualMarketSubRouter(authConfig?: SharedAuthConfig): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(authConfig);

  function requireInvestorOnly(role: string | undefined): void {
    if (role !== 'INVESTOR') {
      throw new ForbiddenError(
        'Virtual Market paper trading is restricted exclusively to Investor accounts',
        'INVESTOR_ROLE_REQUIRED',
      );
    }
  }

  /**
   * GET /api/v1/investor/market/wallet
   * Returns the authenticated investor's ₹10,00,000 simulated virtual wallet, holdings, and unrealized P&L.
   */
  router.get(
    '/market/wallet',
    authenticate,
    asyncHandler(async (req, res) => {
      requireInvestorOnly(req.auth?.role);
      const investorUserId = new Types.ObjectId(req.auth!.userId);
      const [wallet, rawHoldings, companies] = await Promise.all([
        getOrCreateVirtualWallet(investorUserId),
        InvestorPaperHoldingModel.find({ investorUserId, units: { $gt: 0 } })
          .sort({ updatedAt: -1 })
          .lean(),
        listSimulatedMarketCompanies(),
      ]);

      const companyMap = new Map(companies.map((c) => [c.businessId, c]));
      let totalHoldingsValuePaise = 0;
      let totalInvestedCostPaise = 0;

      const holdings = rawHoldings.map((h) => {
        const company = companyMap.get(h.businessId.toString());
        const currentUnitPricePaise = company?.simulatedUnitPricePaise ?? h.avgUnitCostPaise;
        const marketValuePaise = currentUnitPricePaise * h.units;
        const costBasisPaise = h.avgUnitCostPaise * h.units;
        const unrealizedPnlPaise = marketValuePaise - costBasisPaise;
        const unrealizedPnlPct =
          costBasisPaise > 0 ? Math.round((unrealizedPnlPaise / costBasisPaise) * 1000) / 10 : 0;

        totalHoldingsValuePaise += marketValuePaise;
        totalInvestedCostPaise += costBasisPaise;

        return {
          holdingId: h._id.toString(),
          businessId: h.businessId.toString(),
          businessName: h.businessName,
          tickerCode: h.tickerCode,
          sector: h.sector,
          units: h.units,
          avgUnitCostPaise: h.avgUnitCostPaise,
          currentUnitPricePaise,
          costBasisPaise,
          marketValuePaise,
          unrealizedPnlPaise,
          unrealizedPnlPct,
          simulationTag: PAPER_TRADE_SIMULATION_TAG,
        };
      });

      const totalPortfolioValuePaise = wallet.cashBalancePaise + totalHoldingsValuePaise;
      const totalPnlPaise = totalPortfolioValuePaise - wallet.initialBalancePaise;
      const totalPnlPct =
        wallet.initialBalancePaise > 0
          ? Math.round((totalPnlPaise / wallet.initialBalancePaise) * 1000) / 10
          : 0;

      sendSuccess(res, {
        message: 'Investor virtual paper-trading wallet loaded',
        data: {
          simulationMode: PAPER_TRADE_SIMULATION_TAG,
          isRealMoney: false,
          disclaimer: PAPER_TRADE_DISCLAIMER,
          wallet: {
            currency: wallet.currency,
            initialBalancePaise: wallet.initialBalancePaise,
            cashBalancePaise: wallet.cashBalancePaise,
            holdingsMarketValuePaise: totalHoldingsValuePaise,
            holdingsCostBasisPaise: totalInvestedCostPaise,
            totalPortfolioValuePaise,
            unrealizedPnlPaise: totalHoldingsValuePaise - totalInvestedCostPaise,
            realizedPnlPaise: wallet.realizedPnlPaise,
            totalPnlPaise,
            totalPnlPct,
          },
          holdings,
        },
      });
    }),
  );

  /**
   * GET /api/v1/investor/market/companies
   * Lists approved discoverable LBI businesses with deterministic DB-derived simulated paper unit prices.
   */
  router.get(
    '/market/companies',
    authenticate,
    asyncHandler(async (req, res) => {
      requireInvestorOnly(req.auth?.role);
      const companies = await listSimulatedMarketCompanies();
      sendSuccess(res, {
        message: 'Simulated virtual market companies loaded',
        data: {
          simulationMode: PAPER_TRADE_SIMULATION_TAG,
          isRealMoney: false,
          disclaimer: PAPER_TRADE_DISCLAIMER,
          total: companies.length,
          companies,
        },
      });
    }),
  );

  /**
   * POST /api/v1/investor/market/orders
   * Executes a simulated BUY or SELL paper investment order strictly on the signed-in investor's virtual wallet.
   */
  router.post(
    '/market/orders',
    authenticate,
    asyncHandler(async (req, res) => {
      requireInvestorOnly(req.auth?.role);
      const parsed = placePaperOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new BadRequestError(
          parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          'PAPER_ORDER_VALIDATION_ERROR',
        );
      }

      const investorUserId = new Types.ObjectId(req.auth!.userId);
      const result = await executePaperOrderForInvestor({
        investorUserId,
        businessId: parsed.data.businessId,
        side: parsed.data.side,
        units: parsed.data.units,
        note: parsed.data.note,
        requestId: req.requestId,
        ipAddress: req.ip,
      });

      sendSuccess(res, {
        statusCode: 201,
        message: `Simulated ${parsed.data.side} paper order executed (VIRTUAL INVESTMENT — NO REAL MONEY)`,
        data: {
          simulationMode: PAPER_TRADE_SIMULATION_TAG,
          isRealMoney: false,
          disclaimer: PAPER_TRADE_DISCLAIMER,
          order: {
            id: result.order._id.toString(),
            businessId: result.order.businessId.toString(),
            businessName: result.order.businessName,
            tickerCode: result.order.tickerCode,
            side: result.order.side,
            units: result.order.units,
            unitPricePaise: result.order.unitPricePaise,
            totalAmountPaise: result.order.totalAmountPaise,
            realizedPnlPaise: result.order.realizedPnlPaise,
            status: result.order.status,
            simulationMode: result.order.simulationMode,
            note: result.order.note,
            createdAt: result.order.createdAt,
          },
          cashBalancePaise: result.wallet.cashBalancePaise,
          realizedPnlPaise: result.wallet.realizedPnlPaise,
          holdingUnitsRemaining: result.holdingUnitsRemaining,
        },
      });
    }),
  );

  /**
   * GET /api/v1/investor/market/orders
   * Returns simulated paper order history strictly for the signed-in investor.
   */
  router.get(
    '/market/orders',
    authenticate,
    asyncHandler(async (req, res) => {
      requireInvestorOnly(req.auth?.role);
      const investorUserId = new Types.ObjectId(req.auth!.userId);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
      const orders = await InvestorPaperOrderModel.find({ investorUserId })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();

      sendSuccess(res, {
        message: 'Simulated paper order history retrieved',
        data: {
          simulationMode: PAPER_TRADE_SIMULATION_TAG,
          isRealMoney: false,
          disclaimer: PAPER_TRADE_DISCLAIMER,
          orders: orders.map((o) => ({
            id: o._id.toString(),
            businessId: o.businessId.toString(),
            businessName: o.businessName,
            tickerCode: o.tickerCode,
            side: o.side,
            units: o.units,
            unitPricePaise: o.unitPricePaise,
            totalAmountPaise: o.totalAmountPaise,
            realizedPnlPaise: o.realizedPnlPaise,
            status: o.status,
            simulationMode: o.simulationMode,
            note: o.note,
            createdAt: o.createdAt,
          })),
        },
      });
    }),
  );

  /**
   * POST /api/v1/investor/market/wallet/reset
   * Resets only the signed-in investor's virtual wallet back to ₹10,00,000.
   */
  router.post(
    '/market/wallet/reset',
    authenticate,
    asyncHandler(async (req, res) => {
      requireInvestorOnly(req.auth?.role);
      const investorUserId = new Types.ObjectId(req.auth!.userId);

      await Promise.all([
        InvestorPaperHoldingModel.deleteMany({ investorUserId }),
        InvestorPaperOrderModel.deleteMany({ investorUserId }),
        InvestorVirtualWalletModel.findOneAndUpdate(
          { investorUserId },
          {
            $set: {
              initialBalancePaise: INITIAL_VIRTUAL_WALLET_PAISE,
              cashBalancePaise: INITIAL_VIRTUAL_WALLET_PAISE,
              realizedPnlPaise: 0,
              currency: 'INR',
              simulationMode: PAPER_TRADE_SIMULATION_TAG,
            },
          },
          { upsert: true, new: true },
        ),
      ]);

      sendSuccess(res, {
        message: 'Virtual paper-trading wallet reset to ₹10,00,000',
        data: {
          simulationMode: PAPER_TRADE_SIMULATION_TAG,
          isRealMoney: false,
          cashBalancePaise: INITIAL_VIRTUAL_WALLET_PAISE,
        },
      });
    }),
  );

  return router;
}
