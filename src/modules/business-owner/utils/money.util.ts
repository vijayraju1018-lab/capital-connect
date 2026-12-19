import { Types } from 'mongoose';

export const MONEY_SCALE = 2;
export const POSITIVE_DECIMAL_REGEX = /^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/;
export const SIGNED_DECIMAL_REGEX = /^-?(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/;

function parseCanonicalToMinorUnits(
  raw: string,
  regex: RegExp,
  allowZero: boolean
): bigint {
  const trimmed = raw.trim();
  if (!regex.test(trimmed)) {
    throw new Error(`Invalid monetary decimal string "${raw}"`);
  }

  const isNegative = trimmed.startsWith('-');
  const unsigned = isNegative ? trimmed.slice(1) : trimmed;
  const [wholePart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = fracPart.padEnd(MONEY_SCALE, '0');
  const minorAbs = BigInt(wholePart) * 100n + BigInt(paddedFrac);

  if (!allowZero && minorAbs === 0n) {
    throw new Error('Monetary amount must be greater than zero');
  }

  return isNegative && minorAbs !== 0n ? -minorAbs : minorAbs;
}

function normalizeDecimalString(raw: string): string {
  const trimmed = raw.trim();
  const match = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(trimmed);
  if (!match) {
    return trimmed;
  }

  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2];
  const fracPart = match[3] ?? '';
  const exponent = match[4] ? Number.parseInt(match[4], 10) : 0;

  if (exponent === 0) {
    const cleanedFrac = fracPart.replace(/0+$/, '');
    const normalizedInt = intPart.replace(/^0+/, '') || '0';
    return cleanedFrac.length > 0 ? `${sign}${normalizedInt}.${cleanedFrac}` : `${sign}${normalizedInt}`;
  }

  const digits = `${intPart}${fracPart}`;
  const decimalPos = intPart.length + exponent;

  if (decimalPos <= 0) {
    const zeros = '0'.repeat(Math.abs(decimalPos));
    const combined = `0.${zeros}${digits}`.replace(/\.?0+$/, '');
    return combined === '0' ? '0' : `${sign}${combined}`;
  }

  if (decimalPos >= digits.length) {
    const zeros = '0'.repeat(decimalPos - digits.length);
    const normalized = `${digits}${zeros}`.replace(/^0+/, '') || '0';
    return normalized === '0' ? '0' : `${sign}${normalized}`;
  }

  const left = digits.slice(0, decimalPos).replace(/^0+/, '') || '0';
  const right = digits.slice(decimalPos).replace(/0+$/, '');
  return right.length > 0 ? `${sign}${left}.${right}` : `${sign}${left}`;
}

/**
 * Parses a positive canonical decimal string (up to 2 decimal places) into exact BigInt minor units.
 */
export function parseMoneyToMinorUnits(value: string, options: { allowZero?: boolean } = {}): bigint {
  return parseCanonicalToMinorUnits(value, POSITIVE_DECIMAL_REGEX, Boolean(options.allowZero));
}

/**
 * Parses a signed canonical decimal string (up to 2 decimal places) into exact BigInt minor units.
 */
export function parseSignedMoneyToMinorUnits(
  value: string,
  options: { allowZero?: boolean } = {}
): bigint {
  return parseCanonicalToMinorUnits(value, SIGNED_DECIMAL_REGEX, options.allowZero ?? true);
}

/**
 * Formats exact BigInt minor units into a canonical 2-decimal string (e.g. "1234.50").
 */
export function minorUnitsToDecimalString(minor: bigint): string {
  const isNegative = minor < 0n;
  const abs = isNegative ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(MONEY_SCALE, '0');
  return `${isNegative ? '-' : ''}${whole.toString()}.${frac}`;
}

/**
 * Converts BigInt minor units into a Mongoose Decimal128 value without floating-point conversion.
 */
export function minorUnitsToDecimal128(minor: bigint): Types.Decimal128 {
  return Types.Decimal128.fromString(minorUnitsToDecimalString(minor));
}

/**
 * Converts a Mongoose Decimal128 or string representation back into exact BigInt minor units.
 */
export function decimal128ToMinorUnits(value: Types.Decimal128 | string): bigint {
  const raw = typeof value === 'string' ? value : value.toString();
  const normalized = normalizeDecimalString(raw);
  return parseSignedMoneyToMinorUnits(normalized, { allowZero: true });
}

/**
 * Sums an array of BigInt minor-unit monetary values exactly.
 */
export function sumMinorUnits(values: readonly bigint[]): bigint {
  return values.reduce((acc, current) => acc + current, 0n);
}

/**
 * Computes exact debit & credit totals and verifies double-entry balance.
 */
export function computeBalancedTotals(
  lines: ReadonlyArray<{ side: 'debit' | 'credit'; amountMinor: bigint }>
): {
  totalDebitMinor: bigint;
  totalCreditMinor: bigint;
  isBalanced: boolean;
} {
  let totalDebitMinor = 0n;
  let totalCreditMinor = 0n;

  for (const line of lines) {
    if (line.side === 'debit') {
      totalDebitMinor += line.amountMinor;
    } else {
      totalCreditMinor += line.amountMinor;
    }
  }

  return {
    totalDebitMinor,
    totalCreditMinor,
    isBalanced: totalDebitMinor > 0n && totalDebitMinor === totalCreditMinor,
  };
}

export const PERCENTAGE_REGEX = /^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)$/;

