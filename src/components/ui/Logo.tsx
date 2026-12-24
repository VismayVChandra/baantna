import { cn } from '../../lib/utils';

export interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  className?: string;
}

const MARK_SIZES = { sm: 'h-8 w-8', md: 'h-9 w-9', lg: 'h-11 w-11' } as const;
const WORD_SIZES = { sm: 'text-lg', md: 'text-xl', lg: 'text-2xl' } as const;

/** Baantna brand mark: a circle divided into shares, on a deep-ink tile. */
export function Logo({ size = 'md', showWordmark = true, className }: LogoProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 64 64" className={MARK_SIZES[size]} aria-hidden="true">
        <rect width="64" height="64" rx="17" fill="#141A22" />
        <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="16.25" fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="1.5" />
        <circle cx="32" cy="32" r="19" fill="none" stroke="#F0693E" strokeWidth="5" />
        <path d="M32 13a19 19 0 0 1 19 19H32z" fill="#F0693E" />
        <path d="M32 32L45.5 45.5A19 19 0 0 1 19 51z" fill="#F2B441" />
        <circle cx="32" cy="32" r="6" fill="#F7F5F0" />
      </svg>
      {showWordmark && (
        <span className={cn('font-display font-bold leading-none tracking-tight text-ink', WORD_SIZES[size])}>
          Baantna
        </span>
      )}
    </span>
  );
}
