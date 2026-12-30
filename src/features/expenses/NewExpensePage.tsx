import { useQueryClient } from '@tanstack/react-query';
import { Archive, ArrowLeft, Receipt } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { useOnlineStatus } from '../../lib/useOnlineStatus';
import { useSpace, useSpaceMembers } from '../spaces/queries';
import type { SpaceMemberProfile, SpaceRow } from '../spaces/types';
import { ExpenseForm, type ReceiptSubmission } from './components/ExpenseForm';
import { newExpenseDraft } from './expenseSchemas';
import { enqueueOfflineExpense, isNetworkError } from './offlineQueue';
import { findDuplicateExpense, useCreateExpense, useSpaceFeed } from './queries';
import { saveExpenseReceipt } from './receiptUpload';
import type { CreateExpenseResult, DuplicateCheckResult, ExpensePayload } from './types';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

function FormSkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading the expense form…
      </span>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-4 h-8 w-56" />
      <Skeleton className="mt-3 h-4 w-full max-w-md" />
      <Skeleton className="mt-8 h-24 rounded-lg" />
      <Skeleton className="mt-4 h-12 rounded-md" />
      <Skeleton className="mt-4 h-32 rounded-lg" />
      <Skeleton className="mt-4 h-64 rounded-lg" />
    </div>
  );
}

/** Full-page add-expense route (`/app/spaces/:spaceId/expenses/new`). */
export default function NewExpensePage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const { user } = useAuth();
  const spaceQuery = useSpace(spaceId, user?.id);
  const membersQuery = useSpaceMembers(spaceId);

  if (!user || !spaceId) return null;

  const backToSpace = (
    <Link to={`/app/spaces/${spaceId}`} className={BACK_LINK_CLASS}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Back to space
    </Link>
  );

  if (spaceQuery.isLoading) return <FormSkeleton />;

  if (spaceQuery.isError) {
    return (
      <>
        <PageHeader title="We couldn't open this space" description={friendlyError(spaceQuery.error)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void spaceQuery.refetch()}>Try again</Button>
          <Link to="/app/spaces" className={buttonVariants({ variant: 'secondary' })}>
            Back to spaces
          </Link>
        </div>
      </>
    );
  }

  const detail = spaceQuery.data;
  if (!detail) {
    return (
      <>
        <PageHeader
          title="Space not found"
          description="It may have been removed, or your invite hasn't been accepted yet."
        />
        <Link to="/app/spaces" className={buttonVariants({})}>
          Back to spaces
        </Link>
      </>
    );
  }

  const { space, myRole } = detail;

  if (!myRole) {
    return (
      <>
        {backToSpace}
        <PageHeader title={space.name} description="You're not an active member of this space." />
        <div className="max-w-xl rounded-lg border border-border bg-surface p-6 shadow-card">
          <p className="text-sm leading-relaxed text-ink-muted">
            Only active members can add expenses. Ask an owner or admin for a fresh invite if
            you&apos;d like to rejoin.
          </p>
          <Link to="/app/spaces" className={buttonVariants({ className: 'mt-5' })}>
            Back to spaces
          </Link>
        </div>
      </>
    );
  }

  if (space.status === 'archived') {
    return (
      <>
        {backToSpace}
        <PageHeader eyebrow={space.name} title="Add an expense" />
        <div
          role="status"
          className="flex max-w-xl flex-col gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm text-warning-ink sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-start gap-2.5">
            <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            This space is archived. Restore it from settings before adding expenses.
          </span>
          <Link
            to={`/app/spaces/${space.id}`}
            className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'shrink-0' })}
          >
            Back to {space.name}
          </Link>
        </div>
      </>
    );
  }

  if (membersQuery.isLoading) return <FormSkeleton />;

  if (membersQuery.isError) {
    return (
      <>
        {backToSpace}
        <PageHeader
          title="We couldn't load the people in this space"
          description={friendlyError(membersQuery.error)}
        />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void membersQuery.refetch()}>Try again</Button>
          <Link to={`/app/spaces/${space.id}`} className={buttonVariants({ variant: 'secondary' })}>
            Back to {space.name}
          </Link>
        </div>
      </>
    );
  }

  return (
    <NewExpenseContent
      space={space}
      members={membersQuery.data ?? []}
      userId={user.id}
    />
  );
}

