import { Types } from 'mongoose';
import { ForbiddenError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  ExpenseRecordModel,
  RevenueRecordModel,
} from '../../business-owner/models';
import {
  ChartPayloadDto,
  getMonthDateRange,
} from '../../business-owner/utils/chart-response.util';
import { getFinancialYearForDate } from '../../business-owner/utils/financial-year.util';
import {
  decimal128ToMinorUnits,
  minorUnitsToDecimalString,
} from '../../business-owner/utils/money.util';
import { AgentEvidence } from '../contracts/master-ai.types';

export type ForecastTargetMetric = 'revenue' | 'profit';

export type ForecastMethodId =
  | 'naive_last_value'
  | 'damped_linear_trend'
  | 'additive_seasonal_trend';

export interface MonthlyMinorObservation {
  month: string; // YYYY-MM
  valueMinorUnits: number; // Integer minor units (e.g. paise)
  recordIds: string[];
}

export interface ForecastPoint {
  month: string; // YYYY-MM
  financialYear: string;
  predictedMinorUnits: number;
  predictedFormatted: string;
  lower80MinorUnits: number | null;
  upper80MinorUnits: number | null;
  lower95MinorUnits: number | null;
  upper95MinorUnits: number | null;
}

export interface MethodEvaluationMetrics {
  method: ForecastMethodId;
  version: string;
  evaluationSteps: number;
  trainingStartMonth: string;
  evaluationStartMonth: string;
  evaluationEndMonth: string;
  maeMinorUnits: number;
  maeFormatted: string;
  rmseMinorUnits: number;
  rmseFormatted: string;
}

export interface ExplainableForecastResult {
  status: 'SUCCESS' | 'INSUFFICIENT_DATA';
  metric: ForecastTargetMetric;
  currency: CurrencyCode;
  method: ForecastMethodId;
  methodType: 'EXPLAINABLE_STATISTICAL_ESTIMATOR';
  version: string;
  horizonMonths: number;
  roundingPolicy: 'ROUND_HALF_AWAY_FROM_ZERO_TO_INTEGER_MINOR_UNITS';
  historyDateRange: {
    startMonth: string | null;
    endMonth: string | null;
    observedMonthsCount: number;
    missingMonths: string[];
  };
  historicalSeries: Array<{
    month: string;
    financialYear: string;
    actualMinorUnits: number;
    actualFormatted: string;
  }>;
  forecasts: ForecastPoint[];
  totalForecastMinorUnits: number | null;
  totalForecastFormatted: string | null;
  intervalsAvailable: boolean;
  intervalMethod: string | null;
  intervalUnavailableReason: string | null;
  evaluation: {
    chronologicalSplitEnforced: true;
    baseline: MethodEvaluationMetrics | null;
    selectedModel: MethodEvaluationMetrics | null;
    allCandidates: MethodEvaluationMetrics[];
    beatsNaiveBaseline: boolean;
  };
  chartData: ChartPayloadDto | null;
  evidence: AgentEvidence[];
  sourceRecordIds: string[];
  limitations: string[];
  insufficientDataReason?: string;
}

const FORECASTER_VERSION = '1.0.0-statistical';
const MIN_MONTHS_SHORT_HORIZON = 4;
const MIN_MONTHS_ANNUAL_HORIZON = 12;
const MIN_MONTHS_SEASONALITY = 24;
const DAMPING_FACTOR = 0.85;

export function roundToMinorUnits(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? -Math.round(Math.abs(value)) : Math.round(value);
}

export function formatMinorUnits(minorUnits: number): string {
  return minorUnitsToDecimalString(BigInt(roundToMinorUnits(minorUnits)));
}

export function monthKeyToOrdinal(monthKey: string): number {
  const [yStr, mStr] = monthKey.split('-');
  return Number.parseInt(yStr, 10) * 12 + (Number.parseInt(mStr, 10) - 1);
}

