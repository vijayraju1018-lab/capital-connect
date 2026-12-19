import type { FinancialKind } from './finance.models';

export interface AggregateRow {
  month: string; // YYYY-MM
  kind: FinancialKind;
  amountPaise: number;
  paidPaise: number;
}

export interface MonthlySummary {
  month: string;
  revenuePaise: number;
  cogsPaise: number;
  expensePaise: number;
  grossProfitPaise: number;
  netProfitPaise: number;
  cashInPaise: number;
  cashOutPaise: number;
  netCashFlowPaise: number;
}

export interface FinancialSummary {
  months: MonthlySummary[];
  totals: Omit<MonthlySummary, 'month'>;
  receivablesPaise: number;
  payablesPaise: number;
  formulaNotes: Record<string, string>;
}

export const FORMULA_NOTES = {
  revenue: 'Accrual: sum of SALE + INCOME amounts by occurredOn month.',
  cogs: 'Accrual: sum of PURCHASE amounts (cost of goods/materials).',
  expense: 'Accrual: sum of EXPENSE amounts (operating costs).',
  grossProfit: 'revenue - cogs',
  netProfit: 'grossProfit - expense (before tax, depreciation and financing items not recorded)',
  cashFlow:
    'Cash basis: paid portions of SALE/INCOME (in) minus paid portions of PURCHASE/EXPENSE (out).',
  receivables: 'Unpaid balance (amount - paid) on SALE + INCOME records.',
  payables: 'Unpaid balance (amount - paid) on PURCHASE + EXPENSE records.',
} as const;

const empty = (): Omit<MonthlySummary, 'month'> => ({
  revenuePaise: 0,
  cogsPaise: 0,
  expensePaise: 0,
  grossProfitPaise: 0,
  netProfitPaise: 0,
  cashInPaise: 0,
  cashOutPaise: 0,
  netCashFlowPaise: 0,
});

function finalize(m: Omit<MonthlySummary, 'month'>): void {
  m.grossProfitPaise = m.revenuePaise - m.cogsPaise;
  m.netProfitPaise = m.grossProfitPaise - m.expensePaise;
  m.netCashFlowPaise = m.cashInPaise - m.cashOutPaise;
}

/** Pure, deterministic aggregation over integer paise (no floating point). */
export function buildFinancialSummary(rows: readonly AggregateRow[]): FinancialSummary {
  const byMonth = new Map<string, MonthlySummary>();
  const totals = empty();
  let receivablesPaise = 0;
  let payablesPaise = 0;

  for (const r of rows) {
    const m = byMonth.get(r.month) ?? { month: r.month, ...empty() };
    const isInflow = r.kind === 'SALE' || r.kind === 'INCOME';
    if (isInflow) {
      m.revenuePaise += r.amountPaise;
      m.cashInPaise += r.paidPaise;
      totals.revenuePaise += r.amountPaise;
      totals.cashInPaise += r.paidPaise;
      receivablesPaise += r.amountPaise - r.paidPaise;
    } else {
      if (r.kind === 'PURCHASE') {
        m.cogsPaise += r.amountPaise;
        totals.cogsPaise += r.amountPaise;
      } else {
        m.expensePaise += r.amountPaise;
        totals.expensePaise += r.amountPaise;
      }
      m.cashOutPaise += r.paidPaise;
      totals.cashOutPaise += r.paidPaise;
      payablesPaise += r.amountPaise - r.paidPaise;
    }
    byMonth.set(r.month, m);
  }

  const months = [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
  months.forEach(finalize);
  finalize(totals);
  return { months, totals, receivablesPaise, payablesPaise, formulaNotes: { ...FORMULA_NOTES } };
}

export interface Anomaly {
  month: string;
  metric: 'expense';
  valuePaise: number;
  baselinePaise: number;
  ratio: number;
}

/** Flags months whose expense is >1.5x the average of the OTHER months (needs >= 3 months of data). */
export function detectExpenseAnomalies(months: readonly MonthlySummary[]): Anomaly[] {
  if (months.length < 3) return [];
  const out: Anomaly[] = [];
  for (const m of months) {
    const others = months.filter((x) => x.month !== m.month);
    const baseline = Math.round(others.reduce((s, x) => s + x.expensePaise, 0) / others.length);
    if (baseline > 0 && m.expensePaise > baseline * 1.5) {
      out.push({
        month: m.month,
        metric: 'expense',
        valuePaise: m.expensePaise,
        baselinePaise: baseline,
        ratio: Math.round((m.expensePaise / baseline) * 100) / 100,
      });
    }
  }
  return out;
}
