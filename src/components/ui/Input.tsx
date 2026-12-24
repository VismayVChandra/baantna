import type { ComponentPropsWithRef } from 'react';
import { cn } from '../../lib/utils';

export interface InputProps extends ComponentPropsWithRef<'input'> {
  invalid?: boolean;
}

export function Input({ className, invalid = false, ...props }: InputProps) {
  return (
    <input
      className={cn(
        'h-12 w-full rounded-md border bg-surface-2 px-3.5 text-base text-ink placeholder:text-ink-muted/70 transition-colors duration-150 focus:border-teal focus:bg-surface focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60',
        invalid ? 'border-danger/70 focus:border-danger' : 'border-border',
        className,
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}

export interface TextareaProps extends ComponentPropsWithRef<'textarea'> {
  invalid?: boolean;
}

export function Textarea({ className, invalid = false, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(
        'min-h-24 w-full rounded-md border bg-surface-2 px-3.5 py-3 text-base text-ink placeholder:text-ink-muted/70 transition-colors duration-150 focus:border-teal focus:bg-surface focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60',
        invalid ? 'border-danger/70 focus:border-danger' : 'border-border',
        className,
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}

export interface SelectProps extends ComponentPropsWithRef<'select'> {
  invalid?: boolean;
}

export function Select({ className, invalid = false, children, style, ...props }: SelectProps) {
  return (
    <select
      className={cn(
        'h-12 w-full appearance-none rounded-md border bg-surface-2 bg-[length:16px] bg-[right_0.9rem_center] bg-no-repeat px-3.5 pr-10 text-base text-ink transition-colors duration-150 focus:border-teal focus:bg-surface focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60',
        invalid ? 'border-danger/70 focus:border-danger' : 'border-border',
        className,
      )}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%235B6472' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 7.5 10 12.5 15 7.5'/%3E%3C/svg%3E\")",
        ...style,
      }}
      aria-invalid={invalid || undefined}
      {...props}
    >
      {children}
    </select>
  );
}
