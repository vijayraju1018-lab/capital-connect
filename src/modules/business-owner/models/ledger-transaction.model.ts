import { Document, Model, Schema, Types, model } from 'mongoose';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../../core/types';
import {
  ACCOUNT_SIDES,
  ACCOUNT_TYPES,
  AccountSide,
  AccountType,
  LEDGER_ENTRY_TYPES,
  LedgerEntryType,
  PAYMENT_METHODS,
  PaymentMethod,
  TRANSACTION_CATEGORIES,
  TRANSACTION_STATUSES,
  TransactionCategory,
  TransactionStatus,
} from '../constants/financial.constants';
import {
  computeBalancedTotals,
  decimal128ToMinorUnits,
  minorUnitsToDecimal128,
} from '../utils/money.util';

export interface LedgerLine {
  accountId: Types.ObjectId;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  side: AccountSide;
  amount: Types.Decimal128;
  memo?: string;
}

export interface LedgerTransactionDocument extends Document {
  businessId: Types.ObjectId;
  ownerId: string;
  transactionNumber: string;
  entryType: LedgerEntryType;
  transactionDate: Date;
  description: string;
  category: TransactionCategory;
  currency: CurrencyCode;
  paymentMethod?: PaymentMethod;
  referenceNumber?: string;
  idempotencyKey?: string;
  counterpartyName?: string;
  status: TransactionStatus;
  lines: LedgerLine[];
  totalDebit: Types.Decimal128;
  totalCredit: Types.Decimal128;
  reversesTransactionId?: Types.ObjectId;
  reversedByTransactionId?: Types.ObjectId;
  adjustsTransactionId?: Types.ObjectId;
  reversalReason?: string;
  voidReason?: string;
  postedAt?: Date;
  postedBy?: string;
  reversedAt?: Date;
  reversedBy?: string;
  voidedAt?: Date;
  voidedBy?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const ledgerLineSchema = new Schema<LedgerLine>(
  {
    accountId: { type: Schema.Types.ObjectId, ref: 'FinancialAccount', required: true },
    accountCode: { type: String, required: true, trim: true, uppercase: true },
    accountName: { type: String, required: true, trim: true },
    accountType: { type: String, enum: ACCOUNT_TYPES, required: true },
    side: { type: String, enum: ACCOUNT_SIDES, required: true },
    amount: { type: Schema.Types.Decimal128, required: true },
    memo: { type: String, trim: true },
  },
  { _id: false }
);

const ledgerTransactionSchema = new Schema<LedgerTransactionDocument>(
  {
    businessId: { type: Schema.Types.ObjectId, ref: 'Business', required: true },
    ownerId: { type: String, required: true, trim: true },
    transactionNumber: { type: String, required: true, trim: true, uppercase: true },
    entryType: { type: String, enum: LEDGER_ENTRY_TYPES, required: true },
    transactionDate: { type: Date, required: true },
    description: { type: String, required: true, trim: true },
    category: { type: String, enum: TRANSACTION_CATEGORIES, required: true },
    currency: { type: String, enum: SUPPORTED_CURRENCIES, required: true, default: 'INR' },
    paymentMethod: { type: String, enum: PAYMENT_METHODS },
    referenceNumber: { type: String, trim: true },
    idempotencyKey: { type: String, trim: true },
    counterpartyName: { type: String, trim: true },
    status: {
      type: String,
      enum: TRANSACTION_STATUSES,
      required: true,
      default: 'draft',
    },
    lines: { type: [ledgerLineSchema], required: true },
    totalDebit: { type: Schema.Types.Decimal128, required: true },
    totalCredit: { type: Schema.Types.Decimal128, required: true },
    reversesTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    reversedByTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    adjustsTransactionId: { type: Schema.Types.ObjectId, ref: 'LedgerTransaction' },
    reversalReason: { type: String, trim: true },
    voidReason: { type: String, trim: true },
    postedAt: { type: Date },
    postedBy: { type: String, trim: true },
    reversedAt: { type: Date },
    reversedBy: { type: String, trim: true },
    voidedAt: { type: Date },
    voidedBy: { type: String, trim: true },
    createdBy: { type: String, required: true, trim: true },
  },
  {
    collection: 'ledger_transactions',
    timestamps: true,
  }
);

ledgerTransactionSchema.pre('validate', function enforceBalancedDoubleEntry() {
  if (!Array.isArray(this.lines) || this.lines.length < 2) {
    throw new Error('Ledger transaction must contain at least 2 lines');
  }

  const parsedLines: Array<{ side: AccountSide; amountMinor: bigint }> = [];
  for (const line of this.lines) {
    const amountMinor = decimal128ToMinorUnits(line.amount);
    if (amountMinor <= 0n) {
      throw new Error('Each ledger line amount must be strictly greater than zero');
    }
    parsedLines.push({ side: line.side, amountMinor });
  }

  const totals = computeBalancedTotals(parsedLines);
  if (!totals.isBalanced) {
    throw new Error('Ledger transaction debits must strictly equal credits');
  }

  this.totalDebit = minorUnitsToDecimal128(totals.totalDebitMinor);
  this.totalCredit = minorUnitsToDecimal128(totals.totalCreditMinor);
});

ledgerTransactionSchema.index({ businessId: 1, transactionNumber: 1 }, { unique: true });
ledgerTransactionSchema.index({ businessId: 1, transactionDate: -1, createdAt: -1 });
ledgerTransactionSchema.index({ businessId: 1, status: 1, transactionDate: -1 });
ledgerTransactionSchema.index({ businessId: 1, entryType: 1, status: 1 });
ledgerTransactionSchema.index({ businessId: 1, 'lines.accountId': 1, status: 1 });
ledgerTransactionSchema.index(
  { businessId: 1, referenceNumber: 1 },
  {
    unique: true,
    partialFilterExpression: {
      referenceNumber: { $type: 'string' },
      status: { $in: ['draft', 'posted'] },
    },
  }
);
ledgerTransactionSchema.index(
  { businessId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      idempotencyKey: { $type: 'string' },
    },
  }
);

export const LedgerTransactionModel: Model<LedgerTransactionDocument> =
  model<LedgerTransactionDocument>('LedgerTransaction', ledgerTransactionSchema);
