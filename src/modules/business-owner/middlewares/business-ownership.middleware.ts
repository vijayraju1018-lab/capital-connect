import { RequestHandler } from 'express';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../../core/errors';
import { RepresentativePermission } from '../constants/business.constants';
import { BusinessModel, BusinessOwnerProfileModel } from '../models';
import { objectIdSchema } from '../validators/business-owner.validators';

export interface BusinessAccessOptions {
  allowAdmin?: boolean;
  primaryOwnerOnly?: boolean;
  requiredRepPermission?: RepresentativePermission;
}

/**
 * Enforces that the authenticated user owns the target business, is an active authorized
 * representative with the required permission, or is an administrator (when allowAdmin=true).
 */
export function requireBusinessAccess(options: BusinessAccessOptions = {}): RequestHandler {
  const { allowAdmin = false, primaryOwnerOnly = false, requiredRepPermission } = options;

  return async (req, _res, next) => {
    try {
      const user = req.user;
      if (!user) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }

      const { businessId } = req.params;
      const parsedId = objectIdSchema.safeParse(businessId);
      if (!parsedId.success) {
        throw new BadRequestError('Invalid business identifier', 'INVALID_IDENTIFIER', {
          field: 'businessId',
        });
      }

      const business = await BusinessModel.findOne({ _id: parsedId.data, isActive: true });
      if (!business) {
        throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
      }

      if (primaryOwnerOnly) {
        if (business.ownerId !== user.userId) {
          throw new ForbiddenError(
            'Only the primary business owner can change investor disclosures',
            'PRIMARY_OWNER_REQUIRED'
          );
        }

        req.businessContext = {
          businessId: business._id.toString(),
          ownerUserId: business.ownerId,
          accessRole: 'primary_owner',
          isPrimaryOwner: true,
        };
        next();
        return;
      }

      const isAdminRole = user.role === 'admin' || user.role === 'super_admin';
      if (allowAdmin && isAdminRole) {
        req.businessContext = {
          businessId: business._id.toString(),
          ownerUserId: business.ownerId,
          accessRole: 'primary_owner',
          isPrimaryOwner: false,
        };
        next();
        return;
      }

      if (business.ownerId === user.userId) {
        req.businessContext = {
          businessId: business._id.toString(),
          ownerUserId: business.ownerId,
          accessRole: 'primary_owner',
          isPrimaryOwner: true,
        };
        next();
        return;
      }

      const ownerProfile = await BusinessOwnerProfileModel.findOne({
        ownerId: business.ownerId,
        authorizedRepresentatives: {
          $elemMatch: {
            userId: user.userId,
            isActive: true,
          },
        },
      });

      if (ownerProfile) {
        const rep = ownerProfile.authorizedRepresentatives.find(
          (item) => item.userId === user.userId && item.isActive
        );

        if (
          rep &&
          (!requiredRepPermission || rep.permissions.includes(requiredRepPermission))
        ) {
          req.businessContext = {
            businessId: business._id.toString(),
            ownerUserId: business.ownerId,
            accessRole: 'authorized_representative',
            isPrimaryOwner: false,
          };
          next();
          return;
        }
      }

      throw new ForbiddenError(
        'You do not have permission to access this business',
        'CROSS_BUSINESS_ACCESS_DENIED'
      );
    } catch (err) {
      next(err);
    }
  };
}
