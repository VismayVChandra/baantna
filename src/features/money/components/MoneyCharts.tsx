import { ChartPie, PiggyBank, ReceiptText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { CATEGORY_ICON_MAP, DEFAULT_CATEGORY_COLOR, isHexColor } from '../categories';
import { formatMonthLongLabel, formatPercentValue } from '../format';
import type {
  MoneyCategorySlice,
  MoneyTrendPoint,
  SpaceNetSummary,
  WhereMoneyKey,
  WhereMoneySegment,
} from '../types';

const DONUT_RADIUS = 44;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

interface DonutSegment {
  slice: MoneyCategorySlice;
  color: string;
  dashLength: number;
  dashOffset: number;
}

function computeDonutSegments(slices: MoneyCategorySlice[], positiveTotal: bigint): DonutSegment[] {
  let cumulative = 0;
  const segments: DonutSegment[] = [];
  for (const slice of slices) {
    const fraction =
      positiveTotal > 0n ? Number((slice.amountPaise * 10_000n) / positiveTotal) / 10_000 : 0;
    const dashLength = fraction * DONUT_CIRCUMFERENCE;
    const dashOffset = -cumulative * DONUT_CIRCUMFERENCE;
    cumulative += fraction;
    segments.push({
      slice,
      color: isHexColor(slice.color) ? slice.color : DEFAULT_CATEGORY_COLOR,
      dashLength,
      dashOffset,
    });
  }
  return segments;
}

export function CategoryDonutCard({
  slices,
  consumptionPaise,
  currency,
}: {
  slices: MoneyCategorySlice[];
  consumptionPaise: bigint;
  currency: string;
}) {
  let positiveTotal = 0n;
  for (const slice of slices) positiveTotal += slice.amountPaise;
  const segments = computeDonutSegments(slices, positiveTotal);
  const netLabel = formatPaise(consumptionPaise, { currency });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ChartPie className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          Spending by category
        </CardTitle>
        <CardDescription>
          This month, including your share of shared bills. Refunds reduce the total.
        </CardDescription>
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
                  key={slice.categoryId}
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
              <span className="tnum max-w-full truncate text-sm font-bold text-ink" title={netLabel}>
                {netLabel}
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                this month
              </span>
            </div>
          </div>

          {segments.length === 0 ? (
            <p className="min-w-0 flex-1 text-sm leading-relaxed text-ink-muted">
              No spending recorded this month yet. Add an expense or log a shared bill to see where
              your money goes.
            </p>
          ) : (
            <ul className="min-w-0 flex-1 space-y-2.5" aria-label="Spending by category this month">
              {segments.map(({ slice, color }) => {
                const Icon = CATEGORY_ICON_MAP[slice.icon] ?? ReceiptText;
                return (
                  <li key={slice.categoryId} className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                      style={{ color, backgroundColor: `${color}1f` }}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">{slice.name}</span>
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
          )}
        </div>

        {slices.length > 0 && (
          <details className="mt-4 rounded-md border border-border bg-surface-2/40 px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-ink">
              View category totals as a table
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Spending by category this month</caption>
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
                  {slices.map((slice) => (
                    <tr key={slice.categoryId} className="border-t border-border">
                      <td className="py-1.5 pr-3 text-ink">{slice.name}</td>
                      <td className="tnum py-1.5 pr-3 text-right text-ink">
                        {formatPaise(slice.amountPaise, { currency })}
                      </td>
                      <td className="tnum py-1.5 text-right text-ink-muted">
                        {formatPercentValue(slice.percent)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {positiveTotal !== consumptionPaise && (
                  <tfoot>
                    <tr className="border-t border-border font-semibold">
                      <td className="py-1.5 pr-3 text-ink">Net after refunds</td>
                      <td className="tnum py-1.5 pr-3 text-right text-ink">{netLabel}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </details>
        )}
      </CardContent>
    </Card>
  );
}

export function MonthlyTrendCard({
  points,
  currency,
}: {
  points: MoneyTrendPoint[];
  currency: string;
}) {
  let max = 0n;
  for (const point of points) {
    if (point.spentPaise > max) max = point.spentPaise;
  }
  const allZero = points.every((point) => point.spentPaise <= 0n);
  const summary = points
    .map((point) => `${formatMonthLongLabel(point.monthKey)}: ${formatPaise(point.spentPaise, { currency })}`)
    .join('; ');

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <PiggyBank className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          Last 6 months
        </CardTitle>
        <CardDescription>Personal consumption by month, including shared bills.</CardDescription>
      </CardHeader>
      <CardContent>
        {allZero ? (
          <p className="text-sm leading-relaxed text-ink-muted">
            No spending in the last 6 months yet. Your monthly trend will appear here.
          </p>
        ) : (
          <div
            className="flex h-40 items-end gap-2"
            role="img"
            aria-label={`Monthly spending for the last 6 months. ${summary}`}
          >
            {points.map((point) => {
              const heightPercent =
                max > 0n && point.spentPaise > 0n
                  ? Math.max(3, Number((point.spentPaise * 1000n) / max) / 10)
                  : 0;
              const amountLabel = formatPaise(point.spentPaise, { currency });
              return (
                <div key={point.monthKey} className="flex h-full min-w-0 flex-1 flex-col justify-end">
                  <div className="flex h-full items-end justify-center">
                    <div
                      title={`${formatMonthLongLabel(point.monthKey)}: ${amountLabel}`}
                      className={cn(
                        'w-full max-w-12 rounded-t-md transition-colors',
                        point.isCurrent ? 'bg-primary-strong' : 'bg-teal/70',
                      )}
                      style={{ height: `${heightPercent}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      'mt-1.5 truncate text-center text-[11px]',
                      point.isCurrent ? 'font-bold text-ink' : 'text-ink-muted',
                    )}
                  >
                    {point.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <details className="mt-4 rounded-md border border-border bg-surface-2/40 px-3 py-2">
          <summary className="cursor-pointer text-xs font-semibold text-ink">
            View monthly totals as a table
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="sr-only">Personal consumption by month</caption>
              <thead className="text-ink-muted">
                <tr>
                  <th scope="col" className="py-1.5 pr-3 font-medium">
                    Month
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    Spent
                  </th>
                </tr>
              </thead>
              <tbody>
                {points.map((point) => (
                  <tr key={point.monthKey} className="border-t border-border">
                    <td className="py-1.5 pr-3 text-ink">
                      {formatMonthLongLabel(point.monthKey)}
                      {point.isCurrent ? ' (this month)' : ''}
                    </td>
                    <td className="tnum py-1.5 text-right text-ink">
                      {formatPaise(point.spentPaise, { currency })}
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

const WHERE_MONEY_COLOR: Record<WhereMoneyKey, string> = {
  available: 'var(--primary)',
  goals: 'var(--accent-teal)',
  owedBy: 'var(--success)',
  owedTo: 'var(--danger)',
};

export function WhereMoneyCard({
  segments,
  spaceNets,
  netWorthPaise,
  currency,
}: {
  segments: WhereMoneySegment[];
  spaceNets: SpaceNetSummary[];
  netWorthPaise: bigint;
  currency: string;
}) {
  let total = 0n;
  for (const segment of segments) {
    if (segment.amountPaise > 0n) total += segment.amountPaise;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Where your money is</CardTitle>
        <CardDescription>
          Available balance, goal savings, and what friends owe you or you owe them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div
          className="flex h-3.5 w-full overflow-hidden rounded-full bg-surface-2"
          role="img"
          aria-label={segments
            .map((segment) => `${segment.label}: ${formatPaise(segment.amountPaise, { currency })}`)
            .join('. ')}
        >
          {segments.map((segment) => {
            if (segment.amountPaise <= 0n || total <= 0n) return null;
            const percent = Number((segment.amountPaise * 10000n) / total) / 100;
            return (
              <div
                key={segment.key}
                style={{
                  width: `${percent}%`,
                  backgroundColor: WHERE_MONEY_COLOR[segment.key],
                  minWidth: 4,
                }}
              />
            );
          })}
        </div>

        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {segments.map((segment) => (
            <li
              key={segment.key}
              className="flex items-center gap-2 rounded-md bg-surface-2/50 px-3 py-2"
            >
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: WHERE_MONEY_COLOR[segment.key] }}
              />
              <span className="min-w-0 flex-1 truncate text-sm text-ink-muted">
                {segment.label}
              </span>
              <span className="tnum shrink-0 text-sm font-semibold text-ink">
                {formatPaise(segment.amountPaise, { currency })}
              </span>
            </li>
          ))}
        </ul>

        <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 border-t border-border pt-3">
          <span className="text-sm font-medium text-ink">Net worth inside Baantna</span>
          <span className="tnum text-base font-bold text-ink">
            {formatPaise(netWorthPaise, { currency })}
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">
          Available + goals + owed to you − you owe. Settlements only move this once confirmed.
        </p>

        {spaceNets.length > 0 && (
          <div className="mt-4 border-t border-border pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
              Across shared spaces
            </h3>
            <ul className="mt-2 space-y-1.5">
              {spaceNets.map((space) => (
                <li key={space.spaceId} className="flex items-center gap-2 text-sm">
                  <Link
                    to={`/app/spaces/${space.spaceId}/balances`}
                    className="min-w-0 flex-1 truncate rounded-sm font-medium text-ink transition-colors hover:text-primary-strong focus-visible:outline-2 focus-visible:outline-teal"
                  >
                    {space.name}
                  </Link>
                  <span
                    className={cn(
                      'tnum shrink-0 font-semibold',
                      space.netPaise > 0n
                        ? 'text-success-ink'
                        : space.netPaise < 0n
                          ? 'text-danger-ink'
                          : 'text-ink-muted',
                    )}
                  >
                    {space.netPaise > 0n
                      ? `Owed ${formatPaise(space.netPaise, { currency })}`
                      : space.netPaise < 0n
                        ? `You owe ${formatPaise(-space.netPaise, { currency })}`
                        : 'Settled up'}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
