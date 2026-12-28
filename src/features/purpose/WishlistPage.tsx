import {
  ArrowRight,
  Bookmark,
  Check,
  Clock,
  PiggyBank,
  Plus,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { cn } from '../../lib/utils';
import {
  coolingOffLabel,
  formatCoolingOffRemaining,
  formatShortDate,
  paiseToInput,
  toPaise,
  wishlistPhase,
  wishlistPriorityLabel,
  type WishlistPhase,
} from './format';
import { useDecideWishlistItem, useWishlist } from './queries';
import { WishlistFormSheet } from './WishlistFormSheet';
import type { WishlistItemRow, WishlistPriority } from './types';

const PRIORITY_BADGE: Record<WishlistPriority, string> = {
  high: 'bg-danger-soft text-danger-ink',
  medium: 'bg-warning-soft text-warning-ink',
  low: 'bg-surface-2 text-ink-muted',
};

const PHASE_ORDER: Record<WishlistPhase, number> = {
  ready: 0,
  waiting: 1,
  purchased: 2,
  removed: 3,
};

function sortItems(items: WishlistItemRow[], now: Date): WishlistItemRow[] {
  return [...items].sort((a, b) => {
    const phaseDiff = PHASE_ORDER[wishlistPhase(a, now)] - PHASE_ORDER[wishlistPhase(b, now)];
    if (phaseDiff !== 0) return phaseDiff;
    if (wishlistPhase(a, now) === 'waiting') {
      return (a.cooling_off_until ?? '').localeCompare(b.cooling_off_until ?? '');
    }
    return b.created_at.localeCompare(a.created_at);
  });
}

/** Wishlist with cooling-off: add items, wait, then decide when the timer ends. */
export default function WishlistPage() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const wishlistQuery = useWishlist(user?.id);
  const decideMutation = useDecideWishlistItem();
  const [addOpen, setAddOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);

  const now = new Date();
  const items = wishlistQuery.data ?? [];
  const sorted = sortItems(items, now);
  const ready = sorted.filter((item) => wishlistPhase(item, now) === 'ready');
  const waiting = sorted.filter((item) => wishlistPhase(item, now) === 'waiting');
  const decided = sorted.filter((item) => {
    const phase = wishlistPhase(item, now);
    return phase === 'purchased' || phase === 'removed';
  });

  const handleDecide = async (
    item: WishlistItemRow,
    action: 'purchased' | 'postponed' | 'removed',
  ) => {
    const key = `${item.id}:${action}`;
    setPendingAction(key);
    try {
      await decideMutation.mutateAsync({ id: item.id, action });
      if (action === 'purchased') toast.success(`Bought: ${item.name}`);
      else if (action === 'postponed') {
        toast.success(
          item.cooling_off_hours > 0
            ? `Cooling off again for ${coolingOffLabel(item.cooling_off_hours).toLowerCase()}`
            : 'Still thinking about it',
        );
      } else toast.success('Moved on — no purchase, no guilt');
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setPendingAction(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Wishlist"
        eyebrow="Goals & purpose"
        description="Park things you want to buy, wait out a cooling-off period, and decide calmly when the timer ends."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/app/goals/purpose"
              className={buttonVariants({ variant: 'secondary', size: 'sm' })}
            >
              <PiggyBank className="h-4 w-4" aria-hidden="true" />
              Spend with purpose
            </Link>
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add item
            </Button>
          </div>
        }
      />

      {wishlistQuery.isLoading ? (
        <div aria-hidden="true">
          <span role="status" className="sr-only">
            Loading wishlist…
          </span>
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-44 rounded-lg" />
            <Skeleton className="h-44 rounded-lg" />
          </div>
        </div>
      ) : wishlistQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <p className="text-sm text-danger-ink">{friendlyError(wishlistQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void wishlistQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="Your wishlist is empty"
          description="Next time something tempts you, add it here first. A short pause makes it much easier to tell a want from a need."
          action={
            <Button onClick={() => setAddOpen(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add your first item
            </Button>
          }
        />
      ) : (
        <div className="space-y-8">
          {(ready.length > 0 || waiting.length > 0) && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-border bg-surface px-5 py-4 text-sm text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-warning-ink" aria-hidden="true" />
                <span className="font-semibold text-ink">{waiting.length}</span> cooling off
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShoppingBag className="h-4 w-4 text-primary-strong" aria-hidden="true" />
                <span className="font-semibold text-ink">{ready.length}</span> ready to decide
              </span>
              <span className="text-xs leading-relaxed">
                Waiting doesn&apos;t cost anything. Buying is always your call.
              </span>
            </div>
          )}

          {ready.length > 0 && (
            <section aria-labelledby="wishlist-ready-heading">
              <h2 id="wishlist-ready-heading" className="mb-3 text-lg font-bold text-ink">
                Ready to decide
                <span className="tnum ml-2 text-sm font-semibold text-ink-muted">
                  {ready.length}
                </span>
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {ready.map((item) => (
                  <WishlistCard
                    key={item.id}
                    item={item}
                    now={now}
                    currency={currency}
                    pendingAction={pendingAction}
                    onDecide={handleDecide}
                  />
                ))}
              </div>
            </section>
          )}

          {waiting.length > 0 && (
            <section aria-labelledby="wishlist-waiting-heading">
              <h2 id="wishlist-waiting-heading" className="mb-3 text-lg font-bold text-ink">
                Cooling off
                <span className="tnum ml-2 text-sm font-semibold text-ink-muted">
                  {waiting.length}
                </span>
              </h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {waiting.map((item) => (
                  <WishlistCard
                    key={item.id}
                    item={item}
                    now={now}
                    currency={currency}
                    pendingAction={pendingAction}
                    onDecide={handleDecide}
                  />
                ))}
              </div>
            </section>
          )}

          {decided.length > 0 && (
            <details className="rounded-lg border border-border bg-surface/70 px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-ink">
                Decided items ({decided.length})
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {decided.map((item) => (
                  <WishlistCard
                    key={item.id}
                    item={item}
                    now={now}
                    currency={currency}
                    pendingAction={pendingAction}
                    onDecide={handleDecide}
                  />
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      <WishlistFormSheet open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

function WishlistCard({
  item,
  now,
  currency,
  pendingAction,
  onDecide,
}: {
  item: WishlistItemRow;
  now: Date;
  currency: string;
  pendingAction: string | null;
  onDecide: (item: WishlistItemRow, action: 'purchased' | 'postponed' | 'removed') => void;
}) {
  const phase = wishlistPhase(item, now);
  const price = item.estimated_price_paise === null ? null : toPaise(item.estimated_price_paise);
  const isPending = (action: string) => pendingAction === `${item.id}:${action}`;
  const busy = pendingAction?.startsWith(`${item.id}:`) ?? false;

  return (
    <Card className={cn('flex h-full flex-col p-5', (phase === 'purchased' || phase === 'removed') && 'opacity-80')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-bold leading-snug text-ink">{item.name}</h3>
          {price !== null && (
            <p className="tnum mt-1 text-lg font-bold text-ink">
              {formatPaise(price, { currency })}
            </p>
          )}
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
            PRIORITY_BADGE[item.priority],
          )}
        >
          {wishlistPriorityLabel(item.priority).replace(' priority', '')}
        </span>
      </div>

      {item.description && (
        <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-ink-muted">
          {item.description}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium text-ink-muted">
        <span className="rounded-full bg-surface-2 px-2.5 py-1">
          {coolingOffLabel(item.cooling_off_hours)}
        </span>
        {item.purchase_deadline && (
          <span className="rounded-full bg-surface-2 px-2.5 py-1">
            Buy before {formatShortDate(item.purchase_deadline)}
          </span>
        )}
        {item.postpone_count > 0 && (
          <span className="rounded-full bg-surface-2 px-2.5 py-1">
            Waited longer {item.postpone_count}×
          </span>
        )}
      </div>

      <div className="mt-4 flex-1" />

      {phase === 'waiting' && (
        <>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-warning-ink">
            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
            {formatCoolingOffRemaining(item.cooling_off_until, now)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Sit with it for now. Come back when the timer ends to decide.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDecide(item, 'purchased')}
              loading={isPending('purchased')}
              disabled={busy}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden="true" />
              Bought it already
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onDecide(item, 'removed')}
              loading={isPending('removed')}
              disabled={busy}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Move on
            </Button>
          </div>
        </>
      )}

      {phase === 'ready' && (
        <>
          <p className="text-sm font-semibold text-ink">Still want it?</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Buy it, wait a bit longer, move on, or send the money to a goal instead.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onDecide(item, 'purchased')}
              loading={isPending('purchased')}
              disabled={busy}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              I bought it
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onDecide(item, 'postponed')}
              loading={isPending('postponed')}
              disabled={busy}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              Wait longer
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onDecide(item, 'removed')}
              loading={isPending('removed')}
              disabled={busy}
            >
              Move on
            </Button>
          </div>
          {price !== null && price > 0n && (
            <Link
              to={`/app/goals/purpose?amount=${encodeURIComponent(paiseToInput(price))}&wishlist=${item.id}`}
              className={buttonVariants({ variant: 'subtle', size: 'sm', className: 'mt-2' })}
            >
              <PiggyBank className="h-4 w-4" aria-hidden="true" />
              Redirect it to a goal
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </>
      )}

      {phase === 'purchased' && (
        <div>
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
            <ShoppingBag className="h-4 w-4" aria-hidden="true" />
            Bought {formatShortDate(item.purchased_at)}
          </p>
          <Link
            to="/app/money/transactions/new?type=expense"
            className="mt-2 inline-flex rounded-sm text-xs font-semibold text-primary-strong hover:text-primary-strong-hover focus-visible:outline-2 focus-visible:outline-teal"
          >
            Log it as a personal expense
          </Link>
        </div>
      )}

      {phase === 'removed' && (
        <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-muted">
          <X className="h-4 w-4" aria-hidden="true" />
          Moved on {formatShortDate(item.removed_at)}
        </p>
      )}
    </Card>
  );
}