function NewExpenseContent({
  space,
  members,
  userId,
}: {
  space: SpaceRow;
  members: SpaceMemberProfile[];
  userId: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const createExpense = useCreateExpense(space.id);
  const feedQuery = useSpaceFeed(space.id);
  const online = useOnlineStatus();
  const [initialDraft] = useState(() =>
    newExpenseDraft({
      currentUserId: userId,
      activeMemberIds: members
        .filter((member) => member.status === 'active')
        .map((member) => member.user_id),
    }),
  );
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    payload: ExpensePayload;
    receipt?: ReceiptSubmission;
    info: DuplicateCheckResult;
  } | null>(null);
  const [duplicateBusy, setDuplicateBusy] = useState(false);

  const saveOffline = (payload: ExpensePayload) => {
    enqueueOfflineExpense({
      userId,
      spaceId: space.id,
      spaceName: space.name,
      currency: space.currency,
      payload,
    });
    toast.success('Saved offline — it will sync automatically when you reconnect');
    navigate(`/app/spaces/${space.id}`);
  };

  const persist = async (payload: ExpensePayload, receipt?: ReceiptSubmission) => {
    const offlineNow = !online || (typeof navigator !== 'undefined' && navigator.onLine === false);
    if (offlineNow) {
      if (receipt?.file) throw new Error('offline_receipt_not_supported');
      saveOffline(payload);
      return;
    }

    let result: CreateExpenseResult;
    try {
      result = await createExpense.mutateAsync(payload);
    } catch (err) {
      // A dropped connection after submitting can still be queued safely: the payload
      // already carries its idempotency key, so a retry cannot double-create.
      if (!receipt?.file && isNetworkError(err)) {
        saveOffline(payload);
        return;
      }
      throw err;
    }

    if (receipt) {
      try {
        await saveExpenseReceipt({
          spaceId: space.id,
          expenseId: result.id,
          expectedVersion: result.version,
          receipt,
        });
        void queryClient.invalidateQueries({ queryKey: ['space', space.id] });
        void queryClient.invalidateQueries({ queryKey: ['expense'] });
      } catch (err) {
        toast.error(`Expense saved, but the receipt failed: ${friendlyError(err)}`);
      }
    }
    toast.success(result.idempotent_replay ? 'Expense was already saved' : 'Expense added');
    navigate(`/app/spaces/${space.id}`);
  };

  const handleSubmit = async (payload: ExpensePayload, receipt?: ReceiptSubmission) => {
    // Offline: skip the network-only duplicate check and queue the create directly.
    if (online && !(typeof navigator !== 'undefined' && navigator.onLine === false)) {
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
    }
    await persist(payload, receipt);
  };

  return (
    <>
      <Link to={`/app/spaces/${space.id}`} className={BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {space.name}
      </Link>
      <PageHeader
        eyebrow={space.name}
        title="Add an expense"
        description="Amount and a title are enough — who paid and who's included are already filled in."
      />
      <div className="max-w-2xl">
        <Card>
          <CardContent>
            <ExpenseForm
              mode="create"
              layout="page"
              spaceId={space.id}
              currency={space.currency}
              members={members}
              currentUserId={userId}
              initialDraft={initialDraft}
              recentExpenses={feedQuery.data ?? []}
              onSubmit={handleSubmit}
            />
          </CardContent>
        </Card>
        <p className="mt-4 flex items-start gap-2 px-1 text-xs leading-relaxed text-ink-muted">
          <Receipt className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Shares are worked out on the server the moment you save, so everyone sees the same
          balances on every device.
        </p>
      </div>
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
              .catch((err) => toast.error(friendlyError(err)))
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
