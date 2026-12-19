import { describe, expect, it } from 'vitest';
import {
  bpsToPercentString,
  calculateDepreciationMinor,
  divideRoundHalfUp,
  formatPeriodBucket,
  parsePercentageToBps,
} from '../../../src/modules/business-owner/utils/money.util';

describe('Phase 4 Precision Calculations', () => {
  it('converts percentage strings to basis points and back without floating-point drift', () => {
    expect(parsePercentageToBps('15.50')).toBe(1550);
    expect(parsePercentageToBps('0')).toBe(0);
    expect(parsePercentageToBps('100.00')).toBe(10000);
    expect(bpsToPercentString(1550)).toBe('15.50');
    expect(() => parsePercentageToBps('101.00')).toThrow();
  });

  it('rounds half-up accurately using BigInt', () => {
    expect(divideRoundHalfUp(5n, 2n)).toBe(3n);
    expect(divideRoundHalfUp(4n, 2n)).toBe(2n);
    expect(divideRoundHalfUp(100000n, 12n)).toBe(8333n);
  });

  it('calculates Straight-Line depreciation and caps at salvage value', () => {
    // Cost 120000.00, Salvage 20000.00, Useful Life 50 months -> 2000.00/month
    const month1 = calculateDepreciationMinor({
      method: 'straight_line',
      purchaseCostMinor: 12000000n,
      salvageValueMinor: 2000000n,
      currentBookValueMinor: 12000000n,
      usefulLifeMonths: 50,
      periodMonths: 1,
    });
    expect(month1).toBe(200000n);

    // Near salvage floor: current book 20500.00 -> capped at 500.00
    const finalCap = calculateDepreciationMinor({
      method: 'straight_line',
      purchaseCostMinor: 12000000n,
      salvageValueMinor: 2000000n,
      currentBookValueMinor: 2050000n,
      usefulLifeMonths: 50,
      periodMonths: 1,
    });
    expect(finalCap).toBe(50000n);
  });

  it('calculates Written-Down Value (WDV) depreciation using exact basis points', () => {
    // Book 100000.00, 12% annual, 1 month -> 1000.00
    const period1 = calculateDepreciationMinor({
      method: 'written_down_value',
      purchaseCostMinor: 10000000n,
      salvageValueMinor: 1000000n,
      currentBookValueMinor: 10000000n,
      usefulLifeMonths: 60,
      annualRateBps: 1200,
      periodMonths: 1,
    });
    expect(period1).toBe(100000n);

    // Book 99000.00, 12% annual, 1 month -> 990.00
    const period2 = calculateDepreciationMinor({
      method: 'written_down_value',
      purchaseCostMinor: 10000000n,
      salvageValueMinor: 1000000n,
      currentBookValueMinor: 9900000n,
      usefulLifeMonths: 60,
      annualRateBps: 1200,
      periodMonths: 1,
    });
    expect(period2).toBe(99000n);
  });

  it('formats day, month, quarter, and Indian financial year (Apr-Mar) buckets', () => {
    const marchDate = new Date('2026-03-31T10:00:00.000Z');
    const aprilDate = new Date('2026-04-01T10:00:00.000Z');
    const decDate = new Date('2026-12-07T10:00:00.000Z');

    expect(formatPeriodBucket(decDate, 'day')).toBe('2026-12-07');
    expect(formatPeriodBucket(decDate, 'month')).toBe('2026-12');
    expect(formatPeriodBucket(decDate, 'quarter')).toBe('2026-Q4');
    expect(formatPeriodBucket(marchDate, 'financial_year')).toBe('FY2025-26');
    expect(formatPeriodBucket(aprilDate, 'financial_year')).toBe('FY2026-27');
    expect(formatPeriodBucket(decDate, 'financial_year')).toBe('FY2026-27');
  });
});
