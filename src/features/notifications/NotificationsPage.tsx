import { formatDistanceToNow } from 'date-fns';
import {
  Bell,
  CheckCheck,
  ChevronRight,
  HandCoins,
  Heart,
  Map as MapIcon,
  MessageCircle,
  Receipt,
  Target,
  Trophy,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { friendlyError } from '../../lib/errors';
import { cn } from '../../lib/utils';
import type { NotificationRow } from '../../types/domain';
import { notificationTarget } from './links';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications } from './queries';

const CATEGORY_STYLE: Record<string, { icon: LucideIcon; tile: string }> = {
  invitations: { icon: UserPlus, tile: 'bg-teal-soft text-link' },
  space_expenses: { icon: Receipt, tile: 'bg-primary-soft text-primary-strong' },
  expense_changes: { icon: Receipt, tile: 'bg-warning-soft text-warning-ink' },
  settlements: { icon: HandCoins, tile: 'bg-success-soft text-success-ink' },
  trip_updates: { icon: MapIcon, tile: 'bg-info-soft text-info-ink' },
  goal_milestones: { icon: Target, tile: 'bg-warning-soft text-warning-ink' },
  wishlist_reminders: { icon: Heart, tile: 'bg-primary-soft text-primary-strong' },
  challenges: { icon: Trophy, tile: 'bg-teal-soft text-link' },
  comments_mentions: { icon: MessageCircle, tile: 'bg-info-soft text-info-ink' },
};

const FALLBACK_STYLE = { icon: Bell, tile: 'bg-surface-2 text-ink-muted' };

const FILTER_BUTTON =
  'inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

export default function NotificationsPage() {
  const { user } = useAuth();
  const { data: items = [], isLoading, isError, error, refetch } = useNotifications(user?.id);
  const markAll = useMarkAllNotificationsRead(user?.id);
  const markOne = useMarkNotificationRead(user?.id);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const unreadItems = useMemo(() => items.filter((item) => !item.read_at), [items]);
  const unread = unreadItems.length;
  const visible = filter === 'unread' ? unreadItems : items;

  const handleMarkAll = () => {
    markAll.mutate(undefined, {
      onSuccess: (count) => {
        toast.success(
          count && count > 0
            ? `Marked ${count} notification${count === 1 ? '' : 's'} as read`
            : 'All caught up',
        );
      },
      onError: (err) => toast.error(friendlyError(err)),
    });
  };

  const handleMarkOne = (item: NotificationRow) => {
    if (item.read_at) return;
    markOne.mutate(item.id, {
      onError: (err) => toast.error(friendlyError(err)),
    });
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Updates from your spaces, goals and invites — only what you've chosen to hear about."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleMarkAll}
            loading={markAll.isPending}
            disabled={unread === 0}
          >
            {!markAll.isPending && <CheckCheck className="h-4 w-4" aria-hidden="true" />}
            Mark all as read
          </Button>
        }
      />

      <div className="max-w-3xl">
        {!isLoading && !isError && items.length > 0 && (
          <div
            role="group"
            aria-label="Filter notifications"
            className="mb-4 inline-flex rounded-full border border-border bg-surface p-1"
          >
            <button
              type="button"
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
              className={cn(
                FILTER_BUTTON,
                filter === 'all'
                  ? 'bg-primary-soft text-primary-strong'
                  : 'text-ink-muted hover:bg-surface-2 hover:text-ink',
              )}
            >
              All
              <span className="tnum rounded-full bg-surface/80 px-1.5 py-0.5 text-[11px] font-bold leading-none">
                {items.length}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={filter === 'unread'}
              onClick={() => setFilter('unread')}
              className={cn(
                FILTER_BUTTON,
                filter === 'unread'
                  ? 'bg-primary-soft text-primary-strong'
                  : 'text-ink-muted hover:bg-surface-2 hover:text-ink',
              )}
            >
              Unread
              <span className="tnum rounded-full bg-surface/80 px-1.5 py-0.5 text-[11px] font-bold leading-none">
                {unread}
              </span>
            </button>
          </div>
        )}

        {isLoading ? (
          <Card className="overflow-hidden" aria-hidden="true">
            <span role="status" className="sr-only">
              Loading notifications…
            </span>
            <ul className="divide-y divide-border">
              {Array.from({ length: 3 }, (_, index) => (
                <li key={index} className="flex items-start gap-3.5 px-4 py-4 sm:px-6">
                  <Skeleton className="h-10 w-10 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3.5 w-full max-w-sm" />
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        ) : isError ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
          >
            <p className="text-sm text-danger-ink">{friendlyError(error)}</p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="You're all caught up"
            description="When someone adds a shared expense, confirms a settlement, or a goal milestone lands, you'll see it here."
          />
        ) : visible.length === 0 ? (
          <Card className="px-5 py-8 text-center sm:px-6">
            <p className="text-sm font-semibold text-ink">No unread notifications</p>
            <p className="mt-1 text-sm text-ink-muted">
              You&apos;re caught up. Switch back to All to read earlier updates.
            </p>
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-border">
              {visible.map((item) => {
                const style = CATEGORY_STYLE[item.category] ?? FALLBACK_STYLE;
                const Icon = style.icon;
                const unreadItem = !item.read_at;
                const timeAgo = formatDistanceToNow(new Date(item.created_at), { addSuffix: true });
                const target = notificationTarget(item);
                const titleClass = cn(
                  'text-[15px] leading-snug text-ink',
                  unreadItem ? 'font-semibold' : 'font-medium',
                );
                const titleContent = (
                  <>
                    {unreadItem && (
                      <>
                        <span
                          aria-hidden="true"
                          className="mr-2 inline-block h-2 w-2 rounded-full bg-primary align-middle"
                        />
                        <span className="sr-only">Unread: </span>
                      </>
                    )}
                    {item.title}
                  </>
                );

                return (
                  <li
                    key={item.id}
                    className={cn(
                      'flex items-start gap-3.5 px-4 py-4 sm:px-6',
                      unreadItem && 'bg-primary-soft/30',
                    )}
                  >
                    <span
                      className={cn(
                        'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-md',
                        style.tile,
                      )}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0 flex-1">
                          {target ? (
                            <Link
                              to={target}
                              onClick={() => handleMarkOne(item)}
                              className="group block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                            >
                              <span className="flex items-start gap-1.5">
                                <span className={titleClass}>{titleContent}</span>
                                <ChevronRight
                                  aria-hidden="true"
                                  className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                                />
                              </span>
                              {item.body && (
                                <span className="mt-0.5 block text-sm leading-relaxed text-ink-muted">
                                  {item.body}
                                </span>
                              )}
                            </Link>
                          ) : (
                            <>
                              <p className={titleClass}>{titleContent}</p>
                              {item.body && (
                                <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">
                                  {item.body}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                        <time dateTime={item.created_at} className="shrink-0 text-xs text-ink-muted">
                          {timeAgo}
                        </time>
                      </div>
                      {unreadItem ? (
                        <button
                          type="button"
                          onClick={() => handleMarkOne(item)}
                          disabled={markOne.isPending}
                          aria-label={`Mark "${item.title}" as read`}
                          className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-xs font-semibold text-primary-strong ring-1 ring-border transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Mark as read
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
