import {
  Archive,
  ArrowLeft,
  ChartPie,
  Clock,
  Plane,
  Plus,
  Receipt,
  Scale,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { cn } from '../../lib/utils';
import { ExpenseFeed } from '../expenses/components/ExpenseFeed';
import { ExpenseSheet } from '../expenses/components/ExpenseSheet';
import { NeedsAttentionCard } from '../expenses/components/NeedsAttentionCard';
import { MembersCard } from './components/MembersCard';
import { InviteSheet } from './components/InviteSheet';
import { formatRelativeTime, formatTripDateRange } from './format';
import { useSpace, useSpaceMembers } from './queries';
import { spaceTypeMeta } from './spaceMeta';
import { TripDashboard } from '../trips/components/TripDashboard';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

export default function SpaceOverviewPage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const { user } = useAuth();
  const spaceQuery = useSpace(spaceId, user?.id);
  const membersQuery = useSpaceMembers(spaceId);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  if (!user) return null;

  if (spaceQuery.isLoading) {
    return (
      <div aria-hidden="true">
        <span role="status" className="sr-only">
          Loading space…
        </span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-4 h-8 w-64" />
        <Skeleton className="mt-3 h-4 w-full max-w-md" />
        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-24 rounded-lg" />
          ))}
        </div>
        <Skeleton className="mt-6 h-56 rounded-lg" />
      </div>
    );
  }

  if (spaceQuery.isError) {
    return (
      <>
        <PageHeader title="We couldn't open this space" description={friendlyError(spaceQuery.error)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void spaceQuery.refetch()}>Try again</Button>
          <Link to="/app/spaces" className={buttonVariants({ variant: 'secondary' })}>
            Back to spaces
          </Link>
        </div>
      </>
    );
  }

  const detail = spaceQuery.data;
  if (!detail) {
    return (
      <>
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

  const { space, summary, trip, myRole } = detail;
  const members = membersQuery.data ?? [];

  if (!myRole) {
    return (
      <>
        <Link to="/app/spaces" className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All spaces
        </Link>
        <PageHeader
          title={space.name}
          description="You're not an active member of this space."
        />
        <div className="max-w-xl rounded-lg border border-border bg-surface p-6 shadow-card">
          <p className="text-sm leading-relaxed text-ink-muted">
            Your past expenses in this space stay in the history, but you can&apos;t add new ones. Ask
            an owner or admin for a fresh invite if you&apos;d like to rejoin.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            {space.type === 'trip' && (
              <Link
                to={`/app/trips/${space.id}/export`}
                className={buttonVariants({ variant: 'secondary' })}
              >
                View trip summary
              </Link>
            )}
            <Link to="/app/spaces" className={buttonVariants({})}>
              Back to spaces
            </Link>
          </div>
        </div>
      </>
    );
  }

  const meta = spaceTypeMeta(space.type);
  const isManager = myRole === 'owner' || myRole === 'admin';
  const isArchived = space.status === 'archived';
  const memberCount = summary?.active_member_count ?? 0;
  const expenseCount = summary?.expense_count ?? 0;
  const spentPaise = summary ? BigInt(summary.total_spent_paise) : 0n;
  const totalSpent = formatPaise(spentPaise, { currency: space.currency });
  const budgetPaise = trip?.budget_paise != null ? BigInt(trip.budget_paise) : null;
  const hasBudget = budgetPaise !== null && budgetPaise > 0n;
  const lastExpenseLabel = summary?.last_expense_at
    ? formatRelativeTime(summary.last_expense_at)
    : 'None yet';
  const tripDates = trip ? formatTripDateRange(trip.start_date, trip.end_date) : '';

  let budgetPercent = 0;
  let budgetOver = false;
  if (hasBudget && budgetPaise) {
    budgetOver = spentPaise > budgetPaise;
    budgetPercent = Math.max(0, Math.min(100, Number((spentPaise * 100n) / budgetPaise)));
  }

  const sheets = (
    <>
      {!isArchived && (
        <ExpenseSheet
          open={addOpen}
          onClose={() => setAddOpen(false)}
          spaceId={space.id}
          spaceName={space.name}
          currency={space.currency}
          members={members}
          currentUserId={user.id}
        />
      )}

      {isManager && (
        <InviteSheet
          open={inviteOpen}
          onClose={() => setInviteOpen(false)}
          spaceId={space.id}
          spaceName={space.name}
        />
      )}
    </>
  );

  if (space.type === 'trip') {
    return (
      <>
        <Link to="/app/spaces" className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All spaces
        </Link>

        <TripDashboard
          space={space}
          trip={trip}
          myRole={myRole}
          members={members}
          userId={user.id}
          onAdd={() => setAddOpen(true)}
          onInvite={() => setInviteOpen(true)}
        />

        {isManager && (
          <div className="mt-6 max-w-4xl">
            <NeedsAttentionCard spaceId={space.id} members={members} currentUserId={user.id} />
          </div>
        )}

        {sheets}
      </>
    );
  }

  return (
    <>
      <Link to="/app/spaces" className={BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All spaces
      </Link>

      <PageHeader
        eyebrow={`${meta.label} space`}
        title={space.name}
        description={space.description ?? meta.hint}
        actions={
          <>
            {!isArchived && (
              <Button onClick={() => setAddOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add expense
              </Button>
            )}
            {isManager && !isArchived && (
              <Button variant="secondary" onClick={() => setInviteOpen(true)}>
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Invite people
              </Button>
            )}
            <Link
              to={`/app/spaces/${space.id}/analytics`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              <ChartPie className="h-4 w-4" aria-hidden="true" />
              Analytics
            </Link>
            <Link
              to={`/app/spaces/${space.id}/balances`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              <Scale className="h-4 w-4" aria-hidden="true" />
              Balances
            </Link>
            <Link
              to={`/app/spaces/${space.id}/settings`}
              className={buttonVariants({ variant: 'secondary' })}
            >
              {isManager ? 'Space settings' : 'Details'}
            </Link>
          </>
        }
      />

      <div className="max-w-4xl space-y-6">
        {isArchived && (
          <div
            role="status"
            className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm text-warning-ink sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2.5">
              <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              This space is archived. Everything stays readable, but changes are paused until the owner
              restores it.
            </span>
            {myRole === 'owner' && (
              <Link
                to={`/app/spaces/${space.id}/settings`}
                className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'shrink-0' })}
              >
                Restore in settings
              </Link>
            )}
          </div>
        )}

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile icon={Users} label="Members" value={String(memberCount)} />
          <StatTile icon={Receipt} label="Expenses" value={String(expenseCount)} />
          <StatTile icon={Wallet} label="Total spent" value={totalSpent} />
          <StatTile icon={Clock} label="Last expense" value={lastExpenseLabel} />
        </dl>

        {trip && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Plane className="h-4 w-4 text-info-ink" aria-hidden="true" />
                Trip details
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-3">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-ink-muted">Destination</dt>
                  <dd className="mt-1 break-words text-[15px] font-semibold text-ink">
                    {trip.destination ?? 'Not set'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-ink-muted">Dates</dt>
                  <dd className="mt-1 text-[15px] font-semibold text-ink">
                    {tripDates || 'Not set'}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-ink-muted">Budget</dt>
                  <dd className="tnum mt-1 text-[15px] font-semibold text-ink">
                    {hasBudget && budgetPaise
                      ? formatPaise(budgetPaise, { currency: space.currency })
                      : 'No budget set'}
                  </dd>
                </div>
              </dl>

              {hasBudget && budgetPaise && (
                <div className="mt-5 border-t border-border pt-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
                    <span className="tnum font-semibold text-ink">{totalSpent} spent</span>
                    <span className="tnum text-ink-muted">
                      {budgetOver
                        ? `${formatPaise(spentPaise - budgetPaise, { currency: space.currency })} over budget`
                        : `${formatPaise(budgetPaise - spentPaise, { currency: space.currency })} left of ${formatPaise(budgetPaise, { currency: space.currency })}`}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Trip budget used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={budgetPercent}
                    className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-2"
                  >
                    <div
                      className={cn('h-full rounded-full', budgetOver ? 'bg-danger' : 'bg-primary-strong')}
                      style={{ width: `${budgetPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {isManager && (
          <NeedsAttentionCard spaceId={space.id} members={members} currentUserId={user.id} />
        )}

        <ExpenseFeed
          spaceId={space.id}
          currency={space.currency}
          members={members}
          currentUserId={user.id}
          archived={isArchived}
          canAdd={!isArchived}
          onAdd={() => setAddOpen(true)}
        />

        <MembersCard
          spaceId={space.id}
          spaceName={space.name}
          currentUserId={user.id}
          myRole={myRole}
          manage={false}
        />
      </div>

      {sheets}
    </>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-card">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {label}
      </dt>
      <dd className="tnum mt-2 truncate text-lg font-bold text-ink sm:text-xl" title={value}>
        {value}
      </dd>
    </div>
  );
}
