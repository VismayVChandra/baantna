import { cn } from '../../lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'subtle' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

const base =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:cursor-not-allowed aria-disabled:opacity-55';

const variants: Record<ButtonVariant, string> = {
  // Light mode uses the darker --primary-strong so white labels clear WCAG AA (5.2:1).
  primary: 'bg-primary-strong text-primary-ink shadow-sm hover:bg-primary-strong-hover',
  secondary: 'border border-border bg-surface text-ink hover:bg-surface-2',
  outline: 'border border-primary-strong/40 bg-transparent text-primary-strong hover:bg-primary-soft',
  ghost: 'bg-transparent text-ink hover:bg-surface-2',
  subtle: 'bg-primary-soft text-primary-strong hover:bg-primary-soft/70',
  danger: 'border border-danger/25 bg-danger-soft text-danger-ink hover:bg-danger/15',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-11 px-3.5 text-sm',
  md: 'h-12 px-5 text-[15px]',
  lg: 'h-13 px-6 text-base',
  icon: 'h-11 w-11',
};

export function buttonVariants(options: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
} = {}): string {
  const { variant = 'primary', size = 'md', fullWidth = false, className } = options;
  return cn(base, variants[variant], sizes[size], fullWidth && 'w-full', className);
}
