import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type LbiTheme = 'midnight-crisis' | 'barely-working';

const THEME_STORAGE_KEY = 'lbi_theme';

interface ThemeContextValue {
  theme: LbiTheme;
  toggleTheme: () => void;
  setTheme: (next: LbiTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): LbiTheme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'midnight-crisis' || stored === 'barely-working') {
      return stored;
    }
  } catch {
    // Ignore storage unavailability
  }
  return 'midnight-crisis';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<LbiTheme>(readInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage unavailability
    }
  }, [theme]);

  const setTheme = (next: LbiTheme) => setThemeState(next);
  const toggleTheme = () =>
    setThemeState((prev) => (prev === 'midnight-crisis' ? 'barely-working' : 'midnight-crisis'));

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
