import { Archive, ArrowLeft, CircleAlert, Plus, Tags } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { friendlyError } from '../../lib/errors';
import { cn } from '../../lib/utils';
import { categoryVisual } from './categories';
import { CategoryFormSheet } from './components/CategoryFormSheet';
import { useArchivePersonalCategory, usePersonalCategories } from './queries';
import { CATEGORY_KINDS, type CategoryKind, type PersonalCategoryRow } from './types';

const KIND_TITLE: Record<CategoryKind, string> = {
  expense: 'Expense categories',
  income: 'Income categories',
};

const KIND_HINT: Record<CategoryKind, string> = {
  expense: 'Used when you log an expense or a refund.',
  income: 'Used when you record money received.',
};

/** Manage personal categories: built-in defaults plus create and archive for custom ones. */
export default function CategoriesPage() {
  const { user } = useAuth();
  const categoriesQuery = usePersonalCategories(user?.id);
  const archiveMutation = useArchivePersonalCategory();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetKind, setSheetKind] = useState<CategoryKind>('expense');
  const [archiveTarget, setArchiveTarget] = useState<PersonalCategoryRow | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

  const grouped = useMemo(() => {
    const result: Record<CategoryKind, { active: PersonalCategoryRow[]; archived: PersonalCategoryRow[] }> = {
      expense: { active: [], archived: [] },
      income: { active: [], archived: [] },
    };
    for (const category of categories) {
      const bucket = result[category.kind] ?? result.expense;
      if (category.is_archived) bucket.archived.push(category);
      else bucket.active.push(category);
    }
    return result;
  }, [categories]);

  const openCreate = (kind: CategoryKind) => {
    setSheetKind(kind);
    setSheetOpen(true);
  };

  const openArchive = (category: PersonalCategoryRow) => {
    setArchiveError(null);
    setArchiveTarget(category);
  };

  const handleArchive = async () => {
    if (!archiveTarget) return;
    setArchiveError(null);
    try {
      await archiveMutation.mutateAsync(archiveTarget.id);
      toast.success(`${archiveTarget.name} archived`);
      setArchiveTarget(null);
    } catch (err) {
      setArchiveError(friendlyError(err));
    }
  };

  return (
    <div className="max-w-3xl">
      <Link
        to="/app/money"
        className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        My Money
      </Link>

      <PageHeader
        title="Categories"
        description="Built-in categories cover the everyday basics. Add your own for anything more specific."
        actions={
          <Button onClick={() => openCreate('expense')}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            New category
          </Button>
        }
      />

      {categoriesQuery.isLoading ? (
        <div className="space-y-4" aria-hidden="true">
          <span role="status" className="sr-only">
            Loading categories…
          </span>
          <Skeleton className="h-64 rounded-lg" />
          <Skeleton className="h-48 rounded-lg" />
        </div>
      ) : categoriesQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <CircleAlert className="h-6 w-6 text-danger-ink" aria-hidden="true" />
          <p className="text-sm text-danger-ink">{friendlyError(categoriesQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void categoriesQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : categories.length === 0 ? (
        <EmptyState
          icon={Tags}
          title="No categories yet"
          description="Add a category to start recording income and expenses."
          action={<Button onClick={() => openCreate('expense')}>New category</Button>}
        />
      ) : (
        <div className="space-y-5">
          {CATEGORY_KINDS.map((kind) => {
            const { active, archived } = grouped[kind];
            return (
              <Card key={kind} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-5">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-ink">{KIND_TITLE[kind]}</h2>
                    <p className="mt-0.5 text-xs text-ink-muted">{KIND_HINT[kind]}</p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => openCreate(kind)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add {kind}
                  </Button>
                </div>

                {active.length === 0 ? (
                  <p className="px-4 py-5 text-sm text-ink-muted sm:px-5">
                    No active {kind} categories yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {active.map((category) => (
                      <CategoryRow
                        key={category.id}
                        category={category}
                        onArchive={category.user_id ? () => openArchive(category) : undefined}
                      />
                    ))}
                  </ul>
                )}

                {archived.length > 0 && (
                  <details className="border-t border-border bg-surface-2/30">
                    <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-ink-muted sm:px-5">
                      Archived ({archived.length})
                    </summary>
                    <ul className="divide-y divide-border border-t border-border">
                      {archived.map((category) => (
                        <CategoryRow key={category.id} category={category} archived />
                      ))}
                    </ul>
                    <p className="px-4 pb-3 pt-2 text-xs leading-relaxed text-ink-muted sm:px-5">
                      Archived categories stay on past transactions but are hidden when adding new
                      ones.
                    </p>
                  </details>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <CategoryFormSheet
        open={sheetOpen}
        defaultKind={sheetKind}
        onClose={() => setSheetOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => {
          if (!archiveMutation.isPending) {
            setArchiveTarget(null);
            setArchiveError(null);
          }
        }}
        title={archiveTarget ? `Archive “${archiveTarget.name}”?` : 'Archive category?'}
        description="Past transactions keep this category. It will no longer appear when you add new income or expenses. Archiving cannot be undone here."
        confirmLabel="Archive category"
        tone="danger"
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
    </div>
  );
}

function CategoryRow({
  category,
  onArchive,
  archived = false,
}: {
  category: PersonalCategoryRow;
  onArchive?: () => void;
  archived?: boolean;
}) {
  const visual = categoryVisual(category);
  const Icon = visual.Icon;
  const isSystem = category.user_id === null;
  return (
    <li className={cn('flex items-center gap-3 px-4 py-2.5 sm:px-5', archived && 'opacity-70')}>
      <span
        aria-hidden="true"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
        style={{ color: visual.color, backgroundColor: `${visual.color}1f` }}
      >
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{category.name}</p>
        <p className="text-xs text-ink-muted">
          {isSystem ? 'Built-in' : 'Custom'}
          {archived ? ' · Archived' : ''}
        </p>
      </div>
      {onArchive && !archived && (
        <button
          type="button"
          onClick={onArchive}
          aria-label={`Archive ${category.name}`}
          title="Archive category"
          className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
        >
          <Archive className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Archive</span>
        </button>
      )}
    </li>
  );
}
