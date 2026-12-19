import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { authApi } from '../api/authApi';
import { ApiRequestError, type AuthSessionPayload, type Role, type SafeUser } from '../types/auth';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'session_expired';

interface AuthState {
  status: AuthStatus;
  user: SafeUser | null;
  permissions: string[];
  accessToken: string | null;
  sessionId: string | null;
}

interface AuthContextValue extends AuthState {
  login: (input: { email: string; password: string; deviceName?: string }) => Promise<SafeUser>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshSession: () => Promise<boolean>;
  markSessionExpired: () => void;
  hasPermission: (permission: string) => boolean;
  hasRole: (roles: readonly Role[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Deduplicates concurrent initial refresh calls (e.g. React 19 StrictMode double-effect)
// so single-use refresh token rotation never races with itself on page reload.
let inFlightInitialRefresh: Promise<AuthSessionPayload> | null = null;

function getSharedInitialRefresh(): Promise<AuthSessionPayload> {
  if (!inFlightInitialRefresh) {
    inFlightInitialRefresh = authApi.refresh().finally(() => {
      setTimeout(() => {
        inFlightInitialRefresh = null;
      }, 250);
    });
  }
  return inFlightInitialRefresh;
}

export interface AuthProviderProps {
  children: ReactNode;
  initialState?: Partial<AuthState>;
  skipInitialRefresh?: boolean;
}

export function AuthProvider({
  children,
  initialState,
  skipInitialRefresh = false,
}: AuthProviderProps) {
  const [state, setState] = useState<AuthState>({
    status: initialState?.status ?? (skipInitialRefresh ? 'unauthenticated' : 'loading'),
    user: initialState?.user ?? null,
    permissions: initialState?.permissions ?? [],
    accessToken: initialState?.accessToken ?? null,
    sessionId: initialState?.sessionId ?? null,
  });

  const applySession = useCallback((payload: AuthSessionPayload) => {
    setState({
      status: 'authenticated',
      user: payload.user,
      permissions: payload.permissions,
      accessToken: payload.accessToken,
      sessionId: payload.sessionId,
    });
  }, []);

  const clearAuth = useCallback((nextStatus: 'unauthenticated' | 'session_expired') => {
    setState({
      status: nextStatus,
      user: null,
      permissions: [],
      accessToken: null,
      sessionId: null,
    });
  }, []);

  const refreshSession = useCallback(async (): Promise<boolean> => {
    try {
      const payload = await authApi.refresh();
      applySession(payload);
      return true;
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        (err.code === 'AUTH_SESSION_EXPIRED' ||
          err.code === 'AUTH_REFRESH_EXPIRED' ||
          err.code === 'AUTH_REFRESH_REUSE_DETECTED' ||
          err.code === 'AUTH_TOKEN_REVOKED' ||
          err.code === 'TOKEN_EXPIRED' ||
          err.code === 'INVALID_TOKEN')
      ) {
        clearAuth('session_expired');
      } else {
        clearAuth('unauthenticated');
      }
      return false;
    }
  }, [applySession, clearAuth]);

  useEffect(() => {
    if (skipInitialRefresh || initialState?.status) {
      return;
    }
    let active = true;
    getSharedInitialRefresh()
      .then((payload) => {
        if (active) applySession(payload);
      })
      .catch(() => {
        if (active) clearAuth('unauthenticated');
      });
    return () => {
      active = false;
    };
  }, [applySession, clearAuth, initialState?.status, skipInitialRefresh]);

  const login = useCallback(
    async (input: { email: string; password: string; deviceName?: string }): Promise<SafeUser> => {
      const payload = await authApi.login(input);
      applySession(payload);
      return payload.user;
    },
    [applySession],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      if (state.accessToken) {
        await authApi.logout(state.accessToken);
      }
    } finally {
      clearAuth('unauthenticated');
    }
  }, [clearAuth, state.accessToken]);

  const logoutAll = useCallback(async (): Promise<void> => {
    try {
      if (state.accessToken) {
        await authApi.logoutAll(state.accessToken);
      }
    } finally {
      clearAuth('unauthenticated');
    }
  }, [clearAuth, state.accessToken]);

  const markSessionExpired = useCallback(() => {
    clearAuth('session_expired');
  }, [clearAuth]);

  const hasPermission = useCallback(
    (permission: string) => state.permissions.includes(permission),
    [state.permissions],
  );

  const hasRole = useCallback(
    (roles: readonly Role[]) => (state.user ? roles.includes(state.user.role) : false),
    [state.user],
  );

  return (
    <AuthContext.Provider
      value={{
        ...state,
        login,
        logout,
        logoutAll,
        refreshSession,
        markSessionExpired,
        hasPermission,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function getDefaultPortalPath(role: Role): string {
  switch (role) {
    case 'SUPER_ADMIN':
    case 'ADMIN':
    case 'BUSINESS_VERIFIER':
    case 'INVESTOR_VERIFIER':
    case 'COMPLIANCE_REVIEWER':
    case 'SUPPORT_ADMIN':
      return '/admin';
    case 'BUSINESS_OWNER':
      return '/owner';
    case 'INVESTOR':
      return '/investor';
    case 'CUSTOMER':
      return '/customer';
  }
}
