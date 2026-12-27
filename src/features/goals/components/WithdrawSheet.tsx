import { CircleAlert, Wallet } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Sheet } from '../../../components/ui/Sheet';
import { friendlyError } from '../../../lib/errors';
import { formatPaise, parseAmountToPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { newGoalIdempotencyKey, paiseToInput } from '../format';
import { useWithdrawFromGoal } from '../queries';
import type { SavingsGoalRow } from '../types';

export interface WithdrawSheetProps {
  open: boolean;
  goal: SavingsGoalRow;
  balancePaise: bigint;
  currency: string;
  onClose: () => void;
}

/** Preset withdrawal chips: ₹100, ₹500 and the full goal balance. */
const WITHDRAW_PRESETS = [10_000n, 50_000n] as const;

/** Sheet for moving money out of a goal back into the available balance. Mounts fresh each open. */
export function WithdrawSheet(props: WithdrawSheetProps) {
  if (!props.open) return null;
  return <WithdrawSheetContent {...props} />;
}

function WithdrawSheetContent({ goal, balancePaise, currency, onClose }: WithdrawSheetProps) {
  const mutation = useWithdrawFromGoal();
  const [amount, setAmount] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const keyRef = useRef<string>(newGoalIdempotencyKey());

  const parsed = useMemo(() => parseAmountToPaise(amount), [amount]);
  const amountPaise = parsed.ok ? parsed.paise : 0n;
  const amountPositive = parsed.ok && parsed.paise > 0n;
  const overBalance = amountPositive && amountPaise > balancePaise;
  const busy = mutation.isPending;
  const willReopen = goal.status === 'completed' && amountPositive && amountPaise > 0n;

  const setAmountValue = (next: string) => {
    setAmount(next);
    setFieldError(null);
    setServerError(null);
    keyRef.current = newGoalIdempotencyKey();
  };

  const presets = useMemo(() => {
    const list: bigint[] = WITHDRAW_PRESETS.filter(
      (preset) => preset <= balancePaise && preset !== balancePaise,
    );
    if (balancePaise > 0n) list.push(balancePaise);
    return list;
  }, [balancePaise]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldError(null);
    setServerError(null);
    if (!parsed.ok) {
      setFieldError(parsed.code === 'empty' ? 'Enter an amount' : parsed.message);
      return;
    }
    if (parsed.paise <= 0n) {
      setFieldError('Enter an amount greater than zero');
      return;
    }
    if (parsed.paise > balancePaise) {
      setFieldError(
        `You cannot withdraw more than this goal has saved (${formatPaise(balancePaise, { currency })}).`,
      );
      return;
    }
    try {
      const result = await mutation.mutateAsync({
        goalId: goal.id,
        amountPaise: parsed.paise,
        idempotencyKey: keyRef.current,
      });
      toast.success(
        `${formatPaise(parsed.paise, { currency })} moved back to your available balance`,
        result.status === 'active' && goal.status === 'completed'
          ? { description: `${goal.name} is active again until you reach the target.` }
          : undefined,
      );
      onClose();
    } catch (err) {
      setServerError(friendlyError(err));
    }
  };

  return (
    <Sheet
      open
      onClose={busy ? () => undefined : onClose}
      title={`Withdraw from ${goal.name}`}
      description="Money you withdraw moves back to your available balance. You can add it again later."
      className="sm:max-w-md"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface-2/50 px-3.5 py-3">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-ink-muted">
            <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
            In this goal
          </span>
          <span className="tnum text-sm font-bold text-ink">
            {formatPaise(balancePaise, { currency })}
          </span>
        </div>

        <div>
          <p className="text-sm font-medium text-ink">Quick amounts</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {presets.map((preset) => {
              const selected = amountPositive && amountPaise === preset;
              return (
                <button
                  key={preset.toString()}
                  type="button"
                  aria-pressed={selected}
                  disabled={busy}
                  onClick={() => setAmountValue(paiseToInput(preset))}
                  className={cn(
                    'tnum h-11 rounded-md border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-45',
                    selected
                      ? 'border-primary-strong bg-primary-soft text-primary-strong'
                      : 'border-border bg-surface text-ink hover:bg-surface-2',
                  )}
                >
                  {preset === balancePaise ? 'All ' : ''}
                  {formatPaise(preset, { currency })}
                </button>
              );
            })}
          </div>
        </div>

        <Field
          id="withdraw-amount"
          label={`Amount (${currency})`}
          error={fieldError ?? undefined}
        >
          {(aria) => (
            <Input
              id="withdraw-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              className="tnum text-lg font-semibold"
              invalid={Boolean(fieldError)}
              disabled={busy}
              value={amount}
              onChange={(event) => setAmountValue(event.target.value)}
              {...aria}
            />
          )}
        </Field>

        {overBalance && !fieldError && (
          <p className="flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning-soft px-3.5 py-2.5 text-sm text-warning-ink">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              You can withdraw up to {formatPaise(balancePaise, { currency })} from this goal.
            </span>
          </p>
        )}

        {goal.status === 'completed' && (
          <p className="text-xs leading-relaxed text-ink-muted">
            Withdrawing below the target moves this goal back to active. You can keep saving
            toward it again.
          </p>
        )}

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
          <Button type="submit" loading={busy} disabled={balancePaise <= 0n || overBalance} className="sm:min-w-36">
            Withdraw
          </Button>
        </div>
        {willReopen && !overBalance && (
          <p className="text-right text-xs text-ink-muted">This goal will move back to active.</p>
        )}
      </form>
    </Sheet>
  );
}
