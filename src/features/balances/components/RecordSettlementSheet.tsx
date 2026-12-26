import { CircleAlert } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input, Select } from '../../../components/ui/Input';
import { Sheet } from '../../../components/ui/Sheet';
import { friendlyError } from '../../../lib/errors';
import { formatPaise, parseAmountToPaise } from '../../../lib/finance/money';
import { newIdempotencyKey } from '../../../lib/utils';
import type { SpaceMemberProfile } from '../../spaces/types';
import { currencySymbol } from '../../expenses/format';
import { isOpenSettlement, paiseToInput, settlementMethodMeta, toPaise } from '../format';
import { pendingFlows, recordableMax } from '../derive';
import { useRecordSettlement } from '../queries';
import {
  SETTLEMENT_METHODS,
  type SettlementMethod,
  type SettlementRow,
} from '../types';

export interface RecordSettlementSheetProps {
  open: boolean;
  onClose: () => void;
  spaceId: string;
  spaceName: string;
  currency: string;
  currentUserId: string;
  members: SpaceMemberProfile[];
  netByUser: ReadonlyMap<string, bigint>;
  settlements: readonly SettlementRow[];
  /** Prefill when opened from a recommended transfer card. */
  initialPayeeId?: string | null;
  initialAmountPaise?: bigint | null;
}

/** Sheet for recording a pending payment. Mounts fresh each time it opens. */
export function RecordSettlementSheet(props: RecordSettlementSheetProps) {
  if (!props.open) return null;
  return <RecordSettlementSheetContent {...props} />;
}

interface FormErrors {
  payee?: string;
  amount?: string;
  method?: string;
  note?: string;
  reference?: string;
  form?: string;
}

type PayeeOption = {
  member: SpaceMemberProfile;
  net: bigint;
  pendingIn: bigint;
  room: bigint;
};

