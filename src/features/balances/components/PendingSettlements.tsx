import { Ban, CircleAlert, Clock, HandCoins } from 'lucide-react';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { formatDateTime, formatRelativeTime } from '../../spaces/format';
import type { SpaceMemberProfile } from '../../spaces/types';
import { settlementMethodMeta, toPaise } from '../format';
import type { SettlementRow } from '../types';
import { SettlementStatusBadge } from './SettlementBadges';

function displayName(
  byId: ReadonlyMap<string, SpaceMemberProfile>,
  userId: string,
): string {
  return byId.get(userId)?.display_name ?? 'A member';
}

function avatarFor(
  byId: ReadonlyMap<string, SpaceMemberProfile>,
  userId: string,
): { name: string; src: string | null } {
  const member = byId.get(userId);
  return { name: member?.display_name ?? 'Member', src: member?.avatar_url ?? null };
}

function PaymentMeta({ settlement }: { settlement: SettlementRow }) {
  const method = settlementMethodMeta(settlement.method);
  return (
    <div className="mt-2 space-y-1 text-xs leading-relaxed text-ink-muted">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span>{method.label}</span>
        <span aria-hidden="true">-</span>
        <span title={formatDateTime(settlement.created_at)}>
          {formatRelativeTime(settlement.created_at)}
        </span>
      </p>
      {settlement.note && (
        <p className="break-words text-ink">
          <span className="font-semibold text-ink-muted">Note:</span> {settlement.note}
        </p>
      )}
      {settlement.reference && (
        <p className="break-words">
          <span className="font-semibold text-ink-muted">Reference:</span> {settlement.reference}
        </p>
      )}
    </div>
  );
}

export interface ConfirmReceiptsCardProps {
  currency: string;
  incoming: SettlementRow[];
  byId: ReadonlyMap<string, SpaceMemberProfile>;
  archived: boolean;
  confirmingId: string | null;
  onConfirm: (settlement: SettlementRow) => void;
  onDispute: (settlement: SettlementRow) => void;
}

/** Prominent callout for payees: someone says they paid you. */
export function ConfirmReceiptsCard({
  currency,
  incoming,
  byId,
  archived,
  confirmingId,
  onConfirm,
  onDispute,
}: ConfirmReceiptsCardProps) {
  if (incoming.length === 0) return null;

  return (
    <Card className="border-warning/35">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HandCoins className="h-4 w-4 text-warning-ink" aria-hidden="true" />
          Confirm payments you received
          <span className="tnum rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-ink">
            {incoming.length}
          </span>
        </CardTitle>
        <CardDescription>
          Someone recorded a payment to you. Balances change only after you confirm you received
          it. If you didn&apos;t get it, mark it as not received - nothing is auto-confirmed.
        </CardDescription>
      </CardHeader>

      <ul className="mt-4 divide-y divide-border border-t border-border">
        {incoming.map((settlement) => {
          const name = displayName(byId, settlement.from_user_id);
          const avatar = avatarFor(byId, settlement.from_user_id);
          const amount = formatPaise(toPaise(settlement.amount_paise), { currency });
          const disputed = settlement.status === 'disputed';
          const isConfirming = confirmingId === settlement.id;

          return (
            <li key={settlement.id} className="px-5 py-4 sm:px-6">
              <div className="flex items-start gap-3">
                <Avatar name={avatar.name} src={avatar.src} seed={settlement.from_user_id} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                    <p className="min-w-0 text-sm leading-relaxed text-ink">
                      <span className="font-semibold">{name}</span> says they paid you{' '}
                      <span className="tnum font-bold">{amount}</span>
                    </p>
                    <SettlementStatusBadge status={settlement.status} />
                  </div>
                  <PaymentMeta settlement={settlement} />
                  {disputed && (
                    <p className="mt-2 flex items-start gap-1.5 rounded-md bg-danger-soft px-2.5 py-1.5 text-xs leading-relaxed text-danger-ink">
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        You marked this as not received. If it arrived after all, confirm it below;
                        otherwise {name} can cancel it.
                      </span>
                    </p>
                  )}

                  {archived ? (
                    <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                      Restore this space to confirm or dispute this payment.
                    </p>
                  ) : (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        loading={isConfirming}
                        disabled={confirmingId !== null && !isConfirming}
                        onClick={() => onConfirm(settlement)}
                      >
                        {!isConfirming && <HandCoins className="h-4 w-4" aria-hidden="true" />}
                        Yes, received
                      </Button>
                      {!disputed && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={confirmingId !== null}
                          onClick={() => onDispute(settlement)}
                        >
                          <Ban className="h-4 w-4" aria-hidden="true" />
                          Not received
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export interface PendingOutgoingCardProps {
  currency: string;
  outgoing: SettlementRow[];
  byId: ReadonlyMap<string, SpaceMemberProfile>;
  archived: boolean;
  onCancel: (settlement: SettlementRow) => void;
}

/** Payer's open claims, with cancel actions. */
export function PendingOutgoingCard({
  currency,
  outgoing,
  byId,
  archived,
  onCancel,
}: PendingOutgoingCardProps) {
  if (outgoing.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-warning-ink" aria-hidden="true" />
          Waiting for confirmation
          <span className="tnum rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink-muted">
            {outgoing.length}
          </span>
        </CardTitle>
        <CardDescription>
          Payments you recorded stay pending until the person you paid confirms. You can cancel a
          payment that hasn&apos;t happened.
        </CardDescription>
      </CardHeader>

      <ul className="mt-4 divide-y divide-border border-t border-border">
        {outgoing.map((settlement) => {
          const name = displayName(byId, settlement.to_user_id);
          const avatar = avatarFor(byId, settlement.to_user_id);
          const amount = formatPaise(toPaise(settlement.amount_paise), { currency });
          const disputed = settlement.status === 'disputed';

          return (
            <li key={settlement.id} className="px-5 py-4 sm:px-6">
              <div className="flex items-start gap-3">
                <Avatar name={avatar.name} src={avatar.src} seed={settlement.to_user_id} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                    <p className="min-w-0 text-sm leading-relaxed text-ink">
                      You recorded <span className="tnum font-bold">{amount}</span> to{' '}
                      <span className="font-semibold">{name}</span>
                    </p>
                    <SettlementStatusBadge status={settlement.status} />
                  </div>
                  <PaymentMeta settlement={settlement} />
                  <p
                    className={cn(
                      'mt-2 flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-xs leading-relaxed',
                      disputed
                        ? 'bg-danger-soft text-danger-ink'
                        : 'bg-warning-soft text-warning-ink',
                    )}
                  >
                    {disputed ? (
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {disputed
                        ? `${name} marked this as not received. Cancel it if you agree, or sort it out together.`
                        : `Waiting for ${name} to confirm they received it.`}
                    </span>
                  </p>

                  {archived ? (
                    <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                      Restore this space to cancel or resolve this payment.
                    </p>
                  ) : (
                    <div className="mt-3">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onCancel(settlement)}
                      >
                        <Ban className="h-4 w-4" aria-hidden="true" />
                        Cancel payment
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