export function ordinalToMonthKey(ordinal: number): string {
  const year = Math.floor(ordinal / 12);
  const monthIndex = ((ordinal % 12) + 12) % 12;
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

export function addMonthsToKey(monthKey: string, delta: number): string {
  return ordinalToMonthKey(monthKeyToOrdinal(monthKey) + delta);
}

export function findMissingCalendarMonths(sortedMonthKeys: readonly string[]): string[] {
  if (sortedMonthKeys.length <= 1) return [];
  const present = new Set(sortedMonthKeys);
  const start = monthKeyToOrdinal(sortedMonthKeys[0]);
  const end = monthKeyToOrdinal(sortedMonthKeys[sortedMonthKeys.length - 1]);
  const missing: string[] = [];
  for (let ord = start; ord <= end; ord += 1) {
    const key = ordinalToMonthKey(ord);
    if (!present.has(key)) {
      missing.push(key);
    }
  }
  return missing;
}

function clampPrediction(value: number, allowNegative: boolean): number {
  const rounded = roundToMinorUnits(value);
  return allowNegative ? rounded : Math.max(0, rounded);
}

function predictNaiveLastValue(
  trainValues: readonly number[],
  horizon: number,
  allowNegative: boolean,
): number[] {
  const last = trainValues[trainValues.length - 1] ?? 0;
  return Array.from({ length: horizon }, () => clampPrediction(last, allowNegative));
}

function fitLinearRegression(values: readonly number[]): { intercept: number; slope: number } {
  const n = values.length;
  if (n === 0) return { intercept: 0, slope: 0 };
  if (n === 1) return { intercept: values[0], slope: 0 };

  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += i;
    sumY += values[i];
    sumXX += i * i;
    sumXY += i * values[i];
  }
  const denom = n * sumXX - sumX * sumX;
  if (denom === 0) {
    return { intercept: sumY / n, slope: 0 };
  }
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  return { intercept, slope };
}

function predictDampedLinearTrend(
  trainValues: readonly number[],
  horizon: number,
  allowNegative: boolean,
): number[] {
  const n = trainValues.length;
  const { intercept, slope } = fitLinearRegression(trainValues);
  const lastFittedLevel = intercept + slope * (n - 1);

  const preds: number[] = [];
  let cumulativeDamp = 0;
  for (let h = 1; h <= horizon; h += 1) {
    cumulativeDamp += Math.pow(DAMPING_FACTOR, h);
    preds.push(clampPrediction(lastFittedLevel + slope * cumulativeDamp, allowNegative));
  }
  return preds;
}

function predictAdditiveSeasonalTrend(
  trainObs: readonly MonthlyMinorObservation[],
  horizon: number,
  allowNegative: boolean,
): number[] {
  const values = trainObs.map((o) => o.valueMinorUnits);
  const n = values.length;
  const { intercept, slope } = fitLinearRegression(values);

  // Compute additive seasonal residual per calendar month strictly on training data
  const sumsByCalMonth = new Map<number, { sum: number; count: number }>();
  for (let i = 0; i < n; i += 1) {
    const calMonth = Number.parseInt(trainObs[i].month.split('-')[1], 10);
    const detrended = values[i] - (intercept + slope * i);
    const existing = sumsByCalMonth.get(calMonth) ?? { sum: 0, count: 0 };
    existing.sum += detrended;
    existing.count += 1;
    sumsByCalMonth.set(calMonth, existing);
  }

  const seasonalIndex = new Map<number, number>();
  let indexSum = 0;
  for (let m = 1; m <= 12; m += 1) {
    const bucket = sumsByCalMonth.get(m);
    const avg = bucket && bucket.count > 0 ? bucket.sum / bucket.count : 0;
    seasonalIndex.set(m, avg);
    indexSum += avg;
  }
  const meanSeasonal = indexSum / 12;

  const lastMonthKey = trainObs[n - 1].month;
  const lastFittedLevel = intercept + slope * (n - 1);
  const preds: number[] = [];
  let cumulativeDamp = 0;

  for (let h = 1; h <= horizon; h += 1) {
    cumulativeDamp += Math.pow(DAMPING_FACTOR, h);
    const targetMonthKey = addMonthsToKey(lastMonthKey, h);
    const calMonth = Number.parseInt(targetMonthKey.split('-')[1], 10);
    const seasonalAdj = (seasonalIndex.get(calMonth) ?? 0) - meanSeasonal;
    const raw = lastFittedLevel + slope * cumulativeDamp + seasonalAdj;
    preds.push(clampPrediction(raw, allowNegative));
  }
  return preds;
}

