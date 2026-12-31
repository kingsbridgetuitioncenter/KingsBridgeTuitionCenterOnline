import React from 'react';
import {Moon, Sun} from 'lucide-react';
import {useTheme} from '../lib/theme';

interface ThemeToggleProps {
  showLabel?: boolean;
  className?: string;
}

export function ThemeToggle({showLabel = false, className = ''}: ThemeToggleProps) {
  const {isDark, toggleTheme} = useTheme();
  const shortLabel = isDark ? 'Light' : 'Dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={isDark}
      className={`inline-flex items-center justify-center gap-1.5 ${
        showLabel ? 'px-2.5 py-1.5 sm:py-2' : 'p-1.5 sm:p-2 lg:px-2.5 lg:py-2'
      } text-xs font-semibold text-kb-ink border border-kb-border bg-kb-surface rounded-md hover:bg-kb-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kb-emerald-border ${className}`}
    >
      {isDark ? <Sun className="w-4 h-4 shrink-0 text-kb-brass-text" /> : <Moon className="w-4 h-4 shrink-0 text-kb-muted" />}
      <span className={showLabel ? 'inline' : 'hidden lg:inline'}>{showLabel ? `${shortLabel} mode` : shortLabel}</span>
    </button>
  );
}
