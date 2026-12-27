import { Archive, ChartPie, Receipt, Scale, Users, type LucideIcon } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Skeleton } from '../../../components/ui/Skeleton';
import { buttonVariants } from '../../../components/ui/button-variants';
import { friendlyError } from '../../../lib/errors';
import { planSettlements } from '../../../lib/finance/settle';
import { cn } from '../../../lib/utils';
import { BalanceSummary } from '../../balances/components/BalanceSummary';
import { MemberBalancesCard } from '../../balances/components/MemberBalancesCard';
import { SettleUpPlan } from '../../balances/components/SettleUpPlan';
import { pendingFlows, pendingTotals } from '../../balances/derive';
import { isOpenSettlement, toPaise } from '../../balances/format';
import {
  useSpaceBalances,
  useSpaceSettlementsRealtime,
} from '../../balances/queries';
import type { SpaceBalancesData } from '../../balances/types';
import { ExpenseFeed } from '../../expenses/components/ExpenseFeed';
import { useSpaceExpensesRealtime, useSpaceFeed } from '../../expenses/queries';
import { memberLookup } from '../../expenses/format';
import type {
  MemberRole,
  SpaceMemberProfile,
  SpaceRow,
  TripDetails,
} from '../../spaces/types';
import { MembersCard } from '../../spaces/components/MembersCard';
import { computeTripAnalytics } from '../analytics';
import { TripBudgetCard } from './TripBudgetCard';
import { TripHero } from './TripHero';
import { TripInsights } from './TripInsights';
import { TripStatTiles } from './TripStatTiles';

export interface TripDashboardProps {
  space: SpaceRow;
  trip: TripDetails | null;
  myRole: MemberRole;
  members: SpaceMemberProfile[];
  userId: string;
  onAdd: () => void;
  onInvite: () => void;
}

type TabKey = 'feed' | 'balances' | 'insights' | 'members';

const TABS: Array<{ key: TabKey; label: string; icon: LucideIcon }> = [
  { key: 'feed', label: 'Feed', icon: Receipt },
  { key: 'balances', label: 'Balances', icon: Scale },
  { key: 'insights', label: 'Insights', icon: ChartPie },
  { key: 'members', label: 'Members', icon: Users },
];

