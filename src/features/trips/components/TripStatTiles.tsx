import { Receipt, Scale, Users, Wallet, type LucideIcon } from 'lucide-react';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import type { TripAnalytics } from '../analytics';

export interface TripStatTilesProps {
  analytics: TripAnalytics;
  /** Confirmed net position from space_member_balances (positive = owed, negative = owes). */
  myNetPaise: bigint;
  currency: string;
}

/** Stat tiles: total spent, your share, your net position, cost per person. */
export function TripStatTiles({ analytics, myNetPaise, currency }: TripStatTilesProps) {
  const { totalSpentPaise, yourSharePaise, costPerParticipantPaise, expenseCount, personalCount } =
    analytics;

  const netValue =
    myNetPaise === 0n
      ? formatPaise(0n, { currency })
      : formatPaise(myNetPaise, {
          currency,
          signDisplay: myNetPaise > 0n ? 'always' : 'auto',
        });
  const netHint =
    myNetPaise > 0n ? "You're owed" : myNetPaise < 0n ? 'You owe' : 'Settled up';
  const netTone =
    myNetPaise > 0n ? 'text-success-ink' : myNetPaise < 0n ? 'text-danger-ink' : 'text-ink';

  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile
        icon={Wallet}
        iconTone="bg-primary-soft text-primary-strong"
        label="Total spent"
        value={formatPaise(totalSpentPaise, { currency })}
        hint={`${expenseCount} active ${expenseCount === 1 ? 'expense' : 'expenses'}`}
      />
      <StatTile
        icon={Receipt}
        iconTone="bg-teal-soft text-link"
        label="Your share"
        value={formatPaise(yourSharePaise, { currency })}
        hint={
          personalCount > 0
            ? `Includes ${personalCount} personal ${personalCount === 1 ? 'purchase' : 'purchases'}`
            : 'Your share of active expenses'
        }
      />
      <StatTile
        icon={Scale}
        iconTone={
          myNetPaise > 0n
            ? 'bg-success-soft text-success-ink'
            : myNetPaise < 0n
              ? 'bg-danger-soft text-danger-ink'
              : 'bg-surface-2 text-ink-muted'
        }
        label="Your net position"
        value={netValue}
        valueClass={netTone}
        hint={netHint}
      />
      <StatTile
        icon={Users}
        iconTone="bg-info-soft text-info-ink"
        label="Cost per person"
        value={formatPaise(costPerParticipantPaise, { currency })}
        hint={
          analytics.participantCount > 0
            ? `Across ${analytics.participantCount} ${
                analytics.participantCount === 1 ? 'participant' : 'participants'
              }`
            : 'No participants yet'
        }
      />
    </dl>
  );
}

function StatTile({
  icon: Icon,
  iconTone,
  label,
  value,
  hint,
  valueClass,
}: {
  icon: LucideIcon;
  iconTone: string;
  label: string;
  value: string;
  hint?: string;
  valueClass?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-surface p-4 shadow-card">
      <dt className="flex items-center gap-2 text-xs font-medium text-ink-muted">
        <span
          aria-hidden="true"
          className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md', iconTone)}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        {label}
      </dt>
      <dd
        className={cn('tnum mt-2 truncate text-lg font-bold text-ink sm:text-xl', valueClass)}
        title={value}
      >
        {value}
      </dd>
      {hint && (
        <p className="mt-1 truncate text-xs text-ink-muted" title={hint}>
          {hint}
        </p>
      )}
    </div>
  );
}
