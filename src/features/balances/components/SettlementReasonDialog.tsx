import { CircleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Field } from '../../../components/ui/Field';
import { Textarea } from '../../../components/ui/Input';

export interface SettlementReasonDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  fieldLabel: string;
  hint?: string;
  placeholder?: string;
  maxLength: number;
  /** When true a blank value is rejected (used for reversal reasons). */
  required?: boolean;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  error?: string | null;
  onConfirm: (value: string) => void;
}

/** Confirm dialog with a single textarea: dispute, cancel and reverse settlement flows. */
export function SettlementReasonDialog(props: SettlementReasonDialogProps) {
  if (!props.open) return null;
  return <SettlementReasonDialogContent {...props} />;
}

function SettlementReasonDialogContent({
  onClose,
  title,
  description,
  confirmLabel,
  fieldLabel,
  hint,
  placeholder,
  maxLength,
  required = false,
  tone = 'primary',
  loading = false,
  error,
  onConfirm,
}: SettlementReasonDialogProps) {
  const fieldId = `settlement-reason-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [value, setValue] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleConfirm = () => {
    const trimmed = value.trim();
    if (required && !trimmed) {
      setLocalError('Add a short reason first.');
      return;
    }
    setLocalError(null);
    onConfirm(trimmed);
  };

  return (
    <ConfirmDialog
      open
      onClose={loading ? () => undefined : onClose}
      title={title}
      description={description}
      confirmLabel={confirmLabel}
      tone={tone}
      loading={loading}
      onConfirm={handleConfirm}
    >
      {error && (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-ink"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      <div className="mt-4">
        <Field
          id={fieldId}
          label={fieldLabel}
          optional={!required}
          error={localError ?? undefined}
          hint={hint}
        >
          {(aria) => (
            <Textarea
              id={fieldId}
              rows={3}
              maxLength={maxLength}
              placeholder={placeholder}
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                if (localError) setLocalError(null);
              }}
              invalid={Boolean(localError)}
              disabled={loading}
              {...aria}
            />
          )}
        </Field>
      </div>
    </ConfirmDialog>
  );
}
