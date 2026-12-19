export const ADMIN_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'BUSINESS_VERIFIER',
  'INVESTOR_VERIFIER',
  'COMPLIANCE_REVIEWER',
  'SUPPORT_ADMIN',
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export type Role = AdminRole | 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER';

export function isAdminRole(role: Role): role is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(role);
}

export type SelfRegisterRole = 'BUSINESS_OWNER' | 'INVESTOR' | 'CUSTOMER';

export type AccountStatus =
  'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'LOCKED' | 'DISABLED' | 'DELETED';

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  customPermissions?: string[];
  status: AccountStatus;
  emailVerified: boolean;
  lastLoginAt?: string;
  createdAt: string;
}

export interface AuthSessionPayload {
  user: SafeUser;
  permissions: string[];
  accessToken: string;
  expiresInMs: number;
  sessionId: string;
}

export interface SessionItem {
  id: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  status: 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'COMPROMISED';
  lastUsedAt: string;
  expiresAt: string;
  createdAt: string;
}

export interface ApiErrorBody {
  status: 'error';
  code: string;
  message: string;
  details?: Array<{ path: string; message: string }>;
  requestId?: string;
}

export class ApiRequestError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Array<{ path: string; message: string }>;

  constructor(statusCode: number, body: Partial<ApiErrorBody>) {
    super(body.message ?? `Request failed with HTTP ${statusCode}`);
    this.name = 'ApiRequestError';
    this.statusCode = statusCode;
    this.code = body.code ?? 'REQUEST_FAILED';
    this.details = body.details;
  }
}
