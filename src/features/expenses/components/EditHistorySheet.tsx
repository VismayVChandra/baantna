import { History } from 'lucide-react';
import { Sheet } from '../../../components/ui/Sheet';
import { Skeleton } from '../../../components/ui/Skeleton';
import { friendlyError } from '../../../lib/errors';
import { formatPaise } from '../../../lib/finance/money';
import { formatDateTime } from '../../spaces/format';
import type { SpaceMemberProfile } from '../../spaces/types';
import { memberLookup, memberName } from '../format';
import { useExpenseAudit } from '../queries';
import type { ExpenseAuditEntry } from '../types';

export interface EditHistorySheetProps {
  open: boolean;
  onClose: () => void;
  expenseId: string;
  currency: string;
  members: SpaceMemberProfile[];
}

const ACTION_LABEL: Record<string, string> = {
  'expense.created': 'Added',
  'expense.updated': 'Edited',
  'expense.voided': 'Voided',
  'expense.refunded': 'Refund recorded',
  'expense.receipt_updated': 'Receipt changed',
  'expense.flagged': 'Flagged for review',
  'expense.flag_resolved': 'Flag resolved',
  'expense.flag_dismissed': 'Flag dismissed',
};

function numeric(value: unknown): bigint | null {
  if (typeof value === 'number' || typeof value === 'string') {
    try {
      return BigInt(value);
    } catch {
      return null;
    }
  }
  return null;
}

function summaryOf(entry: ExpenseAuditEntry, currency: string): string | null {
  const before = entry.before ?? {};
  const after = entry.after ?? {};
  const parts: string[] = [];
  if (
    typeof before.title === 'string' &&
    typeof after.title === 'string' &&
    before.title !== after.title
  ) {
    parts.push(`Title “${before.title}” → “${after.title}”`);
  }
  const beforeTotal = numeric(before.amount_paise);
  const afterTotal = numeric(after.amount_paise);
  if (
    beforeTotal !== null &&
    afterTotal !== null &&
    beforeTotal !== afterTotal &&
    entry.action !== 'expense.refunded'
  ) {
    parts.push(
      `Total ${formatPaise(beforeTotal, { currency })} → ${formatPaise(afterTotal, { currency })}`,
    );
  }
  if (entry.action === 'expense.refunded') {
    const refund = numeric(after.refund_paise);
    if (refund !== null) {
      parts.push(`Refunded ${formatPaise(refund, { currency })}`);
      const newTotal = numeric(after.amount_paise);
      if (newTotal !== null) {
        parts.push(`New total ${formatPaise(newTotal, { currency })}`);
      } else if (after.status === 'voided') {
        parts.push('Voided in full');
      }
    }
  }
  if (entry.action === 'expense.receipt_updated') {
    parts.push(after.receipt_path ? 'Receipt attached or replaced' : 'Receipt removed');
  }
  if (entry.action === 'expense.flag_resolved' || entry.action === 'expense.flag_dismissed') {
    if (typeof after.reason === 'string') parts.push(`Reason: ${after.reason}`);
    if (typeof after.resolution === 'string' && after.resolution) {
      parts.push(`Note: ${after.resolution}`);
    }
  }
  if (entry.action === 'expense.flagged' && typeof after.reason === 'string') {
    parts.push(`Reason: ${after.reason}`);
  }
  if (entry.action === 'expense.voided' && typeof after.void_reason === 'string' && after.void_reason) {
    parts.push(`Reason: ${after.void_reason}`);
  }
  if (parts.length === 0) return null;
  return parts.join(' · ');
}

/** Audit-log timeline for one expense. */
export function EditHistorySheet({
  open,
  onClose,
  expenseId,
  currency,
  members,
}: EditHistorySheetProps) {
  const byId = memberLookup(members);
  const auditQuery = useExpenseAudit(expenseId, open);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Edit history"
      description="Every add, edit, refund, receipt change and flag on this expense."
    >
      {auditQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-14 rounded-md" />
          <Skeleton className="h-14 rounded-md" />
          <Skeleton className="h-14 rounded-md" />
        </div>
      ) : auditQuery.isError ? (
        <p className="text-sm text-danger-ink">{friendlyError(auditQuery.error)}</p>
      ) : (auditQuery.data ?? []).length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center">
          <History className="h-6 w-6 text-ink-muted" aria-hidden="true" />
          <p className="text-sm text-ink-muted">
            No changes recorded yet. Future edits, refunds and flags will appear here.
          </p>
        </div>
      ) : (
        <ol className="space-y-1">
          {(auditQuery.data ?? []).map((entry) => {
            const summary = summaryOf(entry, currency);
            const actor = entry.actor_id
              ? memberName(byId, entry.actor_id, 'a member')
              : 'System';
            return (
              <li
                key={entry.id}
                className="border-l-2 border-border py-2.5 pl-3.5 first:border-primary-strong"
              >
                <p className="text-sm font-semibold text-ink">
                  {ACTION_LABEL[entry.action] ?? entry.action}
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {actor} · {formatDateTime(entry.created_at)}
                </p>
                {summary && (
                  <p className="mt-1 break-words text-xs leading-relaxed text-ink-muted">
                    {summary}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Sheet>
  );
}
