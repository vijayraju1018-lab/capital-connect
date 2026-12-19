import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';

describe('Frontend Baseline Home & Theme Persistence', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('renders LBI home, toggles Midnight Crisis <-> Barely Working theme, and shows live health payload', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'ok',
          service: 'lbi-backend',
          phase: 'phase-1-auth-rbac',
          environment: 'test',
          targetDatabase: 'lbi_test',
          databaseConnection: 'connected',
          uptimeSeconds: 1.2,
          timestamp: '2026-12-18T00:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: /LBI — Local Business Investor/i })).toBeVisible();

    await waitFor(() => {
      expect(screen.getByText(/API Reachable \(OK\)/i)).toBeVisible();
    });
    expect(screen.getByText('phase-1-auth-rbac')).toBeVisible();

    const themeBtn = screen.getByRole('button', { name: /Theme: Midnight Crisis/i });
    fireEvent.click(themeBtn);
    expect(screen.getByRole('button', { name: /Theme: Barely Working/i })).toBeVisible();
    expect(document.documentElement.getAttribute('data-theme')).toBe('barely-working');
    expect(window.localStorage.getItem('lbi_theme')).toBe('barely-working');
  });

  it('displays an honest unreachable state when backend health fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network offline'));

    render(
      <MemoryRouter initialEntries={['/']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Backend Unreachable/i)).toBeVisible();
    });
    expect(screen.getByText(/Network offline/i)).toBeVisible();
  });
});
