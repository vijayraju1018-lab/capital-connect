import { describe, expect, it } from 'vitest';
import {
  calculateBudgetSummary,
  calculateMilestoneProgress,
  calculatePercentageString,
  calculateProductionEfficiency,
  calculateUnitCostFromTotalMinor,
} from '../../../src/modules/business-owner/utils/phase7-math.util';

describe('Phase 7 BigInt Math Utilities', () => {
  it('computes rounded percentages safely and returns null on zero denominator', () => {
    expect(calculatePercentageString(1n, 0n)).toBeNull();
    expect(calculatePercentageString(3n, 4n)).toBe('75.00');
    expect(calculatePercentageString(1n, 3n)).toBe('33.33');
    expect(calculatePercentageString(2n, 3n)).toBe('66.67');
  });

  it('computes unit cost from total cost minor units and milli-unit quantities', () => {
    // 10000.00 INR = 1000000n minor units; 40.000 units = 40000n milli-units => 250.00 INR/unit = 25000n
    expect(calculateUnitCostFromTotalMinor(1000000n, 40000n)).toBe(25000n);
    // 100.00 INR across 3.000 units => 33.33 INR/unit
    expect(calculateUnitCostFromTotalMinor(10000n, 3000n)).toBe(3333n);
    expect(calculateUnitCostFromTotalMinor(10000n, 0n)).toBe(0n);
  });

  it('computes budget vs actual variance and over-budget indicator', () => {
    const under = calculateBudgetSummary(10000000n, 4500000n);
    expect(under.varianceMinor).toBe(5500000n);
    expect(under.isOverBudget).toBe(false);
    expect(under.utilizationPercent).toBe('45.00');

    const over = calculateBudgetSummary(1000000n, 1250000n);
    expect(over.varianceMinor).toBe(-250000n);
    expect(over.isOverBudget).toBe(true);
    expect(over.utilizationPercent).toBe('125.00');
  });

  it('computes weighted and unweighted milestone progress', () => {
    expect(calculateMilestoneProgress([]).completionPercent).toBe('0.00');

    const equalWeight = calculateMilestoneProgress([
      { status: 'completed', weightPercent: 0 },
      { status: 'in_progress', weightPercent: 0 },
      { status: 'delayed', weightPercent: 0 },
      { status: 'pending', weightPercent: 0 },
    ]);
    expect(equalWeight.completedMilestones).toBe(1);
    expect(equalWeight.delayedMilestones).toBe(1);
    expect(equalWeight.completionPercent).toBe('25.00');

    const weighted = calculateMilestoneProgress([
      { status: 'completed', weightPercent: 70 },
      { status: 'pending', weightPercent: 30 },
    ]);
    expect(weighted.completionPercent).toBe('70.00');
  });

  it('computes production yield, achievement, scrap, and rejection rates', () => {
    // planned 100.000, actual 100.000, good 88.000, scrap 8.000, rejected 4.000
    const eff = calculateProductionEfficiency(100000n, 100000n, 88000n, 8000n, 4000n);
    expect(eff.yieldPercent).toBe('88.00');
    expect(eff.planAchievementPercent).toBe('88.00');
    expect(eff.scrapRatePercent).toBe('8.00');
    expect(eff.rejectionRatePercent).toBe('4.00');
    expect(eff.totalWastageMilli).toBe(12000n);
  });
});
