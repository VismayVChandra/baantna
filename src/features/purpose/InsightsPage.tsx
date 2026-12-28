import { ArrowRight, Ban, Compass, Info, PiggyBank, Receipt, Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { formatPercentValue } from '../money/format';
import { usePersonalCategories } from '../money/queries';
import { TX_TAG_META, TX_TAG_ORDER } from '../money/categories';
import { derivePsychologyInsights } from './derive';
import { decisionActionLabel, formatDateTime, toPaise } from './format';
import {
  useInsightTransactions,
  useSpendingDecisions,
} from './queries';
import type { TxTag } from '../money/types';

const TAG_BAR: Record<TxTag | 'untagged', string> = {
  necessary: 'bg-info-ink',
  planned: 'bg-success-ink',
  unplanned: 'bg-warning-ink',
  impulse: 'bg-primary-strong',
  untagged: 'bg-ink-muted/40',
};

/** Spending psychology + personal analytics: planned vs unplanned, tags, decisions. */
export default function InsightsPage() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const transactionsQuery = useInsightTransactions(user?.id);
  const decisionsQuery = useSpendingDecisions(user?.id);
  const categoriesQuery = usePersonalCategories(user?.id);

  const loading =
    transactionsQuery.isLoading || decisionsQuery.isLoading || categoriesQuery.isLoading;
  const error = transactionsQuery.error ?? decisionsQuery.error ?? categoriesQuery.error;

  const insights = useMemo(
    () =>
      derivePsychologyInsights({
        transactions: transactionsQuery.data ?? [],
        decisions: decisionsQuery.data ?? [],
        categories: categoriesQuery.data ?? [],
      }),
    [transactionsQuery.data, decisionsQuery.data, categoriesQuery.data],
  );

  const decisions = decisionsQuery.data ?? [];
  const recentDecisions = decisions.slice(0, 8);
  const maxMonthTotal = insights.monthlyTrend.reduce(
    (max, point) => (point.totalPaise > max ? point.totalPaise : max),
    0n,
  );

  const plannedTotal =
    insights.tagBreakdown.find((row) => row.tag === 'necessary')?.amountPaise ?? 0n;
  const plannedPlanned =
    insights.tagBreakdown.find((row) => row.tag === 'planned')?.amountPaise ?? 0n;
  const unplannedTotal =
    insights.tagBreakdown.find((row) => row.tag === 'unplanned')?.amountPaise ?? 0n;
  const impulseTotal =
    insights.tagBreakdown.find((row) => row.tag === 'impulse')?.amountPaise ?? 0n;
  const plannedSum = plannedTotal + plannedPlanned;
  const unplannedSum = unplannedTotal + impulseTotal;

  const hasAnyData =
    insights.expenseTotalPaise > 0n || insights.decisions.decisionCount > 0;

  return (
    <div>
      <PageHeader
        title="Spending insights"
        eyebrow="My Money"
        description="Understand your habits gently: what was planned, what was impulsive, and what you chose to redirect into goals."
        actions={
          <Link to="/app/goals/purpose" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
            <Compass className="h-4 w-4" aria-hidden="true" />
            Spend with purpose
          </Link>
        }
      />

      {loading ? (
        <div aria-hidden="true">
          <span role="status" className="sr-only">
            Loading insights…
          </span>
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-32 rounded-lg" />
            <Skeleton className="h-32 rounded-lg" />
          </div>
          <Skeleton className="mt-4 h-64 rounded-lg" />
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <p className="text-sm text-danger-ink">{friendlyError(error)}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void transactionsQuery.refetch();
              void decisionsQuery.refetch();
            }}
          >
            Try again
          </Button>
        </div>
      ) : !hasAnyData ? (
        <EmptyState
          icon={Compass}
          title="Insights will appear here"
          description="Tag a few personal expenses as necessary, planned, unplanned or impulse — or try Spend With Purpose once. We'll show the patterns without judging them."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/app/money/transactions/new?type=expense" className={buttonVariants({ size: 'sm' })}>
                Add an expense
              </Link>
              <Link
                to="/app/goals/purpose"
                className={buttonVariants({ variant: 'secondary', size: 'sm' })}
              >
                Try Spend with purpose
              </Link>
            </div>
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Card className="border-success/25 bg-success-soft/40">
              <CardContent className="py-5">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-success-ink">
                  <PiggyBank className="h-4 w-4" aria-hidden="true" />
                  Actually redirected to goals
                </p>
                <p className="tnum mt-2 text-3xl font-bold text-ink">
                  {formatPaise(insights.decisions.redirectedPaise, { currency })}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Real money moved into your goals from{' '}
                  {insights.decisions.redirectCount}{' '}
                  {insights.decisions.redirectCount === 1 ? 'decision' : 'decisions'}. This is what
                  counts as saved.
                </p>
              </CardContent>
            </Card>
            <Card className="border-warning/25 bg-warning-soft/40">
              <CardContent className="py-5">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-warning-ink">
                  <Ban className="h-4 w-4" aria-hidden="true" />
                  Avoided spending
                </p>
                <p className="tnum mt-2 text-3xl font-bold text-ink">
                  {formatPaise(insights.decisions.avoidedPaise, { currency })}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Purchases you skipped. This stays in your available balance — it is{' '}
                  <span className="font-semibold text-ink">not</span> counted as money saved until you
                  move it to a goal.
                </p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Planned vs unplanned</CardTitle>
                <CardDescription>
                  Based on how you tagged {formatPaise(insights.taggedTotalPaise, { currency })} of{' '}
                  {formatPaise(insights.expenseTotalPaise, { currency })} in personal expenses.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {insights.expenseTotalPaise === 0n ? (
                  <p className="text-sm text-ink-muted">
                    No personal expenses recorded yet. Tag your next expense to see this split.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-md border border-border bg-surface-2/50 px-3.5 py-3">
                        <p className="text-xs font-semibold text-success-ink">Planned</p>
                        <p className="tnum mt-1 text-xl font-bold text-ink">
                          {formatPaise(plannedSum, { currency })}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {formatPercentValue(
                            insights.expenseTotalPaise > 0n
                              ? Math.round((Number(plannedSum) / Number(insights.expenseTotalPaise)) * 1000) / 10
                              : 0,
                          )}{' '}
                          of expenses
                        </p>
                      </div>
                      <div className="rounded-md border border-border bg-surface-2/50 px-3.5 py-3">
                        <p className="text-xs font-semibold text-warning-ink">Unplanned</p>
                        <p className="tnum mt-1 text-xl font-bold text-ink">
                          {formatPaise(unplannedSum, { currency })}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {formatPercentValue(
                            insights.expenseTotalPaise > 0n
                              ? Math.round((Number(unplannedSum) / Number(insights.expenseTotalPaise)) * 1000) / 10
                              : 0,
                          )}{' '}
                          of expenses
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="mb-2 text-sm font-semibold text-ink">By tag</p>
                      <div className="space-y-3">
                        {TX_TAG_ORDER.map((tag) => {
                          const row = insights.tagBreakdown.find((item) => item.tag === tag);
                          if (!row) return null;
                          const meta = TX_TAG_META[tag];
                          return (
                            <div key={tag}>
                              <div className="flex items-baseline justify-between gap-3 text-sm">
                                <span className="font-medium text-ink">
                                  {meta.label}
                                  <span className="ml-1.5 text-xs font-normal text-ink-muted">
                                    {meta.hint}
                                  </span>
                                </span>
                                <span className="tnum shrink-0 font-semibold text-ink">
                                  {formatPaise(row.amountPaise, { currency })}
                                  <span className="ml-1.5 text-xs font-normal text-ink-muted">
                                    {formatPercentValue(row.share)}%
                                  </span>
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                                <div
                                  className={`h-full rounded-full ${TAG_BAR[tag]}`}
                                  style={{ width: `${Math.min(100, row.share)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                        {insights.untaggedTotalPaise > 0n && (
                          <div>
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                              <span className="font-medium text-ink-muted">Untagged</span>
                              <span className="tnum shrink-0 font-semibold text-ink-muted">
                                {formatPaise(insights.untaggedTotalPaise, { currency })}
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 rounded-full bg-surface-2">
                              <div
                                className="h-full rounded-full bg-ink-muted/40"
                                style={{
                                  width: `${
                                    insights.expenseTotalPaise > 0n
                                      ? Math.min(
                                          100,
                                          Math.round(
                                            (Number(insights.untaggedTotalPaise) /
                                              Number(insights.expenseTotalPaise)) *
                                              1000,
                                          ) / 10,
                                        )
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>6-month spending trend</CardTitle>
                <CardDescription>
                  Planned spending includes necessary + planned tags. Unplanned includes unplanned +
                  impulse.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {maxMonthTotal === 0n ? (
                  <p className="text-sm text-ink-muted">No expenses in the last six months yet.</p>
                ) : (
                  <>
                    <div className="space-y-3">
                      {insights.monthlyTrend.map((point) => {
                        const totalWidth =
                          maxMonthTotal > 0n
                            ? Math.round((Number(point.totalPaise) / Number(maxMonthTotal)) * 100)
                            : 0;
                        const plannedWidth =
                          point.totalPaise > 0n
                            ? Math.round(
                                (Number(point.plannedPaise + point.unplannedPaise) /
                                  Number(point.totalPaise)) *
                                  100,
                              )
                            : 0;
                        const unplannedShare =
                          point.totalPaise > 0n
                            ? Math.round((Number(point.unplannedPaise) / Number(point.totalPaise)) * 100)
                            : 0;
                        return (
                          <div key={point.monthKey}>
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                              <span className="font-medium text-ink">{point.label}</span>
                              <span className="tnum font-semibold text-ink">
                                {formatPaise(point.totalPaise, { currency })}
                              </span>
                            </div>
                            <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-surface-2">
                              {point.totalPaise > 0n && (
                                <div
                                  className="flex h-full overflow-hidden rounded-full"
                                  style={{ width: `${totalWidth}%` }}
                                >
                                  {point.plannedPaise > 0n && (
                                    <div
                                      className="h-full bg-success-ink"
                                      style={{ width: `${100 - unplannedShare}%` }}
                                      title={`Planned: ${formatPaise(point.plannedPaise, { currency })}`}
                                    />
                                  )}
                                  {point.unplannedPaise > 0n && (
                                    <div
                                      className="h-full bg-warning-ink"
                                      style={{ width: `${unplannedShare}%` }}
                                      title={`Unplanned: ${formatPaise(point.unplannedPaise, { currency })}`}
                                    />
                                  )}
                                  {plannedWidth === 0 && (
                                    <div className="h-full w-full bg-ink-muted/30" />
                                  )}
                                </div>
                              )}
                            </div>
                            {point.unplannedPaise > 0n && (
                              <p className="mt-1 text-[11px] text-ink-muted">
                                Unplanned: {formatPaise(point.unplannedPaise, { currency })}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-muted">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-success-ink" aria-hidden="true" />
                        Planned
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-warning-ink" aria-hidden="true" />
                        Unplanned
                      </span>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          {insights.categoryBreakdown.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Where it goes</CardTitle>
                <CardDescription>Top personal expense categories across all time.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  {insights.categoryBreakdown.map((row) => (
                    <li key={row.categoryId ?? 'uncategorised'}>
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="font-medium text-ink">{row.name}</span>
                        <span className="tnum shrink-0 font-semibold text-ink">
                          {formatPaise(row.amountPaise, { currency })}
                          <span className="ml-1.5 text-xs font-normal text-ink-muted">
                            {formatPercentValue(row.share)}%
                          </span>
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-primary-strong"
                          style={{ width: `${Math.min(100, row.share)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Spending decisions</CardTitle>
              <CardDescription>
                {insights.decisions.decisionCount === 0
                  ? 'No Spend With Purpose decisions recorded yet.'
                  : `${insights.decisions.decisionCount} ${
                      insights.decisions.decisionCount === 1 ? 'decision' : 'decisions'
                    } recorded · ${insights.decisions.skippedCount} skipped · ${
                      insights.decisions.spentCount
                    } spent · ${insights.decisions.redirectCount} redirected.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {recentDecisions.length === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-5">
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Next time you are about to buy something, pause for ten seconds with Spend With
                    Purpose. You can still choose to spend it.
                  </p>
                  <Link
                    to="/app/goals/purpose"
                    className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                  >
                    Try it once
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {recentDecisions.map((decision) => {
                    const amount = toPaise(decision.amount_paise);
                    const redirected = toPaise(decision.redirected_paise);
                    return (
                      <li key={decision.id} className="flex items-start justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">
                            {decisionActionLabel(decision.action)}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {formatDateTime(decision.created_at)}
                            {decision.note ? ` · ${decision.note}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="tnum text-sm font-bold text-ink">
                            {formatPaise(amount, { currency })}
                          </p>
                          {redirected > 0n && (
                            <p className="text-xs font-medium text-success-ink">
                              {formatPaise(redirected, { currency })} to goal
                            </p>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <div className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Avoided and redirected amounts are shown separately on purpose: skipping a purchase
              keeps money in your balance, while only a transfer into a goal changes what you have
              saved. Tags are always optional.
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <Link to="/app/money/transactions" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Receipt className="h-4 w-4" aria-hidden="true" />
              All transactions
            </Link>
            <Link to="/app/goals/wishlist" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Wishlist
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
