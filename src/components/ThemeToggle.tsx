import React, { useEffect, useState } from 'react';
import { Sun, Moon, BookOpen } from 'lucide-react';

export type EvalniumThemeMode = 'light' | 'sepia' | 'dark';

const THEME_STORAGE_KEY = 'evalnium_theme_v1';

function readStoredTheme(): EvalniumThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'dark' || raw === 'sepia' || raw === 'light') return raw;
  } catch { /* ignore */ }
  return 'light';
}

function applyThemeToDom(mode: EvalniumThemeMode) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', mode);
}

export const ThemeToggle: React.FC = () => {
  const [mode, setMode] = useState<EvalniumThemeMode>(() => readStoredTheme());

  useEffect(() => {
    applyThemeToDom(mode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch { /* ignore */ }
  }, [mode]);

  const cycleMode = () => {
    setMode((prev) => (prev === 'light' ? 'sepia' : prev === 'sepia' ? 'dark' : 'light'));
  };

  const label = mode === 'light' ? 'Light' : mode === 'sepia' ? 'Sepia' : 'Dark';

  return (
    <button
      type="button"
      onClick={cycleMode}
      className="p-2 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold"
      title={`Reading Theme: ${label} (Click to switch Light / Sepia / Dark)`}
      aria-label={`Switch reading theme (current: ${label})`}
    >
      {mode === 'light' ? (
        <Sun className="w-4 h-4 text-amber-500" />
      ) : mode === 'sepia' ? (
        <BookOpen className="w-4 h-4 text-amber-700" />
      ) : (
        <Moon className="w-4 h-4 text-indigo-400" />
      )}
      <span className="hidden xl:inline">{label}</span>
    </button>
  );
};
