import { Check, ChevronDown, CircleAlert, ImagePlus, Plus, Receipt, Trash2, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Textarea } from '../../../components/ui/Input';
import { friendlyError } from '../../../lib/errors';
import { convertFxToPaise, formatPaise, parseAmountToPaise, parseRateToScaled } from '../../../lib/finance/money';
import type { ChargeAllocation, ChargeKind } from '../../../lib/finance/split';
import { cn } from '../../../lib/utils';
import type { SpaceMemberProfile } from '../../spaces/types';
import {
  CATEGORY_ORDER,
  categoryMeta,
  CHARGE_KIND_LABEL,
  PAYMENT_METHOD_ORDER,
  paymentMethodMeta,
  splitMethodMeta,
} from '../expenseMeta';
import {
  CHARGE_ALLOCATIONS,
  CHARGE_KINDS,
  evaluateExpenseDraft,
  buildExpensePayload,
  chargePath,
  itemPath,
  ISSUE_PATHS,
  newIdempotencyKey,
  paiseToInput,
  withChargeAdded,
  withChargeRemoved,
  withItemAdded,
  withItemRemoved,
  withParticipantToggled,
  withSplitMethod,
  type ExpenseChargeDraft,
  type ExpenseDraft,
  type ExpenseIssue,
  type ExpenseItemDraft,
} from '../expenseSchemas';
import { currencySymbol, memberLookup } from '../format';
import { validateReceiptSelection } from '../receiptUpload';
import {
  EXPENSE_CATEGORIES,
  PAYMENT_METHODS,
  type ExpensePayload,
  type FeedExpense,
} from '../types';
import { SplitEditor, type SplitPerson } from './SplitEditor';

export interface ReceiptSubmission {
  file: File | null;
  remove: boolean;
}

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
  /** True when the expense being edited already has a receipt attached. */
  hasExistingReceipt?: boolean;
  /**
   * Persist the payload. Throw to keep the draft and show the friendly server error.
   * An optional receipt image (or removal flag in edit mode) is passed along.
   */
  onSubmit: (payload: ExpensePayload, receipt?: ReceiptSubmission) => Promise<void>;
}

const CHARGE_ALLOCATION_LABEL: Record<ChargeAllocation, string> = {
  proportional: 'By share',
  equal: 'Equally',
  exact: 'Exact amounts',
};

