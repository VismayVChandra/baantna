import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert, Target } from 'lucide-react';
import { useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Textarea } from '../../../components/ui/Input';
import { formatPaise } from '../../../lib/finance/money';
import { goalFormDefaults, goalFormSchema, type GoalFormValues } from '../schemas';
import type { SavingsGoalRow } from '../types';

export interface GoalFormProps {
  mode: 'create' | 'edit';
  goal?: SavingsGoalRow | null;
  savedPaise?: bigint;
  currency: string;
  submitting?: boolean;
  onSubmit: (values: GoalFormValues) => Promise<boolean>;
  onCancel: () => void;
}

/** Create/edit form for a savings goal (name, target, deadline, description, cover link). */
export function GoalForm({
  mode,
  goal = null,
  savedPaise = 0n,
  currency,
  submitting = false,
  onSubmit,
  onCancel,
}: GoalFormProps) {
  const isEdit = mode === 'edit';
  const idPrefix = isEdit ? 'edit-goal' : 'new-goal';
  const schema = useMemo(() => goalFormSchema(savedPaise), [savedPaise]);
  const defaultValues = useMemo(() => goalFormDefaults(goal), [goal]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<GoalFormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const busy = isSubmitting || submitting;
  const submit = handleSubmit(async (values) => {
    await onSubmit(values);
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Field id={`${idPrefix}-name`} label="What are you saving for?" error={errors.name?.message}>
        {(aria) => (
          <Input
            id={`${idPrefix}-name`}
            placeholder="e.g. Headphones, Emergency fund, Trip to Goa"
            maxLength={80}
            autoComplete="off"
            invalid={Boolean(errors.name)}
            {...aria}
            {...register('name')}
          />
        )}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id={`${idPrefix}-target`}
          label={`Target amount (${currency})`}
          error={errors.target?.message}
          hint={
            savedPaise > 0n
              ? `You have already saved ${formatPaise(savedPaise, { currency })}. The target cannot be lower.`
              : 'How much you need in total.'
          }
        >
          {(aria) => (
            <Input
              id={`${idPrefix}-target`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              className="tnum text-lg font-semibold"
              invalid={Boolean(errors.target)}
              {...aria}
              {...register('target')}
            />
          )}
        </Field>

        <Field
          id={`${idPrefix}-deadline`}
          label="Deadline"
          optional
          error={errors.deadline?.message}
          hint="A gentle target date. Leave empty if there is no rush."
        >
          {(aria) => (
            <Input
              id={`${idPrefix}-deadline`}
              type="date"
              invalid={Boolean(errors.deadline)}
              {...aria}
              {...register('deadline')}
            />
          )}
        </Field>
      </div>

      <Field
        id={`${idPrefix}-description`}
        label="Why it matters"
        optional
        error={errors.description?.message}
      >
        {(aria) => (
          <Textarea
            id={`${idPrefix}-description`}
            rows={3}
            maxLength={500}
            placeholder="A short note to remind yourself what this goal is for"
            invalid={Boolean(errors.description)}
            {...aria}
            {...register('description')}
          />
        )}
      </Field>

      {isEdit ? (
        <p className="flex items-start gap-1.5 rounded-md bg-surface-2/60 px-3.5 py-2.5 text-xs leading-relaxed text-ink-muted">
          <Target className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Cover images can only be set when a goal is created. Raising the target above what
            you have saved moves an achieved goal back to active.
          </span>
        </p>
      ) : (
        <Field
          id={`${idPrefix}-cover`}
          label="Cover image link"
          optional
          error={errors.coverImageUrl?.message}
          hint="A secure https:// link to an image. If empty, we use a warm gradient."
        >
          {(aria) => (
            <Input
              id={`${idPrefix}-cover`}
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://example.com/cover.jpg"
              maxLength={500}
              invalid={Boolean(errors.coverImageUrl)}
              {...aria}
              {...register('coverImageUrl')}
            />
          )}
        </Field>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy} className="sm:min-w-40">
          {isEdit ? 'Save changes' : 'Create goal'}
        </Button>
      </div>
    </form>
  );
}

/** Inline server error panel shared by goal pages. */
export function GoalErrorPanel({
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
    >
      <CircleAlert className="h-6 w-6 text-danger-ink" aria-hidden="true" />
      <p className="text-sm text-danger-ink">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
