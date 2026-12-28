import {
  Archive,
  ArrowLeft,
  Download,
  Link2,
  Plane,
  Printer,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { formatDateTime, formatTripDateRange } from '../spaces/format';
import { ROLE_LABEL } from '../spaces/spaceMeta';
import { useSpace, useSpaceMembers } from '../spaces/queries';
import type { SpaceMemberProfile, SpaceRow, TripDetails } from '../spaces/types';
import { useSpaceBalances } from '../balances/queries';
import {
  settlementMethodMeta,
  settlementStatusMeta,
} from '../balances/format';
import type { SpaceBalancesData } from '../balances/types';
import { categoryMeta } from '../expenses/expenseMeta';
import { dayKey, formatFxSnapshot } from '../expenses/format';
import { useSpaceAnalyticsData } from '../spaces/analyticsQueries';
import type { FeedExpense } from '../expenses/types';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { cn } from '../../lib/utils';
import { formatBudgetPercent, isPersonalExpense } from './analytics';
import { buildTripCsv, buildTripReport, downloadCsv, summaryFileName } from './export';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal print:hidden';

const TABLE_WRAP = 'mt-3 overflow-x-auto print:overflow-visible';
const TABLE = 'w-full min-w-[36rem] border-collapse text-left text-xs print:min-w-0 print:text-[10px]';
const TH = 'whitespace-nowrap border-b border-border px-2 py-2 font-semibold text-ink-muted';
const TD = 'border-b border-border px-2 py-2 align-top text-ink';

/** `/app/trips/:spaceId/export` — read-only trip report with print view and CSV download. */
export default function TripSummaryPage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const { user } = useAuth();
  const spaceQuery = useSpace(spaceId, user?.id);
  const membersQuery = useSpaceMembers(spaceId);
  const analyticsQuery = useSpaceAnalyticsData(spaceId);
  const balancesQuery = useSpaceBalances(spaceId);
  useDocumentTitle('Trip summary');

  if (!user) return null;

  if (
    spaceQuery.isLoading ||
    membersQuery.isLoading ||
    analyticsQuery.isLoading ||
    balancesQuery.isLoading
  ) {
    return <SummarySkeleton />;
  }

  if (
    spaceQuery.isError ||
    membersQuery.isError ||
    analyticsQuery.isError ||
    balancesQuery.isError
  ) {
    const error =
      spaceQuery.error ?? membersQuery.error ?? analyticsQuery.error ?? balancesQuery.error;
    return (
      <>
        <Link to={spaceId ? `/app/spaces/${spaceId}` : '/app/spaces'} className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </Link>
        <PageHeader
          title="We couldn't open this trip summary"
          description={friendlyError(error)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              void spaceQuery.refetch();
              void membersQuery.refetch();
              void analyticsQuery.refetch();
              void balancesQuery.refetch();
            }}
          >
            Try again
          </Button>
          <Link to="/app/spaces" className={buttonVariants({ variant: 'secondary' })}>
            All spaces
          </Link>
        </div>
      </>
    );
  }

  const detail = spaceQuery.data;
  if (!detail) {
    return (
      <>
        <Link to="/app/spaces" className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All spaces
        </Link>
        <PageHeader
          title="Trip not found"
          description="It may have been removed, or your invite hasn't been accepted yet."
        />
        <Link to="/app/spaces" className={buttonVariants({})}>
          Back to spaces
        </Link>
      </>
    );
  }

  const balances = balancesQuery.data;
  if (!balances) {
    return <SummarySkeleton />;
  }

  return (
    <TripSummaryReport
      space={detail.space}
      trip={detail.trip}
      members={membersQuery.data ?? []}
      expenses={analyticsQuery.data ?? []}
      balances={balances}
      currentUserId={user.id}
      hasActiveRole={detail.myRole !== null}
    />
  );
}

function SummarySkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading trip summary…
      </span>
      <Skeleton className="mb-3 h-4 w-28" />
      <Skeleton className="h-9 w-64" />
      <Skeleton className="mt-3 h-4 w-full max-w-md" />
      <Skeleton className="mt-6 h-96 rounded-lg" />
    </div>
  );
}

