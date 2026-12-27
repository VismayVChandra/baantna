import { cn } from '../../../lib/utils';

export interface GoalProgressRingProps {
  percent: number;
  /** Text shown inside the ring; defaults to the rounded percentage. */
  label?: string;
  size?: number;
  strokeWidth?: number;
  className?: string;
  /** Accessible description of the progress (e.g. "42% of target saved"). */
  ariaLabel?: string;
}

/** Circular progress ring built from SVG stroke-dasharray, with no chart library. */
export function GoalProgressRing({
  percent,
  label,
  size = 132,
  strokeWidth = 10,
  className,
  ariaLabel,
}: GoalProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;
  const complete = clamped >= 100;
  const shownLabel = label ?? `${Math.round(clamped)}%`;

  return (
    <div
      className={cn('relative shrink-0', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel ?? `${Math.round(clamped)}% saved`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={complete ? 'var(--success)' : 'var(--accent-teal)'}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${Math.max(0, circumference - dash)}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dasharray 400ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="tnum text-2xl font-bold text-ink">{shownLabel}</span>
      </div>
    </div>
  );
}
