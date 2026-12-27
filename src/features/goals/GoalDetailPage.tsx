import {
  Archive,
  ArrowDownLeft,
  ArrowLeft,
  CircleAlert,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { cn } from '../../lib/utils';
import { ContributeSheet } from './components/ContributeSheet';
import { GoalErrorPanel } from './components/GoalForm';
import { GoalProgressRing } from './components/GoalProgressRing';
import { WithdrawSheet } from './components/WithdrawSheet';
import {
  DEADLINE_CHIP_CLASS,
  contributionKindLabel,
  formatContributionAmount,
  formatGoalDateLabel,
  goalDeadlineChip,
  goalGradient,
  goalProgress,
  goalStatusLabel,
  safeGoalCover,
  toPaise,
} from './format';
import { useArchiveGoal, useDeleteGoal, useGoalDetail } from './queries';
import type { GoalStatus } from './types';

const STATUS_CHIP_CLASS: Record<GoalStatus, string> = {
  active: 'bg-teal/10 text-teal',
  completed: 'bg-success-soft text-success-ink',
  archived: 'bg-surface-2 text-ink-muted',
};

const MILESTONES = [25, 50, 75, 100] as const;

/** Goal detail: cover, progress ring, contribute/withdraw, history timeline and management. */
export default function GoalDetailPage() {
  const { goalId } = useParams<{ goalId: string }>();
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const detailQuery = useGoalDetail(user?.id, goalId, currency);
  const detail = detailQuery.data ?? null;

  useDocumentTitle(detail?.goal ? `${detail.goal.name} · Goal` : 'Goal');

  const archiveMutation = useArchiveGoal();
  const deleteMutation = useDeleteGoal();

  const [manualContributeOpen, setManualContributeOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const contributeRequested = searchParams.get('contribute') === '1';
  const goalStatus = detail?.goal.status;
  // Quick-add links to `?contribute=1`; open the sheet straight away for active goals.
  const contributeOpen = manualContributeOpen || (contributeRequested && goalStatus === 'active');

  useEffect(() => {
    if (!contributeRequested) return;
    const toastId = `goal-contribute-status-${goalId ?? ''}`;
    if (goalStatus === 'completed') {
      toast.info('This goal is already achieved. Withdraw or raise the target to keep saving.', {
        id: toastId,
      });
    } else if (goalStatus === 'archived') {
      toast.info('This goal is archived and cannot take new savings.', { id: toastId });
    }
  }, [contributeRequested, goalStatus, goalId]);

  const openContribute = () => setManualContributeOpen(true);
  const closeContribute = () => {
    setManualContributeOpen(false);
    if (contributeRequested) {
      const next = new URLSearchParams(searchParams);
      next.delete('contribute');
      setSearchParams(next, { replace: true });
    }
  };

  const goal = detail?.goal ?? null;
  const balancePaise = detail?.balancePaise ?? 0n;
  const targetPaise = goal ? toPaise(goal.target_paise) : 0n;
  const progress = useMemo(
    () => goalProgress(balancePaise, targetPaise),
    [balancePaise, targetPaise],
  );

  const backLink = (
    <Link
      to="/app/goals"
      className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      All goals
    </Link>
  );

  if (detailQuery.isLoading) {
    return (
      <div className="mx-auto max-w-3xl">
        {backLink}
        <div aria-hidden="true">
          <span role="status" className="sr-only">
            Loading goal…
          </span>
          <Skeleton className="h-64 rounded-lg" />
          <Skeleton className="mt-4 h-44 rounded-lg" />
          <Skeleton className="mt-4 h-56 rounded-lg" />
        </div>
      </div>
    );
  }

  if (detailQuery.isError) {
    return (
      <div className="mx-auto max-w-3xl">
        {backLink}
        <GoalErrorPanel
          message={friendlyError(detailQuery.error)}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  if (!detail || !goal) {
    return (
      <div className="mx-auto max-w-3xl">
        {backLink}
        <EmptyState
          icon={Target}
          title="Goal not found"
          description="It may have been deleted, or it belongs to a different account."
          action={
            <Link to="/app/goals" className={buttonVariants({ variant: 'secondary' })}>
              Back to goals
            </Link>
          }
        />
      </div>
    );
  }

  const cover = safeGoalCover(goal.cover_image_url);
  const statusChip = goalDeadlineChip(goal);
  const isActive = goal.status === 'active';
  const isCompleted = goal.status === 'completed';
  const isArchived = goal.status === 'archived';
  const contributions = detail.contributions;
  const savedLabel = formatPaise(progress.savedPaise, { currency });
  const targetLabel = formatPaise(progress.targetPaise, { currency });

  const handleArchive = async () => {
    setArchiveError(null);
    try {
      await archiveMutation.mutateAsync(goal.id);
      setArchiveOpen(false);
      toast.success(`${goal.name} archived`);
      navigate('/app/goals', { replace: true });
    } catch (err) {
      setArchiveError(friendlyError(err));
    }
  };

  const handleDelete = async () => {
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(goal.id);
      setDeleteOpen(false);
      toast.success(`${goal.name} deleted`);
      navigate('/app/goals', { replace: true });
    } catch (err) {
      setDeleteError(friendlyError(err));
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      {backLink}

      <Card className="overflow-hidden">
        <div className="relative h-36 w-full sm:h-48">
          {cover ? (
            <img src={cover} alt="" className="h-full w-full object-cover" />
          ) : (
            <div
              aria-hidden="true"
              className="flex h-full w-full items-center justify-center"
              style={{ backgroundImage: goalGradient(goal.id) }}
            >
              <Target className="h-14 w-14 text-white/85" />
            </div>
          )}
        </div>

        <CardContent className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold text-ink sm:text-3xl">{goal.name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
                    STATUS_CHIP_CLASS[goal.status],
                  )}
                >
                  {goalStatusLabel(goal.status)}
                </span>
                {statusChip && !isArchived && statusChip.label !== 'Active' && (
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
                      DEADLINE_CHIP_CLASS[statusChip.tone],
                    )}
                  >
                    {statusChip.label}
                  </span>
                )}
              </div>
              {goal.description && (
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-muted">
                  {goal.description}
                </p>
              )}
            </div>

            {!isArchived && (
              <div className="flex shrink-0 flex-wrap gap-2">
                {isActive && (
                  <Button onClick={openContribute}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add money
                  </Button>
                )}
                {balancePaise > 0n && (
                  <Button variant="secondary" onClick={() => setWithdrawOpen(true)}>
                    <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                    Withdraw
                  </Button>
                )}
                <Link
                  to={`/app/goals/${goal.id}/edit`}
                  className={buttonVariants({ variant: 'secondary' })}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Edit
                </Link>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {isCompleted && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-success/30 bg-success-soft px-4 py-3 text-sm text-success-ink"
        >
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-semibold">Goal reached!</p>
            <p className="mt-0.5 leading-relaxed">
              You saved the full {targetLabel}
              {goal.completed_at ? ` by ${formatGoalDateLabel(goal.completed_at)}` : ''}. You can
              withdraw it, or raise the target by editing the goal to keep going.
            </p>
          </div>
        </div>
      )}

      {isArchived && (
        <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-border bg-surface-2/50 px-4 py-3 text-sm text-ink-muted">
          <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            This goal is archived. It is hidden from active goals and quick-add, but its history
            stays here for your records.
          </p>
        </div>
      )}

      <Card className="mt-4">
        <CardContent className="flex flex-col items-center gap-6 p-5 sm:flex-row sm:items-center sm:p-6">
          <GoalProgressRing
            percent={progress.percent}
            ariaLabel={`${goal.name}: ${Math.round(progress.percent)}% of target saved`}
          />
          <div className="min-w-0 flex-1 text-center sm:text-left">
            <p className="text-2xl font-bold text-ink">
              <span className="tnum">{savedLabel}</span>{' '}
              <span className="text-base font-medium text-ink-muted">of {targetLabel}</span>
            </p>
            <p className="mt-1 text-sm font-medium text-ink-muted">
              {progress.remainingPaise > 0n
                ? `${formatPaise(progress.remainingPaise, { currency })} to go`
                : isArchived
                  ? 'Archived with no savings'
                  : 'You reached your target'}
            </p>

            <div className="mt-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
                Milestones
              </p>
              <ul
                className="mt-2 flex flex-wrap justify-center gap-1.5 sm:justify-start"
                aria-label="Savings milestones"
              >
                {MILESTONES.map((threshold) => {
                  const reached = progress.percent >= threshold;
                  return (
                    <li
                      key={threshold}
                      className={cn(
                        'tnum rounded-full px-2.5 py-1 text-[11px] font-semibold leading-none',
                        reached
                          ? 'bg-success-soft text-success-ink'
                          : 'bg-surface-2 text-ink-muted',
                      )}
                      aria-label={`${threshold}% milestone ${reached ? 'reached' : 'not reached yet'}`}
                    >
                      {reached ? '✓ ' : ''}
                      {threshold}%
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-base">History</CardTitle>
          <CardDescription>Every time money moved in or out of this goal.</CardDescription>
        </CardHeader>
        <CardContent>
          {contributions.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-6 text-center">
              <p className="text-sm text-ink-muted">No contributions yet.</p>
              {isActive && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={openContribute}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add money to this goal
                </Button>
              )}
            </div>
          ) : (
            <ol className="divide-y divide-border">
              {contributions.map((contribution) => {
                const amount = toPaise(contribution.amount_paise);
                const positive = amount >= 0n;
                return (
                  <li key={contribution.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                        positive
                          ? 'bg-success-soft text-success-ink'
                          : 'bg-warning-soft text-warning-ink',
                      )}
                    >
                      {positive ? (
                        <Plus className="h-4 w-4" />
                      ) : (
                        <ArrowDownLeft className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-sm font-semibold text-ink">
                          {contributionKindLabel(contribution.kind)}
                        </p>
                        <p
                          className={cn(
                            'tnum shrink-0 text-sm font-bold',
                            positive ? 'text-success-ink' : 'text-ink',
                          )}
                        >
                          {formatContributionAmount(amount, currency)}
                        </p>
                      </div>
                      <p className="mt-0.5 break-words text-xs leading-relaxed text-ink-muted">
                        {formatGoalDateLabel(contribution.occurred_at)}
                        {contribution.note ? ` · ${contribution.note}` : ''}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      {!isArchived && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-base">Manage goal</CardTitle>
            <CardDescription>
              Archived goals move out of your active list. A goal can only be deleted when it has
              no contribution history.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">Archive goal</p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                  {balancePaise > 0n
                    ? 'Withdraw the saved money first — archived goals must have zero balance.'
                    : 'Keeps the goal and its history, but removes it from active goals and quick-add.'}
                </p>
              </div>
              <Button
                variant="secondary"
                className="shrink-0"
                disabled={balancePaise > 0n}
                onClick={() => {
                  setArchiveError(null);
                  setArchiveOpen(true);
                }}
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                Archive
              </Button>
            </div>

            <div className="border-t border-border pt-4">
              {contributions.length === 0 ? (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">Delete goal</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                      Permanently removes this goal. This cannot be undone.
                    </p>
                  </div>
                  <Button
                    variant="danger"
                    className="shrink-0"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteOpen(true);
                    }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete
                  </Button>
                </div>
              ) : (
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Delete goal</p>
                  <p className="mt-0.5 flex items-start gap-1.5 text-xs leading-relaxed text-ink-muted">
                    <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      This goal has contribution history — archive it instead to keep the record.
                    </span>
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {isArchived && (
        <p className="mt-6 text-xs leading-relaxed text-ink-muted">
          Looking for another goal?{' '}
          <Link
            to="/app/goals"
            className="font-semibold text-primary-strong hover:text-primary-strong-hover focus-visible:outline-2 focus-visible:outline-teal"
          >
            Back to all goals
          </Link>
        </p>
      )}

      {isActive && (
        <ContributeSheet
          open={contributeOpen}
          goal={goal}
          balancePaise={balancePaise}
          walletBalancePaise={detail.walletBalancePaise}
          currency={currency}
          onClose={closeContribute}
        />
      )}

      {!isArchived && (
        <WithdrawSheet
          open={withdrawOpen}
          goal={goal}
          balancePaise={balancePaise}
          currency={currency}
          onClose={() => setWithdrawOpen(false)}
        />
      )}

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => {
          if (!archiveMutation.isPending) {
            setArchiveOpen(false);
            setArchiveError(null);
          }
        }}
        title={`Archive “${goal.name}”?`}
        description="The goal and its history stay in your Archived list, but it disappears from active goals and quick-add. Archiving cannot be undone here."
        confirmLabel="Archive goal"
        loading={archiveMutation.isPending}
        onConfirm={() => void handleArchive()}
      >
        {archiveError && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-ink"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{archiveError}</span>
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => {
          if (!deleteMutation.isPending) {
            setDeleteOpen(false);
            setDeleteError(null);
          }
        }}
        title={`Delete “${goal.name}”?`}
        description="This permanently removes the goal. It cannot be undone."
        confirmLabel="Delete goal"
        tone="danger"
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
      >
        {deleteError && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-ink"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{deleteError}</span>
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
