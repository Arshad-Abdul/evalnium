import React, { useEffect, useState } from 'react';
import { Sun, Moon, BookOpen, Terminal } from 'lucide-react';

export type EvalniumThemeMode = 'light' | 'sepia' | 'dark' | 'retro';

const THEME_STORAGE_KEY = 'evalnium_theme_v1';

export function readStoredTheme(): EvalniumThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'sepia' || raw === 'light' || raw === 'retro') return raw;
  } catch { /* ignore */ }
  return 'light';
}

export function setEvalniumTheme(mode: EvalniumThemeMode) {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', mode);
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('evalnium:theme-change', { detail: mode }));
  }
}

export const ThemeToggle: React.FC = () => {
  const [mode, setMode] = useState<EvalniumThemeMode>(() => readStoredTheme());

  useEffect(() => {
    setEvalniumTheme(mode);
  }, [mode]);

  useEffect(() => {
    const onExternal = (evt: Event) => {
      const next = (evt as CustomEvent<EvalniumThemeMode>).detail;
      if (next && next !== mode) setMode(next);
    };
    window.addEventListener('evalnium:theme-change', onExternal);
    return () => window.removeEventListener('evalnium:theme-change', onExternal);
  }, [mode]);

  const cycleMode = () => {
    setMode((prev) =>
      prev === 'light' ? 'sepia' : prev === 'sepia' ? 'dark' : prev === 'dark' ? 'retro' : 'light'
    );
  };

  const label = mode === 'light' ? 'Light' : mode === 'sepia' ? 'Sepia' : mode === 'dark' ? 'Dark' : 'No-AI Retro';

  return (
    <button
      type="button"
      onClick={cycleMode}
      className="p-2 2xl:px-2.5 2xl:py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 whitespace-nowrap"
      title={`Reading Theme: ${label} (Click to switch Light / Sepia / Dark / No-AI Retro)`}
      aria-label={`Switch reading theme (current: ${label})`}
    >
      {mode === 'light' ? (
        <Sun className="w-4 h-4 text-amber-500" />
      ) : mode === 'sepia' ? (
        <BookOpen className="w-4 h-4 text-amber-700" />
      ) : mode === 'dark' ? (
        <Moon className="w-4 h-4 text-indigo-400" />
      ) : (
        <Terminal className="w-4 h-4 text-slate-900" />
      )}
      <span className="hidden 2xl:inline">{label}</span>
    </button>
  );
};