function evaluateMethodWalkForward(params: {
  method: ForecastMethodId;
  observations: readonly MonthlyMinorObservation[];
  minTrainSize: number;
  allowNegative: boolean;
}): { metrics: MethodEvaluationMetrics; residuals: number[] } {
  const { method, observations, minTrainSize, allowNegative } = params;
  const residuals: number[] = [];

  for (let split = minTrainSize; split < observations.length; split += 1) {
    // Strictly past training slice: observations[0 .. split-1] ONLY (no future leakage)
    const trainSlice = observations.slice(0, split);
    const trainValues = trainSlice.map((o) => o.valueMinorUnits);
    const actual = observations[split].valueMinorUnits;

    let predicted: number;
    if (method === 'naive_last_value') {
      predicted = predictNaiveLastValue(trainValues, 1, allowNegative)[0];
    } else if (method === 'damped_linear_trend') {
      predicted = predictDampedLinearTrend(trainValues, 1, allowNegative)[0];
    } else {
      predicted = predictAdditiveSeasonalTrend(trainSlice, 1, allowNegative)[0];
    }

    residuals.push(actual - predicted);
  }

  const count = residuals.length;
  const mae =
    count > 0
      ? roundToMinorUnits(residuals.reduce((acc, r) => acc + Math.abs(r), 0) / count)
      : 0;
  const rmse =
    count > 0
      ? roundToMinorUnits(
          Math.sqrt(residuals.reduce((acc, r) => acc + r * r, 0) / count),
        )
      : 0;

  return {
    residuals,
    metrics: {
      method,
      version: FORECASTER_VERSION,
      evaluationSteps: count,
      trainingStartMonth: observations[0].month,
      evaluationStartMonth: observations[minTrainSize].month,
      evaluationEndMonth: observations[observations.length - 1].month,
      maeMinorUnits: mae,
      maeFormatted: formatMinorUnits(mae),
      rmseMinorUnits: rmse,
      rmseFormatted: formatMinorUnits(rmse),
    },
  };
}

/**
 * Pure explainable statistical forecasting engine.
 * - Operates strictly on integer minor units.
 * - Never fabricates missing calendar months as zero.
 * - Evaluates candidates strictly chronologically via expanding-window walk-forward validation.
 * - Compares every model against naive_last_value using MAE and RMSE.
 */