function RecordSettlementSheetContent({
  onClose,
  spaceId,
  spaceName,
  currency,
  currentUserId,
  members,
  netByUser,
  settlements,
  initialPayeeId = null,
  initialAmountPaise = null,
}: RecordSettlementSheetProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const idPrefix = `settlement-${reactId}`;
  const record = useRecordSettlement(spaceId);

  const selfNet = netByUser.get(currentUserId) ?? 0n;
  const flows = useMemo(() => pendingFlows(settlements), [settlements]);
  const pendingOut = flows.outByUser.get(currentUserId) ?? 0n;
  const available = -selfNet - pendingOut;

  const payees = useMemo<PayeeOption[]>(() => {
    const list: PayeeOption[] = [];
    for (const member of members) {
      if (member.status !== 'active' || member.user_id === currentUserId) continue;
      const net = netByUser.get(member.user_id) ?? 0n;
      const pendingIn = flows.inByUser.get(member.user_id) ?? 0n;
      const room = net - pendingIn;
      if (room > 0n) list.push({ member, net, pendingIn, room });
    }
    return list;
  }, [members, currentUserId, netByUser, flows]);

  const canRecord = available > 0n && payees.length > 0;
  const initialPayee = canRecord
    ? (payees.find((entry) => entry.member.user_id === initialPayeeId) ?? payees[0] ?? null)
    : null;

  const [payeeId, setPayeeId] = useState(() => initialPayee?.member.user_id ?? '');
  const [amount, setAmount] = useState(() => {
    if (!initialPayee || !initialAmountPaise || initialAmountPaise <= 0n) return '';
    const max = recordableMax({
      fromNet: selfNet,
      toNet: initialPayee.net,
      fromPendingOut: pendingOut,
      toPendingIn: initialPayee.pendingIn,
    });
    return max > 0n ? paiseToInput(initialAmountPaise > max ? max : initialAmountPaise) : '';
  });
  const [method, setMethod] = useState<SettlementMethod>('upi');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [idempotencyKey] = useState(() => newIdempotencyKey('settle'));

  const selected =
    (canRecord ? payees.find((entry) => entry.member.user_id === payeeId) : null) ??
    initialPayee ??
    null;
  const maxRecordable = selected
    ? recordableMax({
        fromNet: selfNet,
        toNet: selected.net,
        fromPendingOut: pendingOut,
        toPendingIn: selected.pendingIn,
      })
    : 0n;

  const clearError = (key: keyof FormErrors) => {
    setErrors((current) => {
      if (!current[key] && !current.form) return current;
      const next = { ...current };
      delete next[key];
      delete next.form;
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (record.isPending) return;

    const next: FormErrors = {};
    if (!selected) next.payee = 'Choose who you paid.';

    const parsed = parseAmountToPaise(amount);
    if (!parsed.ok) {
      next.amount = parsed.code === 'empty' ? 'Enter an amount' : parsed.message;
    } else if (parsed.paise <= 0n) {
      next.amount = 'Enter an amount greater than zero.';
    } else if (
      selected &&
      settlements.some(
        (settlement) =>
          isOpenSettlement(settlement) &&
          settlement.from_user_id === currentUserId &&
          settlement.to_user_id === selected.member.user_id &&
          toPaise(settlement.amount_paise) === parsed.paise,
      )
    ) {
      next.amount = "You already recorded this exact payment - it's awaiting confirmation.";
    } else if (selected && parsed.paise > maxRecordable) {
      next.amount = `You can record up to ${formatPaise(maxRecordable, { currency })} to ${selected.member.display_name} right now.`;
    }

    if (!SETTLEMENT_METHODS.includes(method)) next.method = 'Pick how you paid.';
    if (note.trim().length > 300) next.note = 'Keep the note to 300 characters or fewer.';
    if (reference.trim().length > 120) {
      next.reference = 'Keep the reference to 120 characters or fewer.';
    }

    if (Object.keys(next).length > 0 || !selected || !parsed.ok) {
      setErrors(next);
      return;
    }

    setErrors({});
    try {
      await record.mutateAsync({
        toUserId: selected.member.user_id,
        amountPaise: parsed.paise,
        method,
        note,
        reference,
        idempotencyKey,
      });
      toast.success(`Payment recorded - waiting for ${selected.member.display_name} to confirm`);
      onClose();
    } catch (err) {
      const message = friendlyError(err);
      setErrors({ form: message });
      toast.error(message);
    }
  };

  if (!canRecord) {
    return (
      <Sheet
        open
        onClose={onClose}
        title="Record a payment"
        description={`You don't need to record a payment in ${spaceName} right now.`}
      >
        <p className="text-sm leading-relaxed text-ink-muted">
          You either don&apos;t owe anything, or the person you owe already has a payment from you
          waiting for confirmation.
        </p>
        <div className="mt-5 flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </Sheet>
    );
  }

  const hintParts: string[] = [];
  if (selected) {
    hintParts.push(
      `You can record up to ${formatPaise(maxRecordable, { currency })} to ${selected.member.display_name} right now.`,
    );
    if (pendingOut > 0n) {
      hintParts.push(
        `${formatPaise(pendingOut, { currency })} you recorded is still awaiting confirmation.`,
      );
    }
    if (selected.pendingIn > 0n) {
      hintParts.push(
        `Payments totaling ${formatPaise(selected.pendingIn, { currency })} to ${selected.member.display_name} are already awaiting confirmation.`,
      );
    }
  }

  return (
    <Sheet
      open
      onClose={record.isPending ? () => undefined : onClose}
      title="Record a payment"
      description={`Mark money you sent to settle up in ${spaceName}. It stays pending until the other person confirms.`}
    >
      <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
        {errors.form && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-ink"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errors.form}</span>
          </p>
        )}

        <Field id={`${idPrefix}-payee`} label="Who did you pay?" error={errors.payee}>
          {(aria) => (
            <Select
              id={`${idPrefix}-payee`}
              value={selected?.member.user_id ?? ''}
              onChange={(event) => {
                setPayeeId(event.target.value);
                setAmount('');
                clearError('payee');
                clearError('amount');
              }}
              invalid={Boolean(errors.payee)}
              disabled={record.isPending}
              {...aria}
            >
              {payees.map((entry) => (
                <option key={entry.member.user_id} value={entry.member.user_id}>
                  {entry.member.display_name} - owed {formatPaise(entry.room, { currency })}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <Field
          id={`${idPrefix}-amount`}
          label="Amount"
          error={errors.amount}
          hint={hintParts.join(' ')}
        >
          {(aria) => (
            <div className="relative">
              <span
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-ink-muted"
                aria-hidden="true"
              >
                {currencySymbol(currency)}
              </span>
              <Input
                id={`${idPrefix}-amount`}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                  clearError('amount');
                }}
                invalid={Boolean(errors.amount)}
                disabled={record.isPending}
                className="tnum pl-9"
                {...aria}
              />
            </div>
          )}
        </Field>

        <Field id={`${idPrefix}-method`} label="How did you pay?" error={errors.method}>
          {(aria) => (
            <Select
              id={`${idPrefix}-method`}
              value={method}
              onChange={(event) => {
                setMethod(event.target.value as SettlementMethod);
                clearError('method');
              }}
              invalid={Boolean(errors.method)}
              disabled={record.isPending}
              {...aria}
            >
              {SETTLEMENT_METHODS.map((value) => (
                <option key={value} value={value}>
                  {settlementMethodMeta(value).label}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id={`${idPrefix}-note`}
            label="Note"
            optional
            error={errors.note}
            hint="Up to 300 characters."
          >
            {(aria) => (
              <Input
                id={`${idPrefix}-note`}
                maxLength={300}
                placeholder="e.g. Dinner split"
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  clearError('note');
                }}
                invalid={Boolean(errors.note)}
                disabled={record.isPending}
                {...aria}
              />
            )}
          </Field>
          <Field
            id={`${idPrefix}-reference`}
            label="Reference"
            optional
            error={errors.reference}
            hint="UPI ref or last 4 digits."
          >
            {(aria) => (
              <Input
                id={`${idPrefix}-reference`}
                maxLength={120}
                placeholder="e.g. 4821"
                value={reference}
                onChange={(event) => {
                  setReference(event.target.value);
                  clearError('reference');
                }}
                invalid={Boolean(errors.reference)}
                disabled={record.isPending}
                {...aria}
              />
            )}
          </Field>
        </div>

        <p className="text-xs leading-relaxed text-ink-muted">
          Balances do not change until {selected?.member.display_name ?? 'they'} confirms they
          received it.
        </p>

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={record.isPending}>
            Cancel
          </Button>
          <Button type="submit" loading={record.isPending} className="sm:min-w-36">
            Record payment
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
