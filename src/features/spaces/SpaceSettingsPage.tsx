import { Archive, ArrowLeft, LogOut } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { InvitationsCard } from './components/InvitationsCard';
import { MembersCard } from './components/MembersCard';
import { SpaceForm } from './components/SpaceForm';
import { useLeaveSpace, useSetSpaceArchived, useSpace, useUpdateSpace } from './queries';
import {
  buildSpaceInput,
  spaceFormDefaults,
  type SpaceFormValues,
} from './spaceSchemas';

const BACK_LINK_CLASS =
  'mb-3 inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal';

export default function SpaceSettingsPage() {
  const { spaceId } = useParams<{ spaceId: string }>();
  const id = spaceId ?? '';
  const { user } = useAuth();
  const navigate = useNavigate();

  const spaceQuery = useSpace(spaceId, user?.id);
  const updateSpace = useUpdateSpace(id);
  const setArchived = useSetSpaceArchived(id);
  const leaveSpace = useLeaveSpace(id);

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);

  if (!user || !spaceId) return null;

  if (spaceQuery.isLoading) {
    return (
      <div aria-hidden="true">
        <span role="status" className="sr-only">
          Loading space settings…
        </span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-4 h-8 w-56" />
        <Skeleton className="mt-3 h-4 w-full max-w-md" />
        <Skeleton className="mt-8 h-80 rounded-lg" />
        <Skeleton className="mt-6 h-52 rounded-lg" />
      </div>
    );
  }

  if (spaceQuery.isError) {
    return (
      <>
        <PageHeader title="We couldn't open this space" description={friendlyError(spaceQuery.error)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void spaceQuery.refetch()}>Try again</Button>
          <Link to="/app/spaces" className={buttonVariants({ variant: 'secondary' })}>
            Back to spaces
          </Link>
        </div>
      </>
    );
  }

  const detail = spaceQuery.data;
  if (!detail) {
    return (
      <>
        <PageHeader
          title="Space not found"
          description="It may have been removed, or your invite hasn't been accepted yet."
        />
        <Link to="/app/spaces" className={buttonVariants({})}>
          Back to spaces
        </Link>
      </>
    );
  }

  const { space, summary, trip, myRole } = detail;

  if (!myRole) {
    return (
      <>
        <Link to="/app/spaces" className={BACK_LINK_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          All spaces
        </Link>
        <PageHeader title={space.name} description="You're not an active member of this space." />
        <div className="max-w-xl rounded-lg border border-border bg-surface p-6 shadow-card">
          <p className="text-sm leading-relaxed text-ink-muted">
            Only active members can manage this space. Ask an owner or admin for a fresh invite if
            you&apos;d like to rejoin.
          </p>
          <Link to="/app/spaces" className={buttonVariants({ className: 'mt-5' })}>
            Back to spaces
          </Link>
        </div>
      </>
    );
  }

  const isOwner = myRole === 'owner';
  const isManager = isOwner || myRole === 'admin';
  const isArchived = space.status === 'archived';
  const currencyLocked = Boolean(summary && summary.expense_count > 0);
  const defaults = spaceFormDefaults({
    name: space.name,
    type: space.type,
    currency: space.currency,
    description: space.description,
    cover_image_url: space.cover_image_url,
    trip,
  });

  const handleUpdate = async (values: SpaceFormValues): Promise<boolean> => {
    try {
      await updateSpace.mutateAsync(buildSpaceInput(values));
      toast.success('Space details saved');
      return true;
    } catch (err) {
      toast.error(friendlyError(err));
      return false;
    }
  };

  const handleArchive = async () => {
    try {
      await setArchived.mutateAsync(true);
      toast.success(`${space.name} was archived`);
      setArchiveOpen(false);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handleRestore = async () => {
    try {
      await setArchived.mutateAsync(false);
      toast.success(`${space.name} is active again`);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handleLeave = async () => {
    try {
      await leaveSpace.mutateAsync();
      toast.success(`You left ${space.name}`);
      setLeaveOpen(false);
      navigate('/app/spaces');
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  return (
    <>
      <Link to={`/app/spaces/${space.id}`} className={BACK_LINK_CLASS}>
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to {space.name}
      </Link>

      <PageHeader
        eyebrow={space.name}
        title="Space settings"
        description="Edit details, manage members and invites, and archive the space when you're done."
      />

      <div className="max-w-3xl space-y-6">
        {isArchived && (
          <div
            role="status"
            className="flex flex-col gap-3 rounded-lg border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm text-warning-ink sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2.5">
              <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              This space is archived. Details and invites are read-only until it&apos;s restored.
            </span>
            {isOwner ? (
              <Button
                variant="secondary"
                size="sm"
                loading={setArchived.isPending}
                onClick={() => void handleRestore()}
                className="shrink-0"
              >
                Restore space
              </Button>
            ) : (
              <span className="shrink-0 text-xs">Ask the owner to restore it.</span>
            )}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Space details</CardTitle>
            <CardDescription>
              {isManager
                ? 'Name, currency, description and trip details. Everyone in the space sees these.'
                : 'Only owners and admins can change these details.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SpaceForm
              mode="edit"
              spaceId={space.id}
              defaultValues={defaults}
              currencyLocked={currencyLocked}
              currencyLockedHint="Currency can't change once this space has any financial activity."
              disabled={!isManager || isArchived}
              submitLabel="Save changes"
              onSubmit={handleUpdate}
            />
          </CardContent>
        </Card>

        <MembersCard
          spaceId={space.id}
          spaceName={space.name}
          currentUserId={user.id}
          myRole={myRole}
          manage
        />

        {isManager && (
          <InvitationsCard spaceId={space.id} spaceName={space.name} archived={isArchived} />
        )}

        {isOwner && (
          <Card>
            <CardHeader>
              <CardTitle>{isArchived ? 'Restore space' : 'Archive space'}</CardTitle>
              <CardDescription>
                {isArchived
                  ? 'Bring this space back to active so people can add expenses and invites again.'
                  : 'Pause changes for everyone without deleting any history.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isArchived ? (
                <>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    This space is read-only right now. Restoring it makes it active again for every
                    member — nothing was changed or removed while it was archived.
                  </p>
                  <Button
                    className="mt-4"
                    loading={setArchived.isPending}
                    onClick={() => void handleRestore()}
                  >
                    Restore space
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Archiving pauses changes for everyone in {space.name}. Existing expenses, balances
                    and history stay exactly as they are, and you can restore the space any time.
                  </p>
                  <Button variant="danger" className="mt-4" onClick={() => setArchiveOpen(true)}>
                    <Archive className="h-4 w-4" aria-hidden="true" />
                    Archive space
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {!isOwner ? (
          <Card>
            <CardHeader>
              <CardTitle>Leave space</CardTitle>
              <CardDescription>Leaving removes this space from your list.</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm leading-relaxed text-ink-muted">
                Your past expenses stay in the history for everyone. You can only leave once your
                balance in {space.name} is settled (zero). After leaving, you&apos;d need a fresh invite
                to rejoin.
              </p>
              <Button variant="danger" className="mt-4" onClick={() => setLeaveOpen(true)}>
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Leave space
              </Button>
            </CardContent>
          </Card>
        ) : (
          <p className="px-1 text-xs leading-relaxed text-ink-muted">
            You&apos;re the owner of {space.name}, so you can&apos;t leave it. Make someone else the
            owner from the Members section first — you&apos;ll stay on as an admin.
          </p>
        )}
      </div>

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title={`Archive ${space.name}?`}
        description="Archiving pauses changes for everyone in this space."
        confirmLabel="Archive space"
        tone="danger"
        loading={setArchived.isPending}
        onConfirm={() => void handleArchive()}
      >
        <p className="mt-3 text-sm leading-relaxed text-ink-muted">
          Existing expenses, balances and history stay readable and exactly as they are. You can
          restore the space any time.
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title={`Leave ${space.name}?`}
        description="This space will disappear from your list and you'll stop seeing new expenses."
        confirmLabel="Leave space"
        tone="danger"
        loading={leaveSpace.isPending}
        onConfirm={() => void handleLeave()}
      >
        <p className="mt-3 text-sm leading-relaxed text-ink-muted">
          Your past expenses stay in the history. Leaving only works once your balance in this space
          is settled (zero) — settle up first if you still owe or are owed.
        </p>
      </ConfirmDialog>
    </>
  );
}
