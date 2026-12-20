import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { I18nProvider } from '../src/app/I18nProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';
import { masterAiApi } from '../src/api/masterAiApi';

describe('Centralized multilingual interface', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('switches visible navigation and auth text between English, Telugu, and Hindi without reload', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          service: 'lbi-backend',
          phase: 'test',
          environment: 'test',
          targetDatabase: 'lbi_test',
          databaseConnection: 'connected',
          uptimeSeconds: 1,
          timestamp: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    render(
      <MemoryRouter initialEntries={['/login']}>
        <I18nProvider>
          <ThemeProvider>
            <AuthProvider skipInitialRefresh>
              <App />
            </AuthProvider>
          </ThemeProvider>
        </I18nProvider>
      </MemoryRouter>,
    );

    const languageSelect = screen.getByRole('combobox', { name: 'Language' });
    const originalPath = window.location.pathname;

    await user.selectOptions(languageSelect, 'te');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'ముఖ్య పేజీ' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'LBIలో సైన్ ఇన్ చేయండి' })).toBeVisible();
      expect(window.localStorage.getItem('lbi_language')).toBe('te');
      expect(document.documentElement.lang).toBe('te');
    });

    await user.selectOptions(screen.getByRole('combobox'), 'hi');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'मुखपृष्ठ' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'LBI में साइन इन करें' })).toBeVisible();
      expect(window.localStorage.getItem('lbi_language')).toBe('hi');
      expect(document.documentElement.lang).toBe('hi');
    });
    await user.click(screen.getByRole('link', { name: 'मुखपृष्ठ' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'व्यवसाय मालिक पोर्टल' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'निवेशक पोर्टल' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'प्रशासक पोर्टल' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'ग्राहक पोर्टल' })).toBeVisible();
    });
    expect(window.location.pathname).toBe(originalPath);
  });

  it('sends the selected language to the Master AI message API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await masterAiApi.sendConversationMessage('access-token', 'conversation-1', {
      query: 'Summarize the business',
      language: 'te',
    });

    const request = fetchSpy.mock.calls[0];
    expect(request?.[1]?.headers).toMatchObject({ 'Accept-Language': 'te' });
  });
});
