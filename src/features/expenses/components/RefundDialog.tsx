import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Field } from '../../../components/ui/Field';
import { Input, Textarea } from '../../../components/ui/Input';
import { formatPaise, parseAmountToPaise } from '../../../lib/finance/money';

export interface RefundDialogProps {
  open: boolean;
  onClose: () => void;
  expenseTitle: string;
  totalPaise: bigint;
  currency: string;
  loading?: boolean;
  error?: string | null;
  onConfirm: (amountPaise: string, note: string) => void;
}

/**
 * Record a refund against a shared expense. Full refund voids the expense; a partial
 * refund shrinks everyone's share pro-rata and tracks it as an edit.
 */
export function RefundDialog({
  open,
  onClose,
  expenseTitle,
  totalPaise,
  currency,
  loading = false,
  error = null,
  onConfirm,
}: RefundDialogProps) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const parsed = parseAmountToPaise(amount);
  const parsedValue = parsed.ok ? parsed.paise : null;
  const isFull = parsedValue !== null && parsedValue === totalPaise;
  const isPartial =
    parsedValue !== null && parsedValue > 0n && parsedValue < totalPaise;

  const handleConfirm = () => {
    if (!parsed.ok) {
      setLocalError(parsed.code === 'empty' ? 'Enter the refund amount' : parsed.message);
      return;
    }
    if (parsed.paise <= 0n) {
      setLocalError('Refund must be more than zero');
      return;
    }
    if (parsed.paise > totalPaise) {
      setLocalError(
        `Refund cannot be more than the ${formatPaise(totalPaise, { currency })} total`,
      );
      return;
    }
    if (note.trim().length > 300) {
      setLocalError('Keep the note to 300 characters or fewer.');
      return;
    }
    setLocalError(null);
    onConfirm(parsed.paise.toString(), note.trim());
  };

  const shownError = localError ?? error;

  return (
    <ConfirmDialog
      open={open}
      onClose={() => {
        if (!loading) {
          setLocalError(null);
          onClose();
        }
      }}
      title={`Record refund for “${expenseTitle}”`}
      description={`Current total is ${formatPaise(totalPaise, { currency })}. A full refund voids the expense; a partial refund reduces everyone's share proportionally.`}
      confirmLabel={isFull ? 'Refund in full' : 'Record refund'}
      tone={isFull ? 'danger' : 'primary'}
      loading={loading}
      onConfirm={handleConfirm}
    >
      <div className="mt-4 space-y-4">
        <Field
          id="refund-expense-amount"
          label="Refund amount"
          error={shownError ?? undefined}
          hint={`Up to ${formatPaise(totalPaise, { currency })}.`}
        >
          {(aria) => (
            <Input
              id="refund-expense-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                if (localError) setLocalError(null);
              }}
              invalid={Boolean(shownError)}
              {...aria}
            />
          )}
        </Field>
        {isPartial && (
          <p className="rounded-md border border-border bg-surface-2/60 px-3 py-2 text-xs leading-relaxed text-ink-muted">
            After this refund the expense total will be{' '}
            <span className="font-semibold text-ink">
              {formatPaise(totalPaise - (parsedValue ?? 0n), { currency })}
            </span>
            . Shares and payer amounts are reduced pro-rata and an edit is recorded in history.
          </p>
        )}
        {isFull && (
          <p className="rounded-md border border-danger/20 bg-danger-soft px-3 py-2 text-xs leading-relaxed text-danger-ink">
            This equals the full total, so the expense will be voided and removed from balances.
          </p>
        )}
        <Field id="refund-expense-note" label="Note" optional hint="Up to 300 characters.">
          {(aria) => (
            <Textarea
              id="refund-expense-note"
              rows={2}
              maxLength={300}
              placeholder="e.g. Restaurant refunded the dessert"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              {...aria}
            />
          )}
        </Field>
      </div>
    </ConfirmDialog>
  );
}
