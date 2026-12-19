import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import {
  createFinancialAccount,
  deactivateFinancialAccount,
  getFinancialAccountWithBalance,
  listFinancialAccounts,
  updateFinancialAccount,
} from '../services/financial-account.service';
import {
  getFinancialSummary,
  getTrialBalance,
} from '../services/financial-summary.service';
import {
  createAdjustmentTransaction,
  createLedgerTransaction,
  getLedgerTransactionById,
  listLedgerTransactions,
  postDraftTransaction,
  recordExpenseTransaction,
  recordRevenueTransaction,
  reversePostedTransaction,
  updateDraftTransaction,
  voidDraftTransaction,
} from '../services/ledger.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  adjustTransactionSchema,
  createFinancialAccountSchema,
  createLedgerTransactionSchema,
  financialReportQuerySchema,
  listAccountsQuerySchema,
  listTransactionsQuerySchema,
  recordExpenseSchema,
  recordRevenueSchema,
  reverseTransactionSchema,
  updateDraftTransactionSchema,
  updateFinancialAccountSchema,
  voidTransactionSchema,
} from '../validators/financial.validators';

function parseParamObjectId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

export const createFinancialAccountHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = createFinancialAccountSchema.parse(req.body);
  const account = await createFinancialAccount(
    req.params.businessId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    statusCode: 201,
    message: 'Financial account created successfully',
    data: account,
  });
});

export const listFinancialAccountsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listAccountsQuerySchema.parse(req.query);
  const accounts = await listFinancialAccounts(req.params.businessId, query);

  sendSuccess(res, {
    message: 'Financial accounts retrieved successfully',
    data: accounts,
  });
});

export const getFinancialAccountHandler = asyncHandler(async (req: Request, res: Response) => {
  const accountId = parseParamObjectId(req.params.accountId, 'accountId');
  const data = await getFinancialAccountWithBalance(req.params.businessId, accountId);

  sendSuccess(res, {
    message: 'Financial account retrieved successfully',
    data,
  });
});

export const updateFinancialAccountHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const accountId = parseParamObjectId(req.params.accountId, 'accountId');
  const input = updateFinancialAccountSchema.parse(req.body);
  const account = await updateFinancialAccount(
    req.params.businessId,
    accountId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Financial account updated successfully',
    data: account,
  });
});

export const deactivateFinancialAccountHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const accountId = parseParamObjectId(req.params.accountId, 'accountId');
    const account = await deactivateFinancialAccount(
      req.params.businessId,
      accountId,
      req.user,
      req.requestId
    );

    sendSuccess(res, {
      message: 'Financial account deactivated successfully',
      data: account,
    });
  }
);

export const createLedgerTransactionHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const input = createLedgerTransactionSchema.parse(req.body);
    const tx = await createLedgerTransaction(
      req.params.businessId,
      input,
      req.user,
      req.requestId
    );

    sendSuccess(res, {
      statusCode: 201,
      message: 'Ledger transaction created successfully',
      data: tx,
    });
  }
);

export const recordRevenueHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = recordRevenueSchema.parse(req.body);
  const tx = await recordRevenueTransaction(
    req.params.businessId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    statusCode: 201,
    message: 'Revenue transaction recorded successfully',
    data: tx,
  });
});

export const recordExpenseHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = recordExpenseSchema.parse(req.body);
  const tx = await recordExpenseTransaction(
    req.params.businessId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    statusCode: 201,
    message: 'Expense transaction recorded successfully',
    data: tx,
  });
});

export const listLedgerTransactionsHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = listTransactionsQuerySchema.parse(req.query);
    const { items, total } = await listLedgerTransactions(req.params.businessId, query);

    sendPaginated(res, {
      message: 'Ledger transactions retrieved successfully',
      data: items,
      page: query.page,
      limit: query.limit,
      total,
    });
  }
);

export const getLedgerTransactionHandler = asyncHandler(async (req: Request, res: Response) => {
  const transactionId = parseParamObjectId(req.params.transactionId, 'transactionId');
  const tx = await getLedgerTransactionById(req.params.businessId, transactionId);

  sendSuccess(res, {
    message: 'Ledger transaction retrieved successfully',
    data: tx,
  });
});

export const updateDraftTransactionHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const transactionId = parseParamObjectId(req.params.transactionId, 'transactionId');
    const input = updateDraftTransactionSchema.parse(req.body);
    const tx = await updateDraftTransaction(
      req.params.businessId,
      transactionId,
      input,
      req.user,
      req.requestId
    );

    sendSuccess(res, {
      message: 'Draft ledger transaction updated successfully',
      data: tx,
    });
  }
);

export const postDraftTransactionHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const transactionId = parseParamObjectId(req.params.transactionId, 'transactionId');
  const tx = await postDraftTransaction(
    req.params.businessId,
    transactionId,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Ledger transaction posted successfully',
    data: tx,
  });
});

export const voidDraftTransactionHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const transactionId = parseParamObjectId(req.params.transactionId, 'transactionId');
  const input = voidTransactionSchema.parse(req.body);
  const tx = await voidDraftTransaction(
    req.params.businessId,
    transactionId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Draft ledger transaction voided successfully',
    data: tx,
  });
});

export const reversePostedTransactionHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const transactionId = parseParamObjectId(req.params.transactionId, 'transactionId');
    const input = reverseTransactionSchema.parse(req.body);
    const result = await reversePostedTransaction(
      req.params.businessId,
      transactionId,
      input,
      req.user,
      req.requestId
    );

    sendSuccess(res, {
      statusCode: 201,
      message: 'Posted ledger transaction reversed successfully',
      data: result,
    });
  }
);

export const adjustPostedTransactionHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const transactionId = parseParamObjectId(req.params.transactionId, 'transactionId');
    const input = adjustTransactionSchema.parse(req.body);
    const adjustment = await createAdjustmentTransaction(
      req.params.businessId,
      transactionId,
      input,
      req.user,
      req.requestId
    );

    sendSuccess(res, {
      statusCode: 201,
      message: 'Adjustment transaction posted successfully',
      data: adjustment,
    });
  }
);

export const getTrialBalanceHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = financialReportQuerySchema.parse(req.query);
  const trialBalance = await getTrialBalance(req.params.businessId, query);

  sendSuccess(res, {
    message: 'Trial balance computed successfully',
    data: trialBalance,
  });
});

export const getFinancialSummaryHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = financialReportQuerySchema.parse(req.query);
  const summary = await getFinancialSummary(req.params.businessId, query);

  sendSuccess(res, {
    message: 'Financial summary computed successfully',
    data: summary,
  });
});
