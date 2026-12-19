import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import {
  getOwnerInvestorDisclosure,
  updateInvestorDocumentDisclosure,
  updateOwnerInvestorDisclosure,
} from '../services/investor-integration.service';
import {
  updateInvestorDisclosureSchema,
  updateInvestorDocumentDisclosureSchema,
} from '../validators/investor-integration.validators';
import { objectIdSchema } from '../validators/business-owner.validators';

export const getInvestorDisclosureHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const data = await getOwnerInvestorDisclosure(req.params.businessId, req.user);
    sendSuccess(res, {
      message: 'Investor disclosure settings retrieved successfully',
      data,
    });
  }
);

export const updateInvestorDisclosureHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const updates = updateInvestorDisclosureSchema.parse(req.body);
    const data = await updateOwnerInvestorDisclosure({
      businessId: req.params.businessId,
      actor: req.user,
      updates,
      requestId: req.requestId,
    });

    sendSuccess(res, {
      message: 'Investor disclosure settings updated successfully',
      data,
    });
  }
);

export const updateInvestorDocumentDisclosureHandler = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    }

    const documentId = objectIdSchema.safeParse(req.params.documentId);
    if (!documentId.success) {
      throw new BadRequestError('Invalid document identifier', 'INVALID_IDENTIFIER', {
        field: 'documentId',
      });
    }

    const input = updateInvestorDocumentDisclosureSchema.parse(req.body);
    const data = await updateInvestorDocumentDisclosure({
      businessId: req.params.businessId,
      documentId: documentId.data,
      approved: input.approved,
      actor: req.user,
      requestId: req.requestId,
    });

    sendSuccess(res, {
      message: 'Investor document disclosure updated successfully',
      data,
    });
  }
);
