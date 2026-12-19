import { Request, Response } from 'express';
import { BadRequestError, ForbiddenError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import { CentralRiskAssessmentAdapter } from '../ai/central-risk-adapter.interface';
import { requestCentralFinancialRiskAssessment } from '../services/business-risk-integration.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import { businessRiskAssessmentRequestSchema } from '../validators/business-risk.validators';

export function createBusinessRiskAssessmentHandler(
  adapter?: CentralRiskAssessmentAdapter
) {
  return asyncHandler(async (req: Request, res: Response) => {
    if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
    const businessId = objectIdSchema.safeParse(req.params.businessId);
    if (!businessId.success) {
      throw new BadRequestError('Invalid business identifier', 'INVALID_IDENTIFIER', {
        field: 'businessId',
      });
    }
    if (!req.businessContext) {
      throw new ForbiddenError('Business access must be verified before risk assessment', 'FORBIDDEN');
    }
    const query = businessRiskAssessmentRequestSchema.parse(req.body ?? {});
    const data = await requestCentralFinancialRiskAssessment({
      businessId: businessId.data,
      actor: req.user,
      authorizedOwnerId: req.businessContext.ownerUserId,
      authorizedAccessRole: req.businessContext.accessRole,
      query,
      adapter,
      requestId: req.requestId,
    });
    sendSuccess(res, {
      message: 'Central financial risk assessment completed',
      data,
    });
  });
}
