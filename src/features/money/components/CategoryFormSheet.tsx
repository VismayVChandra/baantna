import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert, Palette } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Sheet } from '../../../components/ui/Sheet';
import { friendlyError } from '../../../lib/errors';
import { cn } from '../../../lib/utils';
import {
  CATEGORY_COLOR_PRESETS,
  CATEGORY_ICON_KEYS,
  CATEGORY_ICON_MAP,
  categoryKindLabel,
} from '../categories';
import { useCreatePersonalCategory } from '../queries';
import {
  categoryFormDefaults,
  categoryFormSchema,
  type CategoryFormValues,
} from '../schemas';
import { CATEGORY_KINDS, type CategoryKind } from '../types';

export interface CategoryFormSheetProps {
  open: boolean;
  defaultKind: CategoryKind;
  onClose: () => void;
}

/** Sheet for creating a custom expense or income category (name, kind, icon, colour). */
export function CategoryFormSheet({ open, defaultKind, onClose }: CategoryFormSheetProps) {
  const mutation = useCreatePersonalCategory();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    control,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: categoryFormDefaults(defaultKind),
  });

  useEffect(() => {
    if (open) {
      reset(categoryFormDefaults(defaultKind));
      setServerError(null);
    }
  }, [defaultKind, open, reset]);

  const watchedKind = (watch('kind') ?? defaultKind) as CategoryKind;
  const watchedIcon = watch('icon');
  const watchedColor = watch('color');
  const PreviewIcon = CATEGORY_ICON_MAP[watchedIcon] ?? CATEGORY_ICON_MAP.receipt!;

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await mutation.mutateAsync({
        name: values.name.trim(),
        kind: values.kind,
        icon: values.icon.trim() === '' ? null : values.icon.trim(),
        color: values.color,
      });
      toast.success(`${values.name.trim()} added`);
      onClose();
    } catch (err) {
      setServerError(friendlyError(err));
    }
  });

  const busy = isSubmitting || mutation.isPending;

  return (
    <Sheet
      open={open}
      onClose={busy ? () => undefined : onClose}
      title="New category"
      description="Custom categories are yours alone. Built-in ones stay available for everyone."
      className="sm:max-w-lg"
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="flex items-center gap-3 rounded-md border border-border bg-surface-2/50 p-3.5">
          <span
            aria-hidden="true"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md"
            style={{
              color: /^#[0-9a-fA-F]{6}$/.test(watchedColor) ? watchedColor : '#6B7280',
              backgroundColor: `${/^#[0-9a-fA-F]{6}$/.test(watchedColor) ? watchedColor : '#6B7280'}1f`,
            }}
          >
            <PreviewIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">
              {watch('name')?.trim() || 'Category preview'}
            </p>
            <p className="text-xs text-ink-muted">{categoryKindLabel(watchedKind)} category</p>
          </div>
        </div>

        <Field id="category-name" label="Name" error={errors.name?.message}>
          {(aria) => (
            <Input
              id="category-name"
              placeholder="e.g. Pets, Hobbies, Pocket money"
              maxLength={40}
              autoComplete="off"
              invalid={Boolean(errors.name)}
              {...aria}
              {...register('name')}
            />
          )}
        </Field>

        <fieldset>
          <legend className="text-sm font-medium text-ink">Kind</legend>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {CATEGORY_KINDS.map((kind) => (
              <label
                key={kind}
                className={cn(
                  'flex cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-3 text-sm font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-teal',
                  watchedKind === kind
                    ? 'border-primary-strong bg-primary-soft/60 text-primary-strong'
                    : 'border-border bg-surface-2/50 text-ink-muted hover:bg-surface-2 hover:text-ink',
                )}
              >
                <input
                  type="radio"
                  value={kind}
                  className="sr-only"
                  checked={watchedKind === kind}
                  {...register('kind')}
                />
                {categoryKindLabel(kind)}
              </label>
            ))}
          </div>
        </fieldset>

        <Controller
          control={control}
          name="icon"
          render={({ field }) => (
            <fieldset>
              <legend className="text-sm font-medium text-ink">Icon</legend>
              <div className="mt-2 grid max-h-44 grid-cols-6 gap-1.5 overflow-y-auto rounded-md border border-border bg-surface-2/40 p-2 sm:grid-cols-8">
                {CATEGORY_ICON_KEYS.map((key) => {
                  const Icon = CATEGORY_ICON_MAP[key]!;
                  const selected = field.value === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={key.replace(/-/g, ' ')}
                      aria-pressed={selected}
                      onClick={() => field.onChange(key)}
                      className={cn(
                        'flex h-10 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-teal',
                        selected
                          ? 'bg-primary-soft text-primary-strong ring-2 ring-primary-strong'
                          : 'text-ink-muted hover:bg-surface-2 hover:text-ink',
                      )}
                    >
                      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
              {errors.icon?.message && (
                <p role="alert" className="mt-1.5 text-sm text-danger-ink">
                  {errors.icon.message}
                </p>
              )}
            </fieldset>
          )}
        />

        <Controller
          control={control}
          name="color"
          render={({ field }) => (
            <fieldset>
              <legend className="flex items-center gap-1.5 text-sm font-medium text-ink">
                <Palette className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                Colour
              </legend>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {CATEGORY_COLOR_PRESETS.map((color) => {
                  const selected = field.value.toLowerCase() === color.toLowerCase();
                  return (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Colour ${color}`}
                      aria-pressed={selected}
                      onClick={() => field.onChange(color)}
                      className={cn(
                        'h-9 w-9 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
                        selected && 'ring-2 ring-ink ring-offset-2 ring-offset-surface',
                      )}
                      style={{ backgroundColor: color }}
                    />
                  );
                })}
                <label
                  className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-dashed border-border text-ink-muted transition-colors hover:bg-surface-2 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-teal"
                  title="Pick a custom colour"
                >
                  <span className="sr-only">Pick a custom colour</span>
                  <span
                    aria-hidden="true"
                    className="h-6 w-6 rounded-full"
                    style={{ backgroundColor: field.value }}
                  />
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(field.value) ? field.value : '#6B7280'}
                    onChange={(event) => field.onChange(event.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </label>
              </div>
              {errors.color?.message && (
                <p role="alert" className="mt-1.5 text-sm text-danger-ink">
                  {errors.color.message}
                </p>
              )}
            </fieldset>
          )}
        />

        {serverError && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-ink"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} className="sm:min-w-36">
            Add category
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
