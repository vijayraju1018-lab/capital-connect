import {
  type AuthSessionPayload,
  type SafeUser,
  type SelfRegisterRole,
  type SessionItem,
} from '../types/auth';
import { apiRequest } from './client';

async function requestJson<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    accessToken?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }

  return apiRequest<T>(path, {
    method: options.method,
    body: options.body,
    accessToken: options.accessToken,
    signal: options.signal,
  });
}

export const authApi = {
  register(input: { email: string; fullName: string; password: string; role: SelfRegisterRole }) {
    return requestJson<{ user: SafeUser; message: string }>('/api/v1/auth/register', {
      method: 'POST',
      body: input,
    });
  },

  verifyEmail(token: string) {
    return requestJson<{ message: string }>('/api/v1/auth/verify-email', {
      method: 'POST',
      body: { token },
    });
  },

  resendVerification(email: string) {
    return requestJson<{ message: string }>('/api/v1/auth/resend-verification', {
      method: 'POST',
      body: { email },
    });
  },

  login(input: { email: string; password: string; deviceName?: string }) {
    return requestJson<AuthSessionPayload>('/api/v1/auth/login', {
      method: 'POST',
      body: input,
    });
  },

  refresh(signal?: AbortSignal) {
    return requestJson<AuthSessionPayload>('/api/v1/auth/refresh', {
      method: 'POST',
      signal,
    });
  },

  logout(accessToken: string) {
    return requestJson<{ message: string }>('/api/v1/auth/logout', {
      method: 'POST',
      accessToken,
    });
  },

  logoutAll(accessToken: string) {
    return requestJson<{ message: string; revokedCount: number }>('/api/v1/auth/logout-all', {
      method: 'POST',
      accessToken,
    });
  },

  forgotPassword(email: string) {
    return requestJson<{ message: string }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  },

  resetPassword(input: { token: string; newPassword: string }) {
    return requestJson<{ message: string }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: input,
    });
  },

  getMe(accessToken: string) {
    return requestJson<{ user: SafeUser; permissions: string[]; sessionId: string }>(
      '/api/v1/auth/me',
      { accessToken },
    );
  },

  getSessions(accessToken: string) {
    return requestJson<{ currentSessionId: string; sessions: SessionItem[] }>(
      '/api/v1/auth/sessions',
      { accessToken },
    );
  },

  revokeSession(accessToken: string, sessionId: string) {
    return requestJson<{ message: string; sessionId: string }>(
      `/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'DELETE',
        accessToken,
      },
    );
  },
};
