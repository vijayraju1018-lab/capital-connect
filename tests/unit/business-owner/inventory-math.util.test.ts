import { describe, expect, it } from 'vitest';
import {
  calculateValuationOnStockOut,
  calculateWeightedAverageOnStockIn,
  computeLineCostMinor,
  computePurchaseOrderLineAmounts,
  decimal128ToMilliUnits,
  milliUnitsToDecimal128,
  milliUnitsToDecimalString,
  parseQuantityToMilliUnits,
} from '../../../src/modules/business-owner/utils/inventory-math.util';

describe('Phase 6 Inventory & PO Precision Math', () => {
  it('parses, formats, and roundtrips 3-decimal quantities without floating point drift', () => {
    const qty = parseQuantityToMilliUnits('12.345');
    expect(qty).toBe(12345n);
    expect(milliUnitsToDecimalString(qty)).toBe('12.345');

    const dec128 = milliUnitsToDecimal128(qty);
    expect(decimal128ToMilliUnits(dec128)).toBe(12345n);

    expect(() => parseQuantityToMilliUnits('0.000')).toThrow();
    expect(() => parseQuantityToMilliUnits('1.2345')).toThrow();
    expect(() => parseQuantityToMilliUnits('-5.000')).toThrow();
  });

  it('computes PO line subtotal, discount, GST tax, and total accurately', () => {
    // 10.000 units * 250.00 = 2500.00, discount 100.00 -> taxable 2400.00, 18% GST = 432.00 -> total 2832.00
    const amounts = computePurchaseOrderLineAmounts({
      quantityMilli: 10000n,
      unitPriceMinor: 25000n,
      discountMinor: 10000n,
      taxRateBps: 1800,
    });

    expect(amounts).toEqual({
      grossMinor: 250000n,
      discountMinor: 10000n,
      taxableMinor: 240000n,
      taxMinor: 43200n,
      lineTotalMinor: 283200n,
    });
  });

  it('computes Weighted Average Cost on multiple stock-in layers and exact exhaustion on stock-out', () => {
    // Layer 1: 10.000 units @ 100.00 = 1000.00
    const layer1 = calculateWeightedAverageOnStockIn({
      currentValuedQtyMilli: 0n,
      currentTotalValueMinor: 0n,
      incomingQtyMilli: 10000n,
      incomingTotalCostMinor: computeLineCostMinor(10000n, 10000n),
    });
    expect(layer1.newValuedQtyMilli).toBe(10000n);
    expect(layer1.newTotalValueMinor).toBe(100000n);
    expect(layer1.newWeightedAvgUnitCostMinor).toBe(10000n);

    // Layer 2: 20.000 units @ 130.00 = 2600.00 -> Total 30.000 units, value 3600.00 -> WAC = 120.00
    const layer2 = calculateWeightedAverageOnStockIn({
      currentValuedQtyMilli: layer1.newValuedQtyMilli,
      currentTotalValueMinor: layer1.newTotalValueMinor,
      incomingQtyMilli: 20000n,
      incomingTotalCostMinor: computeLineCostMinor(20000n, 13000n),
    });
    expect(layer2.newValuedQtyMilli).toBe(30000n);
    expect(layer2.newTotalValueMinor).toBe(360000n);
    expect(layer2.newWeightedAvgUnitCostMinor).toBe(12000n);

    // Stock out 10.000 units -> COGS = 1200.00, remaining 20.000 units, value 2400.00
    const out1 = calculateValuationOnStockOut({
      currentValuedQtyMilli: layer2.newValuedQtyMilli,
      currentTotalValueMinor: layer2.newTotalValueMinor,
      currentWeightedAvgUnitCostMinor: layer2.newWeightedAvgUnitCostMinor,
      outgoingQtyMilli: 10000n,
    });
    expect(out1.issuedCostMinor).toBe(120000n);
    expect(out1.newTotalValueMinor).toBe(240000n);

    // Exhaust remaining 20.000 units -> zero residual rounding dust
    const out2 = calculateValuationOnStockOut({
      currentValuedQtyMilli: out1.newValuedQtyMilli,
      currentTotalValueMinor: out1.newTotalValueMinor,
      currentWeightedAvgUnitCostMinor: out1.newWeightedAvgUnitCostMinor,
      outgoingQtyMilli: 20000n,
    });
    expect(out2.issuedCostMinor).toBe(240000n);
    expect(out2.newTotalValueMinor).toBe(0n);
    expect(out2.newWeightedAvgUnitCostMinor).toBe(0n);
  });
});
