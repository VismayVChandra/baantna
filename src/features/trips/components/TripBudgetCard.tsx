import { Pencil, TriangleAlert, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent } from '../../../components/ui/Card';
import { buttonVariants } from '../../../components/ui/button-variants';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { formatBudgetPercent, type BudgetUtilisation } from '../analytics';

export interface TripBudgetCardProps {
  currency: string;
  budget: BudgetUtilisation;
  /** Owners/admins can jump to settings to set or change the budget. */
  canEdit: boolean;
  settingsHref: string;
}

const RING_RADIUS = 50;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Budget utilisation ring + bar; over-budget is shown in a warning tone with words, never blocked. */
export function TripBudgetCard({ currency, budget, canEdit, settingsHref }: TripBudgetCardProps) {
  if (!budget.hasBudget || budget.budgetPaise === null) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface-2 text-ink-muted"
            >
              <Wallet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-ink">No budget set</h2>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">
                Add a trip budget to track how much of it you&apos;ve used. Spending is never blocked.
              </p>
            </div>
          </div>
          {canEdit && (
            <Link
              to={settingsHref}
              className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'shrink-0 self-start sm:self-auto' })}
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              Set a budget
            </Link>
          )}
        </CardContent>
      </Card>
    );
  }

  const { budgetPaise, spentPaise, remainingPaise, overBudget, percent } = budget;
  const spent = formatPaise(spentPaise, { currency });
  const total = formatPaise(budgetPaise, { currency });
  const remaining = remainingPaise ?? 0n;
  const percentLabel = formatBudgetPercent(percent);
  const clampedPercent = Math.max(0, Math.min(100, percent));
  const ringOffset = (clampedPercent / 100) * RING_CIRCUMFERENCE;
  const overBy = remaining < 0n ? -remaining : 0n;
  const left = remaining > 0n ? remaining : 0n;

  return (
    <Card>
      <CardContent className="grid gap-5 sm:grid-cols-[8.5rem_1fr] sm:items-center sm:gap-7">
        <div
          role="img"
          aria-label={`${percentLabel} of the trip budget used: ${spent} spent of ${total}`}
          className="relative mx-auto h-32 w-32 shrink-0 sm:h-36 sm:w-36"
        >
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle
              cx="60"
              cy="60"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--border)"
              strokeWidth="11"
            />
            <circle
              cx="60"
              cy="60"
              r={RING_RADIUS}
              fill="none"
              stroke={overBudget ? 'var(--warning)' : 'var(--primary-strong)'}
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={`${ringOffset} ${RING_CIRCUMFERENCE}`}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="tnum text-2xl font-bold leading-none text-ink">{percentLabel}</span>
            <span className="mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
              of budget
            </span>
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">Budget</h2>
              <p className="tnum mt-0.5 text-sm text-ink-muted">
                <span className="font-semibold text-ink">{spent}</span> spent of {total}
              </p>
            </div>
            {canEdit && (
              <Link
                to={settingsHref}
                className="inline-flex items-center gap-1 rounded-sm text-xs font-semibold text-link transition-colors hover:text-link-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                Edit budget
              </Link>
            )}
          </div>

          {overBudget ? (
            <p
              className="mt-3 inline-flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-sm font-semibold text-warning-ink"
            >
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Over budget by <span className="tnum">{formatPaise(overBy, { currency })}</span>
                <span className="block text-xs font-normal leading-relaxed text-warning-ink">
                  You can keep adding expenses — the trip continues, this is just a heads-up.
                </span>
              </span>
            </p>
          ) : (
            <p className="mt-3 text-sm text-ink-muted">
              <span className="tnum font-semibold text-ink">{formatPaise(left, { currency })}</span>{' '}
              left in the budget
            </p>
          )}

          <div
            role="progressbar"
            aria-label="Trip budget used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(clampedPercent)}
            aria-valuetext={`${percentLabel} of budget used, ${spent} spent of ${total}${overBudget ? `, over budget by ${formatPaise(overBy, { currency })}` : ''}`}
            className="mt-3 h-2.5 overflow-hidden rounded-full bg-surface-2"
          >
            <div
              className={cn(
                'h-full rounded-full transition-[width]',
                overBudget ? 'bg-warning' : 'bg-primary-strong',
              )}
              style={{ width: `${clampedPercent}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-ink-muted">
            {overBudget
              ? 'Over budget — spending is tracked against the full budget.'
              : 'On track — spending is tracked against the full budget.'}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
