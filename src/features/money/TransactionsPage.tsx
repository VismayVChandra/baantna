import { CircleAlert, Download, Plus, Receipt, Search } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { downloadCsv } from '../../lib/csv';
import { friendlyError } from '../../lib/errors';
import { TransactionRow } from './components/TransactionRow';
import {
  buildPersonalTransactionsCsv,
  personalTransactionsFileName,
} from './export';
import {
  fetchPersonalTransactionsForExport,
  usePersonalCategories,
  usePersonalTransactions,
} from './queries';
import {
  DEFAULT_TRANSACTION_FILTERS,
  type PersonalCategoryRow,
  type PersonalTransactionRow,
  type TransactionFilters,
  type TxFilterType,
} from './types';

const PERIOD_OPTIONS: Array<{ value: TransactionFilters['period']; label: string }> = [
  { value: 'all', label: 'All time' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_3_months', label: 'Last 3 months' },
];

const TYPE_OPTIONS: Array<{ value: TxFilterType; label: string }> = [
  { value: 'all', label: 'All types' },
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'refund', label: 'Refund' },
];

export default function TransactionsPage() {
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';
  const [filters, setFilters] = useState<TransactionFilters>(DEFAULT_TRANSACTION_FILTERS);
  const [exporting, setExporting] = useState(false);
  const deferredSearch = useDeferredValue(filters.search);

  const queryFilters = useMemo<TransactionFilters>(
    () => ({ ...filters, search: deferredSearch }),
    [filters, deferredSearch],
  );

  const categoriesQuery = usePersonalCategories(user?.id);
  const transactionsQuery = usePersonalTransactions(user?.id, queryFilters);
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const transactions = transactionsQuery.data ?? [];

  const categoryById = useMemo(() => {
    const map = new Map<string, PersonalCategoryRow>();
    for (const category of categories) map.set(category.id, category);
    return map;
  }, [categories]);

  const visibleCategories = useMemo(() => {
    if (filters.type === 'income') return categories.filter((c) => c.kind === 'income');
    if (filters.type === 'expense' || filters.type === 'refund') {
      return categories.filter((c) => c.kind === 'expense');
    }
    return categories;
  }, [categories, filters.type]);

  const hasActiveFilters =
    filters.type !== 'all' ||
    filters.categoryId !== 'all' ||
    filters.period !== 'all' ||
    filters.search.trim() !== '';

  const updateFilter = <K extends keyof TransactionFilters>(key: K, value: TransactionFilters[K]) => {
    setFilters((previous) => {
      const next = { ...previous, [key]: value };
      if (key === 'type') {
        // Keep the category filter only if it still belongs to the chosen kind.
        if (next.categoryId !== 'all') {
          const category = categories.find((item) => item.id === next.categoryId);
          const expectedKind = value === 'income' ? 'income' : 'expense';
          if (!category || (value !== 'all' && category.kind !== expectedKind)) {
            next.categoryId = 'all';
          }
        }
      }
      return next;
    });
  };

  const clearFilters = () => setFilters(DEFAULT_TRANSACTION_FILTERS);

  const handleExport = async () => {
    if (!user || exporting) return;
    setExporting(true);
    try {
      const rows = await fetchPersonalTransactionsForExport(user.id, queryFilters);
      if (rows.length === 0) {
        toast.info('No transactions match these filters');
        return;
      }
      const csv = buildPersonalTransactionsCsv({
        transactions: rows,
        categories,
        currency,
      });
      downloadCsv(personalTransactionsFileName(), csv);
      toast.success(
        `Exported ${rows.length} ${rows.length === 1 ? 'transaction' : 'transactions'} to CSV`,
      );
    } catch (err) {
      toast.error(friendlyError(err));
    } finally {
      setExporting(false);
    }
  };

  const idPrefix = 'tx-filter';

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Transactions"
        description="Income, everyday expenses and refunds — all recorded in your personal ledger."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => void handleExport()}
              loading={exporting}
              disabled={transactionsQuery.isLoading || transactions.length === 0}
            >
              {!exporting && <Download className="h-4 w-4" aria-hidden="true" />}
              Export CSV
            </Button>
            <Link
              to="/app/money/categories"
              className={buttonVariants({ variant: 'secondary' })}
            >
              Categories
            </Link>
            <Link
              to="/app/money/transactions/new?type=expense"
              className={buttonVariants({})}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add transaction
            </Link>
          </>
        }
      />

      <Card className="mb-4">
        <div className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-search`} className="text-xs font-medium text-ink-muted">
              Search
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              />
              <Input
                id={`${idPrefix}-search`}
                type="search"
                placeholder="Search by title"
                value={filters.search}
                onChange={(event) => updateFilter('search', event.target.value)}
                className="pl-10"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-type`} className="text-xs font-medium text-ink-muted">
              Type
            </label>
            <Select
              id={`${idPrefix}-type`}
              value={filters.type}
              onChange={(event) => updateFilter('type', event.target.value as TxFilterType)}
            >
              {TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-category`} className="text-xs font-medium text-ink-muted">
              Category
            </label>
            <Select
              id={`${idPrefix}-category`}
              value={filters.categoryId}
              onChange={(event) => updateFilter('categoryId', event.target.value)}
            >
              <option value="all">All categories</option>
              {filters.type === 'all' ? (
                <>
                  <optgroup label="Expense">
                    {visibleCategories
                      .filter((category) => category.kind === 'expense')
                      .map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                          {category.is_archived ? ' (archived)' : ''}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Income">
                    {visibleCategories
                      .filter((category) => category.kind === 'income')
                      .map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                          {category.is_archived ? ' (archived)' : ''}
                        </option>
                      ))}
                  </optgroup>
                </>
              ) : (
                visibleCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                    {category.is_archived ? ' (archived)' : ''}
                  </option>
                ))
              )}
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-period`} className="text-xs font-medium text-ink-muted">
              Period
            </label>
            <Select
              id={`${idPrefix}-period`}
              value={filters.period}
              onChange={(event) =>
                updateFilter('period', event.target.value as TransactionFilters['period'])
              }
            >
              {PERIOD_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {hasActiveFilters && (
          <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 sm:px-5">
            <span className="text-xs text-ink-muted">
              {transactionsQuery.isLoading
                ? 'Filtering…'
                : `${transactions.length} ${transactions.length === 1 ? 'transaction' : 'transactions'} shown`}
            </span>
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-md px-2 py-1.5 text-xs font-semibold text-primary-strong transition-colors hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-teal"
            >
              Clear filters
            </button>
          </div>
        )}
      </Card>

      {transactionsQuery.isLoading ? (
        <Card>
          <div aria-hidden="true" className="divide-y divide-border px-4">
            <span role="status" className="sr-only">
              Loading transactions…
            </span>
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="flex items-center gap-3 py-4">
                <Skeleton className="h-10 w-10 rounded-md" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3 w-1/4" />
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </Card>
      ) : transactionsQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <CircleAlert className="h-6 w-6 text-danger-ink" aria-hidden="true" />
          <p className="text-sm text-danger-ink">{friendlyError(transactionsQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void transactionsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : transactions.length === 0 ? (
        hasActiveFilters ? (
          <EmptyState
            icon={Search}
            title="No transactions match these filters"
            description="Try a different search, category or date range."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Receipt}
            title="No transactions yet"
            description="Record income, an everyday expense or a refund to see it here."
            action={
              <div className="flex flex-col gap-2 sm:flex-row">
                <Link
                  to="/app/money/transactions/new?type=expense"
                  className={buttonVariants({})}
                >
                  Add expense
                </Link>
                <Link
                  to="/app/money/transactions/new?type=income"
                  className={buttonVariants({ variant: 'secondary' })}
                >
                  Add income
                </Link>
              </div>
            }
          />
        )
      ) : (
        <Card>
          <ul className="divide-y divide-border px-2 py-1 sm:px-3">
            {transactions.map((tx: PersonalTransactionRow) => (
              <TransactionRow
                key={tx.id}
                tx={tx}
                category={tx.category_id ? categoryById.get(tx.category_id) : undefined}
                currency={currency}
                showRefundAction
              />
            ))}
          </ul>
          {transactions.length >= 100 && (
            <p className="border-t border-border px-4 py-3 text-xs text-ink-muted">
              Showing the 100 most recent matches. Narrow the filters to find older entries.
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
