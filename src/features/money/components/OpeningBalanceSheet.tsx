import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Sheet } from '../../../components/ui/Sheet';
import { friendlyError } from '../../../lib/errors';
import { parseAmountToPaise } from '../../../lib/finance/money';
import { useRecordOpeningBalance } from '../queries';
import { openingBalanceSchema, type OpeningBalanceValues } from '../schemas';

export interface OpeningBalanceSheetProps {
  open: boolean;
  currency: string;
  onClose: () => void;
  /** Called when the user dismisses the prompt (closing via Esc/backdrop counts too). */
  onDismiss: () => void;
  /** Called after a successful save so the auto-prompt does not flash back while data refreshes. */
  onRecorded?: () => void;
}

/** Optional one-time prompt to record how much money the user has right now. Mounts fresh each open. */
export function OpeningBalanceSheet(props: OpeningBalanceSheetProps) {
  if (!props.open) return null;
  return <OpeningBalanceSheetContent {...props} />;
}

function OpeningBalanceSheetContent({
  currency,
  onClose,
  onDismiss,
  onRecorded,
}: OpeningBalanceSheetProps) {
  const mutation = useRecordOpeningBalance();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OpeningBalanceValues>({
    resolver: zodResolver(openingBalanceSchema),
    defaultValues: { amount: '' },
  });

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    const parsed = parseAmountToPaise(values.amount);
    if (!parsed.ok || parsed.paise <= 0n) return;
    try {
      await mutation.mutateAsync(parsed.paise);
      toast.success('Opening balance recorded');
      onRecorded?.();
      onClose();
    } catch (err) {
      setServerError(friendlyError(err));
    }
  });

  const busy = isSubmitting || mutation.isPending;

  return (
    <Sheet
      open
      onClose={busy ? () => undefined : onDismiss}
      title="Set your starting balance"
      description="Tell Baantna how much money you have right now. We record it once — it is not counted as income."
    >
      <form onSubmit={submit} noValidate className="space-y-5">
        <Field
          id="opening-amount"
          label={`Opening balance (${currency})`}
          error={errors.amount?.message}
          hint="The amount currently in your wallet or bank account. You can start recording transactions right after."
        >
          {(aria) => (
            <Input
              id="opening-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 15000"
              invalid={Boolean(errors.amount)}
              {...aria}
              {...register('amount')}
            />
          )}
        </Field>

        {serverError && (
          <p role="alert" className="flex items-start gap-1.5 text-sm text-danger-ink">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </p>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onDismiss} disabled={busy}>
            I&apos;ll do this later
          </Button>
          <Button type="submit" loading={busy} className="sm:min-w-40">
            Record opening balance
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">
          You can add income, expenses and savings goals at any time. An opening balance is optional.
        </p>
      </form>
    </Sheet>
  );
}
