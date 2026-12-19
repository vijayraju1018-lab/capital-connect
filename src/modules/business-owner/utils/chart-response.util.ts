import { ValidationError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  FinancialYearQuarter,
  getFinancialYearForDate,
  getFinancialYearMonths,
  getFinancialYearQuarterForDate,
  getFinancialYearQuarterRange,
  parseFinancialYear,
} from './financial-year.util';
import { minorUnitsToDecimalString } from './money.util';
import { calculatePercentageString } from './phase7-math.util';

export const CHART_TYPES = ['line', 'bar', 'pie', 'donut', 'area'] as const;

export type ChartType = (typeof CHART_TYPES)[number];

export interface ChartSeriesDataset {
  name: string;
  values: string[];
  unit: string;
}

export interface PeriodComparisonDto {
  comparisonPeriod: string;
  previousTotal: string;
  currentTotal: string;
  absoluteChange: string;
  percentageChange: string | null;
}

export interface ChartMetadataDto {
  source: string;
  calculationMethod: string;
  accountingBasis?: string;
  hasData: boolean;
  unavailableMetrics?: string[];
}

export interface BiReportingPeriodDto {
  financialYear: string | null;
  quarter: FinancialYearQuarter | null;
  month: string | null;
  fromDate: string;
  toDate: string;
}

export interface ChartPayloadDto {
  metricName: string;
  chartType: ChartType;
  reportingPeriod: BiReportingPeriodDto;
  labels: string[];
  values: string[];
  series?: ChartSeriesDataset[];
  unit: string;
  currency?: CurrencyCode;
  comparison?: PeriodComparisonDto | null;
  metadata: ChartMetadataDto;
}

export interface ResolvedBiPeriod {
  financialYear: string | null;
  quarter: FinancialYearQuarter | null;
  month: string | null;
  fromDate: Date;
  toDate: Date;
  monthKeys: string[];
}

export interface ComparablePriorPeriod {
  label: string;
  fromDate: Date;
  toDate: Date;
}

export const MONTH_KEY_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Computes the immediately preceding Indian Financial Year string (e.g. "FY2026-27" -> "FY2025-26").
 */
export function getPreviousFinancialYear(fy: string): string {
  const parsed = parseFinancialYear(fy);
  const prevStart = parsed.startYear - 1;
  const prevEndShort = String(parsed.startYear % 100).padStart(2, '0');
  return `FY${prevStart}-${prevEndShort}`;
}

/**
 * Resolves the equivalent previous-year month/quarter/FY, or the immediately preceding
 * equal-duration range for custom periods.
 */
export function getComparablePriorPeriod(period: ResolvedBiPeriod): ComparablePriorPeriod {
  if (period.month) {
    const [yearText, monthText] = period.month.split('-');
    const previousMonth = `${Number.parseInt(yearText, 10) - 1}-${monthText}`;
    const range = getMonthDateRange(previousMonth);
    return { label: range.month, fromDate: range.startDate, toDate: range.endDate };
  }

  if (period.financialYear && period.quarter) {
    const previousFinancialYear = getPreviousFinancialYear(period.financialYear);
    const range = getFinancialYearQuarterRange(previousFinancialYear, period.quarter);
    return {
      label: range.label,
      fromDate: range.startDate,
      toDate: range.endDate,
    };
  }

  if (period.financialYear && period.monthKeys.length === 12) {
    const currentBounds = parseFinancialYear(period.financialYear);
    if (
      period.fromDate.getTime() === currentBounds.startDate.getTime() &&
      period.toDate.getTime() === currentBounds.endDate.getTime()
    ) {
      const previousFinancialYear = getPreviousFinancialYear(period.financialYear);
      const previousBounds = parseFinancialYear(previousFinancialYear);
      return {
        label: previousFinancialYear,
        fromDate: previousBounds.startDate,
        toDate: previousBounds.endDate,
      };
    }
  }

  const previousToDate = new Date(period.fromDate.getTime() - 1);
  const durationMs = period.toDate.getTime() - period.fromDate.getTime();
  const previousFromDate = new Date(previousToDate.getTime() - durationMs);
  return {
    label: `${previousFromDate.toISOString()}..${previousToDate.toISOString()}`,
    fromDate: previousFromDate,
    toDate: previousToDate,
  };
}

