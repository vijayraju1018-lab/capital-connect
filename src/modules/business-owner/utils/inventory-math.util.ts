import { Types } from 'mongoose';
import { divideRoundHalfUp } from './money.util';

export const QUANTITY_SCALE = 3;
export const QUANTITY_MULTIPLIER = 1000n;
export const POSITIVE_QUANTITY_REGEX = /^(0|[1-9][0-9]{0,12})(\.[0-9]{1,3})?$/;
export const SIGNED_QUANTITY_REGEX = /^-?(0|[1-9][0-9]{0,12})(\.[0-9]{1,3})?$/;

function normalizeQuantityString(raw: string): string {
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
    const combined = `0.${'0'.repeat(Math.abs(decimalPos))}${digits}`.replace(/\.?0+$/, '');
    return combined === '0' ? '0' : `${sign}${combined}`;
  }
  if (decimalPos >= digits.length) {
    const normalized = `${digits}${'0'.repeat(decimalPos - digits.length)}`.replace(/^0+/, '') || '0';
    return normalized === '0' ? '0' : `${sign}${normalized}`;
  }
  const left = digits.slice(0, decimalPos).replace(/^0+/, '') || '0';
  const right = digits.slice(decimalPos).replace(/0+$/, '');
  return right.length > 0 ? `${sign}${left}.${right}` : `${sign}${left}`;
}

/**
 * Parses a decimal quantity string (up to 3 decimal places) into exact BigInt milli-units.
 */
export function parseQuantityToMilliUnits(
  value: string,
  options: { allowZero?: boolean } = {}
): bigint {
  const trimmed = value.trim();
  if (!POSITIVE_QUANTITY_REGEX.test(trimmed)) {
    throw new Error(`Invalid quantity string "${value}"`);
  }

  const [whole, frac = ''] = trimmed.split('.');
  const milli = BigInt(whole) * QUANTITY_MULTIPLIER + BigInt(frac.padEnd(QUANTITY_SCALE, '0'));

  if (!options.allowZero && milli === 0n) {
    throw new Error('Quantity must be greater than 0.000');
  }

  return milli;
}

export function parseSignedQuantityToMilliUnits(
  value: string,
  options: { allowZero?: boolean } = {}
): bigint {
  const trimmed = value.trim();
  if (!SIGNED_QUANTITY_REGEX.test(trimmed)) {
    throw new Error(`Invalid signed quantity string "${value}"`);
  }
  const isNeg = trimmed.startsWith('-');
  const unsigned = isNeg ? trimmed.slice(1) : trimmed;
  const [whole, frac = ''] = unsigned.split('.');
  const milliAbs = BigInt(whole) * QUANTITY_MULTIPLIER + BigInt(frac.padEnd(QUANTITY_SCALE, '0'));
  if (!(options.allowZero ?? true) && milliAbs === 0n) {
    throw new Error('Quantity must be non-zero');
  }
  return isNeg && milliAbs !== 0n ? -milliAbs : milliAbs;
}

/**
 * Formats exact BigInt milli-units into a canonical 3-decimal quantity string (e.g. "12.500").
 */
