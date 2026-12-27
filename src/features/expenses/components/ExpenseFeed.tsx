import { Plus, Receipt } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { EmptyState } from '../../../components/ui/EmptyState';
import { Skeleton } from '../../../components/ui/Skeleton';
import { friendlyError } from '../../../lib/errors';
import type { SpaceMemberProfile } from '../../spaces/types';
import { dayKey, formatDayLabel, memberLookup } from '../format';
import { useSpaceExpensesRealtime, useSpaceFeed } from '../queries';
import type { FeedExpense } from '../types';
import { ExpenseTicketCard } from './ExpenseTicketCard';

export interface ExpenseFeedProps {
  spaceId: string;
  currency: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
  archived?: boolean;
  canAdd: boolean;
  onAdd: () => void;
  highlightId?: string | null;
  /** Set false when a parent screen already subscribes to expense realtime changes. */
  realtime?: boolean;
}

interface DayGroup {
  key: string;
  label: string;
  items: FeedExpense[];
}

function groupByDay(items: FeedExpense[], now: Date): DayGroup[] {
  const groups: DayGroup[] = [];
  const index = new Map<string, DayGroup>();
  for (const item of items) {
    const key = dayKey(item.expense.occurred_at);
    let group = index.get(key);
    if (!group) {
      group = { key, label: formatDayLabel(item.expense.occurred_at, now), items: [] };
      index.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** Day-grouped ticket feed for a space. Subscribes to realtime invalidations. */
export function ExpenseFeed({
  spaceId,
  currency,
  members,
  currentUserId,
  archived = false,
  canAdd,
  onAdd,
  highlightId = null,
  realtime = true,
}: ExpenseFeedProps) {
  const feedQuery = useSpaceFeed(spaceId);
  useSpaceExpensesRealtime(realtime ? spaceId : undefined);
  const [now] = useState(() => new Date());
  const memberById = useMemo(() => memberLookup(members), [members]);

  const expenses = useMemo(() => feedQuery.data ?? [], [feedQuery.data]);
  const groups = useMemo(() => groupByDay(expenses, now), [expenses, now]);

  if (feedQuery.isLoading) {
    return (
      <section aria-label="Expenses">
        <div className="-mx-5 flex items-end justify-between gap-3 px-5 sm:mx-0 sm:px-0">
          <h2 className="text-lg font-bold text-ink">Expenses</h2>
        </div>
        <div aria-hidden="true" className="mt-3 space-y-3">
          <span role="status" className="sr-only">
            Loading expenses…
          </span>
          {[0, 1, 2].map((index) => (
            <div key={index} className="rounded-lg border border-border bg-surface p-4 shadow-card sm:p-5">
              <div className="flex items-start gap-3.5">
                <Skeleton className="h-11 w-11 rounded-md" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="h-5 w-20" />
              </div>
              <div className="mt-4 flex gap-3 border-t border-dashed border-border pt-3">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  if (feedQuery.isError) {
    return (
      <section aria-label="Expenses">
        <h2 className="text-lg font-bold text-ink">Expenses</h2>
        <Card className="mt-3" role="alert">
          <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <p className="text-sm leading-relaxed text-ink">
              We couldn&apos;t load this space&apos;s expenses. {friendlyError(feedQuery.error)}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void feedQuery.refetch()}
              className="shrink-0 self-start sm:self-auto"
            >
              Try again
            </Button>
          </div>
        </Card>
      </section>
    );
  }

  if (expenses.length === 0) {
    return (
      <section aria-label="Expenses">
        <EmptyState
          icon={Receipt}
          title="No expenses yet"
          description={
            archived
              ? 'This space is archived. Restore it from settings to add expenses.'
              : canAdd
                ? "Add the first one — everyone's share and balances update straight away."
                : 'Expenses added by members of this space will appear here.'
          }
          action={
            canAdd ? (
              <Button onClick={onAdd} className="min-h-12">
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add the first expense
              </Button>
            ) : undefined
          }
        />
      </section>
    );
  }

  return (
    <section aria-label="Expenses">
      <div className="-mx-5 flex items-end justify-between gap-3 px-5 sm:mx-0 sm:px-0">
        <h2 className="text-lg font-bold text-ink">Expenses</h2>
        <span className="tnum text-xs text-ink-muted">
          {expenses.length} {expenses.length === 1 ? 'expense' : 'expenses'} · newest first
        </span>
      </div>

      <div className="mt-3 space-y-5">
        {groups.map((group) => (
          <div key={group.key}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
              {group.label}
            </h3>
            <ul className="space-y-3">
              {group.items.map((item) => (
                <li key={item.expense.id}>
                  <ExpenseTicketCard
                    spaceId={spaceId}
                    item={item}
                    currency={currency}
                    memberById={memberById}
                    currentUserId={currentUserId}
                    highlight={item.expense.id === highlightId}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
