import {
  BusinessRiskSignalInput,
  R2_RISK_MODEL_VERSION,
  scoreBusinessRiskFromSignals,
} from './risk-scoring-engine';

export interface SyntheticValidationBusiness {
  syntheticId: string;
  sector: string;
  actualDistressed: boolean; // Ground-truth synthetic label: 1 = distressed/high-risk, 0 = healthy
  signals: BusinessRiskSignalInput;
}

export interface ConfusionMatrix {
  tp: number;
  fp: number;
  tn: number;
  fn: number;
}

export interface SplitEvaluationMetrics {
  sampleSize: number;
  positiveClassCount: number;
  negativeClassCount: number;
  positiveRatePct: number;
  decisionThreshold: number;
  rocAuc: number;
  precision: number;
  recall: number;
  f1Score: number;
  accuracy: number;
  specificity: number;
  confusionMatrix: ConfusionMatrix;
}

export interface RiskValidationReport {
  datasetName: string;
  syntheticOnly: true;
  databaseModified: false;
  seed: number;
  sampleSize: number;
  positiveClassCount: number; // distressed businesses
  negativeClassCount: number; // healthy businesses
  decisionThreshold: number;
  calibratedThreshold: number;
  modelVersion: string;
  rocAuc: number;
  rocAucTarget: number;
  meetsRocAucTarget: boolean;
  precision: number;
  recall: number;
  f1Score: number;
  accuracy: number;
  specificity: number;
  confusionMatrix: ConfusionMatrix;
  leakagePrevention: {
    strategy: string;
    calibrationSize: number;
    heldOutSize: number;
    heldOutUsedDuringCalibration: false;
  };
  calibrationSplit: SplitEvaluationMetrics;
  heldOutSplit: SplitEvaluationMetrics;
  classDistribution: {
    overall: { healthy: number; distressed: number; distressedPct: number };
    calibration: { healthy: number; distressed: number };
    heldOut: { healthy: number; distressed: number };
    bySector: Array<{ sector: string; total: number; healthy: number; distressed: number }>;
  };
  documentedFeatures: Array<{
    key: keyof BusinessRiskSignalInput;
    description: string;
    unit: string;
    weight: number;
  }>;
  rocCurvePoints: Array<{ threshold: number; fpr: number; tpr: number }>;
  mlStatus: string;
  limitations: string[];
  evaluatedAt: string;
}

/**
 * Deterministic LCG PRNG so the 100-business synthetic benchmark is 100% reproducible across runs.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function round4(val: number): number {
  return Math.round(val * 10000) / 10000;
}

/**
 * Generates an in-memory 100-business synthetic Indian SME benchmark dataset
 * (60 healthy + 40 distressed, including realistic boundary overlap & occasional missing fields).
 * NEVER persisted to lbi_dev or lbi_test.
 */