export function milliUnitsToDecimalString(milli: bigint): string {
  const isNegative = milli < 0n;
  const abs = isNegative ? -milli : milli;
  const whole = abs / QUANTITY_MULTIPLIER;
  const frac = (abs % QUANTITY_MULTIPLIER).toString().padStart(QUANTITY_SCALE, '0');
  return `${isNegative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function milliUnitsToDecimal128(milli: bigint): Types.Decimal128 {
  return Types.Decimal128.fromString(milliUnitsToDecimalString(milli));
}

export function decimal128ToMilliUnits(value: Types.Decimal128 | string): bigint {
  const raw = typeof value === 'string' ? value : value.toString();
  const normalized = normalizeQuantityString(raw);
  return parseSignedQuantityToMilliUnits(normalized, { allowZero: true });
}

/**
 * Computes line cost in minor units from quantity (milli-units) * unitCost (minor units).
 */
export function computeLineCostMinor(quantityMilli: bigint, unitCostMinor: bigint): bigint {
  if (quantityMilli < 0n || unitCostMinor < 0n) {
    throw new Error('Quantity and unit cost must be non-negative');
  }
  return divideRoundHalfUp(quantityMilli * unitCostMinor, QUANTITY_MULTIPLIER);
}

/**
 * Computes Purchase Order line amounts using exact BigInt arithmetic.
 */
export function computePurchaseOrderLineAmounts(params: {
  quantityMilli: bigint;
  unitPriceMinor: bigint;
  discountMinor: bigint;
  taxRateBps: number;
}): {
  grossMinor: bigint;
  discountMinor: bigint;
  taxableMinor: bigint;
  taxMinor: bigint;
  lineTotalMinor: bigint;
} {
  const grossMinor = computeLineCostMinor(params.quantityMilli, params.unitPriceMinor);
  if (params.discountMinor > grossMinor) {
    throw new Error('Line discount cannot exceed gross line subtotal');
  }
  const taxableMinor = grossMinor - params.discountMinor;
  const taxMinor = divideRoundHalfUp(taxableMinor * BigInt(params.taxRateBps), 10000n);
  const lineTotalMinor = taxableMinor + taxMinor;

  return {
    grossMinor,
    discountMinor: params.discountMinor,
    taxableMinor,
    taxMinor,
    lineTotalMinor,
  };
}

/**
 * Updates Weighted Average Cost (WAC) on incoming stock.
 */
export function calculateWeightedAverageOnStockIn(params: {
  currentValuedQtyMilli: bigint;
  currentTotalValueMinor: bigint;
  incomingQtyMilli: bigint;
  incomingTotalCostMinor: bigint;
}): {
  newValuedQtyMilli: bigint;
  newTotalValueMinor: bigint;
  newWeightedAvgUnitCostMinor: bigint;
} {
  if (params.incomingQtyMilli <= 0n) {
    throw new Error('Incoming quantity must be strictly positive');
  }

  // If stock was previously negative (override), reset valuation base safely on net positive stock
  const effectiveQtyMilli =
    params.currentValuedQtyMilli > 0n ? params.currentValuedQtyMilli : 0n;
  const effectiveValueMinor =
    params.currentValuedQtyMilli > 0n && params.currentTotalValueMinor > 0n
      ? params.currentTotalValueMinor
      : 0n;

  const newValuedQtyMilli = effectiveQtyMilli + params.incomingQtyMilli;
  const newTotalValueMinor = effectiveValueMinor + params.incomingTotalCostMinor;
  const newWeightedAvgUnitCostMinor =
    newValuedQtyMilli > 0n
      ? divideRoundHalfUp(newTotalValueMinor * QUANTITY_MULTIPLIER, newValuedQtyMilli)
      : 0n;

  return {
    newValuedQtyMilli,
    newTotalValueMinor,
    newWeightedAvgUnitCostMinor,
  };
}

/**
 * Computes issued COGS/value and remaining WAC inventory value on stock-out or damage write-down.
 * Uses exact exhaustion rule so zero rounding residue remains when stock reaches 0.
 */
export function calculateValuationOnStockOut(params: {
  currentValuedQtyMilli: bigint;
  currentTotalValueMinor: bigint;
  currentWeightedAvgUnitCostMinor: bigint;
  outgoingQtyMilli: bigint;
}): {
  issuedCostMinor: bigint;
  newValuedQtyMilli: bigint;
  newTotalValueMinor: bigint;
  newWeightedAvgUnitCostMinor: bigint;
} {
  if (params.outgoingQtyMilli <= 0n) {
    throw new Error('Outgoing quantity must be strictly positive');
  }

  if (params.currentValuedQtyMilli <= 0n || params.currentTotalValueMinor <= 0n) {
    const fallbackCost = computeLineCostMinor(
      params.outgoingQtyMilli,
      params.currentWeightedAvgUnitCostMinor
    );
    return {
      issuedCostMinor: fallbackCost,
      newValuedQtyMilli: params.currentValuedQtyMilli - params.outgoingQtyMilli,
      newTotalValueMinor: 0n,
      newWeightedAvgUnitCostMinor: params.currentWeightedAvgUnitCostMinor,
    };
  }

  if (params.outgoingQtyMilli >= params.currentValuedQtyMilli) {
    const extraQty = params.outgoingQtyMilli - params.currentValuedQtyMilli;
    const extraCost =
      extraQty > 0n
        ? computeLineCostMinor(extraQty, params.currentWeightedAvgUnitCostMinor)
        : 0n;
    const issuedCostMinor = params.currentTotalValueMinor + extraCost;
    const newValuedQtyMilli = params.currentValuedQtyMilli - params.outgoingQtyMilli;

    return {
      issuedCostMinor,
      newValuedQtyMilli,
      newTotalValueMinor: 0n,
      newWeightedAvgUnitCostMinor:
        newValuedQtyMilli === 0n ? 0n : params.currentWeightedAvgUnitCostMinor,
    };
  }

  const rawIssued = computeLineCostMinor(
    params.outgoingQtyMilli,
    params.currentWeightedAvgUnitCostMinor
  );
  const issuedCostMinor =
    rawIssued > params.currentTotalValueMinor ? params.currentTotalValueMinor : rawIssued;
  const newValuedQtyMilli = params.currentValuedQtyMilli - params.outgoingQtyMilli;
  const newTotalValueMinor = params.currentTotalValueMinor - issuedCostMinor;
  const newWeightedAvgUnitCostMinor = divideRoundHalfUp(
    newTotalValueMinor * QUANTITY_MULTIPLIER,
    newValuedQtyMilli
  );

  return {
    issuedCostMinor,
    newValuedQtyMilli,
    newTotalValueMinor,
    newWeightedAvgUnitCostMinor,
  };
}
