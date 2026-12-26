import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Sheet } from '../../../components/ui/Sheet';
import type { SpaceMemberProfile } from '../../spaces/types';
import {
  draftFromExpense,
  isSimplyEditable,
  newExpenseDraft,
} from '../expenseSchemas';
import { useCreateExpense, useSpaceFeed, useUpdateExpense } from '../queries';
import type { CreateExpenseResult, ExpenseDetail, ExpensePayload } from '../types';
import { ExpenseForm } from './ExpenseForm';

export interface ExpenseSheetProps {
  open: boolean;
  onClose: () => void;
  spaceId: string;
  spaceName: string;
  currency: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
  onSaved?: (result: CreateExpenseResult) => void;
}

/** Bottom sheet / dialog for adding an expense. Mounts fresh each time it opens. */
export function ExpenseSheet(props: ExpenseSheetProps) {
  if (!props.open) return null;
  return <ExpenseSheetContent {...props} />;
}

function ExpenseSheetContent({
  onClose,
  spaceId,
  spaceName,
  currency,
  members,
  currentUserId,
  onSaved,
}: ExpenseSheetProps) {
  const createExpense = useCreateExpense(spaceId);
  const feedQuery = useSpaceFeed(spaceId);
  const activeMemberIds = useMemo(
    () => members.filter((member) => member.status === 'active').map((member) => member.user_id),
    [members],
  );
  const [initialDraft] = useState(() =>
    newExpenseDraft({ currentUserId, activeMemberIds }),
  );

  const handleSubmit = async (payload: ExpensePayload) => {
    const result = await createExpense.mutateAsync(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
    toast.success(result.idempotent_replay ? 'Expense was already saved' : 'Expense added');
    onSaved?.(result);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Add an expense"
      description={`Split a bill with everyone in ${spaceName}.`}
    >
      <ExpenseForm
        mode="create"
        layout="sheet"
        spaceId={spaceId}
        currency={currency}
        members={members}
        currentUserId={currentUserId}
        initialDraft={initialDraft}
        recentExpenses={feedQuery.data ?? []}
        onSubmit={handleSubmit}
      />
    </Sheet>
  );
}

export interface EditExpenseSheetProps {
  open: boolean;
  onClose: () => void;
  spaceId: string;
  currency: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
  detail: ExpenseDetail;
}

/** Edit sheet for simple splits (equal / exact / percentage / shares without charges). */
export function EditExpenseSheet(props: EditExpenseSheetProps) {
  if (!props.open) return null;
  return <EditExpenseSheetContent {...props} />;
}

function EditExpenseSheetContent({
  onClose,
  spaceId,
  currency,
  members,
  currentUserId,
  detail,
}: EditExpenseSheetProps) {
  const updateExpense = useUpdateExpense(spaceId);
  const feedQuery = useSpaceFeed(spaceId);
  const [initialDraft] = useState(() => draftFromExpense(detail));

  if (!isSimplyEditable(detail)) return null;

  const handleSubmit = async (payload: ExpensePayload) => {
    await updateExpense.mutateAsync({
      expenseId: detail.expense.id,
      expectedVersion: detail.expense.version,
      payload,
    });
    toast.success('Expense updated');
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit expense"
      description="Saving reverses the old split and posts the new one — balances update for everyone."
    >
      <ExpenseForm
        mode="edit"
        layout="sheet"
        spaceId={spaceId}
        currency={currency}
        members={members}
        currentUserId={currentUserId}
        initialDraft={initialDraft}
        recentExpenses={feedQuery.data ?? []}
        onSubmit={handleSubmit}
      />
    </Sheet>
  );
}