export function generateSyntheticValidationDataset(
  count = 100,
  seed = 20260419,
): SyntheticValidationBusiness[] {
  const rng = createSeededRng(seed);
  const sectors = [
    'Mechanical Fabrication',
    'Precision CNC Machining',
    'Agro-Processing',
    'Cold-Chain Logistics',
    'Industrial Hydraulics',
    'Textile & Spinning',
    'Commercial Construction',
    'Healthcare Diagnostics',
  ];

  const dataset: SyntheticValidationBusiness[] = [];
  const distressedCount = Math.round(count * 0.4); // 40 distressed, 60 healthy

  for (let i = 0; i < count; i += 1) {
    const actualDistressed = i >= count - distressedCount;
    const isBoundaryCase = rng() < 0.16; // Realistic overlap / noisy edge cases
    const sector = sectors[i % sectors.length]!;

    let signals: BusinessRiskSignalInput;
    if (!actualDistressed) {
      signals = {
        revenueGrowthPct: isBoundaryCase ? randRange(rng, -12, 8) : randRange(rng, 2, 28),
        expenseGrowthPct: isBoundaryCase ? randRange(rng, 6, 22) : randRange(rng, -2, 14),
        profitMarginPct: isBoundaryCase ? randRange(rng, 1, 10) : randRange(rng, 9, 26),
        debtToRevenuePct: isBoundaryCase ? randRange(rng, 30, 62) : randRange(rng, 5, 38),
        cashFlowToRevenuePct: isBoundaryCase ? randRange(rng, -4, 8) : randRange(rng, 5, 22),
        workingCapitalRatio: isBoundaryCase ? randRange(rng, 0.85, 1.35) : randRange(rng, 1.25, 2.4),
        delayedProjectRatioPct:
          rng() < 0.1 ? null : isBoundaryCase ? randRange(rng, 10, 40) : randRange(rng, 0, 18),
        paymentDelayRatioPct: isBoundaryCase ? randRange(rng, 10, 32) : randRange(rng, 0, 15),
        dataCompletenessPct: isBoundaryCase ? randRange(rng, 55, 80) : randRange(rng, 70, 100),
      };
    } else {
      signals = {
        revenueGrowthPct: isBoundaryCase ? randRange(rng, -6, 10) : randRange(rng, -42, -8),
        expenseGrowthPct: isBoundaryCase ? randRange(rng, 4, 18) : randRange(rng, 14, 45),
        profitMarginPct: isBoundaryCase ? randRange(rng, -1, 11) : randRange(rng, -24, 5),
        debtToRevenuePct: isBoundaryCase ? randRange(rng, 25, 58) : randRange(rng, 52, 118),
        cashFlowToRevenuePct: isBoundaryCase ? randRange(rng, -2, 7) : randRange(rng, -26, 2),
        workingCapitalRatio: isBoundaryCase ? randRange(rng, 0.95, 1.45) : randRange(rng, 0.3, 0.98),
        delayedProjectRatioPct:
          rng() < 0.1 ? null : isBoundaryCase ? randRange(rng, 10, 35) : randRange(rng, 32, 92),
        paymentDelayRatioPct: isBoundaryCase ? randRange(rng, 8, 25) : randRange(rng, 24, 78),
        dataCompletenessPct: isBoundaryCase ? randRange(rng, 55, 85) : randRange(rng, 25, 68),
      };
    }

    dataset.push({
      syntheticId: `SYN-BIZ-${String(i + 1).padStart(3, '0')}`,
      sector,
      actualDistressed,
      signals,
    });
  }

  return dataset;
}

/**
 * Computes exact trapezoidal ROC-AUC across all unique score thresholds.
 */
export function computeExactRocAuc(
  records: Array<{ score: number; actualPositive: boolean }>,
): { rocAuc: number; curve: Array<{ threshold: number; fpr: number; tpr: number }> } {
  const totalPos = records.filter((r) => r.actualPositive).length;
  const totalNeg = records.length - totalPos;
  if (totalPos === 0 || totalNeg === 0) {
    return { rocAuc: 0, curve: [] };
  }

  const thresholds = Array.from(new Set(records.map((r) => r.score))).sort((a, b) => b - a);
  const points: Array<{ threshold: number; fpr: number; tpr: number }> = [
    { threshold: 101, fpr: 0, tpr: 0 },
  ];

  for (const t of thresholds) {
    let tp = 0;
    let fp = 0;
    for (const r of records) {
      if (r.score >= t) {
        if (r.actualPositive) tp += 1;
        else fp += 1;
      }
    }
    points.push({
      threshold: t,
      fpr: fp / totalNeg,
      tpr: tp / totalPos,
    });
  }
  points.push({ threshold: -1, fpr: 1, tpr: 1 });

  let auc = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    auc += (curr.fpr - prev.fpr) * ((curr.tpr + prev.tpr) / 2);
  }

  const compactCurve = points
    .filter((_, idx) => idx === 0 || idx === points.length - 1 || idx % 5 === 0)
    .map((p) => ({
      threshold: Math.round(p.threshold * 100) / 100,
      fpr: round4(p.fpr),
      tpr: round4(p.tpr),
    }));

  return {
    rocAuc: round4(auc),
    curve: compactCurve,
  };
}

