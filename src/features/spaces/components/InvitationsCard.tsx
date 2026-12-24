import { Check, CircleAlert, Copy, Plus, Ticket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '../../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../components/ui/Card';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { Skeleton } from '../../../components/ui/Skeleton';
import { copyToClipboard } from '../../../lib/clipboard';
import { friendlyError } from '../../../lib/errors';
import { appUrl } from '../../../lib/supabase';
import { cn } from '../../../lib/utils';
import { describeInviteExpiry } from '../format';
import { useRevokeInvitation, useSpaceInvitations } from '../queries';
import {
  INVITATION_STATE_BADGE,
  INVITATION_STATE_LABEL,
  inviteLink,
  invitationState,
} from '../spaceMeta';
import type { SpaceInvitation } from '../types';
import { InviteSheet } from './InviteSheet';

export function InvitationsCard({
  spaceId,
  spaceName,
  archived = false,
}: {
  spaceId: string;
  spaceName: string;
  archived?: boolean;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [revoking, setRevoking] = useState<SpaceInvitation | null>(null);
  const [copied, setCopied] = useState<{ id: string; kind: 'link' | 'code' } | null>(null);

  const { data: invitations = [], isLoading, isError, error, refetch } = useSpaceInvitations(spaceId);
  const revoke = useRevokeInvitation(spaceId);

  const base = appUrl() || (typeof window !== 'undefined' ? window.location.origin : '');

  // Re-read the clock periodically so invites flip to "Expired" without a manual reload.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const active: SpaceInvitation[] = [];
  const inactive: SpaceInvitation[] = [];
  for (const inv of invitations) {
    if (invitationState(inv, now) === 'active') active.push(inv);
    else inactive.push(inv);
  }

  const handleCopy = async (inv: SpaceInvitation, kind: 'link' | 'code') => {
    const text = kind === 'link' ? inviteLink(inv.token, base) : inv.code;
    const ok = await copyToClipboard(text);
    if (!ok) {
      toast.error('Could not copy automatically — select the text and copy it.');
      return;
    }
    setCopied({ id: inv.id, kind });
    toast.success(kind === 'link' ? 'Invite link copied' : 'Invite code copied');
  };

  const handleRevoke = async () => {
    if (!revoking) return;
    try {
      await revoke.mutateAsync(revoking.id);
      toast.success('Invite revoked');
      setRevoking(null);
    } catch (err) {
      toast.error(friendlyError(err));
    }
  };

  const renderRow = (inv: SpaceInvitation, isActive: boolean) => {
    const link = inviteLink(inv.token, base);
    const state = invitationState(inv, now);
    const usesLabel =
      inv.max_uses === null
        ? `${inv.used_count} ${inv.used_count === 1 ? 'use' : 'uses'} · no limit`
        : `${inv.used_count} of ${inv.max_uses} ${inv.max_uses === 1 ? 'use' : 'uses'}`;

    return (
      <li key={inv.id} className={cn('rounded-md border border-border p-4', isActive ? 'bg-surface' : 'bg-surface-2/40')}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="inline-flex items-center gap-1.5 font-mono text-base font-bold tracking-[0.18em] text-ink">
            <Ticket className="h-4 w-4 text-ink-muted" aria-hidden="true" />
            {inv.code}
          </span>
          <span
            className={cn(
              'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold',
              INVITATION_STATE_BADGE[state],
            )}
          >
            {INVITATION_STATE_LABEL[state]}
          </span>
          <span className="text-xs text-ink-muted">{describeInviteExpiry(inv.expires_at, now)}</span>
          <span className="text-xs text-ink-muted">· {usesLabel}</span>
        </div>

        {isActive && (
          <>
            <p
              className="mt-3 truncate rounded-md bg-surface-2 px-3 py-2 font-mono text-xs text-ink-muted"
              title={link}
            >
              {link}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void handleCopy(inv, 'link')}>
                {copied?.id === inv.id && copied.kind === 'link' ? (
                  <Check className="h-4 w-4 text-success-ink" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                Copy link
              </Button>
              <Button variant="secondary" size="sm" onClick={() => void handleCopy(inv, 'code')}>
                {copied?.id === inv.id && copied.kind === 'code' ? (
                  <Check className="h-4 w-4 text-success-ink" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                Copy code
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-danger-ink hover:bg-danger-soft"
                onClick={() => setRevoking(inv)}
              >
                Revoke
              </Button>
            </div>
          </>
        )}
      </li>
    );
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Invites</CardTitle>
          <CardDescription>
            Share a link or 8-character code. Anyone who uses it joins as a member.
          </CardDescription>
        </div>
        <Button
          size="sm"
          onClick={() => setInviteOpen(true)}
          disabled={archived}
          className="shrink-0 self-start"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New invite
        </Button>
      </CardHeader>
      <CardContent>
        {archived && (
          <p className="mb-4 rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-ink">
            This space is archived, so new invites can&apos;t be created and existing ones can&apos;t be
            used until it&apos;s restored.
          </p>
        )}

        {isLoading ? (
          <div className="space-y-3" aria-hidden="true">
            <span role="status" className="sr-only">
              Loading invites…
            </span>
            <Skeleton className="h-28 rounded-md" />
            <Skeleton className="h-28 rounded-md" />
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-md border border-danger/25 bg-danger-soft px-4 py-3.5 text-sm text-danger-ink sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2.5">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {friendlyError(error)}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : invitations.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-surface-2/40 px-5 py-8 text-center">
            <p className="text-sm font-semibold text-ink">No invites yet</p>
            <p className="mx-auto mt-1 max-w-sm text-sm leading-relaxed text-ink-muted">
              Create an invite and share it with the people you split with. They can join with the link
              or the code.
            </p>
            <Button size="sm" className="mt-4" onClick={() => setInviteOpen(true)} disabled={archived}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Create an invite
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            {active.length > 0 && (
              <ul className="space-y-3">{active.map((inv) => renderRow(inv, true))}</ul>
            )}
            {active.length === 0 && (
              <p className="rounded-md bg-surface-2/60 px-4 py-3 text-sm text-ink-muted">
                No active invites right now. Create a new one to invite more people.
              </p>
            )}
            {inactive.length > 0 && (
              <div>
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
                  Past invites
                </h3>
                <ul className="space-y-2.5">{inactive.map((inv) => renderRow(inv, false))}</ul>
              </div>
            )}
          </div>
        )}
      </CardContent>

      <InviteSheet
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        spaceId={spaceId}
        spaceName={spaceName}
        activeInviteCount={active.length}
      />

      <ConfirmDialog
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        title="Revoke this invite?"
        description={
          revoking
            ? `Code ${revoking.code} and its link will stop working straight away. People who already joined stay in the space.`
            : ''
        }
        confirmLabel="Revoke invite"
        tone="danger"
        loading={revoke.isPending}
        onConfirm={() => void handleRevoke()}
      />
    </Card>
  );
}
