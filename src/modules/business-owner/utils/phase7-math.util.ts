import { minorUnitsToDecimalString } from './money.util';

/**
 * Computes a half-up rounded percentage string with 2 decimal places (e.g. "85.50").
 * Returns null if denominator <= 0n so callers never divide by zero or fabricate percentages.
 */
export function calculatePercentageString(numerator: bigint, denominator: bigint): string | null {
  if (denominator <= 0n) {
    return null;
  }

  const scaledNumerator = numerator * 10000n;
  const half = denominator / 2n;
  const roundedPercentTimes100 =
    scaledNumerator >= 0n
      ? (scaledNumerator + half) / denominator
      : (scaledNumerator - half) / denominator;

  return minorUnitsToDecimalString(roundedPercentTimes100);
}

/**
 * Computes unit cost in minor units (scale 2) from total cost in minor units (scale 2)
 * and quantity in milli-units (scale 3): unitCost = (totalCostMinor * 1000) / quantityMilli.
 */
export function calculateUnitCostFromTotalMinor(
  totalCostMinor: bigint,
  quantityMilli: bigint
): bigint {
  if (quantityMilli <= 0n || totalCostMinor <= 0n) {
    return 0n;
  }
  return (totalCostMinor * 1000n + quantityMilli / 2n) / quantityMilli;
}

export interface BudgetSummaryResult {
  budgetMinor: bigint;
  actualMinor: bigint;
  varianceMinor: bigint;
  isOverBudget: boolean;
  utilizationPercent: string | null;
}

/**
 * Compares planned project budget against actual incurred costs without treating budget as an expense.
 */
export function calculateBudgetSummary(
  budgetMinor: bigint,
  actualMinor: bigint
): BudgetSummaryResult {
  return {
    budgetMinor,
    actualMinor,
    varianceMinor: budgetMinor - actualMinor,
    isOverBudget: actualMinor > budgetMinor,
    utilizationPercent: calculatePercentageString(actualMinor, budgetMinor),
  };
}

export interface MilestoneProgressResult {
  totalMilestones: number;
  completedMilestones: number;
  inProgressMilestones: number;
  delayedMilestones: number;
  pendingMilestones: number;
  completionPercent: string;
}

/**
 * Computes project milestone progress strictly using integer BigInt arithmetic.
 * Uses explicit milestone weights when any weightPercent > 0; otherwise falls back to equal weights.
 */
export function calculateMilestoneProgress(
  milestones: Array<{ status: string; weightPercent?: number }>
): MilestoneProgressResult {
  const totalMilestones = milestones.length;
  if (totalMilestones === 0) {
    return {
      totalMilestones: 0,
      completedMilestones: 0,
      inProgressMilestones: 0,
      delayedMilestones: 0,
      pendingMilestones: 0,
      completionPercent: '0.00',
    };
  }

  let completedMilestones = 0;
  let inProgressMilestones = 0;
  let delayedMilestones = 0;
  let pendingMilestones = 0;
  let totalWeightBasis = 0n;
  let completedWeightBasis = 0n;

  for (const m of milestones) {
    if (m.status === 'completed') completedMilestones += 1;
    else if (m.status === 'in_progress') inProgressMilestones += 1;
    else if (m.status === 'delayed') delayedMilestones += 1;
    else pendingMilestones += 1;

    const w = BigInt(Math.round((m.weightPercent ?? 0) * 100));
    if (w > 0n) {
      totalWeightBasis += w;
      if (m.status === 'completed') {
        completedWeightBasis += w;
      }
    }
  }

  const completionPercent =
    totalWeightBasis > 0n
      ? (calculatePercentageString(completedWeightBasis, totalWeightBasis) ?? '0.00')
      : (calculatePercentageString(BigInt(completedMilestones), BigInt(totalMilestones)) ?? '0.00');

  return {
    totalMilestones,
    completedMilestones,
    inProgressMilestones,
    delayedMilestones,
    pendingMilestones,
    completionPercent,
  };
}

export interface ProductionEfficiencyMetrics {
  yieldPercent: string | null;
  planAchievementPercent: string | null;
  scrapRatePercent: string | null;
  rejectionRatePercent: string | null;
  totalWastageMilli: bigint;
}

/**
 * Computes yield, plan achievement, scrap rate, and rejection rate in pure BigInt arithmetic.
 */
export function calculateProductionEfficiency(
  plannedMilli: bigint,
  actualOutputMilli: bigint,
  goodOutputMilli: bigint,
  scrapMilli: bigint,
  rejectedMilli: bigint
): ProductionEfficiencyMetrics {
  return {
    yieldPercent: calculatePercentageString(goodOutputMilli, actualOutputMilli),
    planAchievementPercent: calculatePercentageString(goodOutputMilli, plannedMilli),
    scrapRatePercent: calculatePercentageString(scrapMilli, actualOutputMilli),
    rejectionRatePercent: calculatePercentageString(rejectedMilli, actualOutputMilli),
    totalWastageMilli: scrapMilli + rejectedMilli,
  };
}
