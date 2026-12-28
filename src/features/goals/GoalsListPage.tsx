import { ArrowRight, Bookmark, Compass, Flag, Info, Plus, Sparkles, Target } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { GoalCard } from './components/GoalCard';
import { GoalErrorPanel } from './components/GoalForm';
import { useGoals } from './queries';
import type { GoalWithBalance } from './types';

function deadlineSortKey(item: GoalWithBalance): string {
  // Goals with a deadline come first (soonest at the top); the rest fall back to newest.
  return item.goal.deadline ?? '9999-12-31';
}

function sortActive(items: GoalWithBalance[]): GoalWithBalance[] {
  return [...items].sort((a, b) => {
    const deadlineCompare = deadlineSortKey(a).localeCompare(deadlineSortKey(b));
    if (deadlineCompare !== 0) return deadlineCompare;
    return b.goal.created_at.localeCompare(a.goal.created_at);
  });
}

/** Goals hub: active goals, an "Achieved" section for completed ones, and archived history. */
export default function GoalsListPage() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const goalsQuery = useGoals(user?.id, currency);
  const items = useMemo(() => goalsQuery.data ?? [], [goalsQuery.data]);

  const { active, completed, archived, totalSavedPaise } = useMemo(() => {
    const activeList: GoalWithBalance[] = [];
    const completedList: GoalWithBalance[] = [];
    const archivedList: GoalWithBalance[] = [];
    let saved = 0n;
    for (const item of items) {
      saved += item.balancePaise;
      if (item.goal.status === 'completed') completedList.push(item);
      else if (item.goal.status === 'archived') archivedList.push(item);
      else activeList.push(item);
    }
    completedList.sort((a, b) => (b.goal.completed_at ?? '').localeCompare(a.goal.completed_at ?? ''));
    archivedList.sort((a, b) => (b.goal.archived_at ?? '').localeCompare(a.goal.archived_at ?? ''));
    return {
      active: sortActive(activeList),
      completed: completedList,
      archived: archivedList,
      totalSavedPaise: saved,
    };
  }, [items]);

  return (
    <div>
      <PageHeader
        title="Goals"
        eyebrow="Savings"
        description="Set money aside for the things you want. It stays in your balance — just earmarked for a goal."
        actions={
          <Link to="/app/goals/new" className={buttonVariants({})}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New goal
          </Link>
        }
      />

      <nav aria-label="Goals and purpose tools" className="mb-8 grid gap-3 sm:grid-cols-3">
        <Link
          to="/app/goals/purpose"
          className="group flex items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary-strong/40 hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-success-soft text-success-ink">
            <Compass className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-sm font-semibold text-ink">
              Spend with purpose
              <ArrowRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
              Pause before a purchase and choose what to do with the money.
            </span>
          </span>
        </Link>
        <Link
          to="/app/goals/wishlist"
          className="group flex items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary-strong/40 hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
            <Bookmark className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-sm font-semibold text-ink">
              Wishlist
              <ArrowRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
              Park wants and wait out a cooling-off period before deciding.
            </span>
          </span>
        </Link>
        <Link
          to="/app/goals/challenges"
          className="group flex items-start gap-3 rounded-lg border border-border bg-surface p-4 shadow-card transition-colors hover:border-primary-strong/40 hover:bg-surface-2/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-warning-soft text-warning-ink">
            <Flag className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-sm font-semibold text-ink">
              Challenges
              <ArrowRight className="h-3.5 w-3.5 opacity-60 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
              Gentle, opt-in habits with check-ins — no leaderboards.
            </span>
          </span>
        </Link>
      </nav>

      {goalsQuery.isLoading ? (
        <div aria-hidden="true">
          <span role="status" className="sr-only">
            Loading goals…
          </span>
          <Skeleton className="h-20 rounded-lg" />
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-56 rounded-lg" />
            ))}
          </div>
        </div>
      ) : goalsQuery.isError ? (
        <GoalErrorPanel
          message={friendlyError(goalsQuery.error)}
          onRetry={() => void goalsQuery.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Target}
          title="No goals yet"
          description="What are you saving for? Create a goal, set a target, and move part of your balance toward it whenever you can."
          action={
            <Link to="/app/goals/new" className={buttonVariants({})}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create your first goal
            </Link>
          }
        />
      ) : (
        <div className="space-y-8">
          {items.length > 0 && (
            <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  Saved in goals
                </p>
                <p className="tnum mt-1 text-2xl font-bold text-ink">
                  {formatPaise(totalSavedPaise, { currency })}
                </p>
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-ink-muted">
                Across {items.length} {items.length === 1 ? 'goal' : 'goals'}. Moving money into a
                goal lowers your available balance but not your money in hand.
              </p>
            </Card>
          )}

          <section aria-labelledby="goals-active-heading">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="goals-active-heading" className="text-lg font-bold text-ink">
                In progress
                {active.length > 0 && (
                  <span className="tnum ml-2 text-sm font-semibold text-ink-muted">
                    {active.length}
                  </span>
                )}
              </h2>
              {active.length > 0 && (
                <Link
                  to="/app/goals/new"
                  className="rounded-sm text-xs font-semibold text-primary-strong transition-colors hover:text-primary-strong-hover focus-visible:outline-2 focus-visible:outline-teal"
                >
                  Add another
                </Link>
              )}
            </div>
            {active.length === 0 ? (
              <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed border-border bg-surface/60 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-ink-muted">
                  No active goals right now. Start a new one whenever something comes to mind.
                </p>
                <Link to="/app/goals/new" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                  New goal
                </Link>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {active.map((item) => (
                  <GoalCard
                    key={item.goal.id}
                    goal={item.goal}
                    balancePaise={item.balancePaise}
                    currency={currency}
                  />
                ))}
              </div>
            )}
          </section>

          {completed.length > 0 && (
            <section aria-labelledby="goals-achieved-heading">
              <h2
                id="goals-achieved-heading"
                className="mb-3 flex items-center gap-1.5 text-lg font-bold text-ink"
              >
                <Sparkles className="h-4 w-4 text-success" aria-hidden="true" />
                Achieved
                <span className="tnum ml-1 text-sm font-semibold text-ink-muted">
                  {completed.length}
                </span>
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {completed.map((item) => (
                  <GoalCard
                    key={item.goal.id}
                    goal={item.goal}
                    balancePaise={item.balancePaise}
                    currency={currency}
                  />
                ))}
              </div>
            </section>
          )}

          {archived.length > 0 && (
            <section aria-labelledby="goals-archived-heading">
              <h2 id="goals-archived-heading" className="mb-3 text-lg font-bold text-ink">
                Archived
                <span className="tnum ml-2 text-sm font-semibold text-ink-muted">
                  {archived.length}
                </span>
              </h2>
              <details className="rounded-lg border border-border bg-surface/70 px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold text-ink">
                  Show archived goals ({archived.length})
                </summary>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {archived.map((item) => (
                    <GoalCard
                      key={item.goal.id}
                      goal={item.goal}
                      balancePaise={item.balancePaise}
                      currency={currency}
                    />
                  ))}
                </div>
              </details>
            </section>
          )}
        </div>
      )}

      {/* A calm reminder of what goals do, shown for returning users too. */}
      {!goalsQuery.isLoading && !goalsQuery.isError && items.length > 0 && (
        <p className="mt-6 flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            You can withdraw from a goal at any time. Archived and achieved goals stay here for
            your history.
          </span>
        </p>
      )}
    </div>
  );
}
