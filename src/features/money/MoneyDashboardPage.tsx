import {
  ArrowDownLeft,
  ArrowUpRight,
  CircleAlert,
  HandCoins,
  PiggyBank,
  Receipt,
  Scale,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { cn } from '../../lib/utils';
import {
  CategoryDonutCard,
  MonthlyTrendCard,
  WhereMoneyCard,
} from './components/MoneyCharts';
import { OpeningBalanceSheet } from './components/OpeningBalanceSheet';
import { TransactionRow } from './components/TransactionRow';
import { useMoneyOverview } from './queries';
import type { PersonalCategoryRow } from './types';

function dismissKey(userId: string): string {
  return `baantna:opening-dismissed:${userId}`;
}

function greetingFor(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function MoneyDashboardPage() {
  useDocumentTitle('My Money');
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const userId = user?.id ?? '';
  const overviewQuery = useMoneyOverview(user?.id, currency);
  const dashboard = overviewQuery.data?.dashboard ?? null;

  const [dismissedUserId, setDismissedUserId] = useState<string | null>(() => {
    if (!userId) return null;
    try {
      return localStorage.getItem(dismissKey(userId)) === '1' ? userId : null;
    } catch {
      return null;
    }
  });
  const [manualOpeningOpen, setManualOpeningOpen] = useState(false);
  const [openingRecorded, setOpeningRecorded] = useState(false);
  const dismissed = Boolean(userId) && dismissedUserId === userId;
  const autoOpeningOpen = Boolean(dashboard?.needsOpeningPrompt) && !dismissed && !openingRecorded;
  const openingOpen = manualOpeningOpen || autoOpeningOpen;

  const categoryById = useMemo(() => {
    const map = new Map<string, PersonalCategoryRow>();
    for (const category of overviewQuery.data?.categories ?? []) map.set(category.id, category);
    return map;
  }, [overviewQuery.data?.categories]);

  const closeOpening = () => setManualOpeningOpen(false);

  const dismissOpening = () => {
    setManualOpeningOpen(false);
    setDismissedUserId(userId || null);
    if (userId) {
      try {
        localStorage.setItem(dismissKey(userId), '1');
      } catch {
        // Storage can be unavailable in private mode; the dismissal still holds for this visit.
      }
    }
  };

  const firstName = profile?.display_name?.trim().split(/\s+/)[0] ?? 'there';

  return (
    <>
      <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-primary-strong">
            My Money
          </p>
          <h1 className="text-3xl font-bold text-ink sm:text-[34px]">
            {greetingFor()}, {firstName}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-muted">
            Everything you have, owe and are owed — in one place.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/app/money/transactions" className={buttonVariants({ variant: 'secondary' })}>
            <Receipt className="h-4 w-4" aria-hidden="true" />
            Transactions
          </Link>
          <Link to="/app/money/categories" className={buttonVariants({ variant: 'secondary' })}>
            Categories
          </Link>
          <Link to="/app/money/insights" className={buttonVariants({ variant: 'secondary' })}>
            Insights
          </Link>
        </div>
      </header>

      {overviewQuery.isLoading ? (
        <MoneyDashboardSkeleton />
      ) : overviewQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <CircleAlert className="h-6 w-6 text-danger-ink" aria-hidden="true" />
          <p className="text-sm text-danger-ink">{friendlyError(overviewQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void overviewQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : dashboard ? (
        <div className="space-y-4">
          {!dashboard.hasOpeningBalance && (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface-2/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
                <p className="text-sm leading-relaxed text-ink-muted">
                  <span className="font-semibold text-ink">Starting balance not set.</span> Add what
                  you have right now so your balance starts from the right place.
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setManualOpeningOpen(true)}>
                Set opening balance
              </Button>
            </div>
          )}

          <Card className="overflow-hidden">
            <CardContent className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  Available balance
                </p>
                <p
                  className={cn(
                    'tnum mt-1.5 break-words text-3xl font-bold sm:text-4xl',
                    dashboard.availablePaise < 0n ? 'text-danger-ink' : 'text-ink',
                  )}
                >
                  {formatPaise(dashboard.availablePaise, { currency })}
                </p>
                {dashboard.availablePaise < 0n && (
                  <p className="mt-1 text-xs text-danger-ink">
                    Your recorded spending is higher than the money in your wallet.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal/10 px-3 py-1.5 text-xs font-semibold text-ink">
                    <PiggyBank className="h-3.5 w-3.5 text-teal" aria-hidden="true" />
                    In goals {formatPaise(dashboard.savedInGoalsPaise, { currency })}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold text-ink">
                    <Wallet className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                    Money in hand {formatPaise(dashboard.moneyInHandPaise, { currency })}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Link
                  to="/app/money/transactions/new?type=expense"
                  className={buttonVariants({})}
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  Add expense
                </Link>
                <Link
                  to="/app/money/transactions/new?type=income"
                  className={buttonVariants({ variant: 'secondary' })}
                >
                  <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                  Add income
                </Link>
              </div>
            </CardContent>
          </Card>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatTile
              icon={ArrowDownLeft}
              tile="bg-success-soft text-success-ink"
              label="Received this month"
              value={formatPaise(dashboard.incomeThisMonthPaise, { currency })}
              hint="Income recorded this month"
              valueClass="text-success-ink"
            />
            <StatTile
              icon={Receipt}
              tile="bg-primary-soft text-primary-strong"
              label="Spent this month"
              value={formatPaise(dashboard.consumptionThisMonthPaise, { currency })}
              hint="Includes your share of shared bills"
            />
            <StatTile
              icon={HandCoins}
              tile="bg-teal/10 text-teal"
              label="Owed by friends"
              value={formatPaise(dashboard.owedByFriendsPaise, { currency })}
              hint="Across your shared spaces"
              valueClass={dashboard.owedByFriendsPaise > 0n ? 'text-success-ink' : undefined}
            />
            <StatTile
              icon={Scale}
              tile="bg-warning-soft text-warning-ink"
              label="You owe"
              value={formatPaise(dashboard.owedToFriendsPaise, { currency })}
              hint="Across your shared spaces"
              valueClass={dashboard.owedToFriendsPaise > 0n ? 'text-danger-ink' : undefined}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <CategoryDonutCard
              slices={dashboard.categorySlices}
              consumptionPaise={dashboard.consumptionThisMonthPaise}
              currency={currency}
            />
            <MonthlyTrendCard points={dashboard.monthlyTrend} currency={currency} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <WhereMoneyCard
              segments={dashboard.whereMoney}
              spaceNets={dashboard.spaceNets}
              netWorthPaise={dashboard.netWorthPaise}
              currency={currency}
            />

            <Card>
              <CardHeader className="flex items-center justify-between gap-3">
                <CardTitle className="text-base">Recent transactions</CardTitle>
                <Link
                  to="/app/money/transactions"
                  className="shrink-0 rounded-sm text-xs font-semibold text-primary-strong transition-colors hover:text-primary-strong-hover focus-visible:outline-2 focus-visible:outline-teal"
                >
                  View all
                </Link>
              </CardHeader>
              <CardContent className="px-3 pb-4 pt-1 sm:px-4 sm:pb-4">
                {dashboard.recentTransactions.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-6 text-center">
                    <p className="text-sm text-ink-muted">No transactions yet.</p>
                    <div className="mt-3 flex flex-wrap justify-center gap-2">
                      <Link
                        to="/app/money/transactions/new?type=expense"
                        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                      >
                        Add expense
                      </Link>
                      <Link
                        to="/app/money/transactions/new?type=income"
                        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                      >
                        Add income
                      </Link>
                    </div>
                  </div>
                ) : (
                  <ul className="-mx-0.5 divide-y divide-border">
                    {dashboard.recentTransactions.map((tx) => (
                      <TransactionRow
                        key={tx.id}
                        tx={tx}
                        category={tx.category_id ? categoryById.get(tx.category_id) : undefined}
                        currency={currency}
                      />
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      <OpeningBalanceSheet
        open={openingOpen}
        currency={currency}
        onClose={closeOpening}
        onDismiss={dismissOpening}
        onRecorded={() => setOpeningRecorded(true)}
      />
    </>
  );
}

function StatTile({
  icon: Icon,
  tile,
  label,
  value,
  hint,
  valueClass,
}: {
  icon: LucideIcon;
  tile: string;
  label: string;
  value: string;
  hint: string;
  valueClass?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', tile)}
          >
            <Icon className="h-4 w-4" />
          </span>
          <span className="text-xs font-semibold text-ink-muted">{label}</span>
        </div>
        <p className={cn('tnum mt-2.5 break-words text-xl font-bold text-ink sm:text-2xl', valueClass)}>
          {value}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted">{hint}</p>
      </CardContent>
    </Card>
  );
}

function MoneyDashboardSkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading your money…
      </span>
      <Skeleton className="h-36 rounded-lg" />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-28 rounded-lg" />
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-lg" />
        <Skeleton className="h-64 rounded-lg" />
      </div>
    </div>
  );
}