/**
 * Resolves a "YYYY-MM" string into exact UTC start/end bounds and its Indian FY / Quarter.
 */
export function getMonthDateRange(monthStr: string): {
  month: string;
  startDate: Date;
  endDate: Date;
  financialYear: string;
  quarter: FinancialYearQuarter;
} {
  const match = MONTH_KEY_REGEX.exec(monthStr.trim());
  if (!match) {
    throw new ValidationError(
      `Invalid month "${monthStr}". Expected format "YYYY-MM"`,
      'INVALID_MONTH'
    );
  }

  const year = Number.parseInt(match[1], 10);
  const monthNum = Number.parseInt(match[2], 10); // 1..12
  const startDate = new Date(Date.UTC(year, monthNum - 1, 1, 0, 0, 0, 0));
  const endDate = new Date(Date.UTC(year, monthNum, 0, 23, 59, 59, 999));

  return {
    month: `${year}-${String(monthNum).padStart(2, '0')}`,
    startDate,
    endDate,
    financialYear: getFinancialYearForDate(startDate),
    quarter: getFinancialYearQuarterForDate(startDate),
  };
}

/**
 * Enumerates chronological UTC YYYY-MM buckets covering [fromDate, toDate].
 */
export function enumerateMonthKeys(fromDate: Date, toDate: Date): string[] {
  if (fromDate.getTime() > toDate.getTime()) {
    throw new ValidationError('fromDate must be less than or equal to toDate', 'INVALID_DATE_RANGE');
  }

  const keys: string[] = [];
  let year = fromDate.getUTCFullYear();
  let month = fromDate.getUTCMonth(); // 0..11
  const endYear = toDate.getUTCFullYear();
  const endMonth = toDate.getUTCMonth();

  while (year < endYear || (year === endYear && month <= endMonth)) {
    keys.push(`${year}-${String(month + 1).padStart(2, '0')}`);
    if (keys.length > 60) {
      throw new ValidationError(
        'Date range exceeds maximum 60-month window for time-series analytics',
        'DATE_RANGE_TOO_LARGE'
      );
    }
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }

  return keys;
}

/**
 * Resolves unified BI reporting boundaries supporting Indian FY, quarter, month, and custom dates.
 */
export function resolveBiPeriod(params: {
  financialYear?: string;
  quarter?: FinancialYearQuarter;
  month?: string;
  fromDate?: Date;
  toDate?: Date;
}): ResolvedBiPeriod {
  if (params.quarter && !params.financialYear) {
    throw new ValidationError(
      'financialYear is required when filtering by quarter',
      'VALIDATION_ERROR'
    );
  }

  if (params.month && params.quarter) {
    throw new ValidationError(
      'Cannot specify both month and quarter in the same query',
      'INVALID_PERIOD_COMBINATION'
    );
  }

  if (params.month) {
    const resolvedMonth = getMonthDateRange(params.month);
    if (params.financialYear) {
      const parsedFy = parseFinancialYear(params.financialYear);
      if (resolvedMonth.financialYear !== parsedFy.financialYear) {
        throw new ValidationError(
          `Month "${resolvedMonth.month}" does not fall within ${parsedFy.financialYear}`,
          'INVALID_PERIOD_COMBINATION'
        );
      }
    }
    return {
      financialYear: resolvedMonth.financialYear,
      quarter: resolvedMonth.quarter,
      month: resolvedMonth.month,
      fromDate: resolvedMonth.startDate,
      toDate: resolvedMonth.endDate,
      monthKeys: [resolvedMonth.month],
    };
  }

  if (params.financialYear && params.quarter) {
    const parsedFy = parseFinancialYear(params.financialYear);
    const qRange = getFinancialYearQuarterRange(parsedFy.financialYear, params.quarter);
    return {
      financialYear: parsedFy.financialYear,
      quarter: params.quarter,
      month: null,
      fromDate: qRange.startDate,
      toDate: qRange.endDate,
      monthKeys: enumerateMonthKeys(qRange.startDate, qRange.endDate),
    };
  }

  if (params.fromDate || params.toDate) {
    const toDate = params.toDate ?? new Date();
    const fallbackFy = parseFinancialYear(
      params.financialYear ?? getFinancialYearForDate(toDate)
    );
    const fromDate = params.fromDate ?? fallbackFy.startDate;
    if (fromDate.getTime() > toDate.getTime()) {
      throw new ValidationError('fromDate must be less than or equal to toDate', 'INVALID_DATE_RANGE');
    }
    return {
      financialYear: params.financialYear ? fallbackFy.financialYear : null,
      quarter: null,
      month: null,
      fromDate,
      toDate,
      monthKeys: enumerateMonthKeys(fromDate, toDate),
    };
  }

  const targetFy = params.financialYear
    ? parseFinancialYear(params.financialYear)
    : parseFinancialYear(getFinancialYearForDate(new Date()));

  return {
    financialYear: targetFy.financialYear,
    quarter: null,
    month: null,
    fromDate: targetFy.startDate,
    toDate: targetFy.endDate,
    monthKeys: getFinancialYearMonths(targetFy.financialYear),
  };
}

