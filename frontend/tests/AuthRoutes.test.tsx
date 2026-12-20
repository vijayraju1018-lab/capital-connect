import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';

describe('Frontend Protected Routes, Role Navigation & Auth Workflows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('redirects unauthenticated users accessing protected portals to 401 Unauthorized page', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /401 — Authentication Required/i })).toBeVisible();
  });

  it('redirects authenticated CUSTOMER attempting /admin to 403 Forbidden page and hides admin nav', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <ThemeProvider>
          <AuthProvider
            skipInitialRefresh
            initialState={{
              status: 'authenticated',
              accessToken: 'fake-test-token',
              sessionId: 'sess-1',
              permissions: ['auth:profile:read:own', 'customer:public:browse'],
              user: {
                id: 'u-cust',
                email: 'customer@lbi.test',
                fullName: 'Customer User',
                role: 'CUSTOMER',
                status: 'ACTIVE',
                emailVerified: true,
                createdAt: '2026-12-18T00:00:00.000Z',
              },
            }}
          >
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /403 — Access Forbidden/i })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Admin Portal' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Customer Portal' })).toBeVisible();
  });

  it('redirects session_expired users to Login with session-expired banner', () => {
    render(
      <MemoryRouter initialEntries={['/owner']}>
        <ThemeProvider>
          <AuthProvider
            skipInitialRefresh
            initialState={{
              status: 'session_expired',
            }}
          >
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /Sign In to LBI/i })).toBeVisible();
    expect(screen.getByText(/Your session expired or was revoked/i)).toBeVisible();
    expect(screen.queryByText(/Verify email token/i)).toBeNull();
  });

  it('authenticates a Business Owner via login API, routes to /owner, and supports Sign Out', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              user: {
                id: 'u-owner',
                email: 'owner@lbi.test',
                fullName: 'Ramesh Owner',
                role: 'BUSINESS_OWNER',
                status: 'ACTIVE',
                emailVerified: true,
                createdAt: '2026-12-18T00:00:00.000Z',
              },
              permissions: ['auth:profile:read:own', 'business:workspace:read:own'],
              accessToken: 'jwt-access-owner',
              expiresInMs: 900000,
              sessionId: 'sess-owner',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'ok', data: { businesses: [] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'ok', data: { message: 'Signed out' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    render(
      <MemoryRouter initialEntries={['/login']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Email Address/i), 'owner@lbi.test');
    await user.type(screen.getByLabelText(/Password/i), 'StrongPassword#2026!');
    await user.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Business Owner Portal/i })).toBeVisible();
    });
    expect(screen.getByTestId('nav-role-badge')).toHaveTextContent('BUSINESS_OWNER');

    await user.click(screen.getByRole('button', { name: /Sign Out/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Sign In to LBI/i })).toBeVisible();
    });
  });

  it('submits non-enumerating forgot-password request and displays server message', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'ok',
          data: {
            message:
              'If an account with that email exists, password reset instructions have been sent.',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <MemoryRouter initialEntries={['/forgot-password']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/Email Address/i), 'unknown@lbi.test');
    await user.click(screen.getByRole('button', { name: /Request Password Reset/i }));

    await waitFor(() => {
      expect(screen.getByText(/If an account with that email exists/i)).toBeVisible();
    });
  });
});
