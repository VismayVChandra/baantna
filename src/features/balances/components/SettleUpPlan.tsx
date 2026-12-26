import { ArrowRight, CircleCheck, HandCoins, Scale } from 'lucide-react';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import type { Transfer } from '../../../lib/finance/settle';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import type { SpaceMemberProfile } from '../../spaces/types';
import { pendingFlows, recordableMax } from '../derive';

export interface SettleUpPlanProps {
  currency: string;
  currentUserId: string;
  transfers: Transfer[];
  byId: ReadonlyMap<string, SpaceMemberProfile>;
  netByUser: ReadonlyMap<string, bigint>;
  flows: ReturnType<typeof pendingFlows>;
  /** Open payments the current user recorded, keyed by payee id. */
  myPendingOutByPayee: ReadonlyMap<string, bigint>;
  /** Open payments others recorded to the current user, keyed by payer id. */
  myPendingInByPayer: ReadonlyMap<string, bigint>;
  planOk: boolean;
  archived: boolean;
  onRecord: (transfer: Transfer) => void;
}

/**
 * Recommended transfers computed from confirmed balances only. Pending claims
 * are annotations: they never change the suggestion, but they cap what can be
 * recorded next.
 */
export function SettleUpPlan({
  currency,
  currentUserId,
  transfers,
  byId,
  netByUser,
  flows,
  myPendingOutByPayee,
  myPendingInByPayer,
  planOk,
  archived,
  onRecord,
}: SettleUpPlanProps) {
  const nameOf = (userId: string) => byId.get(userId)?.display_name ?? 'Member';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-link" aria-hidden="true" />
          Settle up
        </CardTitle>
        <CardDescription>
          Suggested transfers based on confirmed balances. They are a guide to get everyone to zero
          - you choose what to record.
        </CardDescription>
      </CardHeader>

      {!planOk ? (
        <div className="px-5 py-4 sm:px-6">
          <p
            role="alert"
            className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-3 text-sm leading-relaxed text-warning-ink"
          >
            Balances are still syncing, so a settle-up plan isn&apos;t ready yet. Pull to refresh or
            try again in a moment.
          </p>
        </div>
      ) : transfers.length === 0 ? (
        <div className="border-t border-border px-5 py-6 sm:px-6">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-ink"
            >
              <CircleCheck className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">All settled up</p>
              <p className="mt-0.5 text-sm leading-relaxed text-ink-muted">
                No payments are needed in this space right now.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {transfers.map((transfer) => {
            const isFromMe = transfer.fromUserId === currentUserId;
            const isToMe = transfer.toUserId === currentUserId;
            const from = byId.get(transfer.fromUserId);
            const to = byId.get(transfer.toUserId);
            const fromName = isFromMe ? 'You' : nameOf(transfer.fromUserId);
            const toName = isToMe ? 'You' : nameOf(transfer.toUserId);
            const amount = formatPaise(transfer.amountPaise, { currency });

            const recordable = isFromMe
              ? recordableMax({
                  fromNet: netByUser.get(transfer.fromUserId) ?? 0n,
                  toNet: netByUser.get(transfer.toUserId) ?? 0n,
                  fromPendingOut: flows.outByUser.get(transfer.fromUserId) ?? 0n,
                  toPendingIn: flows.inByUser.get(transfer.toUserId) ?? 0n,
                })
              : 0n;
            const pendingOut = isFromMe ? (myPendingOutByPayee.get(transfer.toUserId) ?? 0n) : 0n;
            const pendingIn = isToMe ? (myPendingInByPayer.get(transfer.fromUserId) ?? 0n) : 0n;

            let note: string;
            if (isFromMe) {
              if (archived) {
                note = 'Restore this space to record a payment.';
              } else if (recordable <= 0n) {
                note =
                  pendingOut > 0n
                    ? `You already have ${formatPaise(pendingOut, { currency })} awaiting ${toName}'s confirmation.`
                    : 'This transfer is covered by pending payments awaiting confirmation.';
              } else if (pendingOut > 0n) {
                note = `You already have ${formatPaise(pendingOut, { currency })} awaiting confirmation. You can record up to ${formatPaise(recordable, { currency })} more.`;
              } else {
                note = `Once you have sent the money, record it here. ${toName} confirms it to update balances.`;
              }
            } else if (isToMe) {
              note =
                pendingIn > 0n
                  ? `${fromName} says they paid you ${formatPaise(pendingIn, { currency })} - confirm it in the pending payments above.`
                  : `Waiting for ${fromName} to pay you. They record the payment once they send it.`;
            } else {
              note = `Between ${fromName} and ${toName}.`;
            }

            const canAct = isFromMe && !archived && recordable > 0n;

            return (
              <li
                key={`${transfer.fromUserId}:${transfer.toUserId}:${transfer.amountPaise.toString()}`}
                className={cn('px-5 py-4 sm:px-6', isFromMe && 'bg-primary-soft/20')}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                      <Avatar
                        name={from?.display_name ?? 'Member'}
                        src={from?.avatar_url ?? null}
                        seed={transfer.fromUserId}
                        size="sm"
                      />
                      <ArrowRight className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                      <Avatar
                        name={to?.display_name ?? 'Member'}
                        src={to?.avatar_url ?? null}
                        seed={transfer.toUserId}
                        size="sm"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold leading-snug text-ink">
                        {fromName}{' '}
                        <span className="font-normal text-ink-muted" aria-hidden="true">
                          to
                        </span>{' '}
                        <span className="sr-only">to </span>
                        {toName}
                      </p>
                      <p className="tnum mt-0.5 text-base font-bold text-ink">{amount}</p>
                      <p className="mt-1 text-xs leading-relaxed text-ink-muted">{note}</p>
                    </div>
                  </div>

                  {canAct && (
                    <Button
                      size="sm"
                      onClick={() => onRecord(transfer)}
                      className="shrink-0 self-start sm:self-center"
                    >
                      <HandCoins className="h-4 w-4" aria-hidden="true" />
                      I paid this
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
