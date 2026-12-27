import { Target } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import {
  DEADLINE_CHIP_CLASS,
  goalDeadlineChip,
  goalGradient,
  goalProgress,
  safeGoalCover,
  toPaise,
} from '../format';
import type { GoalWithBalance } from '../types';

/** One goal card: cover, name, saved/target, progress bar and deadline/status chip. */
export function GoalCard({ goal, balancePaise, currency }: GoalWithBalance & { currency: string }) {
  const targetPaise = toPaise(goal.target_paise);
  const progress = goalProgress(balancePaise, targetPaise);
  const chip = goalDeadlineChip(goal);
  const cover = safeGoalCover(goal.cover_image_url);
  const percent = Math.max(0, Math.min(100, progress.percent));
  const isArchived = goal.status === 'archived';
  const savedLabel = formatPaise(progress.savedPaise, { currency });
  const targetLabel = formatPaise(progress.targetPaise, { currency });

  return (
    <Link
      to={`/app/goals/${goal.id}`}
      className={cn(
        'group flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-card transition-colors hover:border-teal/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
        isArchived && 'opacity-80',
      )}
    >
      <div className="relative h-24 w-full overflow-hidden">
        {cover ? (
          <img
            src={cover}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div
            aria-hidden="true"
            className="flex h-full w-full items-center justify-center"
            style={{ backgroundImage: goalGradient(goal.id) }}
          >
            <Target className="h-9 w-9 text-white/85" />
          </div>
        )}
        {chip && (
          <span
            className={cn(
              'absolute right-2.5 top-2.5 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none shadow-sm',
              DEADLINE_CHIP_CLASS[chip.tone],
            )}
          >
            {chip.label}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h3 className="line-clamp-2 text-[15px] font-bold text-ink group-hover:text-primary-strong">
          {goal.name}
        </h3>

        <div className="mt-2 flex items-baseline justify-between gap-2 text-sm">
          <span className="tnum font-bold text-ink">{savedLabel}</span>
          <span className="tnum truncate text-xs text-ink-muted">of {targetLabel}</span>
        </div>

        <div
          className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-2"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          aria-label={`${goal.name} progress`}
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-500',
              goal.status === 'completed' ? 'bg-success' : 'bg-teal',
            )}
            style={{ width: `${percent}%` }}
          />
        </div>

        <p className="mt-2 text-xs text-ink-muted">
          {goal.status === 'completed'
            ? 'Target reached'
            : progress.remainingPaise > 0n
              ? `${formatPaise(progress.remainingPaise, { currency })} to go`
              : isArchived
                ? 'Archived with no savings'
                : 'Ready to start saving'}
        </p>
      </div>
    </Link>
  );
}
