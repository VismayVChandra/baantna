import { CircleAlert, Sparkles, Wallet } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Textarea } from '../../../components/ui/Input';
import { Sheet } from '../../../components/ui/Sheet';
import { friendlyError } from '../../../lib/errors';
import { formatPaise, parseAmountToPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { goalProgress, newGoalIdempotencyKey, paiseToInput, toPaise } from '../format';
import { useContributeToGoal } from '../queries';
import { GOAL_AMOUNT_PRESETS } from '../schemas';
import type { SavingsGoalRow } from '../types';

export interface ContributeSheetProps {
  open: boolean;
  goal: SavingsGoalRow;
  balancePaise: bigint;
  walletBalancePaise: bigint;
  currency: string;
  onClose: () => void;
}

/** Sheet for moving money from the wallet into a goal, with wallet guardrails. Mounts fresh each open. */
export function ContributeSheet(props: ContributeSheetProps) {
  if (!props.open) return null;
  return <ContributeSheetContent {...props} />;
}

function ContributeSheetContent({
  goal,
  balancePaise,
  walletBalancePaise,
  currency,
  onClose,
}: ContributeSheetProps) {
  const mutation = useContributeToGoal();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const keyRef = useRef<string>(newGoalIdempotencyKey());

  const targetPaise = toPaise(goal.target_paise);
  const progress = goalProgress(balancePaise, targetPaise);
  const remaining = progress.remainingPaise;

  const parsed = useMemo(() => parseAmountToPaise(amount), [amount]);
  const amountPaise = parsed.ok ? parsed.paise : 0n;
  const amountPositive = parsed.ok && parsed.paise > 0n;

  const walletEmpty = walletBalancePaise <= 0n;
  const walletShort = walletEmpty || (amountPositive && amountPaise > walletBalancePaise);
  const willComplete =
    goal.status === 'active' && amountPositive && remaining > 0n && amountPaise >= remaining;
  const busy = mutation.isPending;

  const setAmountValue = (next: string) => {
    setAmount(next);
    setFieldError(null);
    setServerError(null);
    // A new amount is a new intent, so it gets its own idempotency key.
    keyRef.current = newGoalIdempotencyKey();
  };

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
    if (parsed.paise > walletBalancePaise) {
      setFieldError(
        `That is more than your available balance of ${formatPaise(walletBalancePaise, { currency })}.`,
      );
      return;
    }
    try {
      const result = await mutation.mutateAsync({
        goalId: goal.id,
        amountPaise: parsed.paise,
        note: note.trim() === '' ? null : note.trim(),
        idempotencyKey: keyRef.current,
      });
      if (result.status === 'completed' && goal.status === 'active') {
        toast.success(`Goal reached: ${goal.name}!`, {
          description: 'You saved the full target. Nice work!',
        });
      } else {
        toast.success(`${formatPaise(parsed.paise, { currency })} added to ${goal.name}`);
      }
      onClose();
    } catch (err) {
      setServerError(friendlyError(err));
    }
  };

  const currentPreset = amountPositive
    ? (GOAL_AMOUNT_PRESETS.find((preset) => preset === amountPaise) ?? null)
    : null;

  return (
    <Sheet
      open
      onClose={busy ? () => undefined : onClose}
      title={`Add to ${goal.name}`}
      description="Move money from your available balance into this goal. It stays yours — just set aside."
      className="sm:max-w-md"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div className="rounded-md border border-border bg-surface-2/50 px-3.5 py-3">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.1em] text-ink-muted">
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              Available balance
            </span>
            <span className="tnum text-sm font-bold text-ink">
              {formatPaise(walletBalancePaise, { currency })}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-ink-muted">
            Source: <span className="font-medium text-ink">From available balance</span>
            {remaining > 0n && (
              <>
                {' · '}
                {formatPaise(remaining, { currency })} to go
              </>
            )}
          </p>
        </div>

        {walletEmpty ? (
          <div
            role="status"
            className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-3 text-sm text-warning-ink"
          >
            <p className="font-semibold">No available balance yet.</p>
            <p className="mt-0.5 leading-relaxed">
              Add money you have first, then come back to move it into this goal.
            </p>
            <Link
              to="/app/money/transactions/new?type=income"
              onClick={onClose}
              className="mt-2 inline-flex rounded-sm font-semibold underline decoration-warning-ink/40 underline-offset-2 hover:decoration-warning-ink focus-visible:outline-2 focus-visible:outline-teal"
            >
              Add money you have first
            </Link>
          </div>
        ) : (
          <>
            <div>
              <p className="text-sm font-medium text-ink">Quick amounts</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {GOAL_AMOUNT_PRESETS.map((preset) => {
                  const selected = currentPreset === preset;
                  const tooBig = preset > walletBalancePaise;
                  return (
                    <button
                      key={preset.toString()}
                      type="button"
                      aria-pressed={selected}
                      disabled={busy || tooBig}
                      onClick={() => setAmountValue(paiseToInput(preset))}
                      className={cn(
                        'tnum h-11 rounded-md border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-45',
                        selected
                          ? 'border-primary-strong bg-primary-soft text-primary-strong'
                          : 'border-border bg-surface text-ink hover:bg-surface-2',
                      )}
                    >
                      {formatPaise(preset, { currency })}
                    </button>
                  );
                })}
              </div>
            </div>

            <Field
              id="contribute-amount"
              label={`Custom amount (${currency})`}
              error={fieldError ?? undefined}
            >
              {(aria) => (
                <Input
                  id="contribute-amount"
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

            {walletShort && !fieldError && (
              <div className="rounded-md border border-warning/30 bg-warning-soft px-3.5 py-3 text-sm text-warning-ink">
                <p className="flex items-start gap-1.5">
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {amountPositive
                      ? `That is more than your available balance of ${formatPaise(walletBalancePaise, { currency })}.`
                      : 'That is more than your available balance.'}{' '}
                    <Link
                      to="/app/money/transactions/new?type=income"
                      onClick={onClose}
                      className="font-semibold underline decoration-warning-ink/40 underline-offset-2 hover:decoration-warning-ink focus-visible:outline-2 focus-visible:outline-teal"
                    >
                      Add money you have first
                    </Link>
                  </span>
                </p>
              </div>
            )}

            {willComplete && (
              <p className="flex items-start gap-1.5 rounded-md bg-success-soft px-3.5 py-2.5 text-sm text-success-ink">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>This reaches your target and marks the goal as achieved.</span>
              </p>
            )}

            <Field id="contribute-note" label="Note" optional>
              {(aria) => (
                <Textarea
                  id="contribute-note"
                  rows={2}
                  maxLength={300}
                  placeholder="e.g. From this month’s allowance"
                  disabled={busy}
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  {...aria}
                />
              )}
            </Field>
          </>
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
          <Button
            type="submit"
            loading={busy}
            disabled={walletEmpty || walletShort}
            className="sm:min-w-36"
          >
            {willComplete ? 'Complete goal' : 'Add to goal'}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
