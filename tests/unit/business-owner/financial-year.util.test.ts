import { describe, expect, it } from 'vitest';
import {
  getFinancialYearForDate,
  getFinancialYearMonths,
  getFinancialYearQuarterForDate,
  getFinancialYearQuarterRange,
  parseFinancialYear,
  resolveReportingPeriod,
} from '../../../src/modules/business-owner/utils/financial-year.util';

describe('Indian Financial Year Utility', () => {
  it('handles exact March 31 / April 1 Indian FY boundaries', () => {
    const marchEnd = new Date('2026-03-31T23:59:59.999Z');
    const aprilStart = new Date('2026-04-01T00:00:00.000Z');

    expect(getFinancialYearForDate(marchEnd)).toBe('FY2025-26');
    expect(getFinancialYearForDate(aprilStart)).toBe('FY2026-27');

    const parsed = parseFinancialYear('fy2026-27');
    expect(parsed.financialYear).toBe('FY2026-27');
    expect(parsed.startDate.toISOString()).toBe('2026-04-01T00:00:00.000Z');
    expect(parsed.endDate.toISOString()).toBe('2027-03-31T23:59:59.999Z');
  });

  it('rejects malformed or non-consecutive FY strings', () => {
    expect(() => parseFinancialYear('2026-27')).toThrow();
    expect(() => parseFinancialYear('FY2026-28')).toThrow();
    expect(() => parseFinancialYear('FY2026-25')).toThrow();
  });

  it('computes Indian FY quarters (Q1 Apr-Jun through Q4 Jan-Mar) and 12 Apr-Mar months', () => {
    expect(getFinancialYearQuarterForDate(new Date('2026-04-15T00:00:00.000Z'))).toBe('Q1');
    expect(getFinancialYearQuarterForDate(new Date('2026-08-15T00:00:00.000Z'))).toBe('Q2');
    expect(getFinancialYearQuarterForDate(new Date('2026-11-15T00:00:00.000Z'))).toBe('Q3');
    expect(getFinancialYearQuarterForDate(new Date('2027-02-15T00:00:00.000Z'))).toBe('Q4');

    const q4 = getFinancialYearQuarterRange('FY2026-27', 'Q4');
    expect(q4.startDate.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(q4.endDate.toISOString()).toBe('2027-03-31T23:59:59.999Z');

    const months = getFinancialYearMonths('FY2026-27');
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2026-04');
    expect(months[11]).toBe('2027-03');
  });

  it('rejects invalid date ranges where fromDate > toDate', () => {
    expect(() =>
      resolveReportingPeriod({
        fromDate: new Date('2026-10-01T00:00:00.000Z'),
        toDate: new Date('2026-09-01T00:00:00.000Z'),
      })
    ).toThrow();
  });
});
