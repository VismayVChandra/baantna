import { Check, ChevronDown, CircleAlert, Receipt } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Textarea } from '../../../components/ui/Input';
import { friendlyError } from '../../../lib/errors';
import { convertFxToPaise, formatPaise, parseAmountToPaise, parseRateToScaled } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import type { SpaceMemberProfile } from '../../spaces/types';
import {
  CATEGORY_ORDER,
  categoryMeta,
  PAYMENT_METHOD_ORDER,
  paymentMethodMeta,
  splitMethodMeta,
} from '../expenseMeta';
import {
  evaluateExpenseDraft,
  buildExpensePayload,
  ISSUE_PATHS,
  newIdempotencyKey,
  paiseToInput,
  withParticipantToggled,
  withSplitMethod,
  type ExpenseDraft,
  type ExpenseIssue,
} from '../expenseSchemas';
import { currencySymbol, memberLookup } from '../format';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type ExpensePayload,
  type FeedExpense,
} from '../types';
import { SplitEditor, type SplitPerson } from './SplitEditor';

export interface ExpenseFormProps {
  mode: 'create' | 'edit';
  /** Sheet mode sticks the save bar to the sheet; page mode clears the mobile bottom nav. */
  layout?: 'sheet' | 'page';
  spaceId: string;
  currency: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
  initialDraft: ExpenseDraft;
  /** Feed rows used for the recent-title chips (title + last category/method). */
  recentExpenses?: FeedExpense[];
  /** Persist the payload. Throw to keep the draft and show the friendly server error. */
  onSubmit: (payload: ExpensePayload) => Promise<void>;
}

function issueMessage(issues: ExpenseIssue[], path: string): string | undefined {
  return issues.find((issue) => issue.path === path)?.message;
}

/** "₹100 each" or "₹99.99–₹100 each". */
function shareRangeLabel(shares: bigint[], currency: string): string | null {
  if (shares.length === 0) return null;
  let min = shares[0]!;
  let max = shares[0]!;
  for (const share of shares) {
    if (share < min) min = share;
    if (share > max) max = share;
  }
  const minLabel = formatPaise(min, { currency });
  if (min === max) return `${minLabel} each`;
  return `${minLabel}–${formatPaise(max, { currency })} each`;
}

const CHIP_BASE =
  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';
const CHIP_SELECTED = 'border-primary-strong bg-primary-soft text-primary-strong';
const CHIP_IDLE = 'border-border bg-surface text-ink-muted hover:bg-surface-2 hover:text-ink';

const INLINE_ERROR = 'flex items-start gap-1.5 text-sm text-danger-ink';

/**
 * Shared add/edit expense form: amount → title/chips → payer → participants → split →
 * live review, with a sticky save bar. Validation and preview come from evaluateExpenseDraft.
 */
