import { describe, expect, it } from 'vitest';
import {
  computeModifiedZScore,
  detectMaterialPriceAnomalies,
  detectMonthlyFinancialAnomalies,
  MonthlyMinorObservation,
  runExplainableForecast,
} from '../../../src/modules/master-ai';

function buildMonthlySeries(
  startYear: number,
  startMonth: number,
  valuesMinor: number[],
): MonthlyMinorObservation[] {
  return valuesMinor.map((val, idx) => {
    const totalMonth = startYear * 12 + (startMonth - 1) + idx;
    const year = Math.floor(totalMonth / 12);
    const month = (totalMonth % 12) + 1;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    return {
      month: key,
      valueMinorUnits: val,
      recordIds: [`rec_${key}`],
    };
  });
}

describe('Phase 3 Explainable Forecasting & Anomaly Detection — Unit Tests', () => {
  it('computes damped trend forecast in integer minor units, beats naive baseline on trending series, and separates historical vs forecast chart series', () => {
    // Smooth upward revenue trend with small noise (in paise: ₹400k -> ₹560k across 8 months)
    const obs = buildMonthlySeries(2026, 1, [
      40000000, 42200000, 44100000, 46300000, 48000000, 50500000, 52100000, 54400000,
    ]);

    const res = runExplainableForecast({
      observations: obs,
      metric: 'revenue',
      horizonMonths: 3,
      currency: 'INR',
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.methodType).toBe('EXPLAINABLE_STATISTICAL_ESTIMATOR');
    expect(res.method).toBe('damped_linear_trend');
    expect(res.evaluation.chronologicalSplitEnforced).toBe(true);
    expect(res.evaluation.beatsNaiveBaseline).toBe(true);
    expect(res.evaluation.selectedModel!.rmseMinorUnits).toBeLessThan(
      res.evaluation.baseline!.rmseMinorUnits,
    );
    expect(res.forecasts).toHaveLength(3);
    expect(res.forecasts.map((f) => f.month)).toEqual(['2026-09', '2026-10', '2026-11']);
    for (const f of res.forecasts) {
      expect(Number.isInteger(f.predictedMinorUnits)).toBe(true);
      expect(f.predictedMinorUnits).toBeGreaterThan(54400000);
    }

    // Intervals available because >= 3 non-zero out-of-sample residuals exist
    expect(res.intervalsAvailable).toBe(true);
    expect(res.forecasts[0].lower80MinorUnits).not.toBeNull();
    expect(res.forecasts[0].upper80MinorUnits).toBeGreaterThan(res.forecasts[0].predictedMinorUnits);

    // Chart data clearly separates historical vs forecast
    expect(res.chartData).not.toBeNull();
    expect(res.chartData!.labels[0]).toContain('(Actual)');
    expect(res.chartData!.labels[res.chartData!.labels.length - 1]).toContain('(Forecast)');
    const histSeries = res.chartData!.series!.find((s) => s.name.includes('Historical'));
    const fcstSeries = res.chartData!.series!.find((s) => s.name.includes('Forecast Revenue'));
    expect(histSeries?.values[0]).toBe('400000.00');
    expect(histSeries?.values[histSeries.values.length - 1]).toBe('');
    expect(fcstSeries?.values[0]).toBe('');
    expect(fcstSeries?.values[fcstSeries.values.length - 1]).not.toBe('');
  });

  it('guarantees chronological evaluation with zero future-data leakage', () => {
    const base6 = buildMonthlySeries(2026, 1, [
      10000000, 11000000, 12000000, 13000000, 14000000, 15000000,
    ]);
    // Perturb ONLY the last month dramatically; earlier split residuals must remain unaffected
    // Wait: to verify strictly, compare 5-month history vs 6-month history with a huge spike in month 6.
    // On a 4-month vs 6-month series with identical first 4 months, predicting month 4 uses only months 1-3.
    const clean = runExplainableForecast({
      observations: base6.slice(0, 5),
      metric: 'revenue',
      horizonMonths: 1,
    });
    const spikedFuture = buildMonthlySeries(2026, 1, [
      10000000, 11000000, 12000000, 13000000, 99000000, // huge spike in final month 5
    ]);
    const spiked = runExplainableForecast({
      observations: spikedFuture,
      metric: 'revenue',
      horizonMonths: 1,
    });

    // Month 5 spike cannot leak into training of month 5 prediction, so MAE/RMSE MUST jump sharply
    // when evaluating month 5 out-of-sample!
    expect(spiked.evaluation.baseline!.maeMinorUnits).toBeGreaterThan(
      clean.evaluation.baseline!.maeMinorUnits * 5,
    );
    expect(spiked.evaluation.selectedModel!.rmseMinorUnits).toBeGreaterThan(
      clean.evaluation.selectedModel!.rmseMinorUnits * 5,
    );
  });

  it('activates additive seasonality only when >= 24 consecutive months exist', () => {
    // 26 months with clear seasonal wave (+₹100k in Q4 winter months, -₹50k in summer)
    const seasonalPattern = [
      -2000000, -1000000, 0, 1000000, -4000000, -5000000, -3000000, 0, 2000000, 4000000, 6000000, 8000000,
    ];
    const values: number[] = [];
    for (let i = 0; i < 26; i += 1) {
      values.push(50000000 + i * 500000 + seasonalPattern[i % 12]);
    }
    const obs = buildMonthlySeries(2024, 1, values);
    const res = runExplainableForecast({
      observations: obs,
      metric: 'revenue',
      horizonMonths: 3,
    });

    expect(res.status).toBe('SUCCESS');
    expect(res.evaluation.allCandidates.map((c) => c.method)).toContain('additive_seasonal_trend');
    expect(res.method).toBe('additive_seasonal_trend');
    expect(res.evaluation.selectedModel!.rmseMinorUnits).toBeLessThan(
      res.evaluation.baseline!.rmseMinorUnits,
    );
  });

  it('returns INSUFFICIENT_DATA on missing internal months, sparse history, and annual forecast with < 12 months', () => {
    // 1. Missing internal calendar month (2026-03 missing) — NEVER silently filled as zero!
    const gapped: MonthlyMinorObservation[] = [
      { month: '2026-01', valueMinorUnits: 10000000, recordIds: ['r1'] },
      { month: '2026-02', valueMinorUnits: 11000000, recordIds: ['r2'] },
      { month: '2026-04', valueMinorUnits: 12000000, recordIds: ['r4'] },
      { month: '2026-05', valueMinorUnits: 13000000, recordIds: ['r5'] },
    ];
    const gapRes = runExplainableForecast({
      observations: gapped,
      metric: 'revenue',
      horizonMonths: 3,
    });
    expect(gapRes.status).toBe('INSUFFICIENT_DATA');
    expect(gapRes.historyDateRange.missingMonths).toEqual(['2026-03']);
    expect(gapRes.insufficientDataReason).toMatch(/never silently filled with zero/i);

    // 2. Too short for 3-month forecast (only 3 months)
    const shortRes = runExplainableForecast({
      observations: buildMonthlySeries(2026, 1, [10000000, 12000000, 14000000]),
      metric: 'revenue',
      horizonMonths: 3,
    });
    expect(shortRes.status).toBe('INSUFFICIENT_DATA');

    // 3. Annual forecast (12 months) with only 6 observed months -> INSUFFICIENT_DATA
    const annualShort = runExplainableForecast({
      observations: buildMonthlySeries(2026, 1, [
        10000000, 11000000, 12000000, 13000000, 14000000, 15000000,
      ]),
      metric: 'revenue',
      horizonMonths: 12,
    });
    expect(annualShort.status).toBe('INSUFFICIENT_DATA');
    expect(annualShort.insufficientDataReason).toMatch(/12 consecutive monthly observations/i);
  });

  it('handles zero revenue, negative profit forecasts, and unavailable uncertainty intervals honestly', () => {
    // 4-month constant zero revenue -> 2 eval residuals (<3) -> intervalsAvailable must be false
    const zeroRev = runExplainableForecast({
      observations: buildMonthlySeries(2026, 1, [0, 0, 0, 0]),
      metric: 'revenue',
      horizonMonths: 3,
    });
    expect(zeroRev.status).toBe('SUCCESS');
    expect(zeroRev.totalForecastMinorUnits).toBe(0);
    expect(zeroRev.intervalsAvailable).toBe(false);
    expect(zeroRev.intervalUnavailableReason).toBeTruthy();

    // Negative declining profit series -> profit predictions allowed to be negative
    const negProfit = runExplainableForecast({
      observations: buildMonthlySeries(2026, 1, [
        -2000000, -3500000, -4800000, -6100000, -7600000, -8900000,
      ]),
      metric: 'profit',
      horizonMonths: 3,
    });
    expect(negProfit.status).toBe('SUCCESS');
    expect(negProfit.totalForecastMinorUnits!).toBeLessThan(0);
    expect(negProfit.forecasts[0].predictedMinorUnits).toBeLessThan(0);
  });

  it('detects financial anomalies and material price escalations with explicit baselines, source IDs, and non-causation disclaimers', () => {
    const z = computeModifiedZScore(10800, [7800, 8000, 8100, 7900]);
    expect(z.modifiedZScore).not.toBeNull();
    expect(z.modifiedZScore!).toBeGreaterThan(2.0);

    const finAnomalies = detectMonthlyFinancialAnomalies({
      monthlySeries: [
        { month: '2026-01', revenueMinorUnits: 50000000, expenseMinorUnits: 32000000, recordIds: ['r1'] },
        { month: '2026-02', revenueMinorUnits: 51000000, expenseMinorUnits: 33000000, recordIds: ['r2'] },
        { month: '2026-03', revenueMinorUnits: 49500000, expenseMinorUnits: 32500000, recordIds: ['r3'] },
        { month: '2026-04', revenueMinorUnits: 50500000, expenseMinorUnits: 33500000, recordIds: ['r4'] },
        // Sharp revenue drop (-35%), expense spike (+50%), and negative profit margin flip!
        { month: '2026-05', revenueMinorUnits: 32000000, expenseMinorUnits: 50000000, recordIds: ['r5_rev', 'r5_exp'] },
      ],
    });

    const types = finAnomalies.map((a) => a.anomalyType);
    expect(types).toContain('revenue_decline');
    expect(types).toContain('expense_increase');
    expect(types).toContain('profit_margin_deterioration');
    for (const f of finAnomalies) {
      expect(f.observedValue).toBeTruthy();
      expect(f.comparisonBaseline).toBeTruthy();
      expect(f.methodOrRule).toBeTruthy();
      expect(f.affectedPeriod).toBe('2026-05');
      expect(f.sourceRecordIds).toContain('r5_rev');
      expect(f.isProvenRootCause).toBe(false);
      expect(f.causationDisclaimer).toMatch(/not a proven root cause/i);
    }

    const matAnomalies = detectMaterialPriceAnomalies({
      observations: [
        { itemCode: 'STL-10', itemName: 'MS Steel Plate 10mm', unitOfMeasure: 'kg', orderDate: new Date('2026-01-10'), unitPriceMinorUnits: 7800, poId: 'po1' },
        { itemCode: 'STL-10', itemName: 'MS Steel Plate 10mm', unitOfMeasure: 'kg', orderDate: new Date('2026-02-10'), unitPriceMinorUnits: 7950, poId: 'po2' },
        { itemCode: 'STL-10', itemName: 'MS Steel Plate 10mm', unitOfMeasure: 'kg', orderDate: new Date('2026-03-10'), unitPriceMinorUnits: 8100, poId: 'po3' },
        { itemCode: 'STL-10', itemName: 'MS Steel Plate 10mm', unitOfMeasure: 'kg', orderDate: new Date('2026-04-10'), unitPriceMinorUnits: 10800, poId: 'po4' },
      ],
    });
    expect(matAnomalies).toHaveLength(1);
    expect(matAnomalies[0].anomalyType).toBe('material_price_escalation');
    expect(matAnomalies[0].sourceRecordIds).toEqual(['po1', 'po2', 'po3', 'po4']);
    expect(matAnomalies[0].isProvenRootCause).toBe(false);
  });
});
