import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Sheet } from '../../../components/ui/Sheet';
import { friendlyError } from '../../../lib/errors';
import type { SpaceMemberProfile } from '../../spaces/types';
import {
  draftFromExpense,
  isSimplyEditable,
  newExpenseDraft,
} from '../expenseSchemas';
import {
  findDuplicateExpense,
  useCreateExpense,
  useSpaceFeed,
  useUpdateExpense,
} from '../queries';
import { saveExpenseReceipt } from '../receiptUpload';
import type {
  CreateExpenseResult,
  DuplicateCheckResult,
  ExpenseDetail,
  ExpensePayload,
} from '../types';
import { ExpenseForm, type ReceiptSubmission } from './ExpenseForm';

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
  const queryClient = useQueryClient();
  const feedQuery = useSpaceFeed(spaceId);
  const activeMemberIds = useMemo(
    () => members.filter((member) => member.status === 'active').map((member) => member.user_id),
    [members],
  );
  const [initialDraft] = useState(() =>
    newExpenseDraft({ currentUserId, activeMemberIds }),
  );
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    payload: ExpensePayload;
    receipt?: ReceiptSubmission;
    info: DuplicateCheckResult;
  } | null>(null);
  const [duplicateBusy, setDuplicateBusy] = useState(false);

  const persist = async (payload: ExpensePayload, receipt?: ReceiptSubmission) => {
    const result = await createExpense.mutateAsync(payload);
    if (receipt) {
      try {
        await saveExpenseReceipt({
          spaceId,
          expenseId: result.id,
          expectedVersion: result.version,
          receipt,
        });
        void queryClient.invalidateQueries({ queryKey: ['space', spaceId] });
        void queryClient.invalidateQueries({ queryKey: ['expense'] });
      } catch (err) {
        toast.error(`Expense saved, but the receipt failed: ${friendlyError(err)}`);
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10);
    }
    toast.success(result.idempotent_replay ? 'Expense was already saved' : 'Expense added');
    onSaved?.(result);
    onClose();
  };

  const handleSubmit = async (payload: ExpensePayload, receipt?: ReceiptSubmission) => {
    // The duplicate check is a soft warning; a failed check must never block saving.
    let duplicate: DuplicateCheckResult;
    try {
      duplicate = await findDuplicateExpense(payload);
    } catch {
      duplicate = { duplicate: false };
    }
    if (duplicate.duplicate) {
      setPendingDuplicate({ payload, receipt, info: duplicate });
      return;
    }
    await persist(payload, receipt);
  };

  return (
    <>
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
      {pendingDuplicate && (
        <ConfirmDialog
          open
          onClose={() => {
            if (!duplicateBusy) setPendingDuplicate(null);
          }}
          title="Looks like a duplicate"
          description={`You may have already added “${pendingDuplicate.info.title ?? pendingDuplicate.payload.title}” with the same amount and payer in the last 24 hours.`}
          confirmLabel="Add anyway"
          cancelLabel="Go back"
          loading={duplicateBusy}
          onConfirm={() => {
            setDuplicateBusy(true);
            void persist(pendingDuplicate.payload, pendingDuplicate.receipt)
              .catch(() => undefined)
              .finally(() => {
                setDuplicateBusy(false);
                setPendingDuplicate(null);
              });
          }}
        >
          <p className="text-sm leading-relaxed text-ink-muted">
            If this is a different purchase that happens to match, add it anyway.
          </p>
        </ConfirmDialog>
      )}
    </>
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
  const queryClient = useQueryClient();
  const feedQuery = useSpaceFeed(spaceId);
  const [initialDraft] = useState(() => draftFromExpense(detail));

  if (!isSimplyEditable(detail)) return null;

  const handleSubmit = async (payload: ExpensePayload, receipt?: ReceiptSubmission) => {
    const result = await updateExpense.mutateAsync({
      expenseId: detail.expense.id,
      expectedVersion: detail.expense.version,
      payload,
    });
    if (receipt) {
      try {
        await saveExpenseReceipt({
          spaceId,
          expenseId: detail.expense.id,
          expectedVersion: result.version,
          receipt,
        });
        void queryClient.invalidateQueries({ queryKey: ['space', spaceId] });
        void queryClient.invalidateQueries({ queryKey: ['expense'] });
      } catch (err) {
        toast.error(`Expense updated, but the receipt failed: ${friendlyError(err)}`);
      }
    }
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
        hasExistingReceipt={Boolean(detail.expense.receipt_path || detail.expense.receipt_url)}
        onSubmit={handleSubmit}
      />
    </Sheet>
  );
}
