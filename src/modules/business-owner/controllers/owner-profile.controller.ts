import { Request, Response } from 'express';
import { BadRequestError, UnauthorizedError } from '../../../core/errors';
import { asyncHandler, sendSuccess } from '../../../core/utils';
import {
  addAuthorizedRepresentative,
  getOwnerProfile,
  removeAuthorizedRepresentative,
  updateAuthorizedRepresentative,
  upsertOwnerProfile,
} from '../services/owner-profile.service';
import {
  addAuthorizedRepresentativeSchema,
  objectIdSchema,
  updateAuthorizedRepresentativeSchema,
  upsertOwnerProfileSchema,
} from '../validators/business-owner.validators';

export const getOwnerProfileHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const data = await getOwnerProfile(req.user.userId);
  sendSuccess(res, {
    message: 'Business owner profile retrieved successfully',
    data,
  });
});

export const upsertOwnerProfileHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = upsertOwnerProfileSchema.parse(req.body);
  const profile = await upsertOwnerProfile(req.user.userId, input, req.user, req.requestId);

  sendSuccess(res, {
    message: 'Business owner profile saved successfully',
    data: profile,
  });
});

export const addRepresentativeHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const input = addAuthorizedRepresentativeSchema.parse(req.body);
  const profile = await addAuthorizedRepresentative(
    req.user.userId,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    statusCode: 201,
    message: 'Authorized representative added successfully',
    data: profile,
  });
});

export const updateRepresentativeHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const repIdParsed = objectIdSchema.safeParse(req.params.representativeId);
  if (!repIdParsed.success) {
    throw new BadRequestError('Invalid representative identifier', 'INVALID_IDENTIFIER', {
      field: 'representativeId',
    });
  }

  const input = updateAuthorizedRepresentativeSchema.parse(req.body);
  const profile = await updateAuthorizedRepresentative(
    req.user.userId,
    repIdParsed.data,
    input,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Authorized representative updated successfully',
    data: profile,
  });
});

export const removeRepresentativeHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
  }

  const repIdParsed = objectIdSchema.safeParse(req.params.representativeId);
  if (!repIdParsed.success) {
    throw new BadRequestError('Invalid representative identifier', 'INVALID_IDENTIFIER', {
      field: 'representativeId',
    });
  }

  const profile = await removeAuthorizedRepresentative(
    req.user.userId,
    repIdParsed.data,
    req.user,
    req.requestId
  );

  sendSuccess(res, {
    message: 'Authorized representative removed successfully',
    data: profile,
  });
});
