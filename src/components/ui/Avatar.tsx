import { useState } from 'react';
import { avatarTone, cn, initials } from '../../lib/utils';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZES: Record<AvatarSize, string> = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-20 w-20 text-2xl',
};

export interface AvatarProps {
  name: string | null | undefined;
  src?: string | null;
  /** Stable colour seed, normally the user id. Falls back to the name. */
  seed?: string;
  size?: AvatarSize;
  className?: string;
}

export function Avatar({ name, src, seed, size = 'md', className }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  const label = name?.trim() ? `${name.trim()}'s avatar` : 'Avatar';

  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold leading-none ring-1 ring-border',
        !showImage && avatarTone(seed ?? name ?? 'baantna'),
        SIZES[size],
        className,
      )}
    >
      {showImage && src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  );
}
