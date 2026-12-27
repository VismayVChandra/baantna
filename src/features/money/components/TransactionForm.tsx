import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CircleAlert,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react';
import { useMemo } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Select, Textarea } from '../../../components/ui/Input';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { TX_TAG_META, TX_TAG_ORDER, defaultCategoryFor } from '../categories';
import { formatTransactionDate, formatTransactionDay, toPaise } from '../format';
import {
  transactionFormDefaults,
  transactionFormSchema,
  type TransactionFormValues,
} from '../schemas';
import type { PersonalCategoryRow, PersonalTransactionRow, TxType } from '../types';

interface TypeOption {
  value: TxType;
  label: string;
  hint: string;
  icon: LucideIcon;
  tile: string;
}

const TYPE_OPTIONS: TypeOption[] = [
  {
    value: 'expense',
    label: 'Expense',
    hint: 'Something you paid for',
    icon: ArrowUpRight,
    tile: 'bg-primary-soft text-primary-strong',
  },
  {
    value: 'income',
    label: 'Income',
    hint: 'Money you received',
    icon: ArrowDownLeft,
    tile: 'bg-success-soft text-success-ink',
  },
  {
    value: 'refund',
    label: 'Refund',
    hint: 'Money returned for an expense',
    icon: RotateCcw,
    tile: 'bg-warning-soft text-warning-ink',
  },
];

const PLACEHOLDER_TITLE: Record<TxType, string> = {
  expense: 'e.g. Chai and snacks',
  income: 'e.g. Monthly allowance',
  refund: 'e.g. Refund from a cancelled order',
};

const SUBMIT_LABEL: Record<TxType, string> = {
  expense: 'Add expense',
  income: 'Add income',
  refund: 'Add refund',
};

export interface TransactionFormProps {
  mode: 'create' | 'edit';
  initialType: TxType;
  categories: PersonalCategoryRow[];
  existing?: PersonalTransactionRow | null;
  refundOriginal?: PersonalTransactionRow | null;
  /** Recent expenses offered in the refund picker (includes the original when editing). */
  refundCandidates?: PersonalTransactionRow[];
  currency: string;
  /** Resolve true when the transaction was saved. */
  onSubmit: (values: TransactionFormValues) => Promise<boolean>;
  onCancel: () => void;
  /** Extra pending state from the mutation (RHF also tracks submit). */
  submitting?: boolean;
  /** Optional notice shown above the fields, e.g. when a refund prefill was invalid. */
  notice?: string | null;
}

