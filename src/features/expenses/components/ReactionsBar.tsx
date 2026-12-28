import { toast } from 'sonner';
import { friendlyError } from '../../../lib/errors';
import { cn } from '../../../lib/utils';
import { useToggleExpenseReaction } from '../queries';
import {
  EXPENSE_REACTION_EMOJIS,
  type ExpenseReaction,
  type ExpenseReactionEmoji,
} from '../types';

export interface ReactionsBarProps {
  expenseId: string;
  reactions: ExpenseReaction[];
  currentUserId: string;
  canReact: boolean;
}

/** Emoji reaction chips; tapping toggles your own reaction via RPC. */
export function ReactionsBar({
  expenseId,
  reactions,
  currentUserId,
  canReact,
}: ReactionsBarProps) {
  const toggle = useToggleExpenseReaction(expenseId);

  const counts = new Map<ExpenseReactionEmoji, { total: number; mine: boolean }>();
  for (const reaction of reactions) {
    const entry = counts.get(reaction.emoji) ?? { total: 0, mine: false };
    entry.total += 1;
    if (reaction.user_id === currentUserId) entry.mine = true;
    counts.set(reaction.emoji, entry);
  }

  if (!canReact && reactions.length === 0) return null;

  const handleToggle = (emoji: ExpenseReactionEmoji) => {
    if (!canReact) return;
    toggle.mutate(emoji, {
      onError: (err) => toast.error(friendlyError(err)),
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Reactions">
      {EXPENSE_REACTION_EMOJIS.map((emoji) => {
        const entry = counts.get(emoji);
        const total = entry?.total ?? 0;
        const mine = entry?.mine ?? false;
        if (!canReact && total === 0) return null;
        return (
          <button
            key={emoji}
            type="button"
            disabled={!canReact || toggle.isPending}
            aria-pressed={mine}
            aria-label={`${emoji}${total > 0 ? ` ${total}` : ''}${mine ? ' — you reacted' : ''}`}
            onClick={() => handleToggle(emoji)}
            className={cn(
              'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-default disabled:opacity-60',
              mine
                ? 'border-primary-strong bg-primary-soft text-primary-strong'
                : total > 0
                  ? 'border-border bg-surface text-ink hover:bg-surface-2'
                  : 'border-transparent bg-surface-2/60 text-ink-muted hover:border-border hover:bg-surface',
            )}
          >
            <span aria-hidden="true">{emoji}</span>
            {total > 0 && <span className="tnum text-xs font-semibold">{total}</span>}
          </button>
        );
      })}
    </div>
  );
}
