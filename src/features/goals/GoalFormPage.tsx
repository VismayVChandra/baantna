import { ArrowLeft, CircleAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { GoalErrorPanel, GoalForm } from './components/GoalForm';
import { useCreateGoal, useGoalDetail, useUpdateGoal } from './queries';
import { buildGoalPayload, type GoalFormValues } from './schemas';
import type { SavingsGoalRow } from './types';

/** Create a goal (`/app/goals/new`) or edit one (`/app/goals/:goalId/edit`). */
export default function GoalFormPage() {
  const { goalId } = useParams<{ goalId?: string }>();
  const isEdit = Boolean(goalId);
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const currency = profile?.currency ?? 'INR';

  const detailQuery = useGoalDetail(user?.id, isEdit ? goalId : undefined, currency);
  const createMutation = useCreateGoal();
  const updateMutation = useUpdateGoal();
  const [serverError, setServerError] = useState<string | null>(null);

  const detail = isEdit ? (detailQuery.data ?? null) : null;
  const goal: SavingsGoalRow | null = detail?.goal ?? null;

  const handleCreate = async (values: GoalFormValues): Promise<boolean> => {
    setServerError(null);
    const payload = buildGoalPayload(values, { includeCover: true });
    if (!payload) {
      setServerError('Those goal details did not look right. Please check the form and try again.');
      return false;
    }
    try {
      const created = await createMutation.mutateAsync(payload);
      toast.success(`${created.name} is ready to save toward`);
      navigate(`/app/goals/${created.id}`, { replace: true });
      return true;
    } catch (err) {
      const message = friendlyError(err);
      setServerError(message);
      toast.error(message);
      return false;
    }
  };

  const handleUpdate = async (values: GoalFormValues): Promise<boolean> => {
    if (!goalId) return false;
    setServerError(null);
    // update_goal does not accept cover_image_url, so we never send it when editing.
    const payload = buildGoalPayload(values, { includeCover: false });
    if (!payload) {
      setServerError('Those goal details did not look right. Please check the form and try again.');
      return false;
    }
    try {
      await updateMutation.mutateAsync({ id: goalId, payload });
      toast.success('Goal updated');
      navigate(`/app/goals/${goalId}`, { replace: true });
      return true;
    } catch (err) {
      const message = friendlyError(err);
      setServerError(message);
      toast.error(message);
      return false;
    }
  };

  const backTo = isEdit && goalId ? `/app/goals/${goalId}` : '/app/goals';
  const backLabel = isEdit ? 'Goal' : 'All goals';

  const backLink = (
    <Link
      to={backTo}
      className="mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {backLabel}
    </Link>
  );

  if (isEdit && detailQuery.isLoading) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit goal" />
        <Card>
          <CardContent className="space-y-4 p-5 sm:p-6">
            <div aria-hidden="true">
              <span role="status" className="sr-only">
                Loading goal…
              </span>
              <Skeleton className="h-12 rounded-md" />
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-12 rounded-md" />
                <Skeleton className="h-12 rounded-md" />
              </div>
              <Skeleton className="mt-4 h-24 rounded-md" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isEdit && detailQuery.isError) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit goal" />
        <GoalErrorPanel
          message={friendlyError(detailQuery.error)}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  if (isEdit && !goal) {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit goal" />
        <EmptyState
          icon={CircleAlert}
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

  if (isEdit && goal && goal.status === 'archived') {
    return (
      <div className="max-w-2xl">
        {backLink}
        <PageHeader title="Edit goal" />
        <Card>
          <CardHeader>
            <CardTitle>This goal is archived</CardTitle>
            <CardDescription>
              Archived goals are kept for your history and cannot be edited. You can still view
              everything saved toward it.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link to={`/app/goals/${goal.id}`} className={buttonVariants({ variant: 'secondary' })}>
              View archived goal
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      {backLink}
      <PageHeader
        title={isEdit ? 'Edit goal' : 'New goal'}
        description={
          isEdit
            ? 'Adjust the name, target, deadline or note. Your contributions stay untouched.'
            : 'Give your goal a name and a target. You can start adding money right after creating it.'
        }
      />

      {serverError && (
        <p
          role="alert"
          className="mb-4 flex items-start gap-1.5 rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger-ink"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Goal details</CardTitle>
          <CardDescription>
            Money you move into a goal stays yours and is set aside from your available balance.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <GoalForm
            key={goal?.id ?? 'new'}
            mode={isEdit ? 'edit' : 'create'}
            goal={goal}
            savedPaise={detail?.balancePaise ?? 0n}
            currency={currency}
            submitting={isEdit ? updateMutation.isPending : createMutation.isPending}
            onSubmit={isEdit ? handleUpdate : handleCreate}
            onCancel={() => navigate(backTo)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