export function runExplainableForecast(params: {
  observations: readonly MonthlyMinorObservation[];
  metric: ForecastTargetMetric;
  horizonMonths: number;
  currency?: CurrencyCode;
  syntheticData?: boolean;
  sourceCollection?: string;
  serviceName?: string;
}): ExplainableForecastResult {
  const {
    metric,
    currency = 'INR',
    syntheticData = false,
    sourceCollection = metric === 'revenue' ? 'revenue_records' : 'revenue_records,expense_records',
    serviceName = 'runExplainableForecast',
  } = params;
  const horizonMonths = Math.max(1, Math.min(12, Math.trunc(params.horizonMonths)));
  const allowNegative = metric === 'profit';

  const sorted = [...params.observations].sort(
    (a, b) => monthKeyToOrdinal(a.month) - monthKeyToOrdinal(b.month),
  );
  const monthKeys = sorted.map((o) => o.month);
  const missingMonths = findMissingCalendarMonths(monthKeys);
  const allRecordIds = Array.from(new Set(sorted.flatMap((o) => o.recordIds)));

  const historicalSeries = sorted.map((o) => {
    const range = getMonthDateRange(o.month);
    return {
      month: o.month,
      financialYear: range.financialYear,
      actualMinorUnits: o.valueMinorUnits,
      actualFormatted: formatMinorUnits(o.valueMinorUnits),
    };
  });

  const requiredMonths =
    horizonMonths >= 12 ? MIN_MONTHS_ANNUAL_HORIZON : MIN_MONTHS_SHORT_HORIZON;
  const nowIso = new Date().toISOString();

  const evidence: AgentEvidence[] =
    sorted.length > 0
      ? [
          {
            sourceCollection,
            serviceName,
            recordIds: allRecordIds.slice(0, 40),
            reportingPeriod: `${sorted[0].month} to ${sorted[sorted.length - 1].month}`,
            computedAt: nowIso,
            syntheticData,
          },
        ]
      : [];

  if (sorted.length < requiredMonths || missingMonths.length > 0) {
    const reasons: string[] = [];
    if (sorted.length < requiredMonths) {
      reasons.push(
        `At least ${requiredMonths} consecutive monthly observations are required for a ${horizonMonths}-month ${metric} forecast, but only ${sorted.length} observed month(s) were found.`,
      );
    }
    if (missingMonths.length > 0) {
      reasons.push(
        `Missing internal monthly observations detected (${missingMonths.slice(0, 6).join(', ')}${missingMonths.length > 6 ? ', ...' : ''}). Missing months are never silently filled with zero.`,
      );
    }
    const reasonText = reasons.join(' ');
    return {
      status: 'INSUFFICIENT_DATA',
      metric,
      currency,
      method: 'naive_last_value',
      methodType: 'EXPLAINABLE_STATISTICAL_ESTIMATOR',
      version: FORECASTER_VERSION,
      horizonMonths,
      roundingPolicy: 'ROUND_HALF_AWAY_FROM_ZERO_TO_INTEGER_MINOR_UNITS',
      historyDateRange: {
        startMonth: sorted[0]?.month ?? null,
        endMonth: sorted[sorted.length - 1]?.month ?? null,
        observedMonthsCount: sorted.length,
        missingMonths,
      },
      historicalSeries,
      forecasts: [],
      totalForecastMinorUnits: null,
      totalForecastFormatted: null,
      intervalsAvailable: false,
      intervalMethod: null,
      intervalUnavailableReason:
        'Forecast not computed due to insufficient or incomplete monthly history.',
      evaluation: {
        chronologicalSplitEnforced: true,
        baseline: null,
        selectedModel: null,
        allCandidates: [],
        beatsNaiveBaseline: false,
      },
      chartData: null,
      evidence,
      sourceRecordIds: allRecordIds,
      limitations: [
        reasonText,
        'Statistical extrapolation is withheld rather than fabricating projections from sparse or gapped history.',
      ],
      insufficientDataReason: reasonText,
    };
  }

  // Chronological walk-forward evaluation: train strictly on earlier months only
  const seasonalityEligible = sorted.length >= MIN_MONTHS_SEASONALITY;
  const minTrainShort = Math.max(2, Math.min(sorted.length - 2, Math.floor(sorted.length * 0.5)));
  const minTrainSeasonal = Math.max(12, sorted.length - 6);
  const evalMinTrain = seasonalityEligible ? minTrainSeasonal : minTrainShort;

  const naiveEval = evaluateMethodWalkForward({
    method: 'naive_last_value',
    observations: sorted,
    minTrainSize: evalMinTrain,
    allowNegative,
  });

  const trendEval = evaluateMethodWalkForward({
    method: 'damped_linear_trend',
    observations: sorted,
    minTrainSize: evalMinTrain,
    allowNegative,
  });

  const candidateEvals = [naiveEval, trendEval];
  if (seasonalityEligible) {
    candidateEvals.push(
      evaluateMethodWalkForward({
        method: 'additive_seasonal_trend',
        observations: sorted,
        minTrainSize: evalMinTrain,
        allowNegative,
      }),
    );
  }

  // Select best candidate strictly by walk-forward RMSE, tie-breaking on MAE, preferring simpler model on tie
  let best = naiveEval;
  for (const cand of candidateEvals.slice(1)) {
    if (
      cand.metrics.rmseMinorUnits < best.metrics.rmseMinorUnits ||
      (cand.metrics.rmseMinorUnits === best.metrics.rmseMinorUnits &&
        cand.metrics.maeMinorUnits < best.metrics.maeMinorUnits)
    ) {
      best = cand;
    }
  }

  const beatsNaiveBaseline = best.metrics.method !== 'naive_last_value';
  const allValues = sorted.map((o) => o.valueMinorUnits);
  const lastMonthKey = sorted[sorted.length - 1].month;

  let rawPredictions: number[];
  if (best.metrics.method === 'naive_last_value') {
    rawPredictions = predictNaiveLastValue(allValues, horizonMonths, allowNegative);
  } else if (best.metrics.method === 'damped_linear_trend') {
    rawPredictions = predictDampedLinearTrend(allValues, horizonMonths, allowNegative);
  } else {
    rawPredictions = predictAdditiveSeasonalTrend(sorted, horizonMonths, allowNegative);
  }

  // Uncertainty intervals ONLY when >= 3 out-of-sample residuals exist and residual std error > 0
  let residualStdError = 0;
  if (best.residuals.length >= 3) {
    const sse = best.residuals.reduce((acc, r) => acc + r * r, 0);
    residualStdError = Math.sqrt(sse / (best.residuals.length - 1));
  }
  const intervalsAvailable = best.residuals.length >= 3 && residualStdError > 0;
  const intervalMethod = intervalsAvailable
    ? `Walk-forward out-of-sample residual standard error (n=${best.residuals.length}, ±1.28σ for 80% / ±1.96σ for 95%, widened by √h)`
    : null;
  const intervalUnavailableReason = intervalsAvailable
    ? null
    : best.residuals.length < 3
      ? `Uncertainty intervals require at least 3 chronological evaluation residuals (only ${best.residuals.length} available).`
      : 'Out-of-sample walk-forward residuals were zero; empirical uncertainty intervals cannot be estimated reliably.';

  const forecasts: ForecastPoint[] = rawPredictions.map((predMinor, idx) => {
    const h = idx + 1;
    const month = addMonthsToKey(lastMonthKey, h);
    const range = getMonthDateRange(month);
    let lower80: number | null = null;
    let upper80: number | null = null;
    let lower95: number | null = null;
    let upper95: number | null = null;

    if (intervalsAvailable) {
      const half80 = 1.2816 * residualStdError * Math.sqrt(h);
      const half95 = 1.96 * residualStdError * Math.sqrt(h);
      lower80 = clampPrediction(predMinor - half80, allowNegative);
      upper80 = clampPrediction(predMinor + half80, allowNegative);
      lower95 = clampPrediction(predMinor - half95, allowNegative);
      upper95 = clampPrediction(predMinor + half95, allowNegative);
    }

    return {
      month,
      financialYear: range.financialYear,
      predictedMinorUnits: predMinor,
      predictedFormatted: formatMinorUnits(predMinor),
      lower80MinorUnits: lower80,
      upper80MinorUnits: upper80,
      lower95MinorUnits: lower95,
      upper95MinorUnits: upper95,
    };
  });

  const totalForecastMinorUnits = forecasts.reduce((acc, f) => acc + f.predictedMinorUnits, 0);
  const totalForecastFormatted = formatMinorUnits(totalForecastMinorUnits);

  const histLabels = historicalSeries.map((h) => `${h.month} (Actual)`);
  const fcstLabels = forecasts.map((f) => `${f.month} (Forecast)`);
  const labels = [...histLabels, ...fcstLabels];
  const combinedValues = [
    ...historicalSeries.map((h) => h.actualFormatted),
    ...forecasts.map((f) => f.predictedFormatted),
  ];

  const series: NonNullable<ChartPayloadDto['series']> = [
    {
      name: metric === 'revenue' ? 'Historical Revenue (Actual)' : 'Historical Net Profit (Actual)',
      values: [
        ...historicalSeries.map((h) => h.actualFormatted),
        ...forecasts.map(() => ''),
      ],
      unit: currency,
    },
    {
      name: metric === 'revenue' ? 'Forecast Revenue (Statistical)' : 'Forecast Net Profit (Statistical)',
      values: [
        ...historicalSeries.map(() => ''),
        ...forecasts.map((f) => f.predictedFormatted),
      ],
      unit: currency,
    },
  ];

  if (intervalsAvailable) {
    series.push(
      {
        name: 'Forecast Lower Bound (80%)',
        values: [
          ...historicalSeries.map(() => ''),
          ...forecasts.map((f) =>
            f.lower80MinorUnits !== null ? formatMinorUnits(f.lower80MinorUnits) : '',
          ),
        ],
        unit: currency,
      },
      {
        name: 'Forecast Upper Bound (80%)',
        values: [
          ...historicalSeries.map(() => ''),
          ...forecasts.map((f) =>
            f.upper80MinorUnits !== null ? formatMinorUnits(f.upper80MinorUnits) : '',
          ),
        ],
        unit: currency,
      },
    );
  }

  const firstRange = getMonthDateRange(sorted[0].month);
  const lastFcstRange = getMonthDateRange(forecasts[forecasts.length - 1].month);
  const chartData: ChartPayloadDto = {
    metricName: `${metric}_monthly_forecast`,
    chartType: 'line',
    reportingPeriod: {
      financialYear: getFinancialYearForDate(lastFcstRange.endDate),
      quarter: null,
      month: null,
      fromDate: firstRange.startDate.toISOString(),
      toDate: lastFcstRange.endDate.toISOString(),
    },
    labels,
    values: combinedValues,
    series,
    unit: currency,
    currency,
    metadata: {
      source: sourceCollection,
      calculationMethod: `Explainable statistical estimator (${best.metrics.method} v${FORECASTER_VERSION}); walk-forward MAE ₹${best.metrics.maeFormatted}, RMSE ₹${best.metrics.rmseFormatted}`,
      accountingBasis: 'persisted_monthly_minor_units',
      hasData: true,
    },
  };

  const limitations: string[] = [
    `Computed using an explainable statistical method (${best.metrics.method} v${FORECASTER_VERSION}), not a trained machine-learning model.`,
    'Forecasts extrapolate historical patterns and cannot anticipate unrecorded contract wins, cancellations, or macroeconomic shocks.',
  ];
  if (!seasonalityEligible) {
    limitations.push(
      `Seasonal adjustment was not enabled because ${MIN_MONTHS_SEASONALITY} consecutive months are required to fit and chronologically evaluate seasonality (${sorted.length} months observed).`,
    );
  }
  if (!intervalsAvailable && intervalUnavailableReason) {
    limitations.push(intervalUnavailableReason);
  }

  return {
    status: 'SUCCESS',
    metric,
    currency,
    method: best.metrics.method,
    methodType: 'EXPLAINABLE_STATISTICAL_ESTIMATOR',
    version: FORECASTER_VERSION,
    horizonMonths,
    roundingPolicy: 'ROUND_HALF_AWAY_FROM_ZERO_TO_INTEGER_MINOR_UNITS',
    historyDateRange: {
      startMonth: sorted[0].month,
      endMonth: sorted[sorted.length - 1].month,
      observedMonthsCount: sorted.length,
      missingMonths,
    },
    historicalSeries,
    forecasts,
    totalForecastMinorUnits,
    totalForecastFormatted,
    intervalsAvailable,
    intervalMethod,
    intervalUnavailableReason,
    evaluation: {
      chronologicalSplitEnforced: true,
      baseline: naiveEval.metrics,
      selectedModel: best.metrics,
      allCandidates: candidateEvals.map((c) => c.metrics),
      beatsNaiveBaseline,
    },
    chartData,
    evidence,
    sourceRecordIds: allRecordIds,
    limitations,
  };
}