/** Phase 4 trip dashboard: hero, budget, stats and tabbed feed/balances/insights/members. */
export function TripDashboard({
  space,
  trip,
  myRole,
  members,
  userId,
  onAdd,
  onInvite,
}: TripDashboardProps) {
  const archived = space.status === 'archived';
  const isManager = myRole === 'owner' || myRole === 'admin';
  const [activeTab, setActiveTab] = useState<TabKey>('feed');

  const feedQuery = useSpaceFeed(space.id);
  const balancesQuery = useSpaceBalances(space.id);
  useSpaceExpensesRealtime(space.id);
  useSpaceSettlementsRealtime(space.id);

  const activeMemberIds = useMemo(
    () => members.filter((member) => member.status === 'active').map((member) => member.user_id),
    [members],
  );

  const analytics = useMemo(
    () =>
      feedQuery.data
        ? computeTripAnalytics(
            feedQuery.data,
            userId,
            trip?.budget_paise ?? null,
            activeMemberIds,
          )
        : null,
    [feedQuery.data, userId, trip?.budget_paise, activeMemberIds],
  );

  const myNetPaise = useMemo(() => {
    const row = balancesQuery.data?.balances.find((entry) => entry.user_id === userId);
    return row ? toPaise(row.net_paise) : 0n;
  }, [balancesQuery.data, userId]);

  const overviewLoading = feedQuery.isLoading || balancesQuery.isLoading;
  const overviewError = feedQuery.isError || balancesQuery.isError;
  const overviewErrorMessage = overviewError
    ? friendlyError(feedQuery.error ?? balancesQuery.error)
    : '';

  const retryOverview = () => {
    if (feedQuery.isError) void feedQuery.refetch();
    if (balancesQuery.isError) void balancesQuery.refetch();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    const nextTab = TABS[next]!;
    setActiveTab(nextTab.key);
    document.getElementById(`trip-tab-${nextTab.key}`)?.focus();
  };

  return (
    <>
      <TripHero
        space={space}
        trip={trip}
        members={members}
        archived={archived}
        isManager={isManager}
        onAdd={onAdd}
        onInvite={onInvite}
      />

      <div className="mt-6 max-w-4xl space-y-6">
        {archived && (
          <div
            role="status"
            className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm text-warning-ink sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2.5">
              <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              This trip is archived. Everything stays readable and the trip summary stays
              exportable, but changes are paused until the owner restores it.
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

        {overviewError ? (
          <Card role="alert">
            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <p className="text-sm leading-relaxed text-ink">
                We couldn&apos;t load this trip&apos;s budget and stats. {overviewErrorMessage}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={retryOverview}
                className="shrink-0 self-start sm:self-auto"
              >
                Try again
              </Button>
            </div>
          </Card>
        ) : overviewLoading || !analytics || !balancesQuery.data ? (
          <div aria-hidden="true" className="space-y-3">
            <span role="status" className="sr-only">
              Loading trip overview…
            </span>
            <Skeleton className="h-36 rounded-lg" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-28 rounded-lg" />
              ))}
            </div>
          </div>
        ) : (
          <>
            <TripBudgetCard
              currency={space.currency}
              budget={analytics.budget}
              canEdit={isManager && !archived}
              settingsHref={`/app/spaces/${space.id}/settings`}
            />
            <TripStatTiles
              analytics={analytics}
              myNetPaise={myNetPaise}
              currency={space.currency}
            />
          </>
        )}

        <div
          role="tablist"
          aria-label="Trip sections"
          className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-surface p-1 shadow-card"
        >
          {TABS.map((tab, index) => {
            const selected = activeTab === tab.key;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                id={`trip-tab-${tab.key}`}
                aria-controls={`trip-panel-${tab.key}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.key)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  'inline-flex min-h-10 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                  selected
                    ? 'bg-primary-soft text-primary-strong'
                    : 'text-ink-muted hover:bg-surface-2 hover:text-ink',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div
          id={`trip-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`trip-tab-${activeTab}`}
          tabIndex={0}
          className="outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
        >
          {activeTab === 'feed' && (
            <ExpenseFeed
              spaceId={space.id}
              currency={space.currency}
              members={members}
              currentUserId={userId}
              archived={archived}
              canAdd={!archived}
              onAdd={onAdd}
              realtime={false}
            />
          )}

          {activeTab === 'insights' &&
            (overviewLoading ? (
              <TabSkeleton label="Loading trip insights…" />
            ) : overviewError || !analytics ? (
              <Card role="alert">
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                  <p className="text-sm leading-relaxed text-ink">
                    We couldn&apos;t load trip insights. {overviewErrorMessage}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={retryOverview}
                    className="shrink-0 self-start sm:self-auto"
                  >
                    Try again
                  </Button>
                </div>
              </Card>
            ) : (
              <TripInsights
                analytics={analytics}
                currency={space.currency}
                members={members}
                currentUserId={userId}
              />
            ))}

          {activeTab === 'balances' &&
            (balancesQuery.isLoading ? (
              <TabSkeleton label="Loading trip balances…" />
            ) : balancesQuery.isError || !balancesQuery.data ? (
              <Card role="alert">
                <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
                  <p className="text-sm leading-relaxed text-ink">
                    We couldn&apos;t load trip balances. {friendlyError(balancesQuery.error)}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void balancesQuery.refetch()}
                    className="shrink-0 self-start sm:self-auto"
                  >
                    Try again
                  </Button>
                </div>
              </Card>
            ) : (
              <TripBalancesTab
                spaceId={space.id}
                currency={space.currency}
                userId={userId}
                members={members}
                balances={balancesQuery.data}
                archived={archived}
              />
            ))}

          {activeTab === 'members' && (
            <MembersCard
              spaceId={space.id}
              spaceName={space.name}
              currentUserId={userId}
              myRole={myRole}
              manage={false}
            />
          )}
        </div>
      </div>
    </>
  );
}

function TabSkeleton({ label }: { label: string }) {
  return (
    <div aria-hidden="true" className="space-y-3">
      <span role="status" className="sr-only">
        {label}
      </span>
      <Skeleton className="h-36 rounded-lg" />
      <Skeleton className="h-32 rounded-lg" />
    </div>
  );
}

interface TripBalancesTabProps {
  spaceId: string;
  currency: string;
  userId: string;
  members: SpaceMemberProfile[];
  balances: SpaceBalancesData;
  archived: boolean;
}

function TripBalancesTab({
  spaceId,
  currency,
  userId,
  members,
  balances,
  archived,
}: TripBalancesTabProps) {
  const navigate = useNavigate();
  const byId = useMemo(() => memberLookup(members), [members]);

  const netByUser = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const row of balances.balances) map.set(row.user_id, toPaise(row.net_paise));
    return map;
  }, [balances.balances]);

  const myNet = netByUser.get(userId) ?? 0n;
  const totals = useMemo(() => pendingTotals(balances.settlements, userId), [balances.settlements, userId]);
  const flows = useMemo(() => pendingFlows(balances.settlements), [balances.settlements]);

  const activeMembers = useMemo(() => {
    const list = members.filter((member) => member.status === 'active');
    return [...list].sort((a, b) => {
      if ((a.user_id === userId) !== (b.user_id === userId)) return a.user_id === userId ? -1 : 1;
      return a.display_name.localeCompare(b.display_name);
    });
  }, [members, userId]);

  const plan = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const row of balances.balances) {
      const net = toPaise(row.net_paise);
      if (net !== 0n) map.set(row.user_id, net);
    }
    return planSettlements(map);
  }, [balances.balances]);

  const transfers = useMemo(() => {
    if (!plan.ok) return [];
    const mine = plan.transfers.filter(
      (transfer) => transfer.fromUserId === userId || transfer.toUserId === userId,
    );
    const others = plan.transfers.filter(
      (transfer) => transfer.fromUserId !== userId && transfer.toUserId !== userId,
    );
    return [...mine, ...others];
  }, [plan, userId]);

  const openCount = balances.settlements.filter(isOpenSettlement).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-relaxed text-ink-muted">
          Only confirmed payments change balances. Pending and disputed payments never move these
          numbers.
        </p>
        <Link
          to={`/app/spaces/${spaceId}/balances`}
          className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'shrink-0 self-start sm:self-auto' })}
        >
          Open balances &amp; settle up
        </Link>
      </div>

      {!archived && openCount > 0 && (
        <p className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-xs leading-relaxed text-warning-ink">
          You have {openCount} pending or disputed {openCount === 1 ? 'payment' : 'payments'} to
          confirm or resolve.{' '}
          <Link
            to={`/app/spaces/${spaceId}/balances`}
            className="font-semibold underline underline-offset-2"
          >
            Open balances
          </Link>
        </p>
      )}

      <BalanceSummary
        currency={currency}
        myNet={myNet}
        pendingIncoming={totals.incoming}
        pendingOutgoing={totals.outgoing}
      />

      <MemberBalancesCard
        currency={currency}
        currentUserId={userId}
        members={activeMembers}
        netByUser={netByUser}
        settlements={balances.settlements}
      />

      <SettleUpPlan
        currency={currency}
        currentUserId={userId}
        transfers={transfers}
        byId={byId}
        netByUser={netByUser}
        flows={flows}
        myPendingOutByPayee={totals.outgoingBy}
        myPendingInByPayer={totals.incomingBy}
        planOk={plan.ok}
        archived={archived}
        onRecord={() => navigate(`/app/spaces/${spaceId}/balances?settle=1`)}
      />
    </div>
  );
}
