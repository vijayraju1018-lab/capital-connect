import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import {
  cancelFundingRequirement,
  changeFundingRequirementStatus,
  createFundingRequirement,
  getFundingRequirement,
  listFundingRequirements,
  submitFundingRequirement,
  updateDraftFundingRequirement,
} from '../services/funding-requirement.service';
import { objectIdSchema } from '../validators/business-owner.validators';
import {
  changeFundingRequirementStatusSchema,
  createFundingRequirementSchema,
  listFundingRequirementsQuerySchema,
  updateFundingRequirementSchema,
} from '../validators/funding-requirement.validators';

function parseId(value: string, field: string): string {
  const parsed = objectIdSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${field}`, 'INVALID_IDENTIFIER', { field });
  }
  return parsed.data;
}

function requireUser(req: Request) {
  if (!req.user) throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  return req.user;
}

export const createFundingRequirementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const businessId = parseId(req.params.businessId, 'businessId');
    const input = createFundingRequirementSchema.parse(req.body);
    const data = await createFundingRequirement(businessId, input, requireUser(req), req.requestId);
    sendSuccess(res, { statusCode: 201, message: 'Funding requirement created', data });
  }
);

export const updateFundingRequirementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const data = await updateDraftFundingRequirement({
      businessId: parseId(req.params.businessId, 'businessId'),
      requirementId: parseId(req.params.fundingRequirementId, 'fundingRequirementId'),
      updates: updateFundingRequirementSchema.parse(req.body),
      actor: requireUser(req),
      requestId: req.requestId,
    });
    sendSuccess(res, { message: 'Funding requirement draft updated', data });
  }
);

export const listFundingRequirementsHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const query = listFundingRequirementsQuerySchema.parse(req.query);
    const { items, total } = await listFundingRequirements(
      parseId(req.params.businessId, 'businessId'),
      query,
      requireUser(req)
    );
    sendPaginated(res, {
      message: 'Funding requirements retrieved',
      data: items,
      page: query.page,
      limit: query.limit,
      total,
    });
  }
);

export const getFundingRequirementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const data = await getFundingRequirement(
      parseId(req.params.businessId, 'businessId'),
      parseId(req.params.fundingRequirementId, 'fundingRequirementId'),
      requireUser(req)
    );
    sendSuccess(res, { message: 'Funding requirement retrieved', data });
  }
);

export const submitFundingRequirementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const data = await submitFundingRequirement({
      businessId: parseId(req.params.businessId, 'businessId'),
      requirementId: parseId(req.params.fundingRequirementId, 'fundingRequirementId'),
      actor: requireUser(req),
      requestId: req.requestId,
    });
    sendSuccess(res, { message: 'Funding requirement submitted', data });
  }
);

export const cancelFundingRequirementHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const data = await cancelFundingRequirement({
      businessId: parseId(req.params.businessId, 'businessId'),
      requirementId: parseId(req.params.fundingRequirementId, 'fundingRequirementId'),
      actor: requireUser(req),
      requestId: req.requestId,
    });
    sendSuccess(res, { message: 'Funding requirement cancelled', data });
  }
);

export const changeFundingRequirementStatusHandler = asyncHandler(
  async (req: Request, res: Response) => {
    const input = changeFundingRequirementStatusSchema.parse(req.body);
    const data = await changeFundingRequirementStatus({
      businessId: parseId(req.params.businessId, 'businessId'),
      requirementId: parseId(req.params.fundingRequirementId, 'fundingRequirementId'),
      status: input.status,
      note: input.note,
      actor: requireUser(req),
      requestId: req.requestId,
    });
    sendSuccess(res, { message: 'Funding requirement status updated', data });
  }
);
