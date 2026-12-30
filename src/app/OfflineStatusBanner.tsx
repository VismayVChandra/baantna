import { CircleAlert, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../components/ui/Button';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Sheet } from '../components/ui/Sheet';
import {
  removeQueuedExpense,
  retryQueuedExpense,
  type QueuedExpense,
} from '../features/expenses/offlineQueue';
import { useOfflineSync } from '../features/expenses/useOfflineSync';
import { formatPaise } from '../lib/finance/money';
import { cn } from '../lib/utils';
import { useAuth } from './auth-context';

function queuedTotalPaise(entry: QueuedExpense): bigint {
  try {
    let total = BigInt(entry.payload.base_amount_paise);
    for (const charge of entry.payload.charges ?? []) total += BigInt(charge.amount_paise);
    return total < 0n ? 0n : total;
  } catch {
    return 0n;
  }
}

function savedLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Saved offline';
  return `Saved ${date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })}`;
}

/**
 * Connectivity + offline-queue status. Shows a quiet banner while offline and opens a
 * sheet listing queued expense creates, their sync state and any validation error.
 */
export function OfflineStatusBanner() {
  const { user } = useAuth();
  const { entries, online, syncing, retryNow } = useOfflineSync(user?.id);
  const [open, setOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<QueuedExpense | null>(null);

  const pending = entries.filter((entry) => !entry.failed);
  const failed = entries.filter((entry) => entry.failed);

  if (online && entries.length === 0) return null;

  let message: string;
  if (!online) {
    message =
      pending.length > 0
        ? `You're offline. ${pending.length} ${pending.length === 1 ? 'expense is' : 'expenses are'} saved and will sync automatically when you reconnect. Balances may be out of date.`
        : "You're offline — showing last-known data. Shared balances may be out of date.";
  } else if (failed.length > 0) {
    message =
      failed.length === 1
        ? "1 offline expense couldn't sync."
        : `${failed.length} offline expenses couldn't sync.`;
  } else {
    message =
      pending.length === 1
        ? 'Syncing 1 saved offline expense…'
        : `Syncing ${pending.length} saved offline expenses…`;
  }

  const tone = !online
    ? 'border-warning/35 bg-warning-soft text-warning-ink'
    : failed.length > 0
      ? 'border-danger/30 bg-danger-soft text-danger-ink'
      : 'border-teal/30 bg-teal-soft text-ink';

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        className={cn(
          'mb-4 flex flex-col gap-2 rounded-md border px-3 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between',
          tone,
        )}
      >
        <span className="flex items-start gap-2.5">
          {!online ? (
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : failed.length > 0 ? (
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <RefreshCw
              className={cn('mt-0.5 h-4 w-4 shrink-0', syncing && 'animate-spin')}
              aria-hidden="true"
            />
          )}
          <span className="leading-relaxed">{message}</span>
        </span>
        <div className="flex shrink-0 items-center gap-2 pl-6 sm:pl-0">
          {online && failed.length === 0 && pending.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={retryNow}
              loading={syncing}
              className="min-h-9"
            >
              Sync now
            </Button>
          )}
          {entries.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setOpen(true)} className="min-h-9">
              Review
            </Button>
          )}
        </div>
      </div>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Saved offline expenses"
        description="Only new expenses are queued. They add to the space with their original idempotency key, so retrying never creates duplicates."
      >
        {entries.length === 0 ? (
          <p className="rounded-md border border-border bg-surface-2/50 px-4 py-5 text-sm text-ink-muted">
            All saved expenses have synced.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {entries.map((entry) => {
              const amount = formatPaise(queuedTotalPaise(entry), { currency: entry.currency });
              return (
                <li
                  key={entry.id}
                  className="rounded-md border border-border bg-surface-2/50 p-3.5 text-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-ink">{entry.payload.title}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {entry.spaceName} · <span className="tnum">{amount}</span> ·{' '}
                        {savedLabel(entry.createdAt)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold',
                        entry.failed
                          ? 'bg-danger-soft text-danger-ink'
                          : 'bg-teal-soft text-link',
                      )}
                    >
                      {entry.failed ? 'Needs attention' : 'Waiting'}
                    </span>
                  </div>
                  {entry.failed && entry.lastError && (
                    <p role="alert" className="mt-2 flex items-start gap-2 text-xs text-danger-ink">
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="leading-relaxed">{entry.lastError}</span>
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {entry.failed && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!online}
                        onClick={() => retryQueuedExpense(entry.id)}
                        className="min-h-9"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Try again
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRemoveTarget(entry)}
                      className="min-h-9 text-danger-ink hover:bg-danger-soft"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setOpen(false)}>
            Close
          </Button>
          {online && pending.length > 0 && (
            <Button onClick={retryNow} loading={syncing}>
              Sync now
            </Button>
          )}
        </div>
      </Sheet>

      <ConfirmDialog
        open={removeTarget !== null}
        onClose={() => setRemoveTarget(null)}
        title="Remove saved expense?"
        description={
          removeTarget
            ? `"${removeTarget.payload.title}" will be discarded and never added to ${removeTarget.spaceName}.`
            : ''
        }
        confirmLabel="Remove expense"
        cancelLabel="Keep it"
        tone="danger"
        onConfirm={() => {
          if (removeTarget) {
            removeQueuedExpense(removeTarget.id);
            toast.success('Saved expense removed');
          }
          setRemoveTarget(null);
        }}
      />
    </>
  );
}
