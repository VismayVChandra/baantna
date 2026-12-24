import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Logo } from './Logo';

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return (
    <span role="status" className="inline-flex items-center">
      <LoaderCircle aria-hidden="true" className={cn('h-5 w-5 animate-spin text-teal', className)} />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/** Full-viewport loader used while the session or route chunk is resolving. */
export function FullPageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-bg px-6 text-center">
      <Logo size="lg" showWordmark={false} />
      <span role="status" aria-live="polite" className="flex items-center gap-2 text-sm text-ink-muted">
        <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin text-teal" />
        {label}
      </span>
    </div>
  );
}

/** Lightweight fallback for lazy route chunks. */
export function RouteFallback() {
  return (
    <div className="flex min-h-[60dvh] items-center justify-center bg-bg">
      <Spinner className="h-6 w-6" label="Loading page" />
    </div>
  );
}
