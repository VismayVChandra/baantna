import { MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { categoryMeta, splitMethodMeta } from '../expenseMeta';
import { formatFxSnapshot, formatTimeOfDay, memberName } from '../format';
import type { FeedExpense } from '../types';
import { formatDateTime } from '../../spaces/format';
import type { SpaceMemberProfile } from '../../spaces/types';

export interface ExpenseTicketCardProps {
  spaceId: string;
  item: FeedExpense;
  currency: string;
  memberById: ReadonlyMap<string, SpaceMemberProfile>;
  currentUserId: string;
  /** Recently added ticket gets a brief highlight ring. */
  highlight?: boolean;
}

/** Feed ticket: category tile, title, amount, dashed perforation + who paid / your share. */
export function ExpenseTicketCard({
  spaceId,
  item,
  currency,
  memberById,
  currentUserId,
  highlight = false,
}: ExpenseTicketCardProps) {
  const { expense, payers, participants, commentCount } = item;
  const voided = expense.status === 'voided';
  const meta = categoryMeta(expense.category);
  const Icon = meta.icon;
  const splitMeta = splitMethodMeta(expense.split_method);
  const time = formatTimeOfDay(expense.occurred_at);
  const createdAt = formatDateTime(expense.created_at);

  const amount = BigInt(expense.amount_paise);
  const amountLabel = formatPaise(amount, { currency });

  const payerLabel = (() => {
    if (payers.length === 0) return 'Unknown payer';
    const first = memberName(memberById, payers[0]!.user_id);
    if (payers.length === 1) return first;
    return `${first} + ${payers.length - 1} more`;
  })();

  const yourShareEntry = participants.find((participant) => participant.user_id === currentUserId);
  const yourShare = yourShareEntry ? BigInt(yourShareEntry.share_paise) : null;
  const peopleCount = participants.length;
  const isPersonal = peopleCount === 1;
  const fxLabel = formatFxSnapshot(expense, currency);

  return (
    <Link
      to={`/app/spaces/${spaceId}/expenses/${expense.id}`}
      className={cn(
        'group relative block overflow-hidden rounded-lg border border-border bg-surface shadow-card transition-colors hover:border-primary-strong/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
        highlight && 'border-primary-strong ring-2 ring-primary-strong/40 ring-offset-2 ring-offset-bg',
      )}
      title={createdAt ? `Added ${createdAt}` : undefined}
    >
      <div className="flex items-start gap-3.5 p-4 sm:p-5">
        <span
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-md',
            meta.tile,
          )}
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-[15px] font-semibold text-ink transition-colors group-hover:text-primary-strong">
                {expense.title}
              </h3>
              {isPersonal && (
                <span className="shrink-0 rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-strong">
                  personal
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-ink-muted">
              {meta.label}
              {time ? ` · ${time}` : ''}
            </p>
            {fxLabel && (
              <p className="tnum mt-0.5 truncate text-xs text-ink-muted" title={fxLabel}>
                {fxLabel}
              </p>
            )}
          </div>
          <div className="shrink-0 text-right">
            <p
              className={cn(
                'tnum text-[17px] font-bold leading-tight',
                voided ? 'text-ink-muted line-through' : 'text-ink',
              )}
            >
              {amountLabel}
            </p>
            {voided && (
              <span className="mt-1 inline-flex items-center rounded-full bg-danger-soft px-2 py-0.5 text-[11px] font-semibold text-danger-ink">
                Voided
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-dashed border-border px-4 py-3 text-xs text-ink-muted sm:px-5">
        <span className="min-w-0 truncate">Paid by {payerLabel}</span>
        <span aria-hidden="true">·</span>
        <span className="tnum whitespace-nowrap">
          {peopleCount} {peopleCount === 1 ? 'person' : 'people'} · {splitMeta.short}
        </span>
        {yourShare !== null && (
          <>
            <span aria-hidden="true">·</span>
            <span className={cn('tnum whitespace-nowrap', voided ? 'line-through' : 'font-medium text-ink')}>
              Your share {formatPaise(yourShare, { currency })}
            </span>
          </>
        )}
        {commentCount > 0 && (
          <span className="ml-auto inline-flex items-center gap-1 whitespace-nowrap">
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            {commentCount}
            <span className="sr-only">
              {commentCount === 1 ? ' comment' : ' comments'}
            </span>
          </span>
        )}
      </div>
    </Link>
  );
}