export function ExpenseForm({
  mode,
  layout = 'sheet',
  spaceId,
  currency,
  members,
  currentUserId,
  initialDraft,
  recentExpenses = [],
  onSubmit,
}: ExpenseFormProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const idPrefix = `expense-${reactId}`;

  const [baseDraft, setBaseDraft] = useState<ExpenseDraft>(initialDraft);
  const [draft, setDraft] = useState<ExpenseDraft>(initialDraft);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const byId = useMemo(() => memberLookup(members), [members]);
  const memberIds = useMemo(() => new Set(members.map((member) => member.user_id)), [members]);
  const evalCtx = useMemo(() => ({ currency, memberIds }), [currency, memberIds]);
  const evaluation = useMemo(() => evaluateExpenseDraft(draft, evalCtx), [draft, evalCtx]);
  const { issues, preview, basePaise } = evaluation;

  const amountError = issueMessage(issues, ISSUE_PATHS.amount);
  const originalCurrencyError = issueMessage(issues, ISSUE_PATHS.originalCurrency);
  const originalAmountError = issueMessage(issues, ISSUE_PATHS.originalAmount);
  const fxRateError = issueMessage(issues, ISSUE_PATHS.fxRate);
  const titleError = issueMessage(issues, ISSUE_PATHS.title);
  const descriptionError = issueMessage(issues, ISSUE_PATHS.description);
  const occurredError = issueMessage(issues, ISSUE_PATHS.occurredAt);
  const payerError = issueMessage(issues, ISSUE_PATHS.payer);
  const participantsError = issueMessage(issues, ISSUE_PATHS.participants);

  const fxPreview = useMemo(() => {
    if (!draft.fxEnabled) return null;
    const currency = draft.originalCurrency.trim().toUpperCase();
    const rateText = draft.fxRate.trim();
    const rateScaled = /^[0-9]{1,10}(\.[0-9]{1,8})?$/.test(rateText)
      ? parseRateToScaled(rateText)
      : null;
    const original = parseAmountToPaise(draft.originalAmount);
    if (!/^[A-Z]{3}$/.test(currency) || !original.ok || original.paise <= 0n || rateScaled === null || rateScaled <= 0n) {
      return null;
    }
    return {
      currency,
      rateText,
      originalPaise: original.paise,
      convertedPaise: convertFxToPaise(original.paise, rateScaled),
    };
  }, [draft.fxEnabled, draft.originalCurrency, draft.originalAmount, draft.fxRate]);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(baseDraft),
    [draft, baseDraft],
  );
  const canSave = evaluation.ok && !submitting && (mode === 'create' || dirty);
  const totalPaise = preview?.totalPaise ?? basePaise;
  const saveLabel =
    preview !== null
      ? `Save ${formatPaise(preview.totalPaise, { currency })}`
      : mode === 'edit'
        ? 'Save changes'
        : 'Save expense';

  const activeMembers = useMemo(
    () => members.filter((member) => member.status === 'active'),
    [members],
  );
  const payerOptions = useMemo(() => {
    const active = activeMembers;
    const extra = members.filter(
      (member) => member.status !== 'active' && member.user_id === draft.payerId,
    );
    return [...active, ...extra];
  }, [activeMembers, members, draft.payerId]);
  const participantOptions = useMemo(() => {
    const active = activeMembers;
    const activeIds = new Set(active.map((member) => member.user_id));
    const extra = members.filter(
      (member) => !activeIds.has(member.user_id) && draft.includedIds.includes(member.user_id),
    );
    return [...active, ...extra];
  }, [activeMembers, members, draft.includedIds]);

  const includedPeople: SplitPerson[] = useMemo(
    () =>
      draft.includedIds.map((id) => {
        const profile = byId.get(id);
        return {
          userId: id,
          name: profile?.display_name ?? 'Member',
          avatarUrl: profile?.avatar_url ?? null,
          isYou: id === currentUserId,
        };
      }),
    [draft.includedIds, byId, currentUserId],
  );

  const previewShares = useMemo(() => {
    if (!preview) return [];
    return [...preview.shares].sort((a, b) => {
      if (a.sharePaise !== b.sharePaise) return a.sharePaise > b.sharePaise ? -1 : 1;
      return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0;
    });
  }, [preview]);

  const recentChips = useMemo(() => {
    const seen = new Set<string>();
    const chips: FeedExpense[] = [];
    for (const item of recentExpenses) {
      if (item.expense.status !== 'active') continue;
      const key = item.expense.title.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      chips.push(item);
      if (chips.length >= 6) break;
    }
    return chips;
  }, [recentExpenses]);

  const patch = (partial: Partial<ExpenseDraft>) => {
    setServerError(null);
    setDraft((prev) => ({ ...prev, ...partial }));
  };

  const applyRecent = (recent: FeedExpense) => {
    const category = EXPENSE_CATEGORIES.includes(recent.expense.category)
      ? recent.expense.category
      : draft.category;
    const paymentMethod = PAYMENT_METHODS.includes(recent.expense.payment_method)
      ? recent.expense.payment_method
      : draft.paymentMethod;
    patch({ title: recent.expense.title, category, paymentMethod });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!evaluation.ok || submitting || (mode === 'edit' && !dirty)) return;
    setSubmitting(true);
    setServerError(null);
    try {
      const payload = buildExpensePayload(
        draft,
        { spaceId },
        mode === 'create' ? { idempotencyKey } : {},
      );
      await onSubmit(payload);
      if (mode === 'create') {
        setIdempotencyKey(newIdempotencyKey());
      } else {
        setBaseDraft(draft);
      }
    } catch (err) {
      setServerError(friendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const eachHint =
    draft.splitMethod === 'equal' && preview
      ? shareRangeLabel(
          preview.shares.map((share) => share.sharePaise),
          currency,
        )
      : null;

  const rangeLabel = preview
    ? shareRangeLabel(
        preview.shares.map((share) => share.sharePaise),
        currency,
      )
    : null;

  const reviewSummary =
    preview && totalPaise !== null
      ? `${formatPaise(totalPaise, { currency })} · ${preview.shares.length} ${
          preview.shares.length === 1 ? 'person' : 'people'
        }${rangeLabel ? ` · ${rangeLabel}` : ''}`
      : 'Complete the details to preview each share';

  const splitLabel = splitMethodMeta(draft.splitMethod).short;
  const payerName = byId.get(draft.payerId)?.display_name ?? 'the payer';

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-5">
      {/* 1. Amount */}
      <div>
        <div
          className={cn(
            'rounded-lg border bg-surface-2/60 px-4 py-3 transition-colors focus-within:border-teal focus-within:bg-surface',
            amountError ? 'border-danger/70' : 'border-border',
          )}
        >
          <label
            htmlFor={`${idPrefix}-amount`}
            className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted"
          >
            Amount
          </label>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-ink-muted" aria-hidden="true">
              {currencySymbol(currency)}
            </span>
            <input
              id={`${idPrefix}-amount`}
              data-autofocus
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={draft.amount}
              onChange={(event) => patch({ amount: event.target.value })}
              aria-invalid={amountError ? true : undefined}
              aria-describedby={amountError ? `${idPrefix}-amount-error` : undefined}
              className="tnum min-w-0 flex-1 bg-transparent text-3xl font-bold leading-tight text-ink outline-none placeholder:text-ink-muted/40"
            />
          </div>
        </div>
        {amountError && (
          <p id={`${idPrefix}-amount-error`} role="alert" className={cn(INLINE_ERROR, 'mt-1.5')}>
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{amountError}</span>
          </p>
        )}
      </div>

      {/* 2. Title + recent chips */}
      <div>
        <Field id={`${idPrefix}-title`} label="What was it for?" error={titleError}>
          {(aria) => (
            <Input
              id={`${idPrefix}-title`}
              placeholder="e.g. Dinner at Rameshwaram"
              maxLength={120}
              autoComplete="off"
              invalid={Boolean(titleError)}
              value={draft.title}
              onChange={(event) => patch({ title: event.target.value })}
              {...aria}
            />
          )}
        </Field>
        {recentChips.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-ink-muted">Recent:</span>
            {recentChips.map((item) => (
              <button
                key={item.expense.id}
                type="button"
                onClick={() => applyRecent(item)}
                className="inline-flex min-h-11 items-center rounded-full border border-border bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:border-primary-strong/50 hover:bg-primary-soft/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
              >
                {item.expense.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Category */}
      <fieldset>
        <legend className="text-sm font-medium text-ink">Category</legend>
        <div className="-mx-5 mt-1.5 flex gap-2 overflow-x-auto px-5 py-1 sm:-mx-6 sm:px-6">
          {CATEGORY_ORDER.map((category) => {
            const meta = categoryMeta(category);
            const Icon = meta.icon;
            const selected = draft.category === category;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={selected}
                onClick={() => patch({ category })}
                className={cn(CHIP_BASE, 'shrink-0', selected ? CHIP_SELECTED : CHIP_IDLE)}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {meta.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Payment method */}
      <fieldset>
        <legend className="text-sm font-medium text-ink">How was it paid?</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {PAYMENT_METHOD_ORDER.map((method) => {
            const meta = paymentMethodMeta(method);
            const Icon = meta.icon;
            const selected = draft.paymentMethod === method;
            return (
              <button
                key={method}
                type="button"
                aria-pressed={selected}
                onClick={() => patch({ paymentMethod: method })}
                className={cn(
                  CHIP_BASE,
                  'min-h-11 px-3',
                  selected ? CHIP_SELECTED : CHIP_IDLE,
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {meta.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* 3. Who paid */}
      <fieldset>
        <legend className="text-sm font-medium text-ink">Who paid?</legend>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
          Tap whoever covered the bill. You&apos;re selected by default.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {payerOptions.map((member) => {
            const selected = draft.payerId === member.user_id;
            const name = member.display_name;
            const isYou = member.user_id === currentUserId;
            return (
              <button
                key={member.user_id}
                type="button"
                aria-pressed={selected}
                onClick={() => patch({ payerId: member.user_id })}
                className={cn(CHIP_BASE, selected ? CHIP_SELECTED : CHIP_IDLE)}
              >
                <Avatar
                  name={member.display_name}
                  src={member.avatar_url}
                  seed={member.user_id}
                  size="xs"
                />
                <span className="max-w-40 truncate">
                  {name}
                  {isYou ? ' (you)' : ''}
                </span>
                {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
        {payerError && (
          <p role="alert" className={cn(INLINE_ERROR, 'mt-1.5')}>
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{payerError}</span>
          </p>
        )}
      </fieldset>

      {/* 4. Who's included */}
      <fieldset>
        <div className="flex items-baseline justify-between gap-2">
          <legend className="text-sm font-medium text-ink">Who&apos;s included?</legend>
          <span className="text-xs text-ink-muted">
            {draft.includedIds.length} of {activeMembers.length}
          </span>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
          {eachHint
            ? `Equal split — ${eachHint}. Tap someone to take them out.`
            : 'Everyone active is included by default. Tap someone to take them out.'}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {participantOptions.map((member) => {
            const included = draft.includedIds.includes(member.user_id);
            const isYou = member.user_id === currentUserId;
            return (
              <button
                key={member.user_id}
                type="button"
                aria-pressed={included}
                onClick={() => {
                  setServerError(null);
                  setDraft((prev) => withParticipantToggled(prev, member.user_id));
                }}
                className={cn(
                  CHIP_BASE,
                  included ? CHIP_SELECTED : 'border-border bg-surface text-ink-muted hover:bg-surface-2',
                )}
              >
                <Avatar
                  name={member.display_name}
                  src={member.avatar_url}
                  seed={member.user_id}
                  size="xs"
                />
                <span className="max-w-40 truncate">
                  {member.display_name}
                  {isYou ? ' (you)' : ''}
                </span>
                <span
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                    included ? 'border-primary-strong bg-primary-strong text-primary-ink' : 'border-border',
                  )}
                  aria-hidden="true"
                >
                  {included && <Check className="h-3 w-3" />}
                </span>
              </button>
            );
          })}
        </div>
        {includedPeople.length === 1 && (
          <p className="mt-2 rounded-md border border-border bg-surface-2/60 px-3 py-2 text-xs leading-relaxed text-ink-muted">
            Personal purchase — only one person is included, so this shows with a{' '}
            <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-strong">
              personal
            </span>{' '}
            chip in the feed.
          </p>
        )}
        {participantsError && (
          <p role="alert" className={cn(INLINE_ERROR, 'mt-1.5')}>
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{participantsError}</span>
          </p>
        )}
      </fieldset>

      {/* 5. Split */}
      <fieldset>
        <legend className="text-sm font-medium text-ink">How should it be split?</legend>
        <div className="mt-2">
          <SplitEditor
            draft={draft}
            people={includedPeople}
            preview={preview}
            issues={issues}
            currency={currency}
            onMethodChange={(method) => {
              setServerError(null);
              setDraft((prev) => withSplitMethod(prev, method));
            }}
            onCustomChange={(userId, value) => {
              setServerError(null);
              setDraft((prev) => ({ ...prev, custom: { ...prev.custom, [userId]: value } }));
            }}
            onPercentChange={(userId, value) => {
              setServerError(null);
              setDraft((prev) => ({
                ...prev,
                percentages: { ...prev.percentages, [userId]: value },
              }));
            }}
            onWeightChange={(userId, value) => {
              setServerError(null);
              setDraft((prev) => ({ ...prev, weights: { ...prev.weights, [userId]: value } }));
            }}
          />
        </div>
      </fieldset>

      {/* 6. Review panel */}
      <details className="group rounded-lg border border-border bg-surface-2/50">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2.5">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong"
              aria-hidden="true"
            >
              <Receipt className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                Review split
              </span>
              <span className="tnum block truncate text-sm font-semibold text-ink">
                {reviewSummary}
              </span>
            </span>
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="border-t border-dashed border-border px-4 pb-3 pt-3">
          {preview ? (
            <>
              <ul className="space-y-2">
                {previewShares.map((share) => {
                  const profile = byId.get(share.userId);
                  const isYou = share.userId === currentUserId;
                  const name = profile?.display_name ?? 'Member';
                  return (
                    <li key={share.userId} className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <Avatar
                          name={name}
                          src={profile?.avatar_url ?? null}
                          seed={share.userId}
                          size="xs"
                        />
                        <span className="truncate text-sm text-ink">
                          {name}
                          {isYou ? ' (you)' : ''}
                        </span>
                      </span>
                      <span className="tnum shrink-0 text-sm font-semibold text-ink">
                        {formatPaise(share.sharePaise, { currency })}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 border-t border-border pt-2.5 text-xs leading-relaxed text-ink-muted">
                Paid by {payerName} ({formatPaise(preview.totalPaise, { currency })}) ·{' '}
                {splitLabel} split · {preview.shares.length}{' '}
                {preview.shares.length === 1 ? 'person' : 'people'}
                {preview.totalPaise > (basePaise ?? 0n) && (
                  <> · base {formatPaise(basePaise ?? 0n, { currency })} plus charges</>
                )}
              </p>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-ink-muted">
              Add an amount and make sure the split adds up to preview each person&apos;s share.
            </p>
          )}
        </div>
      </details>

      {/* Date & note */}
      <details
        open={occurredError ? true : undefined}
        className="rounded-lg border border-border bg-surface-2/40"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal [&::-webkit-details-marker]:hidden">
          <span>
            When &amp; note{' '}
            <span className="text-xs font-normal text-ink-muted">(defaults to now)</span>
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="space-y-4 border-t border-border px-4 pb-4 pt-4">
          <Field id={`${idPrefix}-occurred`} label="Date & time" error={occurredError}>
            {(aria) => (
              <Input
                id={`${idPrefix}-occurred`}
                type="datetime-local"
                invalid={Boolean(occurredError)}
                value={draft.occurredAt}
                onChange={(event) => patch({ occurredAt: event.target.value })}
                {...aria}
              />
            )}
          </Field>
          <Field
            id={`${idPrefix}-description`}
            label="Note"
            optional
            error={descriptionError}
            hint="Anything worth remembering — up to 1000 characters."
          >
            {(aria) => (
              <Textarea
                id={`${idPrefix}-description`}
                rows={3}
                maxLength={1000}
                placeholder="e.g. Included dessert and tips."
                invalid={Boolean(descriptionError)}
                value={draft.description}
                onChange={(event) => patch({ description: event.target.value })}
                {...aria}
              />
            )}
          </Field>
        </div>
      </details>

      {/* Optional FX snapshot */}
      <details
        open={draft.fxEnabled || originalCurrencyError || originalAmountError || fxRateError ? true : undefined}
        className="group rounded-lg border border-border bg-surface-2/40"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal [&::-webkit-details-marker]:hidden">
          <span>
            Paid in another currency?{' '}
            <span className="text-xs font-normal text-ink-muted">
              {draft.fxEnabled ? 'FX snapshot on' : 'optional'}
            </span>
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="space-y-4 border-t border-border px-4 pb-4 pt-4">
          <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-surface p-3">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 shrink-0 accent-primary-strong"
              checked={draft.fxEnabled}
              onChange={(event) => patch({ fxEnabled: event.target.checked })}
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">
                Record the original currency &amp; rate
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">
                Keeps a snapshot of what was actually paid, converted to {currency} for balances.
                The amount above must match the converted total.
              </span>
            </span>
          </label>

          {draft.fxEnabled && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field
                  id={`${idPrefix}-original-currency`}
                  label="Original currency"
                  error={originalCurrencyError}
                >
                  {(aria) => (
                    <Input
                      id={`${idPrefix}-original-currency`}
                      placeholder="EUR"
                      maxLength={3}
                      autoComplete="off"
                      autoCapitalize="characters"
                      className="uppercase tracking-[0.12em]"
                      invalid={Boolean(originalCurrencyError)}
                      value={draft.originalCurrency}
                      onChange={(event) => patch({ originalCurrency: event.target.value.toUpperCase() })}
                      {...aria}
                    />
                  )}
                </Field>
                <Field
                  id={`${idPrefix}-original-amount`}
                  label="Original amount"
                  error={originalAmountError}
                >
                  {(aria) => (
                    <Input
                      id={`${idPrefix}-original-amount`}
                      inputMode="decimal"
                      placeholder="e.g. 40.00"
                      autoComplete="off"
                      invalid={Boolean(originalAmountError)}
                      value={draft.originalAmount}
                      onChange={(event) => patch({ originalAmount: event.target.value })}
                      {...aria}
                    />
                  )}
                </Field>
                <Field
                  id={`${idPrefix}-fx-rate`}
                  label={`Rate (1 ${draft.originalCurrency.trim().toUpperCase() || 'FX'} → ${currency})`}
                  error={fxRateError}
                >
                  {(aria) => (
                    <Input
                      id={`${idPrefix}-fx-rate`}
                      inputMode="decimal"
                      placeholder="e.g. 100.25"
                      autoComplete="off"
                      invalid={Boolean(fxRateError)}
                      value={draft.fxRate}
                      onChange={(event) => patch({ fxRate: event.target.value })}
                      {...aria}
                    />
                  )}
                </Field>
              </div>

              {fxPreview && (
                <div className="flex flex-col gap-2 rounded-md border border-border bg-surface px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="tnum text-sm font-semibold text-ink">
                    {formatPaise(fxPreview.originalPaise, {
                      currency: fxPreview.currency,
                      showZeroPaise: true,
                    })}{' '}
                    ≈ {formatPaise(fxPreview.convertedPaise, { currency, showZeroPaise: true })} @{' '}
                    {fxPreview.rateText}
                  </p>
                  {fxPreview.convertedPaise !== basePaise && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => patch({ amount: paiseToInput(fxPreview.convertedPaise) })}
                    >
                      Use {formatPaise(fxPreview.convertedPaise, { currency })} as amount
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </details>

      {/* Sticky save bar */}
      <div
        className={cn(
          'sticky z-10 -mx-5 mt-6 border-t border-border bg-surface px-5 py-3 sm:-mx-6 sm:px-6',
          layout === 'page'
            ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))] rounded-b-lg lg:bottom-0'
            : 'bottom-0',
        )}
      >
        {serverError && (
          <p role="alert" className={cn(INLINE_ERROR, 'mb-2')}>
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </p>
        )}
        {!evaluation.ok && issues[0] && (
          <p className="mb-2 text-xs leading-relaxed text-ink-muted">
            Still needed: {issues[0].message}
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          fullWidth
          loading={submitting}
          disabled={!canSave}
          className="min-h-12"
        >
          {saveLabel}
        </Button>
        {mode === 'edit' && !dirty && evaluation.ok && (
          <p className="mt-1.5 text-center text-xs text-ink-muted">No changes yet</p>
        )}
      </div>
    </form>
  );
}
