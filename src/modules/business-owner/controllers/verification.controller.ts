import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import {
  adminUpdateBusinessVerification,
  adminVerifyDocument,
  getVerificationStatus,
  submitForVerification,
} from '../services/verification.service';
import {
  adminVerifyBusinessSchema,
  adminVerifyDocumentSchema,
  objectIdSchema,
} from '../validators/business-owner.validators';

export const getVerificationStatusHandler = asyncHandler(async (req: Request, res: Response) => {
  const overview = await getVerificationStatus(req.params.businessId);
  sendSuccess(res, {
    message: 'Verification status retrieved successfully',
    data: overview,
  });
});

export const submitForVerificationHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const business = await submitForVerification(
    req.params.businessId,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Business submitted for verification successfully',
    data: {
      businessId: business._id.toString(),
      verificationStatus: business.verificationStatus,
      verification: business.verification,
    },
  });
});

export const adminReviewBusinessHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const businessIdParsed = objectIdSchema.safeParse(req.params.businessId);
  if (!businessIdParsed.success) {
    throw new BadRequestError('Invalid business identifier', 'INVALID_IDENTIFIER', {
      field: 'businessId',
    });
  }

  const input = adminVerifyBusinessSchema.parse(req.body);
  const business = await adminUpdateBusinessVerification(
    businessIdParsed.data,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Business verification status updated successfully',
    data: {
      businessId: business._id.toString(),
      verificationStatus: business.verificationStatus,
      verification: business.verification,
    },
  });
});

export const adminVerifyDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const businessIdParsed = objectIdSchema.safeParse(req.params.businessId);
  if (!businessIdParsed.success) {
    throw new BadRequestError('Invalid business identifier', 'INVALID_IDENTIFIER', {
      field: 'businessId',
    });
  }

  const documentIdParsed = objectIdSchema.safeParse(req.params.documentId);
  if (!documentIdParsed.success) {
    throw new BadRequestError('Invalid document identifier', 'INVALID_IDENTIFIER', {
      field: 'documentId',
    });
  }

  const input = adminVerifyDocumentSchema.parse(req.body);
  const document = await adminVerifyDocument(
    businessIdParsed.data,
    documentIdParsed.data,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Document verification status updated successfully',
    data: document,
  });
});
