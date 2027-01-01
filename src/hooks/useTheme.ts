import { useEffect, useState } from 'react';
import { db, DEFAULT_SETTINGS, ensureSettings, type ThemePreference } from '../db/database';

function applyThemeToDom(theme: ThemePreference) {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0f172a' : '#4f46e5');
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem('trackflow-theme');
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore
    }
    return 'system';
  });

  useEffect(() => {
    let mounted = true;
    ensureSettings().then((settings) => {
      if (!mounted) return;
      setThemeState(settings.theme);
      applyThemeToDom(settings.theme);
      try {
        localStorage.setItem('trackflow-theme', settings.theme);
      } catch {
        // ignore
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    applyThemeToDom(theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (theme === 'system') applyThemeToDom('system');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);

  const setTheme = async (next: ThemePreference) => {
    setThemeState(next);
    applyThemeToDom(next);
    try {
      localStorage.setItem('trackflow-theme', next);
    } catch {
      // ignore
    }
    const existing = (await db.settings.get('app-settings')) ?? DEFAULT_SETTINGS;
    await db.settings.put({ ...existing, theme: next, updatedAt: new Date().toISOString() });
  };

  const toggleQuickTheme = () => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    void setTheme(isCurrentlyDark ? 'light' : 'dark');
  };

  return { theme, setTheme, toggleQuickTheme };
}