const SELECT_CLASS =
  'h-11 w-full rounded-md border border-border bg-surface px-2.5 text-sm text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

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
  hasExistingReceipt = false,
  onSubmit,
}: ExpenseFormProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const idPrefix = `expense-${reactId}`;

  const [baseDraft, setBaseDraft] = useState<ExpenseDraft>(initialDraft);
  const [draft, setDraft] = useState<ExpenseDraft>(initialDraft);
  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey());
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [multiPayerOpen, setMultiPayerOpen] = useState(initialDraft.extraPayers.length > 0);

  useEffect(() => {
    return () => {
      if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    };
  }, [receiptPreview]);

  const handleReceiptSelected = (file: File | null) => {
    if (receiptPreview) URL.revokeObjectURL(receiptPreview);
    setReceiptPreview(file ? URL.createObjectURL(file) : null);
    setReceiptFile(file);
    setReceiptError(null);
    if (file) {
      const validation = validateReceiptSelection({ type: file.type, size: file.size });
      if (!validation.ok) setReceiptError(validation.message);
      else setRemoveReceipt(false);
    }
  };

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
  const extraPayerOptions = useMemo(() => {
    const used = new Set([draft.payerId, ...draft.extraPayers.map((entry) => entry.userId)]);
    return members.filter((member) => member.status === 'active' && !used.has(member.user_id));
  }, [members, draft.payerId, draft.extraPayers]);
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

  const exactChargePeople = useMemo(() => {
    if (draft.splitMethod !== 'itemized') return includedPeople;
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const item of draft.items) {
      for (const id of item.participantIds) {
        if (!seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      }
    }
    return ids.map((id) => {
      const profile = byId.get(id);
      return {
        userId: id,
        name: profile?.display_name ?? 'Member',
        avatarUrl: profile?.avatar_url ?? null,
        isYou: id === currentUserId,
      };
    });
  }, [draft.splitMethod, draft.items, includedPeople, byId, currentUserId]);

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
      const receipt: ReceiptSubmission | undefined =
        receiptFile || (mode === 'edit' && removeReceipt)
          ? { file: receiptFile, remove: mode === 'edit' && !receiptFile && removeReceipt }
          : undefined;
      await onSubmit(payload, receipt);
      if (mode === 'create') {
        setIdempotencyKey(newIdempotencyKey());
        handleReceiptSelected(null);
        setRemoveReceipt(false);
      } else {
        setBaseDraft(draft);
        handleReceiptSelected(null);
        setRemoveReceipt(false);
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
  const payerSummary =
    draft.extraPayers.length > 0
      ? `${payerName} and ${draft.extraPayers.length} ${draft.extraPayers.length === 1 ? 'other' : 'others'}`
      : payerName;
  const itemsError = issueMessage(issues, ISSUE_PATHS.items);
  const chargesError = issueMessage(issues, ISSUE_PATHS.charges);

  const updateCharge = (index: number, partial: Partial<ExpenseChargeDraft>) => {
    setServerError(null);
    setDraft((prev) => ({
      ...prev,
      charges: prev.charges.map((charge, i) => (i === index ? { ...charge, ...partial } : charge)),
    }));
  };

  const updateItem = (index: number, partial: Partial<ExpenseItemDraft>) => {
    setServerError(null);
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? { ...item, ...partial } : item)),
    }));
  };

  const toggleItemParticipant = (index: number, userId: string) => {
    setServerError(null);
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => {
        if (i !== index) return item;
        const has = item.participantIds.includes(userId);
        return {
          ...item,
          participantIds: has
            ? item.participantIds.filter((id) => id !== userId)
            : [...item.participantIds, userId],
        };
      }),
    }));
  };

  const addExtraPayer = () => {
    const next = extraPayerOptions[0];
    if (!next) return;
    setServerError(null);
    setDraft((prev) => ({
      ...prev,
      extraPayers: [...prev.extraPayers, { userId: next.user_id, amount: '' }],
    }));
  };

  const updateExtraPayer = (index: number, partial: { userId?: string; amount?: string }) => {
    setServerError(null);
    setDraft((prev) => ({
      ...prev,
      extraPayers: prev.extraPayers.map((entry, i) =>
        i === index ? { ...entry, ...partial } : entry,
      ),
    }));
  };

  const removeExtraPayer = (index: number) => {
    setServerError(null);
    setDraft((prev) => ({
      ...prev,
      extraPayers: prev.extraPayers.filter((_, i) => i !== index),
    }));
  };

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
        {activeMembers.length > 1 && (
          <div className="mt-3">
            {!multiPayerOpen ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setMultiPayerOpen(true)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Split payment between multiple payers
              </Button>
            ) : (
              <div className="space-y-2.5 rounded-lg border border-border bg-surface-2/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs leading-relaxed text-ink-muted">
                    <span className="font-medium text-ink">
                      {byId.get(draft.payerId)?.display_name ?? 'Primary payer'}
                    </span>{' '}
                    covers whatever the other payers below don&apos;t.
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setMultiPayerOpen(false);
                      patch({ extraPayers: [] });
                    }}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    Single payer
                  </Button>
                </div>
                {draft.extraPayers.map((entry, index) => {
                  const usedElsewhere = new Set([
                    draft.payerId,
                    ...draft.extraPayers
                      .filter((_, i) => i !== index)
                      .map((other) => other.userId),
                  ]);
                  const options = activeMembers.filter(
                    (member) =>
                      member.user_id === entry.userId || !usedElsewhere.has(member.user_id),
                  );
                  return (
                    <div key={index} className="flex items-end gap-2">
                      <label className="min-w-0 flex-1">
                        <span className="sr-only">Payer {index + 1}</span>
                        <select
                          aria-label={`Payer ${index + 1}`}
                          value={entry.userId}
                          onChange={(event) =>
                            updateExtraPayer(index, { userId: event.target.value })
                          }
                          className={SELECT_CLASS}
                        >
                          {options.map((member) => (
                            <option key={member.user_id} value={member.user_id}>
                              {member.display_name}
                              {member.user_id === currentUserId ? ' (you)' : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="relative w-32 shrink-0">
                        <span className="sr-only">Amount paid by payer {index + 1}</span>
                        <span
                          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-ink-muted"
                          aria-hidden="true"
                        >
                          {currencySymbol(currency)}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          maxLength={14}
                          placeholder="0"
                          aria-label={`Amount paid by payer ${index + 1}`}
                          value={entry.amount}
                          onChange={(event) =>
                            updateExtraPayer(index, { amount: event.target.value })
                          }
                          className="tnum h-11 w-full rounded-md border border-border bg-surface pl-7 pr-2.5 text-right text-sm text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                        />
                      </label>
                      <button
                        type="button"
                        aria-label={`Remove payer ${index + 1}`}
                        onClick={() => removeExtraPayer(index)}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-ink-muted transition-colors hover:border-danger/40 hover:text-danger-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={extraPayerOptions.length === 0}
                  onClick={addExtraPayer}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add another payer
                </Button>
              </div>
            )}
          </div>
        )}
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

        {draft.splitMethod === 'itemized' && (
          <div className="mt-3 space-y-2.5">
            {draft.items.map((item, index) => {
              const nameError = issueMessage(issues, itemPath(index, 'name'));
              const itemAmountError = issueMessage(issues, itemPath(index, 'amount'));
              const itemParticipantsError = issueMessage(issues, itemPath(index, 'participants'));
              const ruleError = issueMessage(issues, itemPath(index, 'rule'));
              return (
                <div
                  key={index}
                  className="rounded-lg border border-border bg-surface-2/40 p-3"
                >
                  <div className="flex items-end gap-2">
                    <label className="min-w-0 flex-1">
                      <span className="mb-1 block text-xs font-medium text-ink-muted">
                        Item {index + 1}
                      </span>
                      <Input
                        aria-label={`Item ${index + 1} name`}
                        placeholder="e.g. Pasta"
                        maxLength={120}
                        autoComplete="off"
                        invalid={Boolean(nameError)}
                        value={item.name}
                        onChange={(event) => updateItem(index, { name: event.target.value })}
                      />
                    </label>
                    <label className="relative w-28 shrink-0">
                      <span className="mb-1 block text-xs font-medium text-ink-muted">Amount</span>
                      <span
                        className="pointer-events-none absolute bottom-3 left-2.5 text-sm text-ink-muted"
                        aria-hidden="true"
                      >
                        {currencySymbol(currency)}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={14}
                        placeholder="0"
                        aria-label={`Item ${index + 1} amount`}
                        aria-invalid={itemAmountError ? true : undefined}
                        value={item.amount}
                        onChange={(event) => updateItem(index, { amount: event.target.value })}
                        className={cn(
                          'tnum h-11 w-full rounded-md border bg-surface pl-7 pr-2.5 text-right text-sm text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                          itemAmountError ? 'border-danger/70' : 'border-border',
                        )}
                      />
                    </label>
                    <button
                      type="button"
                      aria-label={`Remove item ${index + 1}`}
                      onClick={() => {
                        setServerError(null);
                        setDraft((prev) => withItemRemoved(prev, index));
                      }}
                      className="mb-0.5 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-ink-muted transition-colors hover:border-danger/40 hover:text-danger-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  {(nameError || itemAmountError) && (
                    <p role="alert" className={cn(INLINE_ERROR, 'mt-1.5 text-xs')}>
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{nameError ?? itemAmountError}</span>
                    </p>
                  )}
                  <div className="mt-2.5">
                    <p className="text-xs font-medium text-ink-muted">Shared by</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeMembers.map((member) => {
                        const selected = item.participantIds.includes(member.user_id);
                        return (
                          <button
                            key={member.user_id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleItemParticipant(index, member.user_id)}
                            className={cn(
                              'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                              selected ? CHIP_SELECTED : CHIP_IDLE,
                            )}
                          >
                            <Avatar
                              name={member.display_name}
                              src={member.avatar_url}
                              seed={member.user_id}
                              size="xs"
                            />
                            <span className="max-w-32 truncate">
                              {member.display_name}
                              {member.user_id === currentUserId ? ' (you)' : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <span className="text-xs font-medium text-ink-muted">Rule</span>
                    {(['equal', 'custom'] as const).map((rule) => (
                      <button
                        key={rule}
                        type="button"
                        aria-pressed={item.ruleMethod === rule}
                        onClick={() =>
                          updateItem(index, {
                            ruleMethod: rule,
                            ...(rule === 'custom' && Object.keys(item.custom).length === 0
                              ? {
                                  custom: Object.fromEntries(
                                    item.participantIds.map((id) => [id, '']),
                                  ),
                                }
                              : {}),
                          })
                        }
                        className={cn(
                          'inline-flex min-h-9 items-center rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                          item.ruleMethod === rule ? CHIP_SELECTED : CHIP_IDLE,
                        )}
                      >
                        {rule === 'equal' ? 'Equally' : 'Custom amounts'}
                      </button>
                    ))}
                  </div>
                  {item.ruleMethod === 'custom' && item.participantIds.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      {item.participantIds.map((id) => {
                        const name = byId.get(id)?.display_name ?? 'Member';
                        return (
                          <div key={id} className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs text-ink">{name}</span>
                            <span className="relative w-28 shrink-0">
                              <span
                                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-ink-muted"
                                aria-hidden="true"
                              >
                                {currencySymbol(currency)}
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                maxLength={14}
                                aria-label={`${item.name || `Item ${index + 1}`} amount for ${name}`}
                                value={item.custom[id] ?? ''}
                                onChange={(event) =>
                                  updateItem(index, {
                                    custom: { ...item.custom, [id]: event.target.value },
                                  })
                                }
                                className={cn(
                                  'tnum h-9 w-full rounded-md border bg-surface pl-6 pr-2 text-right text-sm text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                                  ruleError ? 'border-danger/70' : 'border-border',
                                )}
                              />
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {(itemParticipantsError || ruleError) && (
                    <p role="alert" className={cn(INLINE_ERROR, 'mt-1.5 text-xs')}>
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{itemParticipantsError ?? ruleError}</span>
                    </p>
                  )}
                </div>
              );
            })}
            {itemsError && (
              <p role="alert" className={cn(INLINE_ERROR, 'text-xs')}>
                <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{itemsError}</span>
              </p>
            )}
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setServerError(null);
                setDraft((prev) => withItemAdded(prev, prev.includedIds));
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add item
            </Button>
          </div>
        )}
      </fieldset>

      {/* Charges & discounts */}
      <fieldset>
        <div className="flex items-center justify-between gap-2">
          <legend className="text-sm font-medium text-ink">Charges &amp; discounts</legend>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setServerError(null);
              setDraft((prev) => withChargeAdded(prev));
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add charge
          </Button>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
          Add tax, tip, fees or a discount on top of the base amount. They&apos;re split
          separately from the items.
        </p>
        {draft.charges.length === 0 && !chargesError ? null : (
          <div className="mt-2 space-y-2.5">
            {draft.charges.map((charge, index) => {
              const labelError = issueMessage(issues, chargePath(index, 'label'));
              const amountError = issueMessage(issues, chargePath(index, 'amount'));
              const exactError = issueMessage(issues, chargePath(index, 'exact'));
              return (
                <div key={index} className="rounded-lg border border-border bg-surface-2/40 p-3">
                  <div className="grid gap-2 sm:grid-cols-[9.5rem_minmax(0,1fr)_8rem]">
                    <label>
                      <span className="mb-1 block text-xs font-medium text-ink-muted">Type</span>
                      <select
                        aria-label={`Charge ${index + 1} type`}
                        value={charge.kind}
                        onChange={(event) =>
                          updateCharge(index, {
                            kind: event.target.value as ChargeKind,
                          })
                        }
                        className={SELECT_CLASS}
                      >
                        {CHARGE_KINDS.map((kind) => (
                          <option key={kind} value={kind}>
                            {CHARGE_KIND_LABEL[kind]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="min-w-0">
                      <span className="mb-1 block text-xs font-medium text-ink-muted">
                        Label (optional)
                      </span>
                      <Input
                        aria-label={`Charge ${index + 1} label`}
                        placeholder={CHARGE_KIND_LABEL[charge.kind]}
                        maxLength={60}
                        autoComplete="off"
                        invalid={Boolean(labelError)}
                        value={charge.label}
                        onChange={(event) => updateCharge(index, { label: event.target.value })}
                      />
                    </label>
                    <label className="relative">
                      <span className="mb-1 block text-xs font-medium text-ink-muted">Amount</span>
                      <span
                        className="pointer-events-none absolute bottom-3 left-2.5 text-sm text-ink-muted"
                        aria-hidden="true"
                      >
                        {currencySymbol(currency)}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={14}
                        placeholder="0"
                        aria-label={`Charge ${index + 1} amount`}
                        aria-invalid={amountError ? true : undefined}
                        value={charge.amount}
                        onChange={(event) => updateCharge(index, { amount: event.target.value })}
                        className={cn(
                          'tnum h-11 w-full rounded-md border bg-surface pl-7 pr-2.5 text-right text-sm text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                          amountError ? 'border-danger/70' : 'border-border',
                        )}
                      />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-ink-muted">Shared</span>
                    {CHARGE_ALLOCATIONS.map((allocation) => (
                      <button
                        key={allocation}
                        type="button"
                        aria-pressed={charge.allocation === allocation}
                        onClick={() => updateCharge(index, { allocation })}
                        className={cn(
                          'inline-flex min-h-9 items-center rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                          charge.allocation === allocation ? CHIP_SELECTED : CHIP_IDLE,
                        )}
                      >
                        {CHARGE_ALLOCATION_LABEL[allocation]}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label={`Remove charge ${index + 1}`}
                      onClick={() => {
                        setServerError(null);
                        setDraft((prev) => withChargeRemoved(prev, index));
                      }}
                      className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-ink-muted transition-colors hover:border-danger/40 hover:text-danger-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  {charge.allocation === 'exact' && (
                    <div className="mt-2.5 space-y-1.5">
                      {exactChargePeople.length === 0 ? (
                        <p className="text-xs text-ink-muted">
                          Add people to the split first, then assign exact amounts.
                        </p>
                      ) : (
                        exactChargePeople.map((person) => (
                          <div key={person.userId} className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs text-ink">{person.name}</span>
                            <span className="relative w-28 shrink-0">
                              <span
                                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-ink-muted"
                                aria-hidden="true"
                              >
                                {currencySymbol(currency)}
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                maxLength={14}
                                aria-label={`Charge ${index + 1} amount for ${person.name}`}
                                value={charge.exact[person.userId] ?? ''}
                                onChange={(event) =>
                                  updateCharge(index, {
                                    exact: { ...charge.exact, [person.userId]: event.target.value },
                                  })
                                }
                                className={cn(
                                  'tnum h-9 w-full rounded-md border bg-surface pl-6 pr-2 text-right text-sm text-ink transition-colors focus:border-teal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                                  exactError ? 'border-danger/70' : 'border-border',
                                )}
                              />
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                  {(labelError || amountError || exactError) && (
                    <p role="alert" className={cn(INLINE_ERROR, 'mt-1.5 text-xs')}>
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{labelError ?? amountError ?? exactError}</span>
                    </p>
                  )}
                </div>
              );
            })}
            {chargesError && (
              <p role="alert" className={cn(INLINE_ERROR, 'text-xs')}>
                <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{chargesError}</span>
              </p>
            )}
          </div>
        )}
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
                Paid by {payerSummary} ({formatPaise(preview.totalPaise, { currency })}) ·{' '}
                {splitLabel} split · {preview.shares.length}{' '}
                {preview.shares.length === 1 ? 'person' : 'people'}
                {preview.totalPaise !== (basePaise ?? 0n) && (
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

      {/* Receipt photo */}
      <details
        open={receiptFile || receiptError || removeReceipt ? true : undefined}
        className="group rounded-lg border border-border bg-surface-2/40"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm font-medium text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            <ImagePlus className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            Receipt photo{' '}
            <span className="text-xs font-normal text-ink-muted">
              {receiptFile
                ? 'new photo selected'
                : hasExistingReceipt && !removeReceipt
                  ? 'attached'
                  : 'optional · JPG, PNG or WebP, resized under 5 MB'}
            </span>
          </span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-ink-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="space-y-3 border-t border-border px-4 pb-4 pt-4">
          {hasExistingReceipt && mode === 'edit' && !receiptFile && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary-strong"
                checked={removeReceipt}
                onChange={(event) => setRemoveReceipt(event.target.checked)}
              />
              Remove the current receipt
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3.5 text-sm font-medium text-ink transition-colors hover:bg-surface-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal">
              <ImagePlus className="h-4 w-4" aria-hidden="true" />
              {receiptFile ? 'Choose a different photo' : 'Choose or take a photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  handleReceiptSelected(file);
                  event.target.value = '';
                }}
              />
            </label>
            {receiptFile && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => handleReceiptSelected(null)}
              >
                Clear
              </Button>
            )}
          </div>
          {receiptPreview && (
            <img
              src={receiptPreview}
              alt="Selected receipt preview"
              className="max-h-56 w-auto max-w-full rounded-md border border-border object-contain"
            />
          )}
          {receiptError && (
            <p role="alert" className={cn(INLINE_ERROR, 'text-xs')}>
              <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{receiptError}</span>
            </p>
          )}
          <p className="text-xs leading-relaxed text-ink-muted">
            Photos are resized in your browser and stored privately. Only people in this space can
            view them.
          </p>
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
