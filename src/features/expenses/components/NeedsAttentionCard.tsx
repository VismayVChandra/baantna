import { Flag, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { formatRelativeTime } from '../../spaces/format';
import type { SpaceMemberProfile } from '../../spaces/types';
import { memberLookup, memberName } from '../format';
import { useOpenSpaceFlags } from '../queries';

export interface NeedsAttentionCardProps {
  spaceId: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
}

/** Owner/admin surface listing open expense flags in a space. */
export function NeedsAttentionCard({
  spaceId,
  members,
  currentUserId,
}: NeedsAttentionCardProps) {
  const flagsQuery = useOpenSpaceFlags(spaceId);
  const flags = flagsQuery.data ?? [];
  const byId = memberLookup(members);
  if (flags.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Flag className="h-4 w-4 text-warning-ink" aria-hidden="true" />
          Needs attention
          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning-ink">
            {flags.length}
          </span>
        </CardTitle>
        <CardDescription>
          Expenses a member flagged for an owner or admin to review.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y divide-border border-y border-border">
          {flags.map(({ flag, expense }) => (
            <li key={flag.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">
                  {expense.title}{' '}
                  <span className="tnum font-medium text-ink-muted">
                    · {formatPaise(BigInt(expense.amount_paise), { currency: expense.currency })}
                  </span>
                </p>
                <p className="mt-0.5 break-words text-xs leading-relaxed text-ink-muted">
                  “{flag.reason}”
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Flagged by {memberName(byId, flag.flagged_by, 'a member')}
                  {flag.flagged_by === currentUserId ? ' (you)' : ''} ·{' '}
                  {formatRelativeTime(flag.created_at)}
                </p>
              </div>
              <Link
                to={`/app/spaces/${spaceId}/expenses/${expense.id}`}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 self-start rounded-md border border-border bg-surface px-3 text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal sm:self-center"
                aria-label={`Review ${expense.title}`}
              >
                Review
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
