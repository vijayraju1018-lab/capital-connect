import { ValidationError } from '../../../core/errors';

export const FINANCIAL_YEAR_REGEX = /^FY(\d{4})-(\d{2})$/;
export const FY_QUARTERS = ['Q1', 'Q2', 'Q3', 'Q4'] as const;

export type FinancialYearQuarter = (typeof FY_QUARTERS)[number];

export interface ParsedFinancialYear {
  financialYear: string;
  startYear: number;
  endYear: number;
  startDate: Date;
  endDate: Date;
}

/**
 * Parses an Indian Financial Year label (e.g., "FY2026-27") into exact UTC Apr 1 – Mar 31 bounds.
 */
export function parseFinancialYear(fy: string): ParsedFinancialYear {
  const trimmed = fy.trim().toUpperCase();
  const match = FINANCIAL_YEAR_REGEX.exec(trimmed);
  if (!match) {
    throw new ValidationError(
      `Invalid financialYear "${fy}". Expected format "FY2026-27"`,
      'INVALID_FINANCIAL_YEAR'
    );
  }

  const startYear = Number.parseInt(match[1], 10);
  const endTwoDigits = Number.parseInt(match[2], 10);
  const expectedEndTwoDigits = (startYear + 1) % 100;

  if (endTwoDigits !== expectedEndTwoDigits) {
    throw new ValidationError(
      `Invalid financialYear "${fy}". End year suffix must be "${String(expectedEndTwoDigits).padStart(2, '0')}"`,
      'INVALID_FINANCIAL_YEAR'
    );
  }

  const endYear = startYear + 1;
  const startDate = new Date(Date.UTC(startYear, 3, 1, 0, 0, 0, 0)); // Apr 1 00:00:00.000Z
  const endDate = new Date(Date.UTC(endYear, 2, 31, 23, 59, 59, 999)); // Mar 31 23:59:59.999Z

  return {
    financialYear: `FY${startYear}-${String(expectedEndTwoDigits).padStart(2, '0')}`,
    startYear,
    endYear,
    startDate,
    endDate,
  };
}

/**
 * Returns the Indian Financial Year label (Apr 1 – Mar 31) for a UTC Date.
 */
export function getFinancialYearForDate(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY${startYear}-${endShort}`;
}

/**
 * Returns the Indian FY quarter (Q1: Apr-Jun, Q2: Jul-Sep, Q3: Oct-Dec, Q4: Jan-Mar) for a UTC Date.
 */
export function getFinancialYearQuarterForDate(date: Date): FinancialYearQuarter {
  const month = date.getUTCMonth() + 1;
  if (month >= 4 && month <= 6) return 'Q1';
  if (month >= 7 && month <= 9) return 'Q2';
  if (month >= 10 && month <= 12) return 'Q3';
  return 'Q4';
}

/**
 * Computes exact UTC bounds for a specific Indian FY quarter.
 */
export function getFinancialYearQuarterRange(
  fy: string,
  quarter: FinancialYearQuarter
): { startDate: Date; endDate: Date; label: string } {
  const parsed = parseFinancialYear(fy);

  switch (quarter) {
    case 'Q1':
      return {
        startDate: new Date(Date.UTC(parsed.startYear, 3, 1, 0, 0, 0, 0)),
        endDate: new Date(Date.UTC(parsed.startYear, 5, 30, 23, 59, 59, 999)),
        label: `${parsed.financialYear}-Q1`,
      };
    case 'Q2':
      return {
        startDate: new Date(Date.UTC(parsed.startYear, 6, 1, 0, 0, 0, 0)),
        endDate: new Date(Date.UTC(parsed.startYear, 8, 30, 23, 59, 59, 999)),
        label: `${parsed.financialYear}-Q2`,
      };
    case 'Q3':
      return {
        startDate: new Date(Date.UTC(parsed.startYear, 9, 1, 0, 0, 0, 0)),
        endDate: new Date(Date.UTC(parsed.startYear, 11, 31, 23, 59, 59, 999)),
        label: `${parsed.financialYear}-Q3`,
      };
    case 'Q4':
      return {
        startDate: new Date(Date.UTC(parsed.endYear, 0, 1, 0, 0, 0, 0)),
        endDate: new Date(Date.UTC(parsed.endYear, 2, 31, 23, 59, 59, 999)),
        label: `${parsed.financialYear}-Q4`,
      };
  }
}

/**
 * Returns the 12 chronological YYYY-MM month buckets (April through March) for an Indian FY.
 */
export function getFinancialYearMonths(fy: string): string[] {
  const parsed = parseFinancialYear(fy);
  const months: string[] = [];

  for (let m = 4; m <= 12; m += 1) {
    months.push(`${parsed.startYear}-${String(m).padStart(2, '0')}`);
  }
  for (let m = 1; m <= 3; m += 1) {
    months.push(`${parsed.endYear}-${String(m).padStart(2, '0')}`);
  }

  return months;
}

/**
 * Resolves reporting period boundaries from financialYear, quarter, or custom fromDate/toDate.
 */
export function resolveReportingPeriod(params: {
  financialYear?: string;
  quarter?: FinancialYearQuarter;
  fromDate?: Date;
  toDate?: Date;
}): {
  financialYear: string | null;
  quarter: FinancialYearQuarter | null;
  fromDate: Date;
  toDate: Date;
} {
  if (params.quarter && !params.financialYear) {
    throw new ValidationError(
      'financialYear is required when filtering by quarter',
      'VALIDATION_ERROR'
    );
  }

  if (params.financialYear && params.quarter) {
    const parsedFy = parseFinancialYear(params.financialYear);
    const range = getFinancialYearQuarterRange(parsedFy.financialYear, params.quarter);
    return {
      financialYear: parsedFy.financialYear,
      quarter: params.quarter,
      fromDate: range.startDate,
      toDate: range.endDate,
    };
  }

  if (params.financialYear) {
    const parsedFy = parseFinancialYear(params.financialYear);
    return {
      financialYear: parsedFy.financialYear,
      quarter: null,
      fromDate: parsedFy.startDate,
      toDate: parsedFy.endDate,
    };
  }

  if (params.fromDate || params.toDate) {
    const toDate = params.toDate ?? new Date();
    const fallbackFy = parseFinancialYear(getFinancialYearForDate(toDate));
    const fromDate = params.fromDate ?? fallbackFy.startDate;

    if (fromDate.getTime() > toDate.getTime()) {
      throw new ValidationError(
        'fromDate must be less than or equal to toDate',
        'INVALID_DATE_RANGE'
      );
    }

    return {
      financialYear: null,
      quarter: null,
      fromDate,
      toDate,
    };
  }

  const currentFy = parseFinancialYear(getFinancialYearForDate(new Date()));
  return {
    financialYear: currentFy.financialYear,
    quarter: null,
    fromDate: currentFy.startDate,
    toDate: currentFy.endDate,
  };
}
