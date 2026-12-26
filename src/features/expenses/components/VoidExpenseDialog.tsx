import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Field } from '../../../components/ui/Field';
import { Textarea } from '../../../components/ui/Input';
import { voidReasonSchema } from '../expenseSchemas';

export interface VoidExpenseDialogProps {
  open: boolean;
  onClose: () => void;
  expenseTitle: string;
  loading?: boolean;
  onConfirm: (reason: string) => void;
}

/**
 * Confirmation for voiding an expense. Explains the financial consequence and
 * collects an optional reason (blank is sent as an empty string → stored null).
 */
export function VoidExpenseDialog({
  open,
  onClose,
  expenseTitle,
  loading = false,
  onConfirm,
}: VoidExpenseDialogProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = () => {
    const parsed = voidReasonSchema.safeParse(reason);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Keep the reason to 300 characters or fewer.');
      return;
    }
    setError(null);
    onConfirm(parsed.data);
  };

  return (
    <ConfirmDialog
      open={open}
      onClose={onClose}
      title={`Void “${expenseTitle}”?`}
      description="Voiding this will recalculate balances; if anyone already settled, they will show as overpaid."
      confirmLabel="Void expense"
      tone="danger"
      loading={loading}
      onConfirm={handleConfirm}
    >
      <p className="mt-3 text-sm leading-relaxed text-ink-muted">
        The expense stays in the feed marked as voided for everyone&apos;s history — nothing is
        deleted.
      </p>
      <div className="mt-4">
        <Field
          id="void-expense-reason"
          label="Reason"
          optional
          error={error ?? undefined}
          hint="Shown with the voided expense. Up to 300 characters."
        >
          {(aria) => (
            <Textarea
              id="void-expense-reason"
              rows={2}
              maxLength={300}
              placeholder="e.g. Added twice by mistake"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (error) setError(null);
              }}
              invalid={Boolean(error)}
              {...aria}
            />
          )}
        </Field>
      </div>
    </ConfirmDialog>
  );
}
