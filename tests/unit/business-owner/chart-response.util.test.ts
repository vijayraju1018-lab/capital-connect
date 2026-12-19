import { describe, expect, it } from 'vitest';
import {
  buildChartPayload,
  computePeriodComparison,
  getComparablePriorPeriod,
  getMonthDateRange,
  getPreviousFinancialYear,
  paginateArray,
  resolveBiPeriod,
} from '../../../src/modules/business-owner/utils/chart-response.util';

describe('Phase 8 Chart & BI Period Utilities', () => {
  it('computes previous Indian financial year and month UTC bounds accurately', () => {
    expect(getPreviousFinancialYear('FY2026-27')).toBe('FY2025-26');
    expect(getPreviousFinancialYear('FY2000-01')).toBe('FY1999-00');

    const feb = getMonthDateRange('2026-02');
    expect(feb.startDate.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(feb.endDate.toISOString()).toBe('2026-02-28T23:59:59.999Z');
    expect(feb.financialYear).toBe('FY2025-26');
    expect(feb.quarter).toBe('Q4');

    const apr = getMonthDateRange('2026-04');
    expect(apr.financialYear).toBe('FY2026-27');
    expect(apr.quarter).toBe('Q1');
  });

  it('resolves FY, quarter, month, and custom ranges and rejects invalid combinations', () => {
    const fy = resolveBiPeriod({ financialYear: 'FY2026-27' });
    expect(fy.monthKeys).toHaveLength(12);
    expect(fy.monthKeys[0]).toBe('2026-04');
    expect(fy.monthKeys[11]).toBe('2027-03');

    const q2 = resolveBiPeriod({ financialYear: 'FY2026-27', quarter: 'Q2' });
    expect(q2.monthKeys).toEqual(['2026-07', '2026-08', '2026-09']);

    const month = resolveBiPeriod({ financialYear: 'FY2026-27', month: '2026-10' });
    expect(month.quarter).toBe('Q3');
    expect(month.monthKeys).toEqual(['2026-10']);

    expect(() => resolveBiPeriod({ quarter: 'Q1' })).toThrow(/financialYear is required/);
    expect(() =>
      resolveBiPeriod({ financialYear: 'FY2026-27', month: '2026-04', quarter: 'Q1' })
    ).toThrow(/Cannot specify both month and quarter/);
    expect(() =>
      resolveBiPeriod({ financialYear: 'FY2026-27', month: '2026-03' })
    ).toThrow(/does not fall within FY2026-27/);
    expect(() =>
      resolveBiPeriod({
        fromDate: new Date('2026-05-01T00:00:00.000Z'),
        toDate: new Date('2026-04-01T00:00:00.000Z'),
      })
    ).toThrow(/fromDate must be less than or equal to toDate/);
  });

  it('computes period-over-period comparisons using BigInt without fabricating zero-baseline %', () => {
    const growth = computePeriodComparison('FY2025-26', 100000n, 125500n);
    expect(growth.previousTotal).toBe('1000.00');
    expect(growth.currentTotal).toBe('1255.00');
    expect(growth.absoluteChange).toBe('255.00');
    expect(growth.percentageChange).toBe('25.50');

    const zeroBase = computePeriodComparison('FY2025-26', 0n, 50000n);
    expect(zeroBase.absoluteChange).toBe('500.00');
    expect(zeroBase.percentageChange).toBeNull();
  });

  it('resolves equivalent prior month, quarter, fiscal year, and adjacent custom periods', () => {
    const month = getComparablePriorPeriod(
      resolveBiPeriod({ financialYear: 'FY2026-27', month: '2026-04' })
    );
    expect(month.label).toBe('2025-04');
    expect(month.fromDate.toISOString()).toBe('2025-04-01T00:00:00.000Z');
    expect(month.toDate.toISOString()).toBe('2025-04-30T23:59:59.999Z');

    const quarter = getComparablePriorPeriod(
      resolveBiPeriod({ financialYear: 'FY2026-27', quarter: 'Q1' })
    );
    expect(quarter.label).toBe('FY2025-26-Q1');
    expect(quarter.fromDate.toISOString()).toBe('2025-04-01T00:00:00.000Z');

    const financialYear = getComparablePriorPeriod(
      resolveBiPeriod({ financialYear: 'FY2026-27' })
    );
    expect(financialYear.label).toBe('FY2025-26');
    expect(financialYear.toDate.toISOString()).toBe('2026-03-31T23:59:59.999Z');

    const custom = getComparablePriorPeriod(
      resolveBiPeriod({
        fromDate: new Date('2026-05-01T00:00:00.000Z'),
        toDate: new Date('2026-05-10T23:59:59.999Z'),
      })
    );
    expect(custom.fromDate.toISOString()).toBe('2026-04-21T00:00:00.000Z');
    expect(custom.toDate.toISOString()).toBe('2026-04-30T23:59:59.999Z');
  });

  it('builds consistent chart payloads and deterministic pagination slices', () => {
    const period = resolveBiPeriod({ financialYear: 'FY2026-27', quarter: 'Q1' });
    const chart = buildChartPayload({
      metricName: 'quarterly_revenue',
      chartType: 'bar',
      period,
      labels: ['2026-04', '2026-05', '2026-06'],
      values: ['100.00', '200.00', '300.00'],
      unit: 'currency',
      currency: 'INR',
      metadata: {
        source: 'RevenueRecordModel',
        calculationMethod: 'Monthly sum',
        hasData: true,
      },
    });
    expect(chart.chartType).toBe('bar');
    expect(chart.reportingPeriod.quarter).toBe('Q1');
    expect(chart.metadata.hasData).toBe(true);

    const page2 = paginateArray([1, 2, 3, 4, 5], 2, 2);
    expect(page2.items).toEqual([3, 4]);
    expect(page2.pagination).toEqual({
      page: 2,
      limit: 2,
      total: 5,
      totalPages: 3,
      hasNextPage: true,
      hasPrevPage: true,
    });
  });
});
