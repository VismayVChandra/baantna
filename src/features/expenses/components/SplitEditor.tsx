import { CircleAlert } from 'lucide-react';
import { Avatar } from '../../../components/ui/Avatar';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { splitMethodMeta } from '../expenseMeta';
import {
  customPath,
  ISSUE_PATHS,
  percentPath,
  weightPath,
  type ExpenseDraft,
  type ExpenseIssue,
} from '../expenseSchemas';
import { currencySymbol } from '../format';
import { EDITABLE_SPLIT_METHODS, type ExpensePreview, type ExpenseSplitMethod } from '../types';

export interface SplitPerson {
  userId: string;
  name: string;
  avatarUrl: string | null;
  isYou: boolean;
}

export interface SplitEditorProps {
  draft: ExpenseDraft;
  /** Included people in display order. */
  people: SplitPerson[];
  preview: ExpensePreview | null;
  issues: ExpenseIssue[];
  currency: string;
  onMethodChange: (method: ExpenseSplitMethod) => void;
  onCustomChange: (userId: string, value: string) => void;
  onPercentChange: (userId: string, value: string) => void;
  onWeightChange: (userId: string, value: string) => void;
}

function issueMessage(issues: ExpenseIssue[], path: string): string | undefined {
  return issues.find((issue) => issue.path === path)?.message;
}

const ROW_INPUT =
  'tnum h-11 rounded-md border bg-surface px-2.5 text-right text-base text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

/** Split method segmented control and the method-specific per-person editor. */
export function SplitEditor({
  draft,
  people,
  preview,
  issues,
  currency,
  onMethodChange,
  onCustomChange,
  onPercentChange,
  onWeightChange,
}: SplitEditorProps) {
  const method = draft.splitMethod;
  const meta = splitMethodMeta(method);
  const splitIssue = issueMessage(issues, ISSUE_PATHS.split);
  const shareByUser = new Map((preview?.shares ?? []).map((share) => [share.userId, share.sharePaise]));

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label="Split method"
        className="grid grid-cols-5 gap-1 rounded-lg border border-border bg-surface-2 p-1"
      >
        {EDITABLE_SPLIT_METHODS.map((option) => {
          const optionMeta = splitMethodMeta(option);
          const Icon = optionMeta.icon;
          const selected = method === option;
          return (
            <button
              key={option}
              type="button"
              aria-label={optionMeta.label}
              aria-pressed={selected}
              onClick={() => onMethodChange(option)}
              className={cn(
                'inline-flex min-h-11 items-center justify-center gap-1 rounded-md px-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal sm:px-2 sm:text-sm',
                selected
                  ? 'bg-surface text-ink shadow-sm ring-1 ring-border'
                  : 'text-ink-muted hover:text-ink',
              )}
            >
              <Icon className="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
              {optionMeta.short}
            </button>
          );
        })}
      </div>
      <p className="text-xs leading-relaxed text-ink-muted">{meta.hint}</p>

      {method === 'itemized' ? (
        <p className="rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-3 text-sm text-ink-muted">
          Add each item and pick who shared it below.
        </p>
      ) : people.length === 0 ? (
        <p className="rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-3 text-sm text-ink-muted">
          Choose at least one person above to set up the split.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {people.map((person) => {
            const share = shareByUser.get(person.userId);
            const shareLabel =
              share !== undefined
                ? formatPaise(share, { currency })
                : preview
                  ? formatPaise(0n, { currency })
                  : '—';
            const who = `${person.name}${person.isYou ? ' (you)' : ''}`;

            if (method === 'equal') {
              return (
                <li
                  key={person.userId}
                  className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface-2/40 px-3 py-2"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      name={person.name}
                      src={person.avatarUrl}
                      seed={person.userId}
                      size="sm"
                    />
                    <span className="truncate text-sm font-medium text-ink">{who}</span>
                  </span>
                  <span className="tnum shrink-0 text-sm font-semibold text-ink">{shareLabel}</span>
                </li>
              );
            }

            const valueKey =
              method === 'custom'
                ? draft.custom[person.userId] ?? ''
                : method === 'percentage'
                  ? draft.percentages[person.userId] ?? ''
                  : draft.weights[person.userId] ?? '';
            const errorPath =
              method === 'custom'
                ? customPath(person.userId)
                : method === 'percentage'
                  ? percentPath(person.userId)
                  : weightPath(person.userId);
            const rowError = issueMessage(issues, errorPath);
            const errorId = `split-${method}-${person.userId}-error`;
            const ariaLabel =
              method === 'custom'
                ? `Exact amount for ${person.name}`
                : method === 'percentage'
                  ? `Percentage for ${person.name}`
                  : `Shares for ${person.name}`;
            const inputMode = method === 'custom' ? 'decimal' : 'numeric';

            return (
              <li key={person.userId}>
                <div className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      name={person.name}
                      src={person.avatarUrl}
                      seed={person.userId}
                      size="sm"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{who}</span>
                      {method !== 'custom' && (
                        <span className="tnum block text-xs text-ink-muted">{shareLabel}</span>
                      )}
                    </span>
                  </span>

                  {method === 'custom' ? (
                    <span className="relative shrink-0">
                      <span
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-ink-muted"
                        aria-hidden="true"
                      >
                        {currencySymbol(currency)}
                      </span>
                      <input
                        type="text"
                        inputMode={inputMode}
                        autoComplete="off"
                        maxLength={14}
                        aria-label={ariaLabel}
                        aria-invalid={rowError ? true : undefined}
                        aria-describedby={rowError ? errorId : undefined}
                        value={valueKey}
                        onChange={(event) => onCustomChange(person.userId, event.target.value)}
                        className={cn(ROW_INPUT, 'w-32 pl-7', rowError ? 'border-danger/70' : 'border-border')}
                      />
                    </span>
                  ) : (
                    <span className="flex shrink-0 items-center gap-1.5">
                      <input
                        type="text"
                        inputMode={inputMode}
                        autoComplete="off"
                        maxLength={method === 'percentage' ? 6 : 9}
                        aria-label={ariaLabel}
                        aria-invalid={rowError ? true : undefined}
                        aria-describedby={rowError ? errorId : undefined}
                        value={valueKey}
                        onChange={(event) =>
                          method === 'percentage'
                            ? onPercentChange(person.userId, event.target.value)
                            : onWeightChange(person.userId, event.target.value)
                        }
                        className={cn(ROW_INPUT, 'w-20', rowError ? 'border-danger/70' : 'border-border')}
                      />
                      <span className="w-10 text-xs font-medium text-ink-muted" aria-hidden="true">
                        {method === 'percentage' ? '%' : 'shares'}
                      </span>
                    </span>
                  )}
                </div>
                {rowError && (
                  <p
                    id={errorId}
                    role="alert"
                    className="mt-1.5 flex items-start gap-1.5 text-xs text-danger-ink"
                  >
                    <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{rowError}</span>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {splitIssue && (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-danger-ink">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{splitIssue}</span>
        </p>
      )}
    </div>
  );
}
