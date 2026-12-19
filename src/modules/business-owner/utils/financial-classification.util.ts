import { AccountType } from '../constants/financial.constants';

type ProfitLossAccountType = Extract<AccountType, 'revenue' | 'expense'>;

export interface FinancialAccountTypeLookup {
  accountType: AccountType;
}

export interface ProfitLossLedgerLine {
  accountId: string | { toString(): string };
  accountType: AccountType;
}

export type ProfitLossLineClassification =
  | ProfitLossAccountType
  | 'unclassified'
  | null;

const isProfitLossAccountType = (accountType: AccountType): accountType is ProfitLossAccountType =>
  accountType === 'revenue' || accountType === 'expense';

export function classifyProfitLossLine(
  line: ProfitLossLedgerLine,
  accounts: ReadonlyMap<string, FinancialAccountTypeLookup>
): ProfitLossLineClassification {
  const account = accounts.get(line.accountId.toString());
  const lineIsProfitLoss = isProfitLossAccountType(line.accountType);
  const accountIsProfitLoss = account ? isProfitLossAccountType(account.accountType) : false;

  if (!lineIsProfitLoss && !accountIsProfitLoss) {
    return null;
  }
  if (!account || !lineIsProfitLoss || account.accountType !== line.accountType) {
    return 'unclassified';
  }
  return account.accountType === 'revenue' ? 'revenue' : 'expense';
}
