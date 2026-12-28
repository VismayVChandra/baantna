import { BarChart3 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { formatPaise } from '../../../lib/finance/money';
import { cn } from '../../../lib/utils';
import { formatMonthLabel, formatMonthLongLabel } from '../../money/format';
import type { SpaceMonthlyPoint } from '../analytics';

/** Monthly active spend for a space, grouped in the viewer's profile timezone. */
export function MonthlySpendCard({
  points,
  currency,
  className,
}: {
  points: readonly SpaceMonthlyPoint[];
  currency: string;
  className?: string;
}) {
  let max = 0n;
  for (const point of points) {
    if (point.spentPaise > max) max = point.spentPaise;
  }
  const allZero = points.every((point) => point.spentPaise <= 0n);
  const latestMonth = points.at(-1)?.monthKey;
  const summary = points
    .map(
      (point) =>
        `${formatMonthLongLabel(point.monthKey)}: ${formatPaise(point.spentPaise, { currency })}`,
    )
    .join('; ');

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <BarChart3 className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          Monthly spend
        </CardTitle>
        <CardDescription>
          Active expenses grouped by month in your profile timezone. Voided expenses are excluded.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {points.length === 0 || allZero ? (
          <p className="text-sm leading-relaxed text-ink-muted">
            No monthly spending to chart yet. Add an expense and the trend will appear here.
          </p>
        ) : (
          <div
            className="flex h-44 items-end gap-2 overflow-x-auto pb-1"
            role="img"
            aria-label={`Monthly spending. ${summary}`}
          >
            {points.map((point) => {
              const heightPercent =
                max > 0n && point.spentPaise > 0n
                  ? Math.max(3, Number((point.spentPaise * 1000n) / max) / 10)
                  : 0;
              const amountLabel = formatPaise(point.spentPaise, { currency });
              const isLatest = point.monthKey === latestMonth;
              return (
                <div
                  key={point.monthKey}
                  className="flex h-full min-w-10 flex-1 flex-col justify-end"
                >
                  <div className="flex h-full items-end justify-center">
                    <div
                      title={`${formatMonthLongLabel(point.monthKey)}: ${amountLabel}`}
                      className={cn(
                        'w-full max-w-12 rounded-t-md transition-colors',
                        isLatest ? 'bg-primary-strong' : 'bg-teal/70',
                      )}
                      style={{ height: `${heightPercent}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      'mt-1.5 truncate text-center text-[11px]',
                      isLatest ? 'font-bold text-ink' : 'text-ink-muted',
                    )}
                  >
                    {formatMonthLabel(point.monthKey)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {points.length > 0 && (
          <details className="mt-4 rounded-md border border-border bg-surface-2/40 px-3 py-2">
            <summary className="cursor-pointer text-xs font-semibold text-ink">
              View monthly totals as a table
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="sr-only">Space spending by month</caption>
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
        )}
      </CardContent>
    </Card>
  );
}
