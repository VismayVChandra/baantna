import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

type FieldAria = { 'aria-describedby'?: string; 'aria-invalid'?: true };

export interface FieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  className?: string;
  children: ReactNode | ((aria: FieldAria) => ReactNode);
}

/** Label + control + inline hint/error, wiring `aria-describedby` and `aria-invalid`. */
export function Field({ id, label, error, hint, optional = false, className, children }: FieldProps) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const aria: FieldAria = { 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined };

  return (
    <div className={cn('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {optional && <span className="text-xs text-ink-muted">Optional</span>}
      </div>
      {typeof children === 'function' ? children(aria) : children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-sm text-danger-ink">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs leading-relaxed text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
