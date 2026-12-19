import { Request, Response } from 'express';
import { UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendPaginated, sendSuccess } from '../../../core/utils';
import { listBusinessAuditLogs } from '../services/audit-log.service';
import {
  getBusinessWithReadiness,
  listOwnerBusinesses,
  registerBusiness,
  updateBusiness,
} from '../services/business.service';
import {
  listBusinessesQuerySchema,
  paginationQuerySchema,
  registerBusinessSchema,
  updateBusinessSchema,
} from '../validators/business-owner.validators';

export const registerBusinessHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = registerBusinessSchema.parse(req.body);
  const result = await registerBusiness(req.user.userId, input, req.user, req.requestId);

  sendSuccess(res, {
    statusCode: 201,
    message: 'Business registered successfully',
    data: result,
  });
});

export const listMyBusinessesHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const query = listBusinessesQuerySchema.parse(req.query);
  const { items, total } = await listOwnerBusinesses(req.user.userId, query);

  sendPaginated(res, {
    message: 'Businesses retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});

export const getBusinessByIdHandler = asyncHandler(async (req: Request, res: Response) => {
  const result = await getBusinessWithReadiness(req.params.businessId);

  sendSuccess(res, {
    message: 'Business details retrieved successfully',
    data: result,
  });
});

export const updateBusinessHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = updateBusinessSchema.parse(req.body);
  const result = await updateBusiness(
    req.params.businessId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Business updated successfully',
    data: result,
  });
});

export const getBusinessCompletionHandler = asyncHandler(async (req: Request, res: Response) => {
  const { readiness } = await getBusinessWithReadiness(req.params.businessId);

  sendSuccess(res, {
    message: 'Business profile completion summary retrieved successfully',
    data: readiness,
  });
});

export const getBusinessAuditLogsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = paginationQuerySchema.parse(req.query);
  const { items, total } = await listBusinessAuditLogs(req.params.businessId, query);

  sendPaginated(res, {
    message: 'Business audit history retrieved successfully',
    data: items,
    page: query.page,
    limit: query.limit,
    total,
  });
});
