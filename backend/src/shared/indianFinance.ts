export const INDUSTRIAL_UNITS = [
  'mm',
  'cm',
  'metres',
  'kg',
  'tonnes',
  'litres',
  'pieces',
  'hours',
  'sq_metres',
] as const;

export type IndustrialUnit = (typeof INDUSTRIAL_UNITS)[number];

const LENGTH_TO_MM: Partial<Record<IndustrialUnit, number>> = {
  mm: 1,
  cm: 10,
  metres: 1000,
};

const MASS_TO_KG: Partial<Record<IndustrialUnit, number>> = {
  kg: 1,
  tonnes: 1000,
};

/**
 * Converts compatible mechanical units (length: mm/cm/metres; mass: kg/tonnes).
 * Throws on incompatible unit families.
 */
export function convertMechanicalUnit(
  value: number,
  from: IndustrialUnit,
  to: IndustrialUnit,
): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Quantity must be a non-negative finite number');
  }
  if (from === to) return value;
  if (LENGTH_TO_MM[from] && LENGTH_TO_MM[to]) {
    return Number(((value * LENGTH_TO_MM[from]!) / LENGTH_TO_MM[to]!).toFixed(6));
  }
  if (MASS_TO_KG[from] && MASS_TO_KG[to]) {
    return Number(((value * MASS_TO_KG[from]!) / MASS_TO_KG[to]!).toFixed(6));
  }
  throw new Error(`Incompatible mechanical units: cannot convert "${from}" to "${to}"`);
}

export const INDIAN_FY_REGEX = /^FY\d{4}-\d{2}$/;

/**
 * Computes Indian Financial Year (April–March) for a given date.
 * Example: 2026-03-31 -> FY2025-26; 2026-04-01 -> FY2026-27.
 */
export function getIndianFinancialYear(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY${startYear}-${endShort}`;
}

export function getFinancialYearBounds(fy: string): { start: Date; end: Date } {
  const match = /^FY(\d{4})-(\d{2})$/.exec(fy);
  if (!match) {
    throw new Error(`Invalid Indian Financial Year format: "${fy}" (expected FY2025-26)`);
  }
  const startYear = Number(match[1]);
  const expectedEndShort = (startYear + 1) % 100;
  if (Number(match[2]) !== expectedEndShort) {
    throw new Error(`Inconsistent Indian Financial Year span: "${fy}"`);
  }
  return {
    start: new Date(Date.UTC(startYear, 3, 1, 0, 0, 0, 0)), // April 1
    end: new Date(Date.UTC(startYear + 1, 2, 31, 23, 59, 59, 999)), // March 31
  };
}

/**
 * Converts rupees to integer paise safely without floating-point accumulation drift.
 */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) {
    throw new Error('Monetary amount must be a finite number');
  }
  const paise = Math.round(rupees * 100);
  if (!Number.isSafeInteger(paise)) {
    throw new Error('Monetary amount exceeds safe integer paise precision');
  }
  return paise;
}

export function assertSafePaise(paise: number, fieldName = 'amountPaise'): number {
  if (!Number.isSafeInteger(paise)) {
    throw new Error(`${fieldName} must be a safe integer in minor units (paise)`);
  }
  return paise;
}

export function maskIdentifier(raw: string, visibleEnd = 4): string {
  const cleaned = raw.trim().toUpperCase();
  if (cleaned.length <= visibleEnd) {
    return '*'.repeat(cleaned.length);
  }
  const prefix = cleaned.length > visibleEnd + 2 ? cleaned.slice(0, 2) : '';
  const tail = cleaned.slice(-visibleEnd);
  const maskedCount = Math.max(2, cleaned.length - prefix.length - tail.length);
  return `${prefix}${'X'.repeat(maskedCount)}${tail}`;
}
