import { Ban, Clock } from 'lucide-react';
import { Avatar } from '../../../components/ui/Avatar';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import type { SpaceMemberProfile } from '../../spaces/types';
import { isOpenSettlement, toPaise } from '../format';
import type { SettlementRow } from '../types';

export interface MemberBalancesCardProps {
  currency: string;
  currentUserId: string;
  members: SpaceMemberProfile[];
  netByUser: ReadonlyMap<string, bigint>;
  /** All settlements in the space; only open ones between you and each member are shown. */
  settlements: readonly SettlementRow[];
}

/**
 * One row per active member with their confirmed net position and chips for
 * any pending or disputed payment between them and the current user.
 */
export function MemberBalancesCard({
  currency,
  currentUserId,
  members,
  netByUser,
  settlements,
}: MemberBalancesCardProps) {
  const openSettlements = settlements.filter(isOpenSettlement);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Member balances</CardTitle>
        <CardDescription>
          Confirmed positions in this space. Pending and disputed payments are shown as notes and
          do not change these numbers.
        </CardDescription>
      </CardHeader>

      {members.length === 0 ? (
        <p className="px-5 pb-5 pt-4 text-sm text-ink-muted sm:px-6 sm:pb-6">
          No active members to show.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {members.map((member) => {
            const isSelf = member.user_id === currentUserId;
            const net = netByUser.get(member.user_id) ?? 0n;
            const owed = net > 0n;
            const owes = net < 0n;
            const name = isSelf ? 'You' : member.display_name;
            const positionLabel = owes
              ? isSelf
                ? 'You owe'
                : `${name} owes`
              : owed
                ? isSelf
                  ? "You're owed"
                  : `${name} is owed`
                : 'Settled up';

            const pairOpen = openSettlements.filter(
              (settlement) =>
                (settlement.from_user_id === currentUserId &&
                  settlement.to_user_id === member.user_id) ||
                (settlement.from_user_id === member.user_id &&
                  settlement.to_user_id === currentUserId),
            );

            return (
              <li key={member.user_id} className="px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <Avatar
                    name={member.display_name}
                    src={member.avatar_url}
                    seed={member.user_id}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold text-ink">
                      <span className="truncate">{member.display_name}</span>
                      {isSelf && (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                          You
                        </span>
                      )}
                    </p>
                    <p
                      className={cn(
                        'mt-0.5 text-sm',
                        owes
                          ? 'text-danger-ink'
                          : owed
                            ? 'text-success-ink'
                            : 'text-ink-muted',
                      )}
                    >
                      {positionLabel}
                      {net !== 0n && (
                        <>
                          {' '}
                          <span className="tnum font-semibold">
                            {formatPaise(owed ? net : -net, { currency })}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  {net !== 0n && (
                    <span
                      className={cn(
                        'tnum shrink-0 text-[15px] font-bold',
                        owes ? 'text-danger-ink' : 'text-success-ink',
                      )}
                    >
                      {formatPaise(net, { currency, signDisplay: 'always' })}
                    </span>
                  )}
                </div>

                {pairOpen.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5 sm:pl-[3.25rem]">
                    {pairOpen.map((settlement) => {
                      const amount = formatPaise(toPaise(settlement.amount_paise), { currency });
                      const disputed = settlement.status === 'disputed';
                      const outgoing = settlement.from_user_id === currentUserId;
                      const text = outgoing
                        ? disputed
                          ? `You recorded ${amount} to ${member.display_name} - marked not received`
                          : `You recorded ${amount} to ${member.display_name} - awaiting confirmation`
                        : disputed
                          ? `${member.display_name} says they paid you ${amount} - marked not received`
                          : `${member.display_name} says they paid you ${amount} - awaiting your confirmation`;

                      return (
                        <li
                          key={settlement.id}
                          className={cn(
                            'flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-xs leading-relaxed',
                            disputed
                              ? 'bg-danger-soft text-danger-ink'
                              : 'bg-warning-soft text-warning-ink',
                          )}
                        >
                          {disputed ? (
                            <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>{text}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