/**
 * Loads authorized monthly revenue and net-profit series strictly from MongoDB
 * for an owned business (re-verifying ownership inside the service).
 */
export async function generateAuthorizedBusinessForecast(params: {
  businessId: string;
  ownerId: string;
  metric: ForecastTargetMetric;
  horizonMonths: number;
  currency?: CurrencyCode;
  syntheticData?: boolean;
}): Promise<ExplainableForecastResult> {
  const { businessId, ownerId, metric, horizonMonths, currency = 'INR', syntheticData = false } = params;

  const owned = await BusinessModel.findOne({
    _id: businessId,
    ownerId,
    isActive: true,
  })
    .select('_id businessName')
    .lean();

  if (!owned) {
    throw new ForbiddenError(
      'Business not found or not owned by authenticated business owner',
      'FORBIDDEN_BUSINESS_OWNERSHIP',
    );
  }

  const bizOid = new Types.ObjectId(businessId);
  const [revenues, expenses] = await Promise.all([
    RevenueRecordModel.find({ businessId: bizOid, status: 'posted', currency })
      .select('_id amount revenueDate')
      .sort({ revenueDate: 1 })
      .lean(),
    metric === 'profit'
      ? ExpenseRecordModel.find({
          businessId: bizOid,
          currency,
          paymentStatus: { $ne: 'cancelled' },
        })
          .select('_id amount expenseDate')
          .sort({ expenseDate: 1 })
          .lean()
      : Promise.resolve([]),
  ]);

  const monthBuckets = new Map<
    string,
    { revenueMinor: bigint; expenseMinor: bigint; hasRevenue: boolean; hasExpense: boolean; recordIds: string[] }
  >();

  for (const rev of revenues) {
    const key = rev.revenueDate.toISOString().slice(0, 7);
    const bucket = monthBuckets.get(key) ?? {
      revenueMinor: 0n,
      expenseMinor: 0n,
      hasRevenue: false,
      hasExpense: false,
      recordIds: [],
    };
    bucket.revenueMinor += decimal128ToMinorUnits(rev.amount);
    bucket.hasRevenue = true;
    bucket.recordIds.push(rev._id.toString());
    monthBuckets.set(key, bucket);
  }

  for (const exp of expenses) {
    const key = exp.expenseDate.toISOString().slice(0, 7);
    const bucket = monthBuckets.get(key) ?? {
      revenueMinor: 0n,
      expenseMinor: 0n,
      hasRevenue: false,
      hasExpense: false,
      recordIds: [],
    };
    bucket.expenseMinor += decimal128ToMinorUnits(exp.amount);
    bucket.hasExpense = true;
    bucket.recordIds.push(exp._id.toString());
    monthBuckets.set(key, bucket);
  }

  const observations: MonthlyMinorObservation[] = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => monthKeyToOrdinal(a) - monthKeyToOrdinal(b))
    .map(([month, bucket]) => ({
      month,
      valueMinorUnits:
        metric === 'revenue'
          ? Number(bucket.revenueMinor)
          : Number(bucket.revenueMinor - bucket.expenseMinor),
      recordIds: bucket.recordIds,
    }));

  return runExplainableForecast({
    observations,
    metric,
    horizonMonths,
    currency,
    syntheticData,
    sourceCollection: metric === 'revenue' ? 'revenue_records' : 'revenue_records,expense_records',
    serviceName: 'generateAuthorizedBusinessForecast',
  });
}
