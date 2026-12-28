import {
  Archive,
  ArrowLeft,
  Ban,
  Flag,
  History,
  Pencil,
  ReceiptText,
  RotateCcw,
  Scale,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import type { ChargeAllocation } from '../../lib/finance/split';
import { cn } from '../../lib/utils';
import { formatDateTime, formatRelativeTime } from '../spaces/format';
import { useSpace, useSpaceMembers } from '../spaces/queries';
import { EditHistorySheet } from './components/EditHistorySheet';
import { ExpenseComments } from './components/ExpenseComments';
import { EditExpenseSheet } from './components/ExpenseSheet';
import { FlagExpenseDialog, ResolveFlagDialog } from './components/FlagDialog';
import { ReactionsBar } from './components/ReactionsBar';
import { ReceiptView } from './components/ReceiptView';
import { RefundDialog } from './components/RefundDialog';
import { VoidExpenseDialog } from './components/VoidExpenseDialog';
import {
  CHARGE_KIND_LABEL,
  categoryMeta,
  paymentMethodMeta,
  splitMethodMeta,
} from './expenseMeta';
import { formatFxSnapshot, memberLookup, memberName } from './format';
import {
  useCreateExpenseFlag,
  useExpenseDetail,
  useRefundExpense,
  useResolveExpenseFlag,
  useSpaceExpensesRealtime,
  useVoidExpense,
} from './queries';
import type { ExpenseCharge, ExpenseFlag } from './types';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

const ALLOCATION_LABEL: Record<ChargeAllocation, string> = {
  equal: 'Split equally',
  proportional: 'Split by share',
  exact: 'Exact shares',
};

function chargeLabel(charge: ExpenseCharge): string {
  const custom = charge.label?.trim();
  return custom ? custom : (CHARGE_KIND_LABEL[charge.kind] ?? 'Charge');
}

function DetailSkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading expense…
      </span>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-4 h-8 w-64" />
      <Skeleton className="mt-6 h-56 rounded-lg" />
      <Skeleton className="mt-6 h-72 rounded-lg" />
    </div>
  );
}

