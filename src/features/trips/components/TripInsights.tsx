import { format, isValid, parseISO } from 'date-fns';
import { ChartPie, TrendingUp } from 'lucide-react';
import { Avatar } from '../../../components/ui/Avatar';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { EmptyState } from '../../../components/ui/EmptyState';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { categoryMeta } from '../../expenses/expenseMeta';
import { memberLookup } from '../../expenses/format';
import type { SpaceMemberProfile } from '../../spaces/types';
import type { CategorySlice, DailyCumulativePoint, MemberTotals, TripAnalytics } from '../analytics';

export interface TripInsightsProps {
  analytics: TripAnalytics;
  currency: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
}

const CHART_COLORS = [
  'var(--primary)',
  'var(--accent-teal)',
  'var(--info)',
  'var(--warning)',
  'var(--success)',
  'var(--danger)',
  '#8b5cf6',
  '#64748b',
];

const DONUT_RADIUS = 44;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

function formatPercentValue(percent: number): string {
  if (!Number.isFinite(percent)) return '0%';
  if (Number.isInteger(percent)) return `${percent}%`;
  return `${percent.toFixed(1).replace(/\.0$/, '')}%`;
}

function shortDateLabel(dateKey: string): string {
  const date = parseISO(dateKey);
  return isValid(date) ? format(date, 'd MMM') : dateKey;
}

interface DonutSegment {
  slice: CategorySlice;
  color: string;
  dashLength: number;
  dashOffset: number;
}

/** Pure geometry helper: non-overlapping donut segments from exact bigint ratios. */
function computeDonutSegments(
  categories: CategorySlice[],
  totalSpentPaise: bigint,
  circumference: number,
): DonutSegment[] {
  let cumulative = 0;
  const segments: DonutSegment[] = [];
  for (const [index, slice] of categories.entries()) {
    const fraction =
      totalSpentPaise > 0n ? Number((slice.amountPaise * 10_000n) / totalSpentPaise) / 10_000 : 0;
    const dashLength = fraction * circumference;
    const dashOffset = -cumulative * circumference;
    cumulative += fraction;
    segments.push({
      slice,
      color: CHART_COLORS[index % CHART_COLORS.length]!,
      dashLength,
      dashOffset,
    });
  }
  return segments;
}

function fullDateLabel(dateKey: string): string {
  const date = parseISO(dateKey);
  return isValid(date) ? format(date, 'd MMM yyyy') : dateKey;
}

