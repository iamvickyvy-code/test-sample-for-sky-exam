import React from 'react';
import { Moon, Sun, Zap } from 'lucide-react';
import type { ThemeMode } from '../types';

interface ThemeSwitcherProps {
  theme: ThemeMode;
  onChange: (theme: ThemeMode) => void;
  variant?: 'compact' | 'full';
}

const OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  shortLabel: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'cyber',
    label: 'Cyber Aviation',
    shortLabel: 'Cyber',
    desc: 'Deep black, neon cyan & electric yellow',
    icon: Zap,
  },
  {
    id: 'dark',
    label: 'Dark Mode',
    shortLabel: 'Dark',
    desc: 'Low-glare cockpit slate',
    icon: Moon,
  },
  {
    id: 'light',
    label: 'Light Mode',
    shortLabel: 'Light',
    desc: 'High-contrast technical daylight',
    icon: Sun,
  },
];

export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({
  theme,
  onChange,
  variant = 'compact',
}) => {
  if (variant === 'full') {
    return (
      <div className="grid gap-2.5 sm:grid-cols-3">
        {OPTIONS.map((opt) => {
          const active = theme === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              aria-pressed={active}
              className={`flex flex-col items-start rounded-lg border p-3.5 text-left transition-all cursor-pointer ${
                active
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] shadow-[var(--glow-accent)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <opt.icon
                  className={`h-4 w-4 ${
                    active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                />
                {active && (
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                    Active
                  </span>
                )}
              </div>
              <span className="mt-2 text-xs font-bold text-[var(--text-primary)]">
                {opt.label}
              </span>
              <span className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                {opt.desc}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Theme selection"
      className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5"
    >
      {OPTIONS.map((opt) => {
        const active = theme === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            aria-pressed={active}
            title={opt.label}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-[var(--accent-primary)] text-[var(--accent-primary-ink)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <opt.icon className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">{opt.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
};