/** `/app/spaces/:spaceId/expenses/:expenseId` — ticket summary, breakdown, comments, actions. */
export default function ExpenseDetailPage() {
  const { spaceId, expenseId } = useParams<{ spaceId: string; expenseId: string }>();
  const { user } = useAuth();
  const spaceQuery = useSpace(spaceId, user?.id);
  const membersQuery = useSpaceMembers(spaceId);
  const expenseQuery = useExpenseDetail(expenseId);
  useSpaceExpensesRealtime(spaceId);
  const voidExpense = useVoidExpense(spaceId ?? '');
  const refundExpense = useRefundExpense(spaceId ?? '');
  const createFlag = useCreateExpenseFlag(spaceId ?? '', expenseId ?? '');
  const resolveFlag = useResolveExpenseFlag(spaceId ?? '', expenseId ?? '');

  const [editOpen, setEditOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [flagOpen, setFlagOpen] = useState(false);
  const [resolveTarget, setResolveTarget] = useState<ExpenseFlag | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [flagError, setFlagError] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [refundError, setRefundError] = useState<string | null>(null);

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const byId = useMemo(() => memberLookup(members), [members]);
  const detail = expenseQuery.data ?? null;

  const sortedParticipants = useMemo(() => {
    if (!detail) return [];
    return [...detail.participants].sort((a, b) => {
      const shareA = BigInt(a.share_paise);
      const shareB = BigInt(b.share_paise);
      if (shareA !== shareB) return shareA > shareB ? -1 : 1;
      const nameA = byId.get(a.user_id)?.display_name ?? '';
      const nameB = byId.get(b.user_id)?.display_name ?? '';
      return nameA.localeCompare(nameB) || a.user_id.localeCompare(b.user_id);
    });
  }, [detail, byId]);

  if (!user || !spaceId || !expenseId) return null;

  if (spaceQuery.isLoading || expenseQuery.isLoading || membersQuery.isLoading) {
    return <DetailSkeleton />;
  }

  if (expenseQuery.isError) {
    return (
      <>
        <PageHeader
          title="We couldn't open this expense"
          description={friendlyError(expenseQuery.error)}
        />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void expenseQuery.refetch()}>Try again</Button>
          <Link to={`/app/spaces/${spaceId}`} className={buttonVariants({ variant: 'secondary' })}>
            Back to space
          </Link>
        </div>
      </>
    );
  }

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

  const spaceDetail = spaceQuery.data ?? null;
  if (!detail || !spaceDetail || detail.expense.space_id !== spaceId) {
    return (
      <>
        <PageHeader
          title="Expense not found"
          description="It may have been removed, or it belongs to a space you can't see."
        />
        <Link to="/app/spaces" className={buttonVariants({})}>
          Back to spaces
        </Link>
      </>
    );
  }

  const { space, myRole } = spaceDetail;
  const {
    expense,
    payers,
    participants,
    items,
    itemParticipants,
    charges,
    comments,
    reactions,
    flags,
  } = detail;
  const currency = space.currency;
  const isVoided = expense.status === 'voided';
  const isArchived = space.status === 'archived';
  const isManager = Boolean(myRole && (myRole === 'owner' || myRole === 'admin'));
  const canManage = Boolean(
    myRole &&
      !isArchived &&
      !isVoided &&
      (isManager || expense.created_by === user.id),
  );
  const canEdit = canManage;
  const canComment = Boolean(myRole) && !isArchived;
  const canFlag = Boolean(myRole) && !isArchived && !isVoided;
  const myOpenFlag = flags.some(
    (flag) => flag.status === 'open' && flag.flagged_by === user.id,
  );
  const canResolveFlags = isManager && !isArchived;

  const totalPaise = BigInt(expense.amount_paise);
  const basePaise = BigInt(expense.base_amount_paise);
  const meta = categoryMeta(expense.category);
  const CategoryIcon = meta.icon;
  const paymentMeta = paymentMethodMeta(expense.payment_method);
  const PaymentIcon = paymentMeta.icon;
  const splitMeta = splitMethodMeta(expense.split_method);
  const orderedCharges = [...charges].sort((a, b) => a.position - b.position);
  const hasCharges = orderedCharges.length > 0;
  const hasItems = items.length > 0;
  const description = expense.description?.trim() ? expense.description.trim() : null;
  const voidedByName = expense.voided_by
    ? memberName(byId, expense.voided_by, 'a space admin')
    : null;
  const fxSnapshot = formatFxSnapshot(expense, currency);
  const fxLine = fxSnapshot ? `Originally ${fxSnapshot}` : null;

  const chargesNet = orderedCharges.reduce(
    (sum, charge) => sum + BigInt(charge.amount_paise),
    0n,
  );

  const handleVoid = async (reason: string) => {
    try {
      await voidExpense.mutateAsync({
        expenseId,
        reason,
        expectedVersion: expense.version,
      });
      toast.success('Expense voided — balances recalculated');
      setVoidOpen(false);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handleRefund = async (amountPaise: string, note: string) => {
    setRefundError(null);
    try {
      const result = await refundExpense.mutateAsync({
        expenseId,
        amountPaise,
        expectedVersion: expense.version,
        note,
      });
      toast.success(
        result.status === 'voided'
          ? 'Full refund recorded — expense voided'
          : 'Refund recorded — shares and payers updated',
      );
      setRefundOpen(false);
    } catch (err) {
      setRefundError(friendlyError(err));
    }
  };

  const handleFlag = async (reason: string) => {
    setFlagError(null);
    try {
      await createFlag.mutateAsync(reason);
      toast.success('Flagged for space admins');
      setFlagOpen(false);
    } catch (err) {
      setFlagError(friendlyError(err));
    }
  };

  const handleResolveFlag = async (resolution: string, dismiss: boolean) => {
    if (!resolveTarget) return;
    setResolveError(null);
    try {
      await resolveFlag.mutateAsync({
        flagId: resolveTarget.id,
        resolution,
        dismiss,
      });
      toast.success(dismiss ? 'Flag dismissed' : 'Flag marked resolved');
      setResolveTarget(null);
    } catch (err) {
      setResolveError(friendlyError(err));
    }
  };

  const pausedCommentMessage = !myRole
    ? 'Only active members of this space can comment.'
    : 'Comments are paused while this space is archived. Restore it to join the conversation.';

  return (
    <>
      <Link to={`/app/spaces/${space.id}`} className={BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {space.name}
      </Link>

      <PageHeader
        eyebrow={space.name}
        title={expense.title}
        actions={
          myRole ? (
            <div className="flex flex-wrap gap-2">
              {myRole && (
                <Button variant="secondary" onClick={() => setHistoryOpen(true)}>
                  <History className="h-4 w-4" aria-hidden="true" />
                  History
                </Button>
              )}
              {canFlag && (
                <Button
                  variant="secondary"
                  disabled={myOpenFlag}
                  onClick={() => {
                    setFlagError(null);
                    setFlagOpen(true);
                  }}
                >
                  <Flag className="h-4 w-4" aria-hidden="true" />
                  {myOpenFlag ? 'Flagged' : 'Flag'}
                </Button>
              )}
              {canManage && (
                <>
                  {canEdit && (
                    <Button variant="secondary" onClick={() => setEditOpen(true)}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                      Edit expense
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setRefundError(null);
                      setRefundOpen(true);
                    }}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                    Record refund
                  </Button>
                  <Button variant="danger" onClick={() => setVoidOpen(true)}>
                    <Ban className="h-4 w-4" aria-hidden="true" />
                    Void expense
                  </Button>
                </>
              )}
            </div>
          ) : undefined
        }
      />

      <div className="max-w-3xl space-y-6">
        {isArchived && !isVoided && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm text-warning-ink"
          >
            <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              This space is archived. Restore it from space settings to edit or void expenses and to
              comment.
            </span>
          </div>
        )}

        {isVoided && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-lg border border-danger/20 bg-danger-soft px-4 py-3.5 text-sm text-danger-ink"
          >
            <Ban className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold">
                Voided{expense.voided_at ? ` on ${formatDateTime(expense.voided_at)}` : ''}
                {voidedByName ? ` by ${voidedByName}` : ''}.
              </p>
              <p className="mt-0.5 leading-relaxed">
                This expense stays in history but no longer counts toward anyone&apos;s balance.
              </p>
              {expense.void_reason && (
                <p className="mt-1.5 break-words">
                  <span className="font-semibold">Reason:</span> {expense.void_reason}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Ticket summary */}
        <Card>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3.5">
                <span
                  className={cn(
                    'flex h-12 w-12 shrink-0 items-center justify-center rounded-md',
                    meta.tile,
                  )}
                  aria-hidden="true"
                >
                  <CategoryIcon className="h-6 w-6" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
                    {meta.label}
                  </p>
                  <p className="mt-1.5 text-sm text-ink">{formatDateTime(expense.occurred_at)}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                    <PaymentIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Paid via {paymentMeta.label}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <p
                  className={cn(
                    'tnum text-3xl font-bold leading-tight sm:text-[34px]',
                    isVoided ? 'text-ink-muted line-through' : 'text-ink',
                  )}
                >
                  {formatPaise(totalPaise, { currency })}
                </p>
                <p className="mt-1 text-xs text-ink-muted">
                  Total
                  {hasCharges
                    ? ` · base ${formatPaise(basePaise, { currency })} + charges`
                    : ''}
                </p>
                {isVoided && (
                  <span className="mt-2 inline-flex items-center rounded-full bg-danger-soft px-2.5 py-0.5 text-[11px] font-semibold text-danger-ink">
                    Voided
                  </span>
                )}
              </div>
            </div>

            <dl className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs font-medium text-ink-muted">Paid by</dt>
                <dd className="mt-1.5 space-y-1.5">
                  {payers.length === 0 ? (
                    <span className="text-sm text-ink-muted">Unknown payer</span>
                  ) : (
                    payers.map((payer) => {
                      const name = memberName(byId, payer.user_id);
                      const isYou = payer.user_id === user.id;
                      const profile = byId.get(payer.user_id);
                      return (
                        <span key={payer.user_id} className="flex items-center gap-2">
                          <Avatar
                            name={name}
                            src={profile?.avatar_url ?? null}
                            seed={payer.user_id}
                            size="xs"
                          />
                          <span className="min-w-0 truncate text-sm font-medium text-ink">
                            {name}
                            {isYou ? ' (you)' : ''}
                          </span>
                          <span className="tnum shrink-0 text-sm font-semibold text-ink">
                            {formatPaise(BigInt(payer.amount_paise), { currency })}
                          </span>
                        </span>
                      );
                    })
                  )}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-ink-muted">Split</dt>
                <dd className="mt-1.5 text-sm font-medium text-ink">
                  {splitMeta.label} · {participants.length}{' '}
                  {participants.length === 1 ? 'person' : 'people'}
                </dd>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{splitMeta.hint}</p>
              </div>
            </dl>

            {description && (
              <p className="whitespace-pre-line break-words border-t border-border pt-4 text-sm leading-relaxed text-ink">
                {description}
              </p>
            )}

            {fxLine && (
              <p className="border-t border-border pt-4 text-sm leading-relaxed text-ink-muted">
                {fxLine}
              </p>
            )}

            {(expense.receipt_path || expense.receipt_url) && (
              <div className="border-t border-border pt-4">
                <ReceiptView
                  receiptPath={expense.receipt_path}
                  receiptUrl={expense.receipt_url}
                />
              </div>
            )}

            {myRole && (
              <div className="border-t border-border pt-4">
                <ReactionsBar
                  expenseId={expense.id}
                  reactions={reactions}
                  currentUserId={user.id}
                  canReact={Boolean(myRole) && !isArchived}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {flags.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Flag className="h-4 w-4 text-warning-ink" aria-hidden="true" />
                Flags
              </CardTitle>
              <CardDescription>
                Members can ask space admins to review an expense.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y divide-border border-y border-border">
                {flags.map((flag) => (
                  <li key={flag.id} className="py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-ink-muted">
                          {memberName(byId, flag.flagged_by, 'A member')} ·{' '}
                          {formatRelativeTime(flag.created_at)}
                          <span
                            className={cn(
                              'ml-2 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                              flag.status === 'open'
                                ? 'bg-warning-soft text-warning-ink'
                                : 'bg-surface-2 text-ink-muted',
                            )}
                          >
                            {flag.status}
                          </span>
                        </p>
                        <p className="mt-1 break-words text-sm leading-relaxed text-ink">
                          “{flag.reason}”
                        </p>
                        {flag.resolution && (
                          <p className="mt-1 break-words text-xs leading-relaxed text-ink-muted">
                            {flag.status === 'dismissed' ? 'Dismissed' : 'Resolved'} by{' '}
                            {flag.resolved_by
                              ? memberName(byId, flag.resolved_by, 'an admin')
                              : 'an admin'}
                            : {flag.resolution}
                          </p>
                        )}
                      </div>
                      {canResolveFlags && flag.status === 'open' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setResolveError(null);
                            setResolveTarget(flag);
                          }}
                        >
                          Review flag
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {/* Breakdown */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-teal" aria-hidden="true" />
              Who owes what
            </CardTitle>
            <CardDescription>
              {isVoided
                ? 'This expense was voided, so these shares no longer count in balances.'
                : `Each person's final share${hasCharges || hasItems ? ' from the base split, items and charges' : ''} — together they add up to the ${formatPaise(totalPaise, { currency })} total.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {sortedParticipants.length === 0 ? (
              <p className="text-sm text-ink-muted">There are no shares recorded for this expense.</p>
            ) : (
              <ul className="-mx-2 divide-y divide-border">
                {sortedParticipants.map((participant) => {
                  const profile = byId.get(participant.user_id);
                  const name = profile?.display_name ?? 'Member';
                  const isYou = participant.user_id === user.id;
                  const share = BigInt(participant.share_paise);
                  const breakdownCharges = participant.breakdown?.charges ?? [];
                  const baseShare = participant.breakdown?.base_paise;
                  return (
                    <li
                      key={participant.user_id}
                      className={cn(
                        'flex items-start justify-between gap-3 px-2 py-3',
                        isYou && 'rounded-md bg-primary-soft/40',
                      )}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Avatar
                          name={name}
                          src={profile?.avatar_url ?? null}
                          seed={participant.user_id}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">
                            {name}
                            {isYou && (
                              <span className="ml-1.5 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary-strong">
                                You
                              </span>
                            )}
                          </p>
                          {breakdownCharges.length > 0 && (
                            <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                              Base{' '}
                              {formatPaise(
                                baseShare !== undefined && baseShare !== null
                                  ? BigInt(baseShare)
                                  : share,
                                { currency },
                              )}
                              {breakdownCharges.map((entry) => {
                                const charge =
                                  orderedCharges.find((row) => row.position === entry.index) ??
                                  orderedCharges[entry.index];
                                const label = charge ? chargeLabel(charge) : 'Charge';
                                return (
                                  <span key={entry.index}>
                                    {' '}
                                    · {label}{' '}
                                    {formatPaise(BigInt(entry.amount_paise), {
                                      currency,
                                      signDisplay: 'always',
                                    })}
                                  </span>
                                );
                              })}
                            </p>
                          )}
                        </div>
                      </div>
                      <p
                        className={cn(
                          'tnum shrink-0 text-[15px] font-bold',
                          isVoided ? 'text-ink-muted line-through' : 'text-ink',
                        )}
                      >
                        {formatPaise(share, { currency })}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}

            {hasItems && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <ReceiptText className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  Items
                </h3>
                <ul className="mt-2 divide-y divide-border border-t border-border">
                  {items.map((item) => {
                    const quantity = Number(item.quantity);
                    const quantityLabel =
                      Number.isFinite(quantity) && quantity !== 1 ? ` × ${quantity}` : '';
                    const sharedBy = itemParticipants
                      .filter((entry) => entry.item_id === item.id)
                      .map((entry) => memberName(byId, entry.user_id))
                      .join(', ');
                    return (
                      <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                        <div className="min-w-0">
                          <p className="break-words text-sm font-medium text-ink">
                            {item.name}
                            {quantityLabel}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                            Shared by {sharedBy || '—'} · {splitMethodMeta(item.split_method).label}
                          </p>
                        </div>
                        <p className="tnum shrink-0 text-sm font-semibold text-ink">
                          {formatPaise(BigInt(item.amount_paise), { currency })}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {hasCharges && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <Scale className="h-4 w-4 text-ink-muted" aria-hidden="true" />
                  Charges
                </h3>
                <ul className="mt-2 divide-y divide-border border-t border-border">
                  {orderedCharges.map((charge) => (
                    <li key={charge.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-ink">
                          {chargeLabel(charge)}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {ALLOCATION_LABEL[charge.allocation] ?? 'Shared'}
                        </p>
                      </div>
                      <p className="tnum shrink-0 text-sm font-semibold text-ink">
                        {formatPaise(BigInt(charge.amount_paise), {
                          currency,
                          signDisplay: 'always',
                        })}
                      </p>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                  Base {formatPaise(basePaise, { currency })} + charges{' '}
                  {formatPaise(chargesNet, { currency, signDisplay: 'always' })} ={' '}
                  {formatPaise(totalPaise, { currency })}.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <ExpenseComments
          spaceId={space.id}
          expenseId={expense.id}
          comments={comments}
          members={members}
          currentUserId={user.id}
          canComment={canComment}
          pausedMessage={pausedCommentMessage}
        />

        <p className="px-1 text-xs leading-relaxed text-ink-muted">
          Added {formatRelativeTime(expense.created_at)} by{' '}
          {memberName(byId, expense.created_by, 'a member')}
          {!isVoided && expense.updated_at !== expense.created_at
            ? ` · Edited ${formatRelativeTime(expense.updated_at)}`
            : ''}
        </p>
      </div>

      {canEdit && editOpen && (
        <EditExpenseSheet
          open
          onClose={() => setEditOpen(false)}
          spaceId={space.id}
          currency={currency}
          members={members}
          currentUserId={user.id}
          detail={detail}
        />
      )}

      {voidOpen && (
        <VoidExpenseDialog
          open
          onClose={() => {
            if (!voidExpense.isPending) setVoidOpen(false);
          }}
          expenseTitle={expense.title}
          loading={voidExpense.isPending}
          onConfirm={(reason) => void handleVoid(reason)}
        />
      )}

      {refundOpen && (
        <RefundDialog
          open
          onClose={() => {
            if (!refundExpense.isPending) setRefundOpen(false);
          }}
          expenseTitle={expense.title}
          totalPaise={totalPaise}
          currency={currency}
          loading={refundExpense.isPending}
          error={refundError}
          onConfirm={(amountPaise, note) => void handleRefund(amountPaise, note)}
        />
      )}

      {flagOpen && (
        <FlagExpenseDialog
          open
          onClose={() => {
            if (!createFlag.isPending) setFlagOpen(false);
          }}
          expenseTitle={expense.title}
          loading={createFlag.isPending}
          error={flagError}
          onConfirm={(reason) => void handleFlag(reason)}
        />
      )}

      {resolveTarget && (
        <ResolveFlagDialog
          open
          onClose={() => {
            if (!resolveFlag.isPending) setResolveTarget(null);
          }}
          flagReason={resolveTarget.reason}
          loading={resolveFlag.isPending}
          error={resolveError}
          onConfirm={(resolution, dismiss) => void handleResolveFlag(resolution, dismiss)}
        />
      )}

      <EditHistorySheet
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        expenseId={expense.id}
        currency={currency}
        members={members}
      />
    </>
  );
}
