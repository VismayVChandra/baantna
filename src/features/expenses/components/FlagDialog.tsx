import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Field } from '../../../components/ui/Field';
import { Textarea } from '../../../components/ui/Input';

export interface FlagExpenseDialogProps {
  open: boolean;
  onClose: () => void;
  expenseTitle: string;
  loading?: boolean;
  error?: string | null;
  onConfirm: (reason: string) => void;
}

/** Ask the member why an expense needs a space owner/admin to look at it. */
export function FlagExpenseDialog({
  open,
  onClose,
  expenseTitle,
  loading = false,
  error = null,
  onConfirm,
}: FlagExpenseDialogProps) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleConfirm = () => {
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      setLocalError('Add a short reason so an admin knows what to check.');
      return;
    }
    if (trimmed.length > 500) {
      setLocalError('Keep the reason to 500 characters or fewer.');
      return;
    }
    setLocalError(null);
    onConfirm(trimmed);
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
      title={`Flag “${expenseTitle}”?`}
      description="Space owners and admins will see this under Needs attention. Use it for mistakes, suspicious amounts or anything that needs a second look."
      confirmLabel="Flag for review"
      loading={loading}
      onConfirm={handleConfirm}
    >
      <div className="mt-4">
        <Field
          id="flag-expense-reason"
          label="What's wrong?"
          error={shownError ?? undefined}
          hint="1 to 500 characters. Visible to space owners and admins."
        >
          {(aria) => (
            <Textarea
              id="flag-expense-reason"
              rows={3}
              maxLength={500}
              placeholder="e.g. I didn't share this meal — it was added to everyone by mistake"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                if (localError) setLocalError(null);
              }}
              invalid={Boolean(shownError)}
              {...aria}
            />
          )}
        </Field>
      </div>
    </ConfirmDialog>
  );
}

export interface ResolveFlagDialogProps {
  open: boolean;
  onClose: () => void;
  flagReason: string;
  loading?: boolean;
  error?: string | null;
  onConfirm: (resolution: string, dismiss: boolean) => void;
}

/** Owner/admin resolution for a flag: resolve it (with optional note) or dismiss it. */
export function ResolveFlagDialog({
  open,
  onClose,
  flagReason,
  loading = false,
  error = null,
  onConfirm,
}: ResolveFlagDialogProps) {
  const [resolution, setResolution] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const submit = (dismiss: boolean) => {
    const trimmed = resolution.trim();
    if (trimmed.length > 500) {
      setLocalError('Keep the note to 500 characters or fewer.');
      return;
    }
    setLocalError(null);
    onConfirm(trimmed, dismiss);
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
      title="Review flag"
      description="Resolve when the expense has been checked or fixed; dismiss when no action is needed. The person who flagged it may be notified."
      confirmLabel="Mark resolved"
      loading={loading}
      onConfirm={() => submit(false)}
    >
      <p className="mt-3 rounded-md border border-border bg-surface-2/60 px-3 py-2 text-sm leading-relaxed text-ink">
        “{flagReason}”
      </p>
      <div className="mt-4">
        <Field
          id="resolve-flag-note"
          label="Note for the flagger"
          optional
          error={shownError ?? undefined}
          hint="Up to 500 characters. Shown in the notification."
        >
          {(aria) => (
            <Textarea
              id="resolve-flag-note"
              rows={2}
              maxLength={500}
              placeholder="e.g. Fixed the payer and updated the split"
              value={resolution}
              onChange={(event) => {
                setResolution(event.target.value);
                if (localError) setLocalError(null);
              }}
              invalid={Boolean(shownError)}
              {...aria}
            />
          )}
        </Field>
      </div>
      <div className="mt-3">
        <button
          type="button"
          disabled={loading}
          onClick={() => submit(true)}
          className="text-xs font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:opacity-50"
        >
          Dismiss without changes
        </button>
      </div>
    </ConfirmDialog>
  );
}
