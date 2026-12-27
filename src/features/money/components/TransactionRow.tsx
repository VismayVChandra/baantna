import { RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '../../../lib/utils';
import { TX_TAG_META, categoryVisual } from '../categories';
import { formatSignedTransactionAmount, formatTransactionDay, toPaise } from '../format';
import type { PersonalCategoryRow, PersonalTransactionRow } from '../types';

export interface TransactionRowProps {
  tx: PersonalTransactionRow;
  category: PersonalCategoryRow | undefined;
  currency: string;
  /** Show the quick "Refund" shortcut on expense rows (transactions list). */
  showRefundAction?: boolean;
}

/** One personal transaction row: category glyph, title, date, signed amount. */
export function TransactionRow({ tx, category, currency, showRefundAction = false }: TransactionRowProps) {
  const visual = categoryVisual(
    category,
    tx.type === 'income' ? 'Income' : tx.type === 'refund' ? 'Refund' : 'Uncategorised',
  );
  const Icon = visual.Icon;
  const amount = toPaise(tx.amount_paise);
  const signed = formatSignedTransactionAmount(tx.type, amount, currency);
  const positive = tx.type !== 'expense';
  const tagLabel = tx.type === 'expense' && tx.tag ? TX_TAG_META[tx.tag]?.label : null;

  return (
    <li className="flex items-center gap-1.5">
      <Link
        to={`/app/money/transactions/${tx.id}/edit`}
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-md px-1.5 py-2.5 transition-colors hover:bg-surface-2/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <span
          aria-hidden="true"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md"
          style={{ color: visual.color, backgroundColor: `${visual.color}1f` }}
        >
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-ink group-hover:text-primary-strong">
              {tx.title}
            </span>
            {tx.type === 'refund' && (
              <span className="shrink-0 rounded-full bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold leading-none text-warning-ink">
                Refund
              </span>
            )}
          </span>
          <span className="mt-0.5 block truncate text-xs text-ink-muted">
            {formatTransactionDay(tx.occurred_at)}
            {' · '}
            {tx.type === 'refund' ? 'Refund' : visual.name}
            {tagLabel ? ` · ${tagLabel}` : ''}
          </span>
        </span>
        <span
          className={cn(
            'tnum shrink-0 text-sm font-bold',
            positive ? 'text-success-ink' : 'text-ink',
          )}
        >
          {signed}
        </span>
      </Link>
      {showRefundAction && tx.type === 'expense' && (
        <Link
          to={`/app/money/transactions/new?type=refund&refundOf=${tx.id}`}
          aria-label={`Refund ${tx.title}`}
          title="Record a refund for this expense"
          className="inline-flex h-11 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-semibold text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Refund</span>
        </Link>
      )}
    </li>
  );
}