/**
 * Computes period-over-period delta & percentage change in pure BigInt arithmetic.
 * Returns percentageChange: null if previousMinor === 0n (never fabricates growth percentages).
 */
export function computePeriodComparison(
  comparisonPeriod: string,
  previousMinor: bigint,
  currentMinor: bigint,
  unit: string = 'currency'
): PeriodComparisonDto {
  const delta = currentMinor - previousMinor;
  const absPrev = previousMinor < 0n ? -previousMinor : previousMinor;

  const formatVal = (val: bigint) =>
    unit === 'quantity'
      ? `${val < 0n ? '-' : ''}${(val < 0n ? -val : val) / 1000n}.${String((val < 0n ? -val : val) % 1000n).padStart(3, '0')}`
      : minorUnitsToDecimalString(val);

  return {
    comparisonPeriod,
    previousTotal: formatVal(previousMinor),
    currentTotal: formatVal(currentMinor),
    absoluteChange: formatVal(delta),
    percentageChange:
      absPrev === 0n ? null : calculatePercentageString(delta, absPrev),
  };
}

export function buildChartPayload(input: {
  metricName: string;
  chartType: ChartType;
  period: ResolvedBiPeriod | BiReportingPeriodDto;
  labels: string[];
  values: string[];
  series?: ChartSeriesDataset[];
  unit: string;
  currency?: CurrencyCode;
  comparison?: PeriodComparisonDto | null;
  metadata: ChartMetadataDto;
}): ChartPayloadDto {
  const reportingPeriod: BiReportingPeriodDto =
    input.period.fromDate instanceof Date && input.period.toDate instanceof Date
      ? {
          financialYear: input.period.financialYear,
          quarter: input.period.quarter,
          month: input.period.month,
          fromDate: input.period.fromDate.toISOString(),
          toDate: input.period.toDate.toISOString(),
        }
      : (input.period as BiReportingPeriodDto);

  return {
    metricName: input.metricName,
    chartType: input.chartType,
    reportingPeriod,
    labels: input.labels,
    values: input.values,
    ...(input.series ? { series: input.series } : {}),
    unit: input.unit,
    ...(input.currency ? { currency: input.currency } : {}),
    ...(input.comparison !== undefined ? { comparison: input.comparison } : {}),
    metadata: input.metadata,
  };
}

export interface PaginatedSlice<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

export function paginateArray<T>(items: T[], page: number, limit: number): PaginatedSlice<T> {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const offset = (page - 1) * limit;
  const sliced = items.slice(offset, offset + limit);

  return {
    items: sliced,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  };
}