function evaluateSplit(
  records: Array<{ score: number; actualPositive: boolean }>,
  decisionThreshold: number,
): SplitEvaluationMetrics {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;

  for (const row of records) {
    const predictedPositive = row.score >= decisionThreshold;
    if (predictedPositive && row.actualPositive) tp += 1;
    else if (predictedPositive && !row.actualPositive) fp += 1;
    else if (!predictedPositive && !row.actualPositive) tn += 1;
    else fn += 1;
  }

  const positiveClassCount = tp + fn;
  const negativeClassCount = tn + fp;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1Score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const accuracy = records.length > 0 ? (tp + tn) / records.length : 0;
  const specificity = tn + fp > 0 ? tn / (tn + fp) : 0;
  const { rocAuc } = computeExactRocAuc(records);

  return {
    sampleSize: records.length,
    positiveClassCount,
    negativeClassCount,
    positiveRatePct: records.length > 0 ? Math.round((positiveClassCount / records.length) * 10000) / 100 : 0,
    decisionThreshold,
    rocAuc,
    precision: round4(precision),
    recall: round4(recall),
    f1Score: round4(f1Score),
    accuracy: round4(accuracy),
    specificity: round4(specificity),
    confusionMatrix: { tp, fp, tn, fn },
  };
}

/**
 * Selects optimal F1 threshold strictly on the calibration split (NEVER inspects held-out split).
 */
function selectThresholdOnCalibrationOnly(
  calibrationRecords: Array<{ score: number; actualPositive: boolean }>,
): number {
  let bestThreshold = 50;
  let bestF1 = -1;
  for (let t = 25; t <= 75; t += 2) {
    const metrics = evaluateSplit(calibrationRecords, t);
    if (metrics.f1Score > bestF1) {
      bestF1 = metrics.f1Score;
      bestThreshold = t;
    }
  }
  return bestThreshold;
}

const DOCUMENTED_FEATURES: RiskValidationReport['documentedFeatures'] = [
  { key: 'revenueGrowthPct', description: 'Multi-period revenue growth / contraction rate', unit: '%', weight: 0.16 },
  { key: 'expenseGrowthPct', description: 'Multi-period operating expense growth vs revenue', unit: '%', weight: 0.11 },
  { key: 'profitMarginPct', description: 'Net profit margin over revenue', unit: '%', weight: 0.16 },
  { key: 'debtToRevenuePct', description: 'Outstanding liabilities as share of revenue', unit: '%', weight: 0.14 },
  { key: 'cashFlowToRevenuePct', description: 'Net operating cash flow relative to revenue', unit: '%', weight: 0.13 },
  { key: 'workingCapitalRatio', description: 'Liquid/receivable coverage of near-term obligations', unit: 'ratio (x)', weight: 0.08 },
  { key: 'delayedProjectRatioPct', description: 'Share of industrial projects overdue or over-budget', unit: '%', weight: 0.08 },
  { key: 'paymentDelayRatioPct', description: 'Share of obligations past due date', unit: '%', weight: 0.08 },
  { key: 'dataCompletenessPct', description: 'Financial history & verified statutory document coverage', unit: '%', weight: 0.06 },
];

/**
 * Runs the 100-business synthetic validation benchmark against the exact deterministic R2 risk scoring engine,
 * including a strict 60/40 stratified Calibration vs Held-Out Evaluation split with zero target leakage.
 */
