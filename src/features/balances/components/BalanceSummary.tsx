import { ArrowDownLeft, ArrowUpRight, CircleCheck, Clock } from 'lucide-react';
import { Card } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';

export interface BalanceSummaryProps {
  currency: string;
  myNet: bigint;
  pendingIncoming: bigint;
  pendingOutgoing: bigint;
}

/** Friendly hero answer to "where do I stand in this space?". */
export function BalanceSummary({
  currency,
  myNet,
  pendingIncoming,
  pendingOutgoing,
}: BalanceSummaryProps) {
  const owed = myNet > 0n;
  const owes = myNet < 0n;
  const amount = owes ? -myNet : myNet;

  return (
    <Card className="overflow-hidden">
      <div className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
              Your balance
            </p>
            <div
              aria-live="polite"
              className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1"
            >
              {myNet === 0n ? (
                <span className="flex items-center gap-2 text-xl font-bold text-ink sm:text-2xl">
                  <CircleCheck className="h-6 w-6 text-success-ink" aria-hidden="true" />
                  You&apos;re all settled up
                </span>
              ) : (
                <>
                  <span
                    className={cn(
                      'text-xl font-bold sm:text-2xl',
                      owes ? 'text-danger-ink' : 'text-success-ink',
                    )}
                  >
                    {owes ? 'You owe' : "You're owed"}
                  </span>
                  <span
                    className={cn(
                      'tnum text-2xl font-bold sm:text-3xl',
                      owes ? 'text-danger-ink' : 'text-success-ink',
                    )}
                  >
                    {formatPaise(amount, { currency })}
                  </span>
                </>
              )}
            </div>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-ink-muted">
              {owes
                ? 'Record a payment when you send it. Your balance updates once the other person confirms.'
                : owed
                  ? 'When someone pays you, confirm you received it so both balances update.'
                  : 'Nobody owes anybody in this space right now.'}
            </p>
          </div>
          <span
            aria-hidden="true"
            className={cn(
              'flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
              owes
                ? 'bg-danger-soft text-danger-ink'
                : owed
                  ? 'bg-success-soft text-success-ink'
                  : 'bg-surface-2 text-ink-muted',
            )}
          >
            {owes ? (
              <ArrowUpRight className="h-5 w-5" />
            ) : owed ? (
              <ArrowDownLeft className="h-5 w-5" />
            ) : (
              <CircleCheck className="h-5 w-5" />
            )}
          </span>
        </div>

        {(pendingIncoming > 0n || pendingOutgoing > 0n) && (
          <div className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
            {pendingIncoming > 0n && (
              <p className="flex items-start gap-2 leading-relaxed text-warning-ink">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  <span className="tnum font-semibold">
                    {formatPaise(pendingIncoming, { currency })}
                  </span>{' '}
                  from pending payments is waiting for your confirmation. It is not in your balance
                  yet.
                </span>
              </p>
            )}
            {pendingOutgoing > 0n && (
              <p className="flex items-start gap-2 leading-relaxed text-ink-muted">
                <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  You have recorded{' '}
                  <span className="tnum font-semibold">
                    {formatPaise(pendingOutgoing, { currency })}
                  </span>{' '}
                  awaiting confirmation. Balances stay unchanged until it is confirmed.
                </span>
              </p>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
