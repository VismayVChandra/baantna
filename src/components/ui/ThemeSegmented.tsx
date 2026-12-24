import { Monitor, Moon, Sun } from 'lucide-react';
import type { ThemePreference } from '../../types/domain';
import { cn } from '../../lib/utils';

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
];

export interface ThemeSegmentedProps {
  value: ThemePreference;
  onChange: (next: ThemePreference) => void;
  disabled?: boolean;
  className?: string;
}

export function ThemeSegmented({ value, onChange, disabled = false, className }: ThemeSegmentedProps) {
  return (
    <div
      role="group"
      aria-label="Colour theme"
      className={cn('inline-flex w-full max-w-sm rounded-md border border-border bg-surface-2 p-1', className)}
    >
      {OPTIONS.map(({ value: option, label, Icon }) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-sm px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60',
              active ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:text-ink',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
