import { History, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { formatDateTime, formatRelativeTime } from '../../spaces/format';
import type { SpaceMemberProfile } from '../../spaces/types';
import { canReverseSettlement, settlementMethodMeta, toPaise } from '../format';
import type { SettlementConfirmationRow, SettlementRow } from '../types';
import { SettlementMethodIcon, SettlementStatusBadge } from './SettlementBadges';

export interface SettlementHistoryProps {
  currency: string;
  settlements: SettlementRow[];
  confirmations: SettlementConfirmationRow[];
  byId: ReadonlyMap<string, SpaceMemberProfile>;
  currentUserId: string;
  archived: boolean;
  reversingId: string | null;
  onReverse: (settlement: SettlementRow) => void;
}

const COMMENT_LABEL: Record<string, string> = {
  confirmed: 'Confirmation note',
  disputed: 'Dispute note',
  cancelled: 'Cancellation note',
  reversed: 'Reversal reason',
};

/** Timeline of every settlement (confirmed and otherwise) with its status trail. */
export function SettlementHistory({
  currency,
  settlements,
  confirmations,
  byId,
  currentUserId,
  archived,
  reversingId,
  onReverse,
}: SettlementHistoryProps) {
  const nameOf = (userId: string) => byId.get(userId)?.display_name ?? 'Member';
  const [now] = useState(() => Date.now());

  const commentBySettlement = new Map<string, { action: string; comment: string }>();
  for (const confirmation of confirmations) {
    const comment = confirmation.comment?.trim();
    if (comment) {
      commentBySettlement.set(confirmation.settlement_id, {
        action: confirmation.action,
        comment,
      });
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          Payment history
          {settlements.length > 0 && (
            <span className="tnum rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-ink-muted">
              {settlements.length}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          Only confirmed payments move balances. Pending, disputed, cancelled and reversed payments
          leave balances unchanged.
        </CardDescription>
      </CardHeader>

      {settlements.length === 0 ? (
        <p className="border-t border-border px-5 py-5 text-sm leading-relaxed text-ink-muted sm:px-6">
          No payments recorded yet. When you or someone else records a payment, it shows up here
          with its status.
        </p>
      ) : (
        <ol className="mt-4 divide-y divide-border border-t border-border">
          {settlements.map((settlement) => {
            const fromMe = settlement.from_user_id === currentUserId;
            const toMe = settlement.to_user_id === currentUserId;
            const fromName = fromMe ? 'You' : nameOf(settlement.from_user_id);
            const toName = toMe ? 'You' : nameOf(settlement.to_user_id);
            const sentence = fromMe
              ? `You paid ${toName}`
              : toMe
                ? `${fromName} paid you`
                : `${fromName} paid ${toName}`;
            const amount = formatPaise(toPaise(settlement.amount_paise), { currency });
            const method = settlementMethodMeta(settlement.method);
            const note = commentBySettlement.get(settlement.id);
            const reasonText = note?.comment ?? settlement.reversal_reason ?? null;
            const reasonLabel = note
              ? (COMMENT_LABEL[note.action] ?? 'Note')
              : 'Reversal reason';
            const canReverse =
              !archived && canReverseSettlement(settlement, currentUserId, now);
            const isReversing = reversingId === settlement.id;

            return (
              <li key={settlement.id} className="flex gap-3.5 px-5 py-4 sm:px-6">
                <SettlementMethodIcon method={settlement.method} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-snug text-ink">{sentence}</p>
                      <p className="tnum mt-0.5 text-base font-bold text-ink">{amount}</p>
                    </div>
                    <SettlementStatusBadge status={settlement.status} />
                  </div>

                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                    <span>{method.label}</span>
                    <span aria-hidden="true">-</span>
                    <span title={formatDateTime(settlement.created_at)}>
                      {formatRelativeTime(settlement.created_at)}
                    </span>
                    {settlement.status === 'confirmed' && settlement.confirmed_at && (
                      <>
                        <span aria-hidden="true">-</span>
                        <span title={formatDateTime(settlement.confirmed_at)}>
                          confirmed {formatRelativeTime(settlement.confirmed_at)}
                        </span>
                      </>
                    )}
                    {settlement.status === 'reversed' && settlement.reversed_at && (
                      <>
                        <span aria-hidden="true">-</span>
                        <span title={formatDateTime(settlement.reversed_at)}>
                          reversed {formatRelativeTime(settlement.reversed_at)}
                        </span>
                      </>
                    )}
                  </p>

                  {(settlement.note || settlement.reference) && (
                    <p className="mt-1.5 break-words text-xs leading-relaxed text-ink-muted">
                      {settlement.note && (
                        <>
                          <span className="font-semibold text-ink">Note:</span> {settlement.note}
                        </>
                      )}
                      {settlement.note && settlement.reference && (
                        <span aria-hidden="true"> - </span>
                      )}
                      {settlement.reference && (
                        <>
                          <span className="font-semibold text-ink">Reference:</span>{' '}
                          {settlement.reference}
                        </>
                      )}
                    </p>
                  )}

                  {reasonText && (
                    <p className="mt-2 break-words rounded-md bg-surface-2 px-3 py-2 text-xs leading-relaxed text-ink-muted">
                      <span className="font-semibold text-ink">{reasonLabel}:</span> {reasonText}
                    </p>
                  )}

                  {canReverse && (
                    <div className="mt-2.5">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={isReversing}
                        disabled={reversingId !== null && !isReversing}
                        onClick={() => onReverse(settlement)}
                      >
                        {!isReversing && <Undo2 className="h-4 w-4" aria-hidden="true" />}
                        Reverse payment
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