/**
 * Performs BigInt integer division with round-half-up (zero floating point).
 */
export function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new Error('Denominator must be strictly greater than zero');
  }
  const isNegative = numerator < 0n;
  const absNum = isNegative ? -numerator : numerator;
  const quotient = (absNum + denominator / 2n) / denominator;
  return isNegative && quotient !== 0n ? -quotient : quotient;
}

/**
 * Parses a percentage string ("0.00" to "100.00") into integer basis points (0..10000).
 */
export function parsePercentageToBps(value: string): number {
  const trimmed = value.trim();
  if (!PERCENTAGE_REGEX.test(trimmed)) {
    throw new Error(`Invalid percentage string "${value}"`);
  }
  const [whole, frac = ''] = trimmed.split('.');
  const bps = Number.parseInt(whole, 10) * 100 + Number.parseInt(frac.padEnd(2, '0'), 10);
  if (bps > 10000) {
    throw new Error(`Percentage cannot exceed 100.00`);
  }
  return bps;
}

/**
 * Formats integer basis points (0..10000) into a 2-decimal percentage string.
 */
export function bpsToPercentString(bps: number): string {
  const whole = Math.floor(bps / 100);
  const frac = String(bps % 100).padStart(2, '0');
  return `${whole}.${frac}`;
}

/**
 * Calculates asset depreciation in exact BigInt minor units using Straight-Line or WDV.
 */
export function calculateDepreciationMinor(params: {
  method: 'straight_line' | 'written_down_value';
  purchaseCostMinor: bigint;
  salvageValueMinor: bigint;
  currentBookValueMinor: bigint;
  usefulLifeMonths: number;
  annualRateBps?: number;
  periodMonths: number;
}): bigint {
  const {
    method,
    purchaseCostMinor,
    salvageValueMinor,
    currentBookValueMinor,
    usefulLifeMonths,
    annualRateBps,
    periodMonths,
  } = params;

  if (periodMonths <= 0) {
    throw new Error('periodMonths must be greater than zero');
  }

  if (currentBookValueMinor <= salvageValueMinor) {
    return 0n;
  }

  const remaining = currentBookValueMinor - salvageValueMinor;
  let raw: bigint;

  if (method === 'straight_line') {
    const depreciableCost = purchaseCostMinor - salvageValueMinor;
    if (depreciableCost <= 0n) {
      return 0n;
    }
    raw = divideRoundHalfUp(depreciableCost * BigInt(periodMonths), BigInt(usefulLifeMonths));
  } else {
    if (!annualRateBps || annualRateBps <= 0) {
      throw new Error('annualRateBps must be greater than zero for written_down_value depreciation');
    }
    raw = divideRoundHalfUp(
      currentBookValueMinor * BigInt(annualRateBps) * BigInt(periodMonths),
      10000n * 12n
    );
  }

  return raw > remaining ? remaining : raw;
}

/**
 * Formats a UTC Date into a day, month, calendar quarter, or Indian financial-year (Apr-Mar) bucket.
 */
export function formatPeriodBucket(
  date: Date,
  groupBy: 'day' | 'month' | 'quarter' | 'financial_year'
): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1..12
  const day = date.getUTCDate();

  switch (groupBy) {
    case 'day':
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    case 'month':
      return `${year}-${String(month).padStart(2, '0')}`;
    case 'quarter': {
      const q = Math.floor((month - 1) / 3) + 1;
      return `${year}-Q${q}`;
    }
    case 'financial_year': {
      const startYear = month >= 4 ? year : year - 1;
      const endShort = String((startYear + 1) % 100).padStart(2, '0');
      return `FY${startYear}-${endShort}`;
    }
  }
}
