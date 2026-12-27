import { zodResolver } from '@hookform/resolvers/zod';
import {
  Archive,
  CircleAlert,
  MapPin,
  Plus,
  Ticket,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { Field } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Sheet } from '../../components/ui/Sheet';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { cn } from '../../lib/utils';
import { RoleBadge } from './components/Badges';
import { formatRelativeTime, formatTripDateRange } from './format';
import { useSpaces } from './queries';
import {
  joinCodeSchema,
  normalizeInviteCode,
  type JoinCodeValues,
} from './spaceSchemas';
import { spaceTypeMeta } from './spaceMeta';
import type { SpaceListItem } from './types';

export default function SpacesListPage() {
  const { user } = useAuth();
  const { data: items = [], isLoading, isError, error, refetch } = useSpaces(user?.id);
  const [joinOpen, setJoinOpen] = useState(false);

  const activeSpaces = items.filter((item) => item.space.status === 'active');
  const archivedSpaces = items.filter((item) => item.space.status === 'archived');

  return (
    <>
      <PageHeader
        title="Shared Spaces"
        description="Trips, roommates and dinners — split bills fairly and settle without awkwardness."
        actions={
          <>
            <Button variant="secondary" onClick={() => setJoinOpen(true)}>
              <Ticket className="h-4 w-4" aria-hidden="true" />
              Join with code
            </Button>
            <Link to="/app/spaces/new" className={buttonVariants({})}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create a space
            </Link>
          </>
        }
      />

      <div className="max-w-5xl">
        {isLoading ? (
          <div aria-hidden="true">
            <span role="status" className="sr-only">
              Loading your spaces…
            </span>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 3 }, (_, index) => (
                <div key={index} className="rounded-lg border border-border bg-surface p-5 shadow-card">
                  <div className="flex items-start gap-3">
                    <Skeleton className="h-11 w-11 rounded-md" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-4 w-2/3" />
                      <Skeleton className="h-3 w-1/3" />
                    </div>
                  </div>
                  <Skeleton className="mt-4 h-3.5 w-full" />
                  <Skeleton className="mt-2 h-3.5 w-4/5" />
                  <Skeleton className="mt-6 h-3 w-1/2" />
                </div>
              ))}
            </div>
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
          >
            <CircleAlert className="h-6 w-6 text-danger-ink" aria-hidden="true" />
            <p className="text-sm text-danger-ink">{friendlyError(error)}</p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No shared spaces yet"
            description="Create a space for a trip, your flat or a night out — or join one with an 8-character invite code."
            action={
              <div className="flex flex-col gap-2 sm:flex-row">
                <Link to="/app/spaces/new" className={buttonVariants({})}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Create a space
                </Link>
                <Button variant="secondary" onClick={() => setJoinOpen(true)}>
                  <Ticket className="h-4 w-4" aria-hidden="true" />
                  Join with code
                </Button>
              </div>
            }
          />
        ) : (
          <div className="space-y-10">
            <section aria-labelledby="active-spaces-heading">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 id="active-spaces-heading" className="text-lg font-bold text-ink">
                  Your spaces
                </h2>
                <span className="text-xs text-ink-muted">
                  {activeSpaces.length} {activeSpaces.length === 1 ? 'space' : 'spaces'}
                </span>
              </div>
              {activeSpaces.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-surface/60 px-5 py-6 text-sm text-ink-muted">
                  All your spaces are archived. Create a new space or restore one from its settings.
                </p>
              ) : (
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {activeSpaces.map((item) => (
                    <SpaceCard key={item.space.id} item={item} />
                  ))}
                </ul>
              )}
            </section>

            {archivedSpaces.length > 0 && (
              <section aria-labelledby="archived-spaces-heading">
                <div className="mb-3 flex items-baseline justify-between gap-3">
                  <h2 id="archived-spaces-heading" className="text-lg font-bold text-ink">
                    Archived
                  </h2>
                  <span className="text-xs text-ink-muted">
                    Read-only until the owner restores them
                  </span>
                </div>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {archivedSpaces.map((item) => (
                    <SpaceCard key={item.space.id} item={item} />
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>

      <JoinCodeSheet open={joinOpen} onClose={() => setJoinOpen(false)} />
    </>
  );
}

function SpaceCard({ item }: { item: SpaceListItem }) {
  const { space, summary, trip, myRole } = item;
  const meta = spaceTypeMeta(space.type);
  const Icon = meta.icon;
  const memberCount = summary?.active_member_count ?? 0;
  const spent = formatPaise(
    summary ? BigInt(summary.total_spent_paise) : 0n,
    { currency: space.currency },
  );
  const tripLine = trip
    ? [trip.destination, formatTripDateRange(trip.start_date, trip.end_date)]
        .filter(Boolean)
        .join(' · ')
    : '';
  const lastActivity = summary?.last_expense_at ?? null;

  return (
    <li className="flex">
      <Link
        to={`/app/spaces/${space.id}`}
        className="group flex w-full flex-col rounded-lg border border-border bg-surface p-5 shadow-card transition-colors hover:border-primary-strong/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <div className="flex items-start gap-3">
          {space.cover_image_url ? (
            <img
              src={space.cover_image_url}
              alt=""
              loading="lazy"
              className="h-11 w-11 shrink-0 rounded-md border border-border object-cover"
            />
          ) : (
            <span
              className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-md', meta.tile)}
              aria-hidden="true"
            >
              <Icon className="h-5 w-5" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-bold text-ink transition-colors group-hover:text-primary-strong">
              {space.name}
            </h3>
            <p className="mt-0.5 text-xs text-ink-muted">
              {meta.label} · {space.currency}
            </p>
          </div>
          {space.status === 'archived' ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold text-ink-muted">
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              Archived
            </span>
          ) : myRole && myRole !== 'member' ? (
            <RoleBadge role={myRole} />
          ) : null}
        </div>

        {space.description && (
          <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-ink-muted">{space.description}</p>
        )}
        {tripLine && (
          <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{tripLine}</span>
          </p>
        )}

        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3 border-t border-border pt-3.5 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              {memberCount} {memberCount === 1 ? 'member' : 'members'}
            </span>
            <span className="tnum font-medium text-ink">{spent} spent</span>
          </div>
          <p className="mt-1.5 text-[11px] text-ink-muted">
            {lastActivity
              ? `Last expense ${formatRelativeTime(lastActivity)}`
              : `Started ${formatRelativeTime(space.created_at)}`}
          </p>
        </div>
      </Link>
    </li>
  );
}

function JoinCodeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<JoinCodeValues>({
    resolver: zodResolver(joinCodeSchema),
    defaultValues: { code: '' },
  });

  useEffect(() => {
    if (open) reset({ code: '' });
  }, [open, reset]);

  const submit = handleSubmit((values) => {
    const code = normalizeInviteCode(values.code);
    onClose();
    navigate(`/join/code/${code}`);
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Join with an invite code"
      description="Enter the 8-character code you were sent. If you have an invite link, just open it."
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field
          id="join-code"
          label="Invite code"
          error={errors.code?.message}
          hint="Letters and numbers only. Spaces and dashes are ignored."
        >
          {(aria) => (
            <Input
              id="join-code"
              placeholder="e.g. K7M2QW9X"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={16}
              className="font-mono uppercase tracking-[0.2em]"
              invalid={Boolean(errors.code)}
              {...aria}
              {...register('code')}
            />
          )}
        </Field>
        <Button type="submit" fullWidth size="lg">
          Join space
        </Button>
      </form>
    </Sheet>
  );
}
