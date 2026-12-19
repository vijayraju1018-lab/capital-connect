import { describe, expect, it } from 'vitest';
import {
  computeBalancedTotals,
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
  parseSignedMoneyToMinorUnits,
  sumMinorUnits,
} from '../../../src/modules/business-owner/utils/money.util';

describe('Precise Decimal Money Utility', () => {
  it('avoids floating-point drift on classic decimal cases (0.10 + 0.20 === 0.30)', () => {
    const a = parseMoneyToMinorUnits('0.10');
    const b = parseMoneyToMinorUnits('0.20');
    const total = sumMinorUnits([a, b]);

    expect(total).toBe(30n);
    expect(minorUnitsToDecimalString(total)).toBe('0.30');
  });

  it('handles large monetary values and Decimal128 roundtrips without precision loss', () => {
    const minor = parseMoneyToMinorUnits('999999999999.99');
    const dec128 = minorUnitsToDecimal128(minor);
    const roundtripped = decimal128ToMinorUnits(dec128);

    expect(roundtripped).toBe(minor);
    expect(minorUnitsToDecimalString(roundtripped)).toBe('999999999999.99');
  });

  it('formats negative signed minor units accurately', () => {
    const signed = parseSignedMoneyToMinorUnits('-450.05');
    expect(signed).toBe(-45005n);
    expect(minorUnitsToDecimalString(signed)).toBe('-450.05');
  });

  it('rejects zero, negative, malformed, or >2-decimal inputs on positive money parsing', () => {
    expect(() => parseMoneyToMinorUnits('0.00')).toThrow();
    expect(() => parseMoneyToMinorUnits('-10.00')).toThrow();
    expect(() => parseMoneyToMinorUnits('10.123')).toThrow();
    expect(() => parseMoneyToMinorUnits('1e5')).toThrow();
    expect(() => parseMoneyToMinorUnits('abc')).toThrow();
  });

  it('validates balanced vs unbalanced debit/credit line totals', () => {
    const balanced = computeBalancedTotals([
      { side: 'debit', amountMinor: 10050n },
      { side: 'credit', amountMinor: 5025n },
      { side: 'credit', amountMinor: 5025n },
    ]);
    expect(balanced.isBalanced).toBe(true);
    expect(balanced.totalDebitMinor).toBe(10050n);

    const unbalanced = computeBalancedTotals([
      { side: 'debit', amountMinor: 10050n },
      { side: 'credit', amountMinor: 10049n },
    ]);
    expect(unbalanced.isBalanced).toBe(false);
  });
});
