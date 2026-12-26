import { Archive, ArrowLeft, HandCoins } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { planSettlements } from '../../lib/finance/settle';
import { useSpaceExpensesRealtime } from '../expenses/queries';
import { memberLookup } from '../expenses/format';
import { useSpace, useSpaceMembers } from '../spaces/queries';
import type { SpaceMemberProfile, SpaceRow } from '../spaces/types';
import { BalanceSummary } from './components/BalanceSummary';
import { MemberBalancesCard } from './components/MemberBalancesCard';
import { ConfirmReceiptsCard, PendingOutgoingCard } from './components/PendingSettlements';
import { RecordSettlementSheet } from './components/RecordSettlementSheet';
import { SettleUpPlan } from './components/SettleUpPlan';
import { SettlementReasonDialog } from './components/SettlementReasonDialog';
import { SettlementHistory } from './components/SettlementHistory';
import { pendingFlows, pendingTotals } from './derive';
import {
  isOpenSettlement,
  settlementMethodMeta,
  toPaise,
} from './format';
import {
  useCancelSettlement,
  useConfirmSettlement,
  useDisputeSettlement,
  useReverseSettlement,
  useSpaceBalances,
  useSpaceSettlementsRealtime,
} from './queries';
import type { SettlementRow, SpaceBalancesData } from './types';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

type ReasonDialogKind = 'dispute' | 'cancel' | 'reverse';

interface ReasonDialogState {
  kind: ReasonDialogKind;
  settlement: SettlementRow;
}

/** `/app/spaces/:spaceId/balances` - confirmed balances, settle-up plan, pending confirmations and history. */
export default function BalancesPage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const { user } = useAuth();
  const spaceQuery = useSpace(spaceId, user?.id);
  const membersQuery = useSpaceMembers(spaceId);
  const balancesQuery = useSpaceBalances(spaceId);
  useSpaceExpensesRealtime(spaceId);
  useSpaceSettlementsRealtime(spaceId);

  if (!user) return null;

  if (spaceQuery.isLoading || membersQuery.isLoading || balancesQuery.isLoading) {
    return <BalancesSkeleton />;
  }

  if (spaceQuery.isError || membersQuery.isError || balancesQuery.isError) {
    const error = spaceQuery.error ?? membersQuery.error ?? balancesQuery.error;
    return (
      <>
        <PageHeader title="We couldn't open balances" description={friendlyError(error)} />
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              void spaceQuery.refetch();
              void membersQuery.refetch();
              void balancesQuery.refetch();
            }}
          >
            Try again
          </Button>
          <Link
            to={spaceId ? `/app/spaces/${spaceId}` : '/app/spaces'}
            className={buttonVariants({ variant: 'secondary' })}
          >
            Back to space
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

  if (!detail.myRole) {
    return (
      <>
        <Link to="/app/spaces" className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All spaces
        </Link>
        <PageHeader
          title={detail.space.name}
          description="You're not an active member of this space."
        />
        <div className="max-w-xl rounded-lg border border-border bg-surface p-6 shadow-card">
          <p className="text-sm leading-relaxed text-ink-muted">
            Only active members can view and settle balances. Past expenses stay in the history.
            Ask an owner or admin for a fresh invite if you&apos;d like to rejoin.
          </p>
          <Link to="/app/spaces" className={buttonVariants({ className: 'mt-5' })}>
            Back to spaces
          </Link>
        </div>
      </>
    );
  }

  const balances = balancesQuery.data;
  if (!balances || !spaceId) {
    return <BalancesSkeleton />;
  }

  return (
    <BalancesContent
      spaceId={spaceId}
      userId={user.id}
      space={detail.space}
      members={membersQuery.data ?? []}
      data={balances}
    />
  );
}

function BalancesSkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading balances...
      </span>
      <Skeleton className="mb-3 h-4 w-28" />
      <Skeleton className="h-8 w-60" />
      <Skeleton className="mt-3 h-4 w-full max-w-md" />
      <div className="mt-6 max-w-4xl space-y-5">
        <Skeleton className="h-44 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-80 rounded-lg" />
      </div>
    </div>
  );
}

interface BalancesContentProps {
  spaceId: string;
  userId: string;
  space: SpaceRow;
  members: SpaceMemberProfile[];
  data: SpaceBalancesData;
}