export function TransactionForm({
  mode,
  initialType,
  categories,
  existing = null,
  refundOriginal = null,
  refundCandidates = [],
  currency,
  onSubmit,
  onCancel,
  submitting = false,
  notice = null,
}: TransactionFormProps) {
  const isEdit = mode === 'edit';
  const idPrefix = isEdit ? 'edit-tx' : 'new-tx';

  const initialValues = useMemo(() => {
    if (existing) return transactionFormDefaults({ type: existing.type, categories, existing });
    if (initialType === 'refund' && refundOriginal) {
      return transactionFormDefaults({
        type: 'refund',
        categories,
        initialRefundOriginal: refundOriginal,
      });
    }
    return transactionFormDefaults({ type: initialType, categories });
  }, [categories, existing, initialType, refundOriginal]);

  const {
    register,
    handleSubmit,
    setValue,
    getValues,
    watch,
    control,
    formState: { errors, isSubmitting },
  } = useForm<TransactionFormValues>({
    resolver: zodResolver(transactionFormSchema),
    defaultValues: initialValues,
  });

  const activeType: TxType = watch('type') ?? initialType;

  const visibleCategories = useMemo(() => {
    const kind = activeType === 'income' ? 'income' : 'expense';
    return categories.filter(
      (category) =>
        category.kind === kind &&
        (!category.is_archived || category.id === existing?.category_id),
    );
  }, [activeType, categories, existing?.category_id]);

  const originalOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: PersonalTransactionRow[] = [];
    const merged = [...refundCandidates];
    if (refundOriginal) merged.push(refundOriginal);
    for (const tx of merged) {
      if (tx.type !== 'expense' || seen.has(tx.id)) continue;
      seen.add(tx.id);
      list.push(tx);
    }
    return list;
  }, [refundCandidates, refundOriginal]);

  const selectedRefundId = watch('refundOf');
  const selectedRefund = originalOptions.find((tx) => tx.id === selectedRefundId) ?? null;

  const handleTypeChange = (next: TxType) => {
    if (isEdit || next === activeType) return;
    setValue('type', next, { shouldDirty: true, shouldValidate: true });
    const fallback = defaultCategoryFor(categories, next);
    setValue('categoryId', next === 'refund' ? '' : (fallback?.id ?? ''), {
      shouldDirty: true,
      shouldValidate: false,
    });
    setValue('refundOf', '', { shouldDirty: true, shouldValidate: false });
    if (next !== 'expense') setValue('tag', '', { shouldDirty: true, shouldValidate: false });
  };

  const handleRefundOriginalChange = (value: string) => {
    if (!value) return;
    const original = originalOptions.find((tx) => tx.id === value);
    if (original && getValues('title').trim() === '') {
      setValue('title', `Refund: ${original.title}`.slice(0, 120), {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };

  const submit = handleSubmit(async (values) => {
    await onSubmit(values);
  });

  const busy = isSubmitting || submitting;

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <input type="hidden" {...register('type')} />

      {isEdit ? (
        <div>
          <p className="text-sm font-medium text-ink">Type</p>
          <div className="mt-2 flex items-center gap-3 rounded-md border border-border bg-surface-2/50 p-3.5">
            {(() => {
              const option = TYPE_OPTIONS.find((item) => item.value === activeType) ?? TYPE_OPTIONS[0]!;
              const Icon = option.icon;
              return (
                <>
                  <span
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
                      option.tile,
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">{option.label}</p>
                    <p className="text-xs text-ink-muted">
                      The type stays fixed after saving — delete and re-add to change it.
                    </p>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      ) : (
        <fieldset aria-describedby={errors.type ? `${idPrefix}-type-error` : undefined}>
          <legend className="text-sm font-medium text-ink">Type</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {TYPE_OPTIONS.map((option) => {
              const Icon = option.icon;
              const selected = activeType === option.value;
              return (
                <label
                  key={option.value}
                  className={cn(
                    'flex cursor-pointer items-start gap-2.5 rounded-md border p-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal',
                    selected
                      ? 'border-primary-strong bg-primary-soft/60'
                      : 'border-border bg-surface-2/50 hover:bg-surface-2',
                  )}
                >
                  <input
                    type="radio"
                    name={`${idPrefix}-type-choice`}
                    value={option.value}
                    className="sr-only"
                    checked={selected}
                    onChange={() => handleTypeChange(option.value)}
                  />
                  <span
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                      option.tile,
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{option.label}</span>
                    <span className="block text-xs leading-snug text-ink-muted">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {errors.type?.message && (
            <p
              id={`${idPrefix}-type-error`}
              role="alert"
              className="mt-2 flex items-start gap-1.5 text-sm text-danger-ink"
            >
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errors.type.message}</span>
            </p>
          )}
        </fieldset>
      )}

      {notice && (
        <p
          role="status"
          className="flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning-soft px-3 py-2.5 text-sm text-warning-ink"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${idPrefix}-amount`}
          label={`Amount (${currency})`}
          error={errors.amount?.message}
        >
          {(aria) => (
            <Input
              id={`${idPrefix}-amount`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              className="tnum text-lg font-semibold"
              invalid={Boolean(errors.amount)}
              {...aria}
              {...register('amount')}
            />
          )}
        </Field>

        <Field id={`${idPrefix}-date`} label="Date" error={errors.date?.message}>
          {(aria) => (
            <Input
              id={`${idPrefix}-date`}
              type="date"
              invalid={Boolean(errors.date)}
              {...aria}
              {...register('date')}
            />
          )}
        </Field>
      </div>

      <Field id={`${idPrefix}-title`} label="Title" error={errors.title?.message}>
        {(aria) => (
          <Input
            id={`${idPrefix}-title`}
            placeholder={PLACEHOLDER_TITLE[activeType]}
            maxLength={120}
            autoComplete="off"
            invalid={Boolean(errors.title)}
            {...aria}
            {...register('title')}
          />
        )}
      </Field>

      {activeType === 'refund' ? (
        <>
          {isEdit ? (
            <Field
              id={`${idPrefix}-refund-of`}
              label="Original expense"
              hint="A refund always points to the same original expense."
            >
              {() => (
                <>
                  <input type="hidden" {...register('refundOf')} />
                  <div className="flex min-h-12 items-center rounded-md border border-border bg-surface-2/50 px-3.5 py-2.5 text-sm text-ink">
                    {selectedRefund ? (
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{selectedRefund.title}</span>
                        <span className="block text-xs text-ink-muted">
                          {formatTransactionDate(selectedRefund.occurred_at)} ·{' '}
                          {formatPaise(toPaise(selectedRefund.amount_paise), { currency })}
                        </span>
                      </span>
                    ) : (
                      <span className="text-ink-muted">Original expense</span>
                    )}
                  </div>
                </>
              )}
            </Field>
          ) : (
            <Controller
              control={control}
              name="refundOf"
              render={({ field }) => (
                <Field
                  id={`${idPrefix}-refund-of`}
                  label="Original expense"
                  error={errors.refundOf?.message}
                  hint="A refund reduces spending on that expense's category. It never counts as income."
                >
                  {(aria) => (
                    <Select
                      id={`${idPrefix}-refund-of`}
                      name={field.name}
                      ref={field.ref}
                      onBlur={field.onBlur}
                      value={field.value}
                      onChange={(event) => {
                        field.onChange(event.target.value);
                        handleRefundOriginalChange(event.target.value);
                      }}
                      invalid={Boolean(errors.refundOf)}
                      {...aria}
                    >
                      <option value="">Choose the expense being refunded</option>
                      {originalOptions.map((tx) => (
                        <option key={tx.id} value={tx.id}>
                          {tx.title} · {formatTransactionDay(tx.occurred_at)} ·{' '}
                          {formatPaise(toPaise(tx.amount_paise), { currency })}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
            />
          )}
          {selectedRefund && (
            <p className="text-xs leading-relaxed text-ink-muted">
              Refund of {formatPaise(toPaise(selectedRefund.amount_paise), { currency })} spent on{' '}
              {formatTransactionDate(selectedRefund.occurred_at)}.
            </p>
          )}
        </>
      ) : (
        <Controller
          control={control}
          name="categoryId"
          render={({ field }) => (
            <Field id={`${idPrefix}-category`} label="Category" error={errors.categoryId?.message}>
              {(aria) => (
                <Select
                  id={`${idPrefix}-category`}
                  name={field.name}
                  ref={field.ref}
                  onBlur={field.onBlur}
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value)}
                  invalid={Boolean(errors.categoryId)}
                  {...aria}
                >
                  {visibleCategories.length === 0 && (
                    <option value="">No categories available</option>
                  )}
                  {visibleCategories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                      {category.is_archived ? ' (archived)' : ''}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        />
      )}

      {activeType === 'expense' && (
        <Controller
          control={control}
          name="tag"
          render={({ field }) => (
            <Field
              id={`${idPrefix}-tag`}
              label="Tag"
              optional
              error={errors.tag?.message}
              hint="Optional — helps you understand your spending later."
            >
              {(aria) => (
                <Select
                  id={`${idPrefix}-tag`}
                  name={field.name}
                  ref={field.ref}
                  onBlur={field.onBlur}
                  value={field.value}
                  onChange={(event) => field.onChange(event.target.value)}
                  invalid={Boolean(errors.tag)}
                  {...aria}
                >
                  <option value="">No tag</option>
                  {TX_TAG_ORDER.map((tag) => (
                    <option key={tag} value={tag}>
                      {TX_TAG_META[tag].label} — {TX_TAG_META[tag].hint}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
        />
      )}

      <Field id={`${idPrefix}-note`} label="Note" optional error={errors.note?.message}>
        {(aria) => (
          <Textarea
            id={`${idPrefix}-note`}
            rows={3}
            maxLength={1000}
            placeholder="Anything worth remembering about this entry"
            invalid={Boolean(errors.note)}
            {...aria}
            {...register('note')}
          />
        )}
      </Field>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} className="sm:min-w-40">
          {isEdit ? 'Save changes' : SUBMIT_LABEL[activeType]}
        </Button>
      </div>
    </form>
  );
}
