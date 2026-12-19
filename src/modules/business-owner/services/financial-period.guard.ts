import { ClientSession } from 'mongoose';
import { ConflictError } from '../../../core/errors';
import { FinancialPeriodModel } from '../models';
import { getFinancialYearForDate } from '../utils/financial-year.util';

/**
 * Prevents accidental writes, edits, voids, or reversals inside an explicitly closed Indian FY.
 */
export async function assertFinancialPeriodOpen(
  businessId: string,
  transactionDate: Date,
  session?: ClientSession
): Promise<void> {
  const financialYear = getFinancialYearForDate(transactionDate);
  const closed = await FinancialPeriodModel.findOne({
    businessId,
    financialYear,
    status: 'closed',
  })
    .select('_id financialYear')
    .session(session ?? null);

  if (closed) {
    throw new ConflictError(
      `Financial period ${financialYear} is closed; use the authorized closed-period adjustment workflow`,
      'FINANCIAL_PERIOD_CLOSED',
      { financialYear }
    );
  }
}
