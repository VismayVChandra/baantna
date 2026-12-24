import { ArrowRight, CircleAlert, Crown, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Skeleton } from '../../../components/ui/Skeleton';
import { friendlyError } from '../../../lib/errors';
import {
  useRemoveMember,
  useSetMemberRole,
  useSpaceMembers,
  useTransferOwnership,
} from '../queries';
import type { MemberRole, SpaceMemberProfile } from '../types';
import { RoleBadge } from './Badges';

export interface MembersCardProps {
  spaceId: string;
  spaceName: string;
  currentUserId: string;
  myRole: MemberRole | null;
  /** Owners/admins get role, removal and ownership controls when true. */
  manage?: boolean;
}

export function MembersCard({
  spaceId,
  spaceName,
  currentUserId,
  myRole,
  manage = false,
}: MembersCardProps) {
  const { data: members = [], isLoading, isError, error, refetch } = useSpaceMembers(spaceId);
  const removeMember = useRemoveMember(spaceId);
  const setRole = useSetMemberRole(spaceId);
  const transfer = useTransferOwnership(spaceId);

  const [removing, setRemoving] = useState<SpaceMemberProfile | null>(null);
  const [transferTo, setTransferTo] = useState<SpaceMemberProfile | null>(null);

  const activeMembers = members.filter((member) => member.status === 'active');
  const pastMembers = members.filter((member) => member.status !== 'active');
  const isOwner = myRole === 'owner';
  const canManage = manage && (isOwner || myRole === 'admin');

  const handleToggleRole = async (member: SpaceMemberProfile, nextRole: 'admin' | 'member') => {
    try {
      await setRole.mutateAsync({ userId: member.user_id, role: nextRole });
      toast.success(
        nextRole === 'admin'
          ? `${member.display_name} is now an admin`
          : `${member.display_name} is now a member`,
      );
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handleRemove = async () => {
    if (!removing) return;
    try {
      await removeMember.mutateAsync(removing.user_id);
      toast.success(`${removing.display_name} was removed from ${spaceName}`);
      setRemoving(null);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const handleTransfer = async () => {
    if (!transferTo) return;
    try {
      await transfer.mutateAsync(transferTo.user_id);
      toast.success(`${transferTo.display_name} is now the owner of ${spaceName}`);
      setTransferTo(null);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  return (
    <Card>
      <CardHeader className="flex items-start justify-between gap-3">
        <div>
          <CardTitle>Members</CardTitle>
          <CardDescription>
            People who share this space. Roles decide who can invite others and manage it.
          </CardDescription>
        </div>
        {!isLoading && !isError && (
          <span className="shrink-0 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-semibold text-ink-muted">
            {activeMembers.length} active
          </span>
        )}
      </CardHeader>

      <div>
        {isLoading ? (
          <div aria-hidden="true">
            <span role="status" className="sr-only">
              Loading members…
            </span>
            <ul className="divide-y divide-border">
              {Array.from({ length: 3 }, (_, index) => (
                <li key={index} className="flex items-center gap-3 px-5 py-4 sm:px-6">
                  <Skeleton className="h-10 w-10 rounded-full" />
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="ml-auto h-6 w-16 rounded-full" />
                </li>
              ))}
            </ul>
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="mx-5 my-4 flex flex-col items-start gap-3 rounded-md border border-danger/25 bg-danger-soft px-4 py-3.5 text-sm text-danger-ink sm:mx-6 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2.5">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {friendlyError(error)}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : activeMembers.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-ink-muted sm:px-6 sm:pb-6">
            No active members could be found for this space.
          </p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {activeMembers.map((member) => {
              const isSelf = member.user_id === currentUserId;
              const rolePending = setRole.isPending && setRole.variables?.userId === member.user_id;
              const canChangeRole = canManage && isOwner && !isSelf && member.role !== 'owner';
              const canRemove = canManage && !isSelf && member.role !== 'owner';

              return (
                <li key={member.user_id} className="flex flex-col gap-3 px-5 py-4 sm:px-6">
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={member.display_name}
                      src={member.avatar_url}
                      seed={member.user_id}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold text-ink">
                        <span className="truncate">{member.display_name}</span>
                        {isSelf && (
                          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                            You
                          </span>
                        )}
                      </p>
                    </div>
                    <RoleBadge role={member.role} />
                  </div>

                  {(canChangeRole || canRemove) && (
                    <div className="flex flex-wrap gap-2 sm:pl-[3.25rem]">
                      {canChangeRole && (
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={rolePending}
                          onClick={() =>
                            void handleToggleRole(
                              member,
                              member.role === 'admin' ? 'member' : 'admin',
                            )
                          }
                        >
                          {member.role === 'admin' ? 'Make member' : 'Make admin'}
                        </Button>
                      )}
                      {canChangeRole && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={rolePending}
                          onClick={() => setTransferTo(member)}
                        >
                          <Crown className="h-4 w-4" aria-hidden="true" />
                          Make owner
                        </Button>
                      )}
                      {canRemove && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger-ink hover:bg-danger-soft"
                          disabled={rolePending}
                          onClick={() => setRemoving(member)}
                        >
                          <UserMinus className="h-4 w-4" aria-hidden="true" />
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {pastMembers.length > 0 && (
          <div className="border-t border-border px-5 py-4 sm:px-6">
            <details>
              <summary className="cursor-pointer rounded-sm text-sm font-medium text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal">
                Past members ({pastMembers.length})
              </summary>
              <ul className="mt-3 space-y-2.5">
                {pastMembers.map((member) => (
                  <li key={member.user_id} className="flex items-center gap-3">
                    <Avatar
                      name={member.display_name}
                      src={member.avatar_url}
                      seed={member.user_id}
                      size="sm"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm text-ink-muted">
                      {member.display_name}
                    </span>
                    <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-ink-muted">
                      {member.status === 'left' ? 'Left' : 'Removed'}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          </div>
        )}

        {!manage && (isOwner || myRole === 'admin') && (
          <div className="border-t border-border px-5 py-3.5 sm:px-6">
            <Link
              to={`/app/spaces/${spaceId}/settings`}
              className="inline-flex items-center gap-1.5 rounded-sm text-sm font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
            >
              Manage roles and removal in space settings
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title="Remove this member?"
        description={removing ? `Remove ${removing.display_name} from ${spaceName}?` : ''}
        confirmLabel="Remove member"
        tone="danger"
        loading={removeMember.isPending}
        onConfirm={() => void handleRemove()}
      >
        <p className="mt-3 text-sm leading-relaxed text-ink-muted">
          Their past expenses stay in the history. A member can only be removed once their balance in
          this space is settled (zero).
        </p>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(transferTo)}
        onClose={() => setTransferTo(null)}
        title={`Make ${transferTo?.display_name ?? 'this member'} the owner?`}
        description="The owner has full control — invites, roles, archiving and removing members."
        confirmLabel="Make owner"
        tone="primary"
        loading={transfer.isPending}
        onConfirm={() => void handleTransfer()}
      >
        <p className="mt-3 text-sm leading-relaxed text-ink-muted">
          You&apos;ll stay on as an admin. The new owner can transfer it back later.
        </p>
      </ConfirmDialog>
    </Card>
  );
}
