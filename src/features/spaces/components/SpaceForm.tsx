import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert } from 'lucide-react';
import { useMemo } from 'react';
import { useController, useForm, useWatch } from 'react-hook-form';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Select, Textarea } from '../../../components/ui/Input';
import { cn } from '../../../lib/utils';
import { CURRENCY_LABELS, SPACE_TYPE_META, SPACE_TYPE_ORDER } from '../spaceMeta';
import { spaceFormSchema, type SpaceFormValues } from '../spaceSchemas';
import { CoverUploader } from './CoverUploader';
import { TripFields } from './TripFields';

export interface SpaceFormProps {
  mode: 'create' | 'edit';
  defaultValues: SpaceFormValues;
  /** Space id for immediate cover uploads in edit mode. */
  spaceId?: string | null;
  /** Create mode: file picked locally until the space exists. */
  pendingCoverFile?: File | null;
  onPendingCoverChange?: (file: File | null) => void;
  /** Currency is locked once any ledger activity exists in the space. */
  currencyLocked?: boolean;
  currencyLockedHint?: string;
  /** Archived spaces cannot be edited until restored. */
  disabled?: boolean;
  submitLabel: string;
  /** Resolve true when saved so the form can mark itself clean. */
  onSubmit: (values: SpaceFormValues) => Promise<boolean>;
  onCancel?: () => void;
}

export function SpaceForm({
  mode,
  defaultValues,
  spaceId,
  pendingCoverFile = null,
  onPendingCoverChange,
  currencyLocked = false,
  currencyLockedHint,
  disabled = false,
  submitLabel,
  onSubmit,
  onCancel,
}: SpaceFormProps) {
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<SpaceFormValues>({
    resolver: zodResolver(spaceFormSchema),
    defaultValues,
  });
  const coverField = useController({ control, name: 'coverImageUrl' });

  const watchedType = useWatch({ control, name: 'type' });
  const watchedCurrency = useWatch({ control, name: 'currency' });
  const isTrip = watchedType === 'trip';
  const idPrefix = mode === 'create' ? 'new-space' : 'space';

  const currencyCodes = useMemo(() => {
    const codes = Object.keys(CURRENCY_LABELS);
    return codes.includes(watchedCurrency) ? codes : [watchedCurrency, ...codes];
  }, [watchedCurrency]);

  const submit = handleSubmit(async (values) => {
    const saved = await onSubmit(values);
    if (saved) reset(values, { keepValues: true });
  });

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={disabled} className="space-y-5">
        <Field id={`${idPrefix}-name`} label="Space name" error={errors.name?.message}>
          {(aria) => (
            <Input
              id={`${idPrefix}-name`}
              placeholder="e.g. Goa Trip 2027"
              maxLength={80}
              autoComplete="off"
              invalid={Boolean(errors.name)}
              {...aria}
              {...register('name')}
            />
          )}
        </Field>

        {mode === 'create' ? (
          <fieldset aria-describedby={errors.type ? `${idPrefix}-type-error` : undefined}>
            <legend className="text-sm font-medium text-ink">What kind of space is it?</legend>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Pick the closest fit — you can still use it however you like.
            </p>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
              {SPACE_TYPE_ORDER.map((type) => {
                const meta = SPACE_TYPE_META[type];
                const Icon = meta.icon;
                const selected = watchedType === type;
                return (
                  <label
                    key={type}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-md border p-3.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal',
                      selected
                        ? 'border-primary-strong bg-primary-soft/60'
                        : 'border-border bg-surface-2/50 hover:bg-surface-2',
                    )}
                  >
                    <input type="radio" value={type} className="sr-only" {...register('type')} />
                    <span
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
                        meta.tile,
                      )}
                      aria-hidden="true"
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">{meta.label}</span>
                      <span className="block text-xs leading-relaxed text-ink-muted">{meta.hint}</span>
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
        ) : (
          <div className="flex items-center gap-3 rounded-md border border-border bg-surface-2/50 px-4 py-3">
            <SpaceTypeIcon type={watchedType} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">{SPACE_TYPE_META[watchedType].label}</p>
              <p className="text-xs text-ink-muted">The space type stays the same after it&apos;s created.</p>
            </div>
          </div>
        )}

        <Field
          id={`${idPrefix}-currency`}
          label="Currency"
          error={errors.currency?.message}
          hint={
            currencyLocked
              ? (currencyLockedHint ?? "Currency can't change once this space has financial activity.")
              : 'Every amount in this space uses this currency.'
          }
        >
          {(aria) => (
            <Select
              id={`${idPrefix}-currency`}
              invalid={Boolean(errors.currency)}
              disabled={currencyLocked}
              {...aria}
              {...register('currency')}
            >
              {currencyCodes.map((code) => (
                <option key={code} value={code}>
                  {CURRENCY_LABELS[code] ?? code}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field
          id={`${idPrefix}-description`}
          label="Description"
          optional
          error={errors.description?.message}
          hint="A short note about what this space is for. Up to 500 characters."
        >
          {(aria) => (
            <Textarea
              id={`${idPrefix}-description`}
              rows={3}
              maxLength={500}
              placeholder="e.g. 5 days in Goa — flights, stay, food and scooters."
              invalid={Boolean(errors.description)}
              {...aria}
              {...register('description')}
            />
          )}
        </Field>

        <CoverUploader
          inputId={`${idPrefix}-cover`}
          spaceId={mode === 'edit' ? spaceId : undefined}
          value={coverField.field.value}
          onChange={coverField.field.onChange}
          pendingFile={pendingCoverFile}
          onPendingFileChange={onPendingCoverChange}
          disabled={disabled}
          error={errors.coverImageUrl?.message}
        />

        {isTrip && (
          <div className="space-y-4 rounded-md border border-border bg-surface-2/40 p-4">
            <div>
              <h3 className="text-sm font-semibold text-ink">Trip details</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                Optional — add them now or later from space settings.
              </p>
            </div>
            <TripFields
              idPrefix={idPrefix}
              currency={watchedCurrency}
              register={register}
              errors={errors}
            />
          </div>
        )}
      </fieldset>

      <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-end">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          loading={isSubmitting}
          disabled={disabled || (mode === 'edit' && !isDirty)}
          className="sm:min-w-44"
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

function SpaceTypeIcon({ type }: { type: SpaceFormValues['type'] }) {
  const meta = SPACE_TYPE_META[type];
  const Icon = meta.icon;
  return (
    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md', meta.tile)} aria-hidden="true">
      <Icon className="h-5 w-5" />
    </span>
  );
}