function BalancesContent({ spaceId, userId, space, members, data }: BalancesContentProps) {
  const [searchParams] = useSearchParams();
  const currency = space.currency;
  const archived = space.status === 'archived';

  const [recordOpen, setRecordOpen] = useState(() => searchParams.get('settle') === '1');
  const [recordPrefill, setRecordPrefill] = useState<{
    payeeId: string;
    amountPaise: bigint;
  } | null>(null);
  const [reasonDialog, setReasonDialog] = useState<ReasonDialogState | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const confirmMutation = useConfirmSettlement(spaceId);
  const disputeMutation = useDisputeSettlement(spaceId);
  const cancelMutation = useCancelSettlement(spaceId);
  const reverseMutation = useReverseSettlement(spaceId);

  const byId = useMemo(() => memberLookup(members), [members]);
  const nameOf = (memberId: string) => byId.get(memberId)?.display_name ?? 'Member';

  const netByUser = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const row of data.balances) map.set(row.user_id, toPaise(row.net_paise));
    return map;
  }, [data.balances]);
  const myNet = netByUser.get(userId) ?? 0n;

  const openSettlements = useMemo(
    () => data.settlements.filter(isOpenSettlement),
    [data.settlements],
  );
  const incomingOpen = useMemo(
    () => openSettlements.filter((settlement) => settlement.to_user_id === userId),
    [openSettlements, userId],
  );
  const outgoingOpen = useMemo(
    () => openSettlements.filter((settlement) => settlement.from_user_id === userId),
    [openSettlements, userId],
  );
  const totals = useMemo(
    () => pendingTotals(data.settlements, userId),
    [data.settlements, userId],
  );
  const flows = useMemo(() => pendingFlows(data.settlements), [data.settlements]);

  const activeMembers = useMemo(() => {
    const list = members.filter((member) => member.status === 'active');
    return [...list].sort((a, b) => {
      if ((a.user_id === userId) !== (b.user_id === userId)) return a.user_id === userId ? -1 : 1;
      return a.display_name.localeCompare(b.display_name);
    });
  }, [members, userId]);

  const plan = useMemo(() => {
    const map = new Map<string, bigint>();
    for (const row of data.balances) {
      const net = toPaise(row.net_paise);
      if (net !== 0n) map.set(row.user_id, net);
    }
    return planSettlements(map);
  }, [data.balances]);

  const transfers = useMemo(() => {
    if (!plan.ok) return [];
    const mine = plan.transfers.filter(
      (transfer) => transfer.fromUserId === userId || transfer.toUserId === userId,
    );
    const others = plan.transfers.filter(
      (transfer) => transfer.fromUserId !== userId && transfer.toUserId !== userId,
    );
    return [...mine, ...others];
  }, [plan, userId]);

  const availableToRecord = -myNet - (flows.outByUser.get(userId) ?? 0n);

  const dialogLoading = reasonDialog
    ? reasonDialog.kind === 'dispute'
      ? disputeMutation.isPending
      : reasonDialog.kind === 'cancel'
        ? cancelMutation.isPending
        : reverseMutation.isPending
    : false;
  const confirmingId = confirmMutation.isPending ? (confirmMutation.variables ?? null) : null;
  const reversingId = reverseMutation.isPending
    ? (reverseMutation.variables?.settlementId ?? null)
    : null;

  const openRecordSheet = (payeeId?: string, amountPaise?: bigint) => {
    setRecordPrefill(payeeId ? { payeeId, amountPaise: amountPaise ?? 0n } : null);
    setRecordOpen(true);
  };
  const closeRecordSheet = () => {
    setRecordOpen(false);
    setRecordPrefill(null);
  };

  const openReasonDialog = (kind: ReasonDialogKind, settlement: SettlementRow) => {
    setDialogError(null);
    setReasonDialog({ kind, settlement });
  };
  const closeReasonDialog = () => {
    if (dialogLoading) return;
    setReasonDialog(null);
    setDialogError(null);
  };

  const handleConfirm = async (settlement: SettlementRow) => {
    try {
      await confirmMutation.mutateAsync(settlement.id);
      toast.success(`${nameOf(settlement.from_user_id)}'s payment confirmed - balances updated`);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handleReasonConfirm = async (value: string) => {
    if (!reasonDialog) return;
    const { kind, settlement } = reasonDialog;
    setDialogError(null);
    try {
      if (kind === 'dispute') {
        await disputeMutation.mutateAsync({ settlementId: settlement.id, comment: value });
        toast.success('Marked as not received - balances are unchanged');
      } else if (kind === 'cancel') {
        await cancelMutation.mutateAsync({ settlementId: settlement.id, comment: value });
        toast.success('Payment cancelled - balances are unchanged');
      } else {
        await reverseMutation.mutateAsync({ settlementId: settlement.id, reason: value });
        toast.success('Payment reversed - balances restored');
      }
      setReasonDialog(null);
      setDialogError(null);
    } catch (err) {
      const message = friendlyError(err);
      setDialogError(message);
      toast.error(message);
    }
  };

  const dialogSettlement = reasonDialog?.settlement ?? null;
  const dialogAmount = dialogSettlement
    ? formatPaise(toPaise(dialogSettlement.amount_paise), { currency })
    : '';
  const dialogFromName = dialogSettlement ? nameOf(dialogSettlement.from_user_id) : '';
  const dialogToName = dialogSettlement ? nameOf(dialogSettlement.to_user_id) : '';
  const dialogMethod = dialogSettlement
    ? settlementMethodMeta(dialogSettlement.method).label
    : '';

  return (
    <>
      <Link to={`/app/spaces/${spaceId}`} className={BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {space.name}
      </Link>

      <PageHeader
        eyebrow="Balances"
        title="Balances & settle up"
        description={`Who owes what in ${space.name}. Only confirmed payments change balances.`}
        actions={
          !archived && availableToRecord > 0n ? (
            <Button onClick={() => openRecordSheet()}>
              <HandCoins className="h-4 w-4" aria-hidden="true" />
              Record a payment
            </Button>
          ) : undefined
        }
      />

      <div className="max-w-4xl space-y-5">
        {archived && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm leading-relaxed text-warning-ink"
          >
            <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              This space is archived. Balances stay readable, but recording and confirming payments
              is paused until the owner restores it.
            </span>
          </div>
        )}

        <BalanceSummary
          currency={currency}
          myNet={myNet}
          pendingIncoming={totals.incoming}
          pendingOutgoing={totals.outgoing}
        />

        <ConfirmReceiptsCard
          currency={currency}
          incoming={incomingOpen}
          byId={byId}
          archived={archived}
          confirmingId={confirmingId}
          onConfirm={(settlement) => void handleConfirm(settlement)}
          onDispute={(settlement) => openReasonDialog('dispute', settlement)}
        />

        <PendingOutgoingCard
          currency={currency}
          outgoing={outgoingOpen}
          byId={byId}
          archived={archived}
          onCancel={(settlement) => openReasonDialog('cancel', settlement)}
        />

        <MemberBalancesCard
          currency={currency}
          currentUserId={userId}
          members={activeMembers}
          netByUser={netByUser}
          settlements={data.settlements}
        />

        <SettleUpPlan
          currency={currency}
          currentUserId={userId}
          transfers={transfers}
          byId={byId}
          netByUser={netByUser}
          flows={flows}
          myPendingOutByPayee={totals.outgoingBy}
          myPendingInByPayer={totals.incomingBy}
          planOk={plan.ok}
          archived={archived}
          onRecord={(transfer) => openRecordSheet(transfer.toUserId, transfer.amountPaise)}
        />

        <SettlementHistory
          currency={currency}
          settlements={data.settlements}
          confirmations={data.confirmations}
          byId={byId}
          currentUserId={userId}
          archived={archived}
          reversingId={reversingId}
          onReverse={(settlement) => openReasonDialog('reverse', settlement)}
        />

        {!archived && (
          <RecordSettlementSheet
            key={`${recordOpen ? 'open' : 'closed'}-${recordPrefill?.payeeId ?? 'any'}-${recordPrefill?.amountPaise?.toString() ?? '0'}`}
            open={recordOpen}
            onClose={closeRecordSheet}
            spaceId={spaceId}
            spaceName={space.name}
            currency={currency}
            currentUserId={userId}
            members={activeMembers}
            netByUser={netByUser}
            settlements={data.settlements}
            initialPayeeId={recordPrefill?.payeeId ?? null}
            initialAmountPaise={recordPrefill?.amountPaise ?? null}
          />
        )}
      </div>

      {reasonDialog?.kind === 'dispute' && (
        <SettlementReasonDialog
          key={`dispute-${reasonDialog.settlement.id}`}
          open
          onClose={closeReasonDialog}
          title="Mark this payment as not received?"
          description={`${dialogFromName} says they paid you ${dialogAmount} by ${dialogMethod}. Marking it not received keeps balances unchanged and lets them know something is wrong.`}
          confirmLabel="Mark not received"
          fieldLabel="What's wrong?"
          hint="Optional - for example, 'No UPI credit received'."
          placeholder="Tell them what happened"
          maxLength={500}
          tone="danger"
          loading={dialogLoading}
          error={dialogError}
          onConfirm={(value) => void handleReasonConfirm(value)}
        />
      )}

      {reasonDialog?.kind === 'cancel' && (
        <SettlementReasonDialog
          key={`cancel-${reasonDialog.settlement.id}`}
          open
          onClose={closeReasonDialog}
          title="Cancel this payment?"
          description={`This cancels the ${dialogAmount} payment you recorded to ${dialogToName}. It was never confirmed, so balances stay unchanged.`}
          confirmLabel="Cancel payment"
          fieldLabel="Add a note"
          hint={`Optional - ${dialogToName} will see this note.`}
          placeholder="e.g. Sent to the wrong person"
          maxLength={500}
          tone="danger"
          loading={dialogLoading}
          error={dialogError}
          onConfirm={(value) => void handleReasonConfirm(value)}
        />
      )}

      {reasonDialog?.kind === 'reverse' && (
        <SettlementReasonDialog
          key={`reverse-${reasonDialog.settlement.id}`}
          open
          onClose={closeReasonDialog}
          title="Reverse this confirmed payment?"
          description={`Your ${dialogAmount} confirmation from ${dialogFromName} will be reversed with a correcting entry that restores balances. This only works within 7 days of confirming.`}
          confirmLabel="Reverse payment"
          fieldLabel="Reason for reversing"
          hint="Required - up to 300 characters."
          placeholder="e.g. Returned to sender"
          maxLength={300}
          required
          tone="danger"
          loading={dialogLoading}
          error={dialogError}
          onConfirm={(value) => void handleReasonConfirm(value)}
        />
      )}
    </>
  );
}