export function runRiskModelSyntheticValidation(
  decisionThreshold = 50,
  sampleSize = 100,
  seed = 20260419,
): RiskValidationReport {
  const dataset = generateSyntheticValidationDataset(sampleSize, seed);
  const scored = dataset.map((item) => {
    const result = scoreBusinessRiskFromSignals(item.signals);
    return {
      syntheticId: item.syntheticId,
      sector: item.sector,
      actualPositive: item.actualDistressed,
      score: result.score,
    };
  });

  // Deterministic stratified 60% calibration / 40% held-out split (zero leakage between splits)
  const healthy = scored.filter((s) => !s.actualPositive);
  const distressed = scored.filter((s) => s.actualPositive);
  const calHealthyCount = Math.round(healthy.length * 0.6);
  const calDistressedCount = Math.round(distressed.length * 0.6);

  const calibrationRecords = [
    ...healthy.slice(0, calHealthyCount),
    ...distressed.slice(0, calDistressedCount),
  ];
  const heldOutRecords = [
    ...healthy.slice(calHealthyCount),
    ...distressed.slice(calDistressedCount),
  ];

  const calibratedThreshold = selectThresholdOnCalibrationOnly(calibrationRecords);
  const calibrationSplit = evaluateSplit(calibrationRecords, calibratedThreshold);
  const heldOutSplit = evaluateSplit(heldOutRecords, calibratedThreshold);
  const fullEval = evaluateSplit(scored, decisionThreshold);
  const { curve } = computeExactRocAuc(scored);
  const rocAucTarget = 0.75;

  const sectorMap = new Map<string, { total: number; healthy: number; distressed: number }>();
  for (const row of scored) {
    const entry = sectorMap.get(row.sector) ?? { total: 0, healthy: 0, distressed: 0 };
    entry.total += 1;
    if (row.actualPositive) entry.distressed += 1;
    else entry.healthy += 1;
    sectorMap.set(row.sector, entry);
  }

  return {
    datasetName: 'LBI Synthetic SME Risk Benchmark v1 (100 Businesses, In-Memory Isolated)',
    syntheticOnly: true,
    databaseModified: false,
    seed,
    sampleSize: fullEval.sampleSize,
    positiveClassCount: fullEval.positiveClassCount,
    negativeClassCount: fullEval.negativeClassCount,
    decisionThreshold,
    calibratedThreshold,
    modelVersion: R2_RISK_MODEL_VERSION,
    rocAuc: fullEval.rocAuc,
    rocAucTarget,
    meetsRocAucTarget: heldOutSplit.rocAuc >= rocAucTarget && fullEval.rocAuc >= rocAucTarget,
    precision: fullEval.precision,
    recall: fullEval.recall,
    f1Score: fullEval.f1Score,
    accuracy: fullEval.accuracy,
    specificity: fullEval.specificity,
    confusionMatrix: fullEval.confusionMatrix,
    leakagePrevention: {
      strategy:
        'Deterministic stratified 60/40 split. Decision threshold calibration is computed exclusively on the 60-business calibration split and applied untouched to the 40-business held-out evaluation split; no held-out labels or feature statistics are inspected during calibration.',
      calibrationSize: calibrationRecords.length,
      heldOutSize: heldOutRecords.length,
      heldOutUsedDuringCalibration: false,
    },
    calibrationSplit,
    heldOutSplit,
    classDistribution: {
      overall: {
        healthy: fullEval.negativeClassCount,
        distressed: fullEval.positiveClassCount,
        distressedPct: fullEval.positiveRatePct,
      },
      calibration: {
        healthy: calibrationSplit.negativeClassCount,
        distressed: calibrationSplit.positiveClassCount,
      },
      heldOut: {
        healthy: heldOutSplit.negativeClassCount,
        distressed: heldOutSplit.positiveClassCount,
      },
      bySector: Array.from(sectorMap.entries()).map(([sector, counts]) => ({
        sector,
        ...counts,
      })),
    },
    documentedFeatures: DOCUMENTED_FEATURES,
    rocCurvePoints: curve,
    mlStatus:
      'Deterministic explainable multi-factor scoring engine independently validated on 60-business calibration and 40-business held-out synthetic SME splits (100 businesses total). Supervised ML training remains deferred until real audited historical SME default outcomes are available.',
    limitations: [
      'Validation metrics are measured on a reproducible synthetic 100-business SME dataset in memory, not audited real-world default history.',
      'High synthetic separation reflects clean synthetic signal distributions; real-world SME default ROC-AUC will require recalibration once audited default records are collected.',
      'Not a credit-bureau rating or SEBI-registered investment advisory score.',
    ],
    evaluatedAt: new Date().toISOString(),
  };
}
