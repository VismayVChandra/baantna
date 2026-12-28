import {
  CalendarDays,
  ChartPie,
  FileText,
  MapPin,
  Plane,
  Plus,
  Settings,
  UserPlus,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { buttonVariants } from '../../../components/ui/button-variants';
import { useDocumentTitle } from '../../../lib/useDocumentTitle';
import { cn } from '../../../lib/utils';
import { formatTripDateRange } from '../../spaces/format';
import type { SpaceMemberProfile, SpaceRow, TripDetails } from '../../spaces/types';
import { tripCountdown, type TripPhase } from '../analytics';
import { useState } from 'react';

export interface TripHeroProps {
  space: SpaceRow;
  trip: TripDetails | null;
  members: SpaceMemberProfile[];
  archived: boolean;
  isManager: boolean;
  onAdd: () => void;
  onInvite: () => void;
}

const PHASE_CHIP: Record<Exclude<TripPhase, 'undated'>, string> = {
  upcoming: 'bg-info-soft text-info-ink',
  active: 'bg-success-soft text-success-ink',
  past: 'bg-surface-2 text-ink-muted',
};

/** Cover hero for the trip dashboard: name, destination, dates, countdown and member stack. */
export function TripHero({
  space,
  trip,
  members,
  archived,
  isManager,
  onAdd,
  onInvite,
}: TripHeroProps) {
  useDocumentTitle(space.name);
  const [now] = useState(() => new Date());
  const cover = space.cover_image_url?.trim() || null;
  const countdown = tripCountdown(trip?.start_date, trip?.end_date, now);
  const dates = trip ? formatTripDateRange(trip.start_date, trip.end_date) : '';
  const activeMembers = members.filter((member) => member.status === 'active');
  const shownMembers = activeMembers.slice(0, 5);
  const extraMembers = activeMembers.length - shownMembers.length;

  const phaseChipClass =
    countdown.phase === 'undated'
      ? ''
      : cover
        ? 'bg-white/15 text-white ring-1 ring-white/30 backdrop-blur-sm'
        : PHASE_CHIP[countdown.phase];

  return (
    <header className="overflow-hidden rounded-lg border border-border bg-surface shadow-card">
      <div
        className={cn(
          'relative isolate flex min-h-44 flex-col justify-end overflow-hidden p-5 sm:min-h-60 sm:p-6',
          !cover && 'bg-gradient-to-br from-info-soft via-primary-soft to-teal/20',
        )}
      >
        {cover ? (
          <>
            <img
              src={cover}
              alt=""
              loading="lazy"
              decoding="async"
              className="absolute inset-0 -z-20 h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-gradient-to-t from-black/80 via-black/45 to-black/15"
            />
          </>
        ) : (
          <Plane
            aria-hidden="true"
            className="absolute right-5 top-4 -z-10 h-16 w-16 rotate-12 text-info-ink/20 sm:right-7 sm:top-6 sm:h-24 sm:w-24"
          />
        )}

        <div className="relative min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'text-[11px] font-semibold uppercase tracking-[0.14em]',
                cover ? 'text-white/85' : 'text-primary-strong',
              )}
            >
              Trip
            </span>
            {countdown.label && (
              <span
                className={cn(
                  'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                  phaseChipClass,
                )}
              >
                {countdown.label}
              </span>
            )}
            {archived && (
              <span className="inline-flex items-center rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-semibold text-warning-ink">
                Archived
              </span>
            )}
          </div>

          <h1
            className={cn(
              'mt-2 break-words text-3xl font-bold sm:text-[34px]',
              cover ? 'text-white' : 'text-ink',
            )}
          >
            {space.name}
          </h1>

          {(trip?.destination || dates) && (
            <p
              className={cn(
                'mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-medium',
                cover ? 'text-white/90' : 'text-ink-muted',
              )}
            >
              {trip?.destination && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {trip.destination}
                </span>
              )}
              {dates && (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {dates}
                </span>
              )}
            </p>
          )}

          {space.description && (
            <p
              className={cn(
                'mt-2 max-w-2xl text-sm leading-relaxed',
                cover ? 'text-white/85' : 'text-ink-muted',
              )}
            >
              {space.description}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-border bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <ul
            className="flex items-center -space-x-2"
            aria-label={`${activeMembers.length} active ${activeMembers.length === 1 ? 'member' : 'members'}`}
          >
            {shownMembers.map((member) => (
              <li key={member.user_id} className="rounded-full ring-2 ring-surface">
                <Avatar
                  name={member.display_name}
                  src={member.avatar_url}
                  seed={member.user_id}
                  size="sm"
                />
              </li>
            ))}
            {extraMembers > 0 && (
              <li
                aria-label={`${extraMembers} more ${extraMembers === 1 ? 'member' : 'members'}`}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-2 text-[11px] font-semibold text-ink-muted ring-2 ring-surface"
              >
                +{extraMembers}
              </li>
            )}
          </ul>
          <span className="truncate text-xs text-ink-muted">
            {activeMembers.length} {activeMembers.length === 1 ? 'traveller' : 'travellers'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!archived && (
            <Button size="sm" onClick={onAdd}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add expense
            </Button>
          )}
          {!archived && isManager && (
            <Button variant="secondary" size="sm" onClick={onInvite}>
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Invite people
            </Button>
          )}
          <Link
            to={`/app/spaces/${space.id}/analytics`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <ChartPie className="h-4 w-4" aria-hidden="true" />
            Analytics
          </Link>
          <Link
            to={`/app/trips/${space.id}/export`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            Trip summary
          </Link>
          <Link
            to={`/app/spaces/${space.id}/settings`}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            {isManager ? 'Settings' : 'Details'}
          </Link>
        </div>
      </div>
    </header>
  );
}
