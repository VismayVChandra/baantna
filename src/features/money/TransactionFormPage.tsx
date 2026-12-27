import { ArrowLeft, CircleAlert, Receipt, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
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
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError, rpcErrorCode } from '../../lib/errors';
import { formatPaise } from '../../lib/finance/money';
import { TransactionForm } from './components/TransactionForm';
import { toPaise } from './format';
import {
  useCreatePersonalTransaction,
  useDeletePersonalTransaction,
  usePersonalCategories,
  usePersonalTransaction,
  usePersonalTransactions,
  useUpdatePersonalTransaction,
} from './queries';
import { buildPersonalTransactionPayload, type TransactionFormValues } from './schemas';
import {
  TX_TYPES,
  type PersonalCategoryRow,
  type PersonalTransactionRow,
  type TxType,
} from './types';

/** Stable filter for the refund picker (recent expenses), shared across renders via query key. */
const REFUND_CANDIDATES_FILTERS = {
  type: 'expense' as const,
  categoryId: 'all',
  period: 'all' as const,
  search: '',
};

function asTxType(value: string | null): TxType {
  return value && (TX_TYPES as readonly string[]).includes(value) ? (value as TxType) : 'expense';
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `personal-tx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

const CREATE_TITLE: Record<TxType, string> = {
  expense: 'Add expense',
  income: 'Add income',
  refund: 'Add refund',
};

const CREATE_DESCRIPTION: Record<TxType, string> = {
  expense: 'A personal purchase paid from your wallet. It lowers your available balance.',
  income: 'Money you received. It adds to your available balance and this month’s income.',
  refund: 'Money returned for an earlier expense. It lowers that category’s spending and never counts as income.',
};

const CREATE_TOAST: Record<TxType, string> = {
  expense: 'Expense added',
  income: 'Income added',
  refund: 'Refund added',
};

interface RefundPrefill {
  original: PersonalTransactionRow | null;
  notice: string | null;
  ready: boolean;
}

/**
 * Create and edit personal transactions. Create mode honours `?type=expense|income|refund` and
 * `?refundOf=<expenseId>` (from the refund shortcut on an expense row). Edit mode uses the
 * transaction’s `updated_at` as an optimistic lock, and deleting writes a reversing ledger entry.
 */
export default function TransactionFormPage() {
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';

  const initialType: TxType = isEdit ? 'expense' : asTxType(searchParams.get('type'));
  const refundOfParam = isEdit ? null : searchParams.get('refundOf');

  const categoriesQuery = usePersonalCategories(user?.id);
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);

  const existingQuery = usePersonalTransaction(user?.id, id ?? null, { enabled: isEdit });
  const existing = isEdit ? (existingQuery.data ?? null) : null;

  // Creating from a refund shortcut: load the original expense so we can prefill and verify it.
  const prefillQuery = usePersonalTransaction(
    user?.id,
    !isEdit && initialType === 'refund' && refundOfParam ? refundOfParam : null,
  );

  // Editing a refund: resolve the original expense so its title/amount can be shown (read-only).
  const editRefundOriginalId =
    existing?.type === 'refund' ? (existing.refund_of ?? null) : null;
  const editRefundOriginalQuery = usePersonalTransaction(user?.id, editRefundOriginalId);

  // Only fetch recent expenses for the refund picker when this form can create/edit a refund.
  const needsRefundCandidates = initialType === 'refund' || existing?.type === 'refund';
  const candidatesQuery = usePersonalTransactions(user?.id, REFUND_CANDIDATES_FILTERS, {
    limit: 50,
    enabled: needsRefundCandidates,
  });

  const refundPrefill = useMemo<RefundPrefill>(() => {
    if (isEdit || initialType !== 'refund' || !refundOfParam) {
      return { original: null, notice: null, ready: true };
    }
    if (prefillQuery.isLoading) return { original: null, notice: null, ready: false };
    const original = prefillQuery.data ?? null;
    if (!original || original.type !== 'expense') {
      return {
        original: null,
        notice:
          'We could not find that expense to refund. Pick the original expense below, or add it as a normal expense first.',
        ready: true,
      };
    }
    return { original, notice: null, ready: true };
  }, [initialType, isEdit, prefillQuery.data, prefillQuery.isLoading, refundOfParam]);

  const createMutation = useCreatePersonalTransaction();
  const updateMutation = useUpdatePersonalTransaction();
  const deleteMutation = useDeletePersonalTransaction();

  const idempotencyKeyRef = useRef<string | null>(null);
  const [serverError, setServerError] = useState<{
    message: string;
    conflict: boolean;
  } | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const goBackToList = () => navigate('/app/money/transactions');

  const handleCreate = async (values: TransactionFormValues): Promise<boolean> => {
    setServerError(null);
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = makeIdempotencyKey();
    const payload = buildPersonalTransactionPayload(values, {
      idempotencyKey: idempotencyKeyRef.current,
    });
    if (!payload) {
      setServerError({
        message: 'Those details did not look right. Please check the form and try again.',
        conflict: false,
      });
      return false;
    }
    try {
      await createMutation.mutateAsync(payload);
      toast.success(CREATE_TOAST[values.type]);
      goBackToList();
      return true;
    } catch (err) {
      const message = friendlyError(err);
      setServerError({ message, conflict: false });
      toast.error(message);
      return false;
    }
  };

  const handleUpdate = async (values: TransactionFormValues): Promise<boolean> => {
    if (!existing || !id) return false;
    setServerError(null);
    const payload = buildPersonalTransactionPayload(values, { existing });
    if (!payload) {
      setServerError({
        message: 'Those details did not look right. Please check the form and try again.',
        conflict: false,
      });
      return false;
    }
    try {
      await updateMutation.mutateAsync({
        id: existing.id,
        expectedUpdatedAt: existing.updated_at,
        payload,
      });
      toast.success('Transaction updated');
      goBackToList();
      return true;
    } catch (err) {
      const conflict = rpcErrorCode(err) === 'version_conflict';
      const message = friendlyError(err);
      setServerError({ message, conflict });
      toast.error(message);
      return false;
    }
  };

  const handleDelete = async () => {
    if (!existing) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(existing.id);
      setDeleteOpen(false);
      toast.success('Transaction deleted');
      goBackToList();
    } catch (err) {
      setDeleteError(friendlyError(err));
    }
  };

  const reloadLatest = async () => {
    const result = await existingQuery.refetch();
    if (result.data) {
      setServerError(null);
      setReloadTick((tick) => tick + 1);
    }
  };

  const backLink = (
    <Link
      to="/app/money/transactions"
      className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      Transactions
    </Link>
  );

  // ---------------------------------------------------------------------------
  // Edit mode states
  // ---------------------------------------------------------------------------
  if (isEdit && existingQuery.isLoading) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit transaction" />
        <Card>
          <CardContent className="space-y-4 p-5 sm:p-6">
            <div aria-hidden="true">
              <span role="status" className="sr-only">
                Loading transaction…
              </span>
              <Skeleton className="h-16 rounded-md" />
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-12 rounded-md" />
                <Skeleton className="h-12 rounded-md" />
              </div>
              <Skeleton className="mt-4 h-12 rounded-md" />
              <Skeleton className="mt-4 h-24 rounded-md" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isEdit && existingQuery.isError) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit transaction" />
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-lg border border-danger/25 bg-danger-soft px-6 py-10 text-center"
        >
          <CircleAlert className="h-6 w-6 text-danger-ink" aria-hidden="true" />
          <p className="text-sm text-danger-ink">{friendlyError(existingQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void existingQuery.refetch()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (isEdit && !existing) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit transaction" />
        <EmptyState
          icon={Receipt}
          title="Transaction not found"
          description="It may have been deleted, or it belongs to a different account."
          action={
            <Link to="/app/money/transactions" className={buttonVariants({ variant: 'secondary' })}>
              Back to transactions
            </Link>
          }
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Create mode states
  // ---------------------------------------------------------------------------
  if (!isEdit && (categoriesQuery.isLoading || !refundPrefill.ready)) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader
          title={CREATE_TITLE[initialType]}
          description={CREATE_DESCRIPTION[initialType]}
        />
        <Card>
          <CardContent className="space-y-4 p-5 sm:p-6">
            <div aria-hidden="true">
              <span role="status" className="sr-only">
                Loading form…
              </span>
              <Skeleton className="h-24 rounded-md" />
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-12 rounded-md" />
                <Skeleton className="h-12 rounded-md" />
              </div>
              <Skeleton className="mt-4 h-12 rounded-md" />
              <Skeleton className="mt-4 h-24 rounded-md" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!isEdit && categoriesQuery.isError) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader
          title={CREATE_TITLE[initialType]}
          description={CREATE_DESCRIPTION[initialType]}
        />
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
      </div>
    );
  }

  // Refund picker list: recent expenses, plus the prefilled original if it is older than the list.
  const refundCandidates = (() => {
    const list: PersonalTransactionRow[] = [...(candidatesQuery.data ?? [])];
    if (refundPrefill.original && !list.some((tx) => tx.id === refundPrefill.original!.id)) {
      list.unshift(refundPrefill.original);
    }
    if (existing?.refund_of && editRefundOriginalQuery.data) {
      const original = editRefundOriginalQuery.data;
      if (!list.some((tx) => tx.id === original.id)) list.unshift(original);
    }
    return list;
  })();

  const hasCategories = categories.length > 0;
  const formKey = isEdit
    ? `edit:${existing!.id}:${reloadTick}`
    : `create:${initialType}:${refundPrefill.original?.id ?? 'none'}`;

  const pageTitle = isEdit
    ? 'Edit transaction'
    : CREATE_TITLE[initialType];
  const pageDescription = isEdit
    ? 'Changes are saved by reversing the old ledger entry and posting the new one, so your history stays auditable.'
    : CREATE_DESCRIPTION[initialType];

  return (
    <div className="max-w-2xl">
      {backLink}
      <PageHeader title={pageTitle} description={pageDescription} />

      {!isEdit && !hasCategories && (
        <div
          role="alert"
          className="mb-4 flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-ink sm:flex-row sm:items-center sm:justify-between"
        >
          <span>Add a category first so every transaction has a place to go.</span>
          <Link
            to="/app/money/categories"
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            Manage categories
          </Link>
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="mb-4 flex flex-col gap-2 rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger-ink sm:flex-row sm:items-center sm:justify-between"
        >
          <span className="flex items-start gap-1.5">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{serverError.message}</span>
          </span>
          {serverError.conflict && (
            <Button variant="secondary" size="sm" onClick={() => void reloadLatest()}>
              Reload latest
            </Button>
          )}
        </div>
      )}

      <Card>
        <CardContent className="p-5 sm:p-6">
          <TransactionForm
            key={formKey}
            mode={isEdit ? 'edit' : 'create'}
            initialType={isEdit ? (existing!.type as TxType) : initialType}
            categories={categories as PersonalCategoryRow[]}
            existing={existing}
            refundOriginal={isEdit ? (editRefundOriginalQuery.data ?? null) : refundPrefill.original}
            refundCandidates={refundCandidates}
            currency={currency}
            onSubmit={isEdit ? handleUpdate : handleCreate}
            onCancel={goBackToList}
            submitting={isEdit ? updateMutation.isPending : createMutation.isPending}
            notice={!isEdit ? refundPrefill.notice : null}
          />
        </CardContent>
      </Card>

      {isEdit && existing && (
        <Card className="mt-4 border-danger/25">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-danger-ink">
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Delete this transaction
            </CardTitle>
            <CardDescription>
              Deleting posts a reversing entry in your ledger. It cannot be undone from here.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-ink-muted">
              {existing.type === 'income'
                ? `Your available balance will drop by ${formatPaise(toPaise(existing.amount_paise), { currency })}.`
                : existing.type === 'refund'
                  ? `Your available balance will drop by ${formatPaise(toPaise(existing.amount_paise), { currency })} and the refunded expense's category spending will go back up.`
                  : `Your available balance will go back up by ${formatPaise(toPaise(existing.amount_paise), { currency })} and this month's spending will drop.`}
            </p>
            <Button
              variant="danger"
              size="sm"
              className="shrink-0"
              onClick={() => {
                setDeleteError(null);
                setDeleteOpen(true);
              }}
            >
              Delete transaction
            </Button>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => {
          if (!deleteMutation.isPending) {
            setDeleteOpen(false);
            setDeleteError(null);
          }
        }}
        title="Delete this transaction?"
        description={
          existing
            ? `This reverses “${existing.title}” (${formatPaise(toPaise(existing.amount_paise), { currency })}). Your balances, reports and spending totals will update to remove it.`
            : ''
        }
        confirmLabel="Delete transaction"
        tone="danger"
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
      >
        {deleteError && (
          <p
            role="alert"
            className="mb-1 flex items-start gap-1.5 rounded-md border border-danger/25 bg-danger-soft px-3 py-2.5 text-sm text-danger-ink"
          >
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{deleteError}</span>
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
