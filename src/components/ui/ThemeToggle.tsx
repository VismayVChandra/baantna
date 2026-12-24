import { Monitor, Moon, Sun } from 'lucide-react';
import { useSyncedTheme } from '../../app/useSyncedTheme';
import type { ThemePreference } from '../../types/domain';
import { cn } from '../../lib/utils';

const NEXT: Record<ThemePreference, ThemePreference> = {
  light: 'dark',
  dark: 'system',
  system: 'light',
};

const META: Record<ThemePreference, { label: string; Icon: typeof Sun }> = {
  light: { label: 'Light', Icon: Sun },
  dark: { label: 'Dark', Icon: Moon },
  system: { label: 'System', Icon: Monitor },
};

/**
 * Compact 44px button that cycles Light → Dark → System.
 * Signed-in users have the choice saved to their profile automatically.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { preference, setPreference } = useSyncedTheme();
  const { label, Icon } = META[preference];
  const next = NEXT[preference];

  return (
    <button
      type="button"
      onClick={() => setPreference(next)}
      title={`Theme: ${label}. Switch to ${META[next].label}.`}
      aria-label={`Theme: ${label}. Switch to ${META[next].label}.`}
      className={cn(
        'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
        className,
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}
