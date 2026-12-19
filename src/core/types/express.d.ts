import { AuthenticatedUser } from './auth-contract';
import { BusinessOwnershipContext } from './ownership-contract';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
    user?: AuthenticatedUser;
    businessContext?: BusinessOwnershipContext;
  }
}
