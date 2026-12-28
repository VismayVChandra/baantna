import {
  ArrowLeft,
  ChartPie,
  Download,
  FileText,
  Receipt,
  Scale,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { cn } from '../../lib/utils';
import {
  settlementMethodMeta,
  settlementStatusMeta,
} from '../balances/format';
import { useSpaceBalances, useSpaceSettlementsRealtime } from '../balances/queries';
import { categoryMeta } from '../expenses/expenseMeta';
import { useSpaceExpensesRealtime } from '../expenses/queries';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { formatDateTime } from './format';
import { useSpace, useSpaceMembers } from './queries';
import { computeSpaceAnalytics } from './analytics';
import { useSpaceAnalyticsData } from './analyticsQueries';
import { budgetUtilisation } from '../trips/analytics';
import { TripBudgetCard } from '../trips/components/TripBudgetCard';
import { CategoryDonutCard, PaidConsumedCard } from '../trips/components/TripInsights';
import { buildTripCsv, downloadCsv, summaryFileName } from '../trips/export';
import { MonthlySpendCard } from './components/MonthlySpendCard';
import { dayKey } from '../expenses/format';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

const LIST_ROW_LINK_CLASS =
  'flex items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-surface-2/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

/** `/app/spaces/:spaceId/analytics` — active-expense analytics, recent activity and settlements. */
export default function SpaceAnalyticsPage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const { user, profile } = useAuth();
  const spaceQuery = useSpace(spaceId, user?.id);
  useDocumentTitle(
    spaceQuery.data ? `${spaceQuery.data.space.name} analytics` : 'Space analytics',
  );
  const membersQuery = useSpaceMembers(spaceId);
  const analyticsQuery = useSpaceAnalyticsData(spaceId);
  const balancesQuery = useSpaceBalances(spaceId);

  useSpaceExpensesRealtime(spaceId);
  useSpaceSettlementsRealtime(spaceId);

  const detail = spaceQuery.data ?? null;
  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const netByUser = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const row of balancesQuery.data?.balances ?? []) {
      try {
        map.set(row.user_id, BigInt(row.net_paise));
      } catch {
        map.set(row.user_id, 0n);
      }
    }
    return map;
  }, [balancesQuery.data?.balances]);

  const analytics = useMemo(() => {
    if (!detail || !analyticsQuery.data) return null;
    const ids = new Set<string>();
    for (const member of members) ids.add(member.user_id);
    for (const row of balancesQuery.data?.balances ?? []) ids.add(row.user_id);
    return computeSpaceAnalytics(
      analyticsQuery.data,
      user?.id ?? '',
      ids,
      profile?.timezone ?? 'UTC',
    );
  }, [
    detail,
    analyticsQuery.data,
    balancesQuery.data?.balances,
    members,
    user?.id,
    profile?.timezone,
  ]);

  const recentExpenses = useMemo(() => {
    if (!analytics) return [];
    return [...analytics.activeExpenses]
      .sort((a, b) => {
        const byOccurred = b.expense.occurred_at.localeCompare(a.expense.occurred_at);
        if (byOccurred !== 0) return byOccurred;
        return b.expense.created_at.localeCompare(a.expense.created_at);
      })
      .slice(0, 6);
  }, [analytics]);

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.user_id, member] as const)),
    [members],
  );
  const nameOf = (userId: string) => {
    if (userId === user?.id) return 'You';
    return memberById.get(userId)?.display_name ?? 'Former member';
  };

  if (!user) return null;

  const loading =
    spaceQuery.isLoading ||
    membersQuery.isLoading ||
    analyticsQuery.isLoading ||
    balancesQuery.isLoading;

  if (loading) {
    return (
      <div aria-hidden="true">
        <span role="status" className="sr-only">
          Loading space analytics…
        </span>
        <Skeleton className="mb-3 h-4 w-28" />
        <Skeleton className="h-9 w-64" />
        <Skeleton className="mt-3 h-4 w-full max-w-md" />
        <div className="mt-7 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-28 rounded-lg" />
          ))}
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-72 rounded-lg" />
          <Skeleton className="h-72 rounded-lg" />
        </div>
      </div>
    );
  }

  if (spaceQuery.isError || membersQuery.isError || analyticsQuery.isError || balancesQuery.isError) {
    const error =
      spaceQuery.error ??
      membersQuery.error ??
      analyticsQuery.error ??
      balancesQuery.error;
    return (
      <>
        <Link to={spaceId ? `/app/spaces/${spaceId}` : '/app/spaces'} className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </Link>
        <PageHeader title="We couldn't open these analytics" description={friendlyError(error)} />
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              if (spaceQuery.isError) void spaceQuery.refetch();
              if (membersQuery.isError) void membersQuery.refetch();
              if (analyticsQuery.isError) void analyticsQuery.refetch();
              if (balancesQuery.isError) void balancesQuery.refetch();
            }}
          >
            Try again
          </Button>
          <Link to="/app/spaces" className={buttonVariants({ variant: 'secondary' })}>
            All spaces
          </Link>
        </div>
      </>
    );
  }

  if (!detail || !analytics || !balancesQuery.data || !analyticsQuery.data) {
    return (
      <>
        <Link to="/app/spaces" className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All spaces
        </Link>
        <PageHeader
          title="Space not found"
          description="It may have been removed, or your invite hasn't been accepted yet."
        />
        <Link to="/app/spaces" className={buttonVariants({})}>
          Back to spaces
        </Link>
      </>
    );
  }

  const { space, trip } = detail;
  const balances = balancesQuery.data;
  const currency = space.currency;
  const budget = budgetUtilisation(analytics.totalSpentPaise, trip?.budget_paise ?? null);
  const settlementHistory = balances.settlements.slice(0, 10);
  const archived = space.status === 'archived';

  const handleExportCsv = () => {
    try {
      const csv = buildTripCsv({
        space,
        trip,
        members,
        expenses: analyticsQuery.data,
        balances,
        currentUserId: user.id,
        generatedAt: new Date(),
      });
      downloadCsv(summaryFileName(space.name), csv);
      toast.success('Space CSV downloaded');
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  return (
    <>
      <Link to={`/app/spaces/${space.id}`} className={BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {space.name}
      </Link>

      <PageHeader
        eyebrow="Space analytics"
        title={space.name}
        description="Totals, member shares, categories and monthly spending — active expenses only. Voided expenses stay in the audit history."
        actions={
          <>
            <Button variant="secondary" onClick={handleExportCsv}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Export CSV
            </Button>
            <Link
              to={`/app/trips/${space.id}/export`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {space.type === 'trip' ? 'Trip summary' : 'Print report'}
            </Link>
            <Link
              to={`/app/spaces/${space.id}/balances`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              <Scale className="h-4 w-4" aria-hidden="true" />
              Balances
            </Link>
          </>
        }
      />

      <div className="max-w-5xl space-y-5">
        {archived && (
          <p
            role="status"
            className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm text-warning-ink"
          >
            This space is archived. These analytics are read-only history.
          </p>
        )}

        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            icon={Receipt}
            tile="bg-primary-soft text-primary-strong"
            label="Total spent"
            value={formatPaise(analytics.totalSpentPaise, { currency })}
            hint={`${analytics.expenseCount} active ${analytics.expenseCount === 1 ? 'expense' : 'expenses'}`}
          />
          <StatTile
            icon={Users}
            tile="bg-teal-soft text-link"
            label="Cost per participant"
            value={formatPaise(analytics.costPerParticipantPaise, { currency })}
            hint={`${analytics.participantCount} ${analytics.participantCount === 1 ? 'participant' : 'participants'} in active expenses`}
          />
          <StatTile
            icon={Wallet}
            tile="bg-success-soft text-success-ink"
            label="Your share"
            value={formatPaise(analytics.yourSharePaise, { currency })}
            hint="Consumed across active expenses"
          />
          <StatTile
            icon={ChartPie}
            tile="bg-warning-soft text-warning-ink"
            label="Categories used"
            value={String(analytics.categories.length)}
            hint="Based on active expenses"
          />
        </dl>

        {trip && budget.hasBudget && (
          <TripBudgetCard
            currency={currency}
            budget={budget}
            canEdit={false}
            settingsHref={`/app/spaces/${space.id}/settings`}
          />
        )}

        {analytics.expenseCount === 0 ? (
          <EmptyState
            icon={ChartPie}
            title="No analytics yet"
            description={
              archived
                ? 'This archived space has no active expenses to analyse.'
                : 'Add the first expense and category, member and monthly charts will appear here.'
            }
            action={
              <Link to={`/app/spaces/${space.id}`} className={buttonVariants({})}>
                Open space
              </Link>
            }
          />
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <CategoryDonutCard
                categories={analytics.categories}
                totalSpentPaise={analytics.totalSpentPaise}
                currency={currency}
              />
              <PaidConsumedCard
                memberTotals={analytics.memberTotals}
                currency={currency}
                members={members}
                currentUserId={user.id}
                netByUser={netByUser}
              />
            </div>

            <MonthlySpendCard points={analytics.monthly} currency={currency} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">Recent expenses</CardTitle>
                    <CardDescription>Latest active expenses in this space.</CardDescription>
                  </div>
                  <Link
                    to={`/app/spaces/${space.id}`}
                    className="shrink-0 rounded-sm text-xs font-semibold text-primary-strong transition-colors hover:text-primary-strong-hover focus-visible:outline-2 focus-visible:outline-teal"
                  >
                    View feed
                  </Link>
                </CardHeader>
                <CardContent className="px-3 pb-4 pt-2 sm:px-4">
                  <ul className="divide-y divide-border">
                    {recentExpenses.map((item) => {
                      const { expense, payers } = item;
                      const meta = categoryMeta(expense.category);
                      const Icon = meta.icon;
                      const amount = formatPaise(BigInt(expense.amount_paise), { currency });
                      return (
                        <li key={expense.id}>
                          <Link
                            to={`/app/spaces/${space.id}/expenses/${expense.id}`}
                            className={LIST_ROW_LINK_CLASS}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
                                meta.tile,
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-ink">
                                {expense.title}
                              </span>
                              <span className="mt-0.5 block truncate text-xs text-ink-muted">
                                {dayKey(expense.occurred_at)} · Paid by{' '}
                                {payers.map((payer) => nameOf(payer.user_id)).join(', ') || '—'}
                              </span>
                            </span>
                            <span className="tnum shrink-0 text-sm font-bold text-ink">
                              {amount}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Settlement history</CardTitle>
                  <CardDescription>
                    {balances.settlements.length > 0
                      ? `${balances.settlements.length} ${balances.settlements.length === 1 ? 'payment' : 'payments'} recorded. Only confirmed payments move balances.`
                      : 'Payments recorded between members will appear here.'}
                  </CardDescription>
                </CardHeader>
                <CardContent className="px-3 pb-4 pt-2 sm:px-4">
                  {settlementHistory.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-6 text-center text-sm text-ink-muted">
                      No settlements recorded yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-border">
                      {settlementHistory.map((settlement) => {
                        const method = settlementMethodMeta(settlement.method);
                        const status = settlementStatusMeta(settlement.status);
                        const MethodIcon = method.icon;
                        return (
                          <li
                            key={settlement.id}
                            className="flex items-start gap-3 px-2 py-3"
                          >
                            <span
                              aria-hidden="true"
                              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-2 text-ink-muted"
                            >
                              <MethodIcon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm text-ink">
                                <span className="font-semibold">
                                  {nameOf(settlement.from_user_id)}
                                </span>{' '}
                                paid{' '}
                                <span className="font-semibold">
                                  {nameOf(settlement.to_user_id)}
                                </span>
                              </p>
                              <p className="mt-0.5 truncate text-xs text-ink-muted">
                                {formatDateTime(settlement.created_at)} · {method.label}
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <p className="tnum text-sm font-bold text-ink">
                                {formatPaise(BigInt(settlement.amount_paise), { currency })}
                              </p>
                              <span
                                className={cn(
                                  'mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold leading-tight',
                                  status.badge,
                                )}
                              >
                                {status.label}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {balances.settlements.length > settlementHistory.length && (
                    <p className="mt-2 px-2 text-xs text-ink-muted">
                      Showing the 10 most recent.{' '}
                      <Link
                        to={`/app/spaces/${space.id}/balances`}
                        className="font-semibold text-primary-strong underline underline-offset-2"
                      >
                        See full history on Balances
                      </Link>
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </>
  );
}

function StatTile({
  icon: Icon,
  tile,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  tile: string;
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-card">
      <dt className="flex items-center gap-2 text-xs font-medium text-ink-muted">
        <span
          aria-hidden="true"
          className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', tile)}
        >
          <Icon className="h-4 w-4" />
        </span>
        {label}
      </dt>
      <dd className="tnum mt-2 truncate text-xl font-bold text-ink" title={value}>
        {value}
      </dd>
      <dd className="mt-0.5 truncate text-xs text-ink-muted" title={hint}>
        {hint}
      </dd>
    </div>
  );
}