interface TripSummaryReportProps {
  space: SpaceRow;
  trip: TripDetails | null;
  members: SpaceMemberProfile[];
  expenses: FeedExpense[];
  balances: SpaceBalancesData;
  currentUserId: string;
  hasActiveRole: boolean;
}

function TripSummaryReport({
  space,
  trip,
  members,
  expenses,
  balances,
  currentUserId,
  hasActiveRole,
}: TripSummaryReportProps) {
  const [generatedAt] = useState(() => new Date());
  const archived = space.status === 'archived';
  const currency = space.currency;

  const reportInput = useMemo(
    () => ({
      space,
      trip,
      members,
      expenses,
      balances,
      currentUserId,
      generatedAt,
    }),
    [space, trip, members, expenses, balances, currentUserId, generatedAt],
  );
  const report = useMemo(() => buildTripReport(reportInput), [reportInput]);
  const csv = useMemo(() => buildTripCsv(reportInput), [reportInput]);

  const nameById = useMemo(
    () => new Map(report.memberRows.map((row) => [row.userId, row.name] as const)),
    [report.memberRows],
  );
  const nameOf = (userId: string) => nameById.get(userId) ?? 'Former member';

  const { analytics, budget } = report;
  const dates = formatTripDateRange(trip?.start_date, trip?.end_date);
  const share = formatPaise(analytics.yourSharePaise, { currency });
  const total = formatPaise(analytics.totalSpentPaise, { currency });
  const perPerson = formatPaise(analytics.costPerParticipantPaise, { currency });

  const handleDownload = () => {
    try {
      downloadCsv(summaryFileName(space.name), csv);
      toast.success('Trip summary CSV downloaded');
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleCopyLink = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(window.location.href);
      toast.success('Report link copied');
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  return (
    <>
      <div className="print:hidden">
        <Link to={`/app/spaces/${space.id}`} className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to {space.name}
        </Link>

        <header className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-strong">
              Trip summary
            </p>
            <h1 className="mt-1 text-3xl font-bold text-ink sm:text-[34px]">
              Read-only trip report
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
              Share or print this page. It shows the confirmed numbers for everyone in the trip,
              including {space.name}&apos;s archived history.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handlePrint}>
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print / Save PDF
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleCopyLink()}>
              <Link2 className="h-4 w-4" aria-hidden="true" />
              Copy link
            </Button>
            <Button size="sm" onClick={handleDownload}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download CSV
            </Button>
          </div>
        </header>
      </div>

      {(archived || !hasActiveRole) && (
        <div
          role="status"
          className={cn(
            'mb-4 flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm leading-relaxed text-warning-ink print:hidden',
          )}
        >
          <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {archived
              ? 'This trip is archived. The report is read-only and stays exportable.'
              : 'You are not an active member of this trip. You can view and export this read-only history.'}
          </span>
        </div>
      )}

      <article
        aria-label={`${space.name} trip summary`}
        className="max-w-4xl rounded-lg border border-border bg-surface p-5 shadow-card print:max-w-none print:border-0 print:p-0 print:shadow-none sm:p-6"
      >
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary-strong">
                <Plane className="h-3.5 w-3.5" aria-hidden="true" />
                Trip report
              </span>
              {archived && (
                <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-warning-ink">
                  Archived
                </span>
              )}
            </div>
            <h2 className="mt-1 break-words text-2xl font-bold text-ink">{space.name}</h2>
            <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
              {trip?.destination && <span>{trip.destination}</span>}
              {dates && <span>{dates}</span>}
              <span>{currency}</span>
            </p>
            {space.description && (
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-muted">
                {space.description}
              </p>
            )}
          </div>
          {space.cover_image_url && (
            <img
              src={space.cover_image_url}
              alt=""
              loading="lazy"
              className="h-28 w-full rounded-md border border-border object-cover sm:w-44 print:h-24 print:w-36"
            />
          )}
        </header>

        <section aria-labelledby="report-overview-heading" className="mt-5">
          <h3 id="report-overview-heading" className="sr-only">
            Overview
          </h3>
          <dl className="grid grid-cols-2 gap-3 print:grid-cols-4">
            <ReportStat label="Total spent" value={total} hint={`${analytics.expenseCount} active ${analytics.expenseCount === 1 ? 'expense' : 'expenses'}`} />
            <ReportStat
              label="Your share"
              value={share}
              hint={
                analytics.personalCount > 0
                  ? `${analytics.personalCount} personal ${analytics.personalCount === 1 ? 'purchase' : 'purchases'}`
                  : 'Share of active expenses'
              }
            />
            <ReportStat
              label="Cost per person"
              value={perPerson}
              hint={`${analytics.participantCount} ${analytics.participantCount === 1 ? 'participant' : 'participants'}`}
            />
            <ReportStat
              label="Budget used"
              value={budget.hasBudget ? formatBudgetPercent(budget.percent) : 'No budget'}
              hint={
                budget.hasBudget && budget.budgetPaise !== null
                  ? `${total} of ${formatPaise(budget.budgetPaise, { currency })}`
                  : 'No trip budget set'
              }
              tone={budget.overBudget ? 'warning' : undefined}
            />
          </dl>
        </section>

        {budget.hasBudget && budget.budgetPaise !== null && (
          <section
            aria-labelledby="report-budget-heading"
            className="mt-5 rounded-md border border-border bg-surface-2/40 p-4 print:bg-transparent"
          >
            <h3 id="report-budget-heading" className="flex items-center gap-2 text-sm font-bold text-ink">
              <Wallet className="h-4 w-4 text-ink-muted" aria-hidden="true" />
              Budget
            </h3>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
              <span className="tnum text-ink">
                <span className="font-semibold">{total}</span> spent of{' '}
                {formatPaise(budget.budgetPaise, { currency })}
              </span>
              <span
                className={cn(
                  'tnum font-semibold',
                  budget.overBudget ? 'text-warning-ink' : 'text-ink-muted',
                )}
              >
                {budget.overBudget
                  ? `Over budget by ${formatPaise(budget.remainingPaise !== null ? -budget.remainingPaise : 0n, { currency })}`
                  : `${formatPaise(budget.remainingPaise ?? 0n, { currency })} left`}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Trip budget used"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(Math.max(0, Math.min(100, budget.percent)))}
              aria-valuetext={`${formatBudgetPercent(budget.percent)} of budget used, ${total} spent of ${formatPaise(budget.budgetPaise, { currency })}`}
              className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-2 print:border print:border-border"
            >
              <div
                className={cn(
                  'h-full rounded-full',
                  budget.overBudget ? 'bg-warning' : 'bg-primary-strong',
                )}
                style={{ width: `${Math.max(0, Math.min(100, budget.percent))}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-ink-muted">
              {budget.overBudget
                ? 'Over budget — spending is shown in full and is never blocked.'
                : 'On track — spending is tracked against the full budget.'}
            </p>
          </section>
        )}

        <section aria-labelledby="report-categories-heading" className="mt-6">
          <h3 id="report-categories-heading" className="text-base font-bold text-ink">
            Spending by category
          </h3>
          {analytics.categories.length === 0 ? (
            <p className="mt-2 text-sm text-ink-muted">No active expenses yet.</p>
          ) : (
            <div className={TABLE_WRAP}>
              <table className={TABLE}>
                <caption className="sr-only">Spending by category</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Category</th>
                    <th scope="col" className={cn(TH, 'text-right')}>Amount</th>
                    <th scope="col" className={cn(TH, 'text-right')}>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.categories.map((slice) => (
                    <tr key={slice.category}>
                      <td className={TD}>{categoryMeta(slice.category).label}</td>
                      <td className={cn(TD, 'tnum text-right')}>
                        {formatPaise(slice.amountPaise, { currency })}
                      </td>
                      <td className={cn(TD, 'tnum text-right')}>
                        {slice.percent.toFixed(1).replace(/\.0$/, '')}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="report-expenses-heading" className="mt-6">
          <h3 id="report-expenses-heading" className="text-base font-bold text-ink">
            Expenses{' '}
            <span className="text-sm font-normal text-ink-muted">
              ({report.expenses.length} {report.expenses.length === 1 ? 'record' : 'records'})
            </span>
          </h3>
          {report.expenses.length === 0 ? (
            <p className="mt-2 text-sm text-ink-muted">No expenses recorded in this trip.</p>
          ) : (
            <div className={TABLE_WRAP}>
              <table className={TABLE}>
                <caption className="sr-only">All trip expenses</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Date</th>
                    <th scope="col" className={TH}>Expense</th>
                    <th scope="col" className={TH}>Category</th>
                    <th scope="col" className={TH}>Paid by</th>
                    <th scope="col" className={TH}>Participants</th>
                    <th scope="col" className={cn(TH, 'text-right')}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {report.expenses.map((item) => {
                    const { expense, payers, participants } = item;
                    const voided = expense.status === 'voided';
                    const personal = isPersonalExpense(item);
                    const fx = formatFxSnapshot(expense, currency);
                    const dateLabel = dayKey(expense.occurred_at);
                    const payerNames =
                      payers.length > 0
                        ? payers.map((payer) => nameOf(payer.user_id)).join(', ')
                        : 'Unknown';
                    const participantNames =
                      participants.length > 0
                        ? participants.map((participant) => nameOf(participant.user_id)).join(', ')
                        : 'None';
                    return (
                      <tr key={expense.id} className={cn(voided && 'text-ink-muted')}>
                        <td className={cn(TD, 'whitespace-nowrap')}>{dateLabel}</td>
                        <td className={TD}>
                          <span
                            className={cn(
                              'font-semibold',
                              voided ? 'text-ink-muted line-through' : 'text-ink',
                            )}
                          >
                            {expense.title}
                          </span>{' '}
                          {personal && (
                            <span className="rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary-strong">
                              personal
                            </span>
                          )}
                          {voided && (
                            <span className="ml-1 rounded-full bg-danger-soft px-1.5 py-0.5 text-[10px] font-semibold text-danger-ink">
                              Voided
                            </span>
                          )}
                          {fx && <span className="mt-0.5 block text-[11px] text-ink-muted">{fx}</span>}
                          {expense.description && (
                            <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-muted">
                              {expense.description}
                            </span>
                          )}
                        </td>
                        <td className={TD}>{categoryMeta(expense.category).label}</td>
                        <td className={TD}>{payerNames}</td>
                        <td className={TD}>{participantNames}</td>
                        <td className={cn(TD, 'tnum whitespace-nowrap text-right font-semibold')}>
                          {formatPaise(BigInt(expense.amount_paise), { currency })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section aria-labelledby="report-balances-heading" className="mt-6">
          <h3 id="report-balances-heading" className="text-base font-bold text-ink">
            Balances
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Paid and consumed come from active expenses; net positions come from confirmed ledger
            balances. Pending and disputed payments are not included until confirmed.
          </p>
          <div className={TABLE_WRAP}>
            <table className={TABLE}>
              <caption className="sr-only">Member balances</caption>
              <thead>
                <tr>
                  <th scope="col" className={TH}>Member</th>
                  <th scope="col" className={TH}>Role</th>
                  <th scope="col" className={cn(TH, 'text-right')}>Paid</th>
                  <th scope="col" className={cn(TH, 'text-right')}>Consumed</th>
                  <th scope="col" className={cn(TH, 'text-right')}>Net</th>
                </tr>
              </thead>
              <tbody>
                {report.memberRows.map((row) => {
                  const isSelf = row.userId === currentUserId;
                  const roleLabel = row.role ? ROLE_LABEL[row.role] : 'Former';
                  const statusLabel =
                    row.status === 'history' || row.status === 'removed' || row.status === 'left'
                      ? row.status === 'history'
                        ? 'History only'
                        : row.status === 'removed'
                          ? 'Removed'
                          : 'Left'
                      : null;
                  return (
                    <tr key={row.userId}>
                      <td className={TD}>
                        <span className="font-semibold text-ink">{row.name}</span>
                        {isSelf && <span className="ml-1.5 text-[11px] text-ink-muted">(You)</span>}
                        {statusLabel && (
                          <span className="mt-0.5 block text-[11px] text-ink-muted">{statusLabel}</span>
                        )}
                      </td>
                      <td className={TD}>{roleLabel}</td>
                      <td className={cn(TD, 'tnum text-right')}>
                        {formatPaise(row.paidPaise, { currency })}
                      </td>
                      <td className={cn(TD, 'tnum text-right')}>
                        {formatPaise(row.consumedPaise, { currency })}
                      </td>
                      <td
                        className={cn(
                          TD,
                          'tnum text-right font-semibold',
                          row.netPaise > 0n
                            ? 'text-success-ink'
                            : row.netPaise < 0n
                              ? 'text-danger-ink'
                              : 'text-ink-muted',
                        )}
                      >
                        {formatPaise(row.netPaise, {
                          currency,
                          signDisplay: row.netPaise > 0n ? 'always' : 'auto',
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="report-settlements-heading" className="mt-6">
          <h3 id="report-settlements-heading" className="text-base font-bold text-ink">
            Settlements
          </h3>
          {report.settlements.length === 0 ? (
            <p className="mt-2 text-sm text-ink-muted">No payments recorded in this trip.</p>
          ) : (
            <div className={TABLE_WRAP}>
              <table className={TABLE}>
                <caption className="sr-only">Settlement history</caption>
                <thead>
                  <tr>
                    <th scope="col" className={TH}>Date</th>
                    <th scope="col" className={TH}>From</th>
                    <th scope="col" className={TH}>To</th>
                    <th scope="col" className={cn(TH, 'text-right')}>Amount</th>
                    <th scope="col" className={TH}>Method</th>
                    <th scope="col" className={TH}>Status</th>
                    <th scope="col" className={TH}>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {report.settlements.map((settlement) => {
                    const method = settlementMethodMeta(settlement.method);
                    const status = settlementStatusMeta(settlement.status);
                    const note = [settlement.note, settlement.reversal_reason]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <tr key={settlement.id}>
                        <td className={cn(TD, 'whitespace-nowrap')}>
                          {dayKey(settlement.created_at)}
                        </td>
                        <td className={TD}>{nameOf(settlement.from_user_id)}</td>
                        <td className={TD}>{nameOf(settlement.to_user_id)}</td>
                        <td className={cn(TD, 'tnum whitespace-nowrap text-right font-semibold')}>
                          {formatPaise(BigInt(settlement.amount_paise), { currency })}
                        </td>
                        <td className={TD}>{method.label}</td>
                        <td className={TD}>{status.label}</td>
                        <td className={TD}>{note || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-[11px] text-ink-muted">
          <span>Generated {formatDateTime(report.generatedAt.toISOString())}</span>
          <span>
            {space.name} · Baantna
          </span>
        </footer>
      </article>

      <div className="mt-4 print:hidden">
        <Link
          to={`/app/spaces/${space.id}`}
          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to {space.name}
        </Link>
      </div>
    </>
  );
}

function ReportStat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  tone?: 'warning';
}) {
  return (
    <div className="min-w-0 rounded-md border border-border bg-surface-2/40 p-3 print:bg-transparent">
      <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted">{label}</dt>
      <dd
        className={cn(
          'tnum mt-1 truncate text-lg font-bold',
          tone === 'warning' ? 'text-warning-ink' : 'text-ink',
        )}
        title={value}
      >
        {value}
      </dd>
      <p className="mt-0.5 truncate text-[11px] text-ink-muted" title={hint}>
        {hint}
      </p>
    </div>
  );
}