/** Insights tab: category donut, paid vs consumed bars, daily cumulative line. */
export function TripInsights({ analytics, currency, members, currentUserId }: TripInsightsProps) {
  if (analytics.expenseCount === 0) {
    return (
      <EmptyState
        icon={ChartPie}
        title="No insights yet"
        description="Add the first expense to see category, paid vs consumed, and daily spending charts."
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <CategoryDonutCard
        categories={analytics.categories}
        totalSpentPaise={analytics.totalSpentPaise}
        currency={currency}
      />
      <PaidConsumedCard
        memberTotals={analytics.memberTotals}
        currency={currency}
        members={members}
        currentUserId={currentUserId}
      />
      <DailyCumulativeCard
        daily={analytics.daily}
        currency={currency}
        className="lg:col-span-2"
      />
    </div>
  );
}

export function CategoryDonutCard({
  categories,
  totalSpentPaise,
  currency,
}: {
  categories: CategorySlice[];
  totalSpentPaise: bigint;
  currency: string;
}) {
  const totalLabel = formatPaise(totalSpentPaise, { currency });

  const segments = computeDonutSegments(categories, totalSpentPaise, DONUT_CIRCUMFERENCE);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Spending by category</CardTitle>
        <CardDescription>Active expenses only — voided expenses are excluded.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="relative mx-auto h-36 w-36 shrink-0">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle
                cx="60"
                cy="60"
                r={DONUT_RADIUS}
                fill="none"
                stroke="var(--surface-2)"
                strokeWidth="18"
              />
              {segments.map(({ slice, color, dashLength, dashOffset }) => (
                <circle
                  key={slice.category}
                  cx="60"
                  cy="60"
                  r={DONUT_RADIUS}
                  fill="none"
                  stroke={color}
                  strokeWidth="18"
                  strokeDasharray={
                    segments.length === 1
                      ? undefined
                      : `${Math.max(0, dashLength)} ${Math.max(0, DONUT_CIRCUMFERENCE - dashLength)}`
                  }
                  strokeDashoffset={segments.length === 1 ? 0 : dashOffset}
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
              <span
                className="tnum max-w-full truncate text-sm font-bold text-ink"
                title={totalLabel}
              >
                {totalLabel}
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                total spent
              </span>
            </div>
          </div>

          <ul className="min-w-0 flex-1 space-y-2.5" aria-label="Spending by category">
            {segments.map(({ slice, color }) => {
              const meta = categoryMeta(slice.category);
              const Icon = meta.icon;
              return (
                <li key={slice.category} className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-md',
                      meta.tile,
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{meta.label}</span>
                  <span className="tnum shrink-0 text-sm font-semibold text-ink">
                    {formatPaise(slice.amountPaise, { currency })}
                  </span>
                  <span className="tnum w-12 shrink-0 text-right text-xs text-ink-muted">
                    {formatPercentValue(slice.percent)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <details className="mt-4 rounded-md border border-border bg-surface-2/40 px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold text-ink">
            View category totals as a table
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Spending by category</caption>
              <thead className="text-ink-muted">
                <tr>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Category
                  </th>
                  <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                    Amount
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    Share
                  </th>
                </tr>
              </thead>
              <tbody>
                {categories.map((slice) => (
                  <tr key={slice.category} className="border-t border-border">
                    <td className="py-1.5 pr-3 text-ink">{categoryMeta(slice.category).label}</td>
                    <td className="tnum py-1.5 pr-3 text-right text-ink">
                      {formatPaise(slice.amountPaise, { currency })}
                    </td>
                    <td className="tnum py-1.5 text-right text-ink-muted">
                      {formatPercentValue(slice.percent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </CardContent>
    </Card>
  );
}

export function PaidConsumedCard({
  memberTotals,
  currency,
  members,
  currentUserId,
  netByUser,
}: {
  memberTotals: MemberTotals[];
  currency: string;
  members: SpaceMemberProfile[];
  currentUserId: string;
  /** Optional ledger-derived nets; when present a Net row and table column are shown. */
  netByUser?: ReadonlyMap<string, bigint>;
}) {
  const byId = memberLookup(members);
  let maxValue = 0n;
  for (const row of memberTotals) {
    if (row.paidPaise > maxValue) maxValue = row.paidPaise;
    if (row.consumedPaise > maxValue) maxValue = row.consumedPaise;
  }

  const widthPercent = (value: bigint) => {
    if (value <= 0n) return 0;
    if (maxValue <= 0n) return 0;
    return Math.max(1, Number((value * 1_000n) / maxValue) / 10);
  };
  const nameOf = (userId: string) => {
    if (userId === currentUserId) return 'You';
    return byId.get(userId)?.display_name ?? 'Former member';
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Paid vs consumed</CardTitle>
        <CardDescription>
          What each person put in compared with their share of active expenses.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {memberTotals.length === 0 ? (
          <p className="text-sm text-ink-muted">No member activity yet.</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-3 rounded-full bg-link" />
                Paid
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-2 w-3 rounded-full bg-primary-strong" />
                Consumed
              </span>
            </div>

            <ul className="space-y-4">
              {memberTotals.map((row) => {
                const member = byId.get(row.userId);
                const isSelf = row.userId === currentUserId;
                const name = nameOf(row.userId);
                const paid = formatPaise(row.paidPaise, { currency });
                const consumed = formatPaise(row.consumedPaise, { currency });
                const net = netByUser?.get(row.userId) ?? 0n;
                return (
                  <li key={row.userId}>
                    <div className="flex items-center gap-2">
                      <Avatar
                        name={member?.display_name ?? 'Former member'}
                        src={member?.avatar_url ?? null}
                        seed={row.userId}
                        size="xs"
                      />
                      <span className="min-w-0 truncate text-sm font-semibold text-ink">
                        {name}
                      </span>
                      {isSelf && (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                          You
                        </span>
                      )}
                    </div>
                    <dl className="mt-1.5 space-y-1">
                      <div className="grid grid-cols-[3.75rem_1fr_auto] items-center gap-2">
                        <dt className="text-[11px] font-medium text-ink-muted">Paid</dt>
                        <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-2">
                          <div
                            className="h-full rounded-full bg-link"
                            style={{ width: `${widthPercent(row.paidPaise)}%` }}
                          />
                        </div>
                        <dd className="tnum w-20 text-right text-xs font-semibold text-ink">
                          {paid}
                        </dd>
                      </div>
                      <div className="grid grid-cols-[3.75rem_1fr_auto] items-center gap-2">
                        <dt className="text-[11px] font-medium text-ink-muted">Consumed</dt>
                        <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-surface-2">
                          <div
                            className="h-full rounded-full bg-primary-strong"
                            style={{ width: `${widthPercent(row.consumedPaise)}%` }}
                          />
                        </div>
                        <dd className="tnum w-20 text-right text-xs font-semibold text-ink">
                          {consumed}
                        </dd>
                      </div>
                      {netByUser && (
                        <div className="grid grid-cols-[3.75rem_1fr_auto] items-center gap-2">
                          <dt className="text-[11px] font-medium text-ink-muted">Net</dt>
                          <span aria-hidden="true" className="text-[11px] text-ink-muted">
                            {net > 0n ? 'Gets back' : net < 0n ? 'Owes' : 'Settled'}
                          </span>
                          <dd
                            className={cn(
                              'tnum w-20 text-right text-xs font-semibold',
                              net > 0n
                                ? 'text-success-ink'
                                : net < 0n
                                  ? 'text-danger-ink'
                                  : 'text-ink-muted',
                            )}
                          >
                            {net > 0n
                              ? `+${formatPaise(net, { currency })}`
                              : formatPaise(net, { currency })}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </li>
                );
              })}
            </ul>

            <details className="mt-4 rounded-md border border-border bg-surface-2/40 px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-ink">
                View paid vs consumed as a table
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">Paid and consumed by member</caption>
                  <thead className="text-ink-muted">
                    <tr>
                      <th scope="col" className="py-1.5 pr-3 font-medium">
                        Member
                      </th>
                      <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                        Paid
                      </th>
                      <th scope="col" className="py-1.5 text-right font-medium">
                        Consumed
                      </th>
                      {netByUser && (
                        <th scope="col" className="py-1.5 pl-3 text-right font-medium">
                          Net
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {memberTotals.map((row) => (
                      <tr key={row.userId} className="border-t border-border">
                        <td className="py-1.5 pr-3 text-ink">{nameOf(row.userId)}</td>
                        <td className="tnum py-1.5 pr-3 text-right text-ink">
                          {formatPaise(row.paidPaise, { currency })}
                        </td>
                        <td className="tnum py-1.5 text-right text-ink">
                          {formatPaise(row.consumedPaise, { currency })}
                        </td>
                        {netByUser && (
                          <td className="tnum py-1.5 pl-3 text-right text-ink">
                            {formatPaise(netByUser.get(row.userId) ?? 0n, { currency })}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function DailyCumulativeCard({
  daily,
  currency,
  className,
}: {
  daily: DailyCumulativePoint[];
  currency: string;
  className?: string;
}) {
  const last = daily[daily.length - 1];
  const max = last?.cumulativePaise ?? 0n;
  const peakLabel = formatPaise(max, { currency });
  const dayCount = daily.length;

  const WIDTH = 320;
  const HEIGHT = 156;
  const PAD_X = 12;
  const PAD_TOP = 22;
  const PAD_BOTTOM = 28;
  const plotWidth = WIDTH - PAD_X * 2;
  const plotHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const baseline = PAD_TOP + plotHeight;

  const points = daily.map((point, index) => {
    const x =
      daily.length === 1
        ? PAD_X + plotWidth / 2
        : PAD_X + (index / (daily.length - 1)) * plotWidth;
    const ratio =
      max > 0n ? Number((point.cumulativePaise * 10_000n) / max) / 10_000 : 0;
    const y = PAD_TOP + (1 - ratio) * plotHeight;
    return { ...point, x, y };
  });

  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1]!.x.toFixed(2)} ${baseline} L ${points[0]!.x.toFixed(2)} ${baseline} Z`
      : '';
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const peakDate = last ? fullDateLabel(last.date) : '';

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <TrendingUp className="h-4 w-4 text-link" aria-hidden="true" />
          Daily cumulative spend
        </CardTitle>
        <CardDescription>
          {dayCount > 0
            ? `${peakLabel} across ${dayCount} spending ${dayCount === 1 ? 'day' : 'days'} — latest ${peakDate}.`
            : 'No spending recorded yet.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {daily.length === 0 ? (
          <p className="text-sm text-ink-muted">No active expenses to chart yet.</p>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
              role="img"
              aria-label={`Daily cumulative spending line chart. ${peakLabel} over ${dayCount} ${dayCount === 1 ? 'day' : 'days'}. A data table follows.`}
              className="h-auto max-h-56 w-full"
            >
              <line
                x1={PAD_X}
                x2={WIDTH - PAD_X}
                y1={PAD_TOP}
                y2={PAD_TOP}
                stroke="var(--border)"
                strokeDasharray="3 4"
              />
              <line
                x1={PAD_X}
                x2={WIDTH - PAD_X}
                y1={baseline}
                y2={baseline}
                stroke="var(--border)"
              />
              {areaPath && <path d={areaPath} fill="var(--primary-soft)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="var(--primary)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {points.map((point) => (
                <circle
                  key={point.date}
                  cx={point.x}
                  cy={point.y}
                  r="3.5"
                  fill="var(--surface)"
                  stroke="var(--primary)"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              <text
                x={PAD_X}
                y={PAD_TOP - 8}
                style={{ fill: 'var(--ink-muted)', fontSize: 10, fontWeight: 600 }}
              >
                {peakLabel}
              </text>
              {firstPoint && (
                <text
                  x={firstPoint.x}
                  y={HEIGHT - 8}
                  textAnchor={points.length === 1 ? 'middle' : 'start'}
                  style={{ fill: 'var(--ink-muted)', fontSize: 10 }}
                >
                  {shortDateLabel(firstPoint.date)}
                </text>
              )}
              {lastPoint && points.length > 1 && (
                <text
                  x={lastPoint.x}
                  y={HEIGHT - 8}
                  textAnchor="end"
                  style={{ fill: 'var(--ink-muted)', fontSize: 10 }}
                >
                  {shortDateLabel(lastPoint.date)}
                </text>
              )}
            </svg>

            <details className="mt-3 rounded-md border border-border bg-surface-2/40 px-3 py-2">
              <summary className="cursor-pointer text-xs font-semibold text-ink">
                View daily spend as a table
              </summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="sr-only">Daily and cumulative spending</caption>
                  <thead className="text-ink-muted">
                    <tr>
                      <th scope="col" className="py-1.5 pr-3 font-medium">
                        Day
                      </th>
                      <th scope="col" className="py-1.5 pr-3 text-right font-medium">
                        Spent that day
                      </th>
                      <th scope="col" className="py-1.5 text-right font-medium">
                        Cumulative
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.map((point) => (
                      <tr key={point.date} className="border-t border-border">
                        <td className="py-1.5 pr-3 text-ink">{fullDateLabel(point.date)}</td>
                        <td className="tnum py-1.5 pr-3 text-right text-ink">
                          {formatPaise(point.spentPaise, { currency })}
                        </td>
                        <td className="tnum py-1.5 text-right text-ink">
                          {formatPaise(point.cumulativePaise, { currency })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </CardContent>
    </Card>
  );
}
