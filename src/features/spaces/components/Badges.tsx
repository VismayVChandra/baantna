import { cn } from '../../../lib/utils';
import {
  INVITATION_STATE_BADGE,
  INVITATION_STATE_LABEL,
  ROLE_BADGE,
  ROLE_LABEL,
  spaceTypeMeta,
} from '../spaceMeta';
import type { InvitationState, MemberRole } from '../types';

export function SpaceTypeBadge({ type, className }: { type: string; className?: string }) {
  const meta = spaceTypeMeta(type);
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
        meta.tile,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {meta.label}
    </span>
  );
}

export function RoleBadge({ role, className }: { role: MemberRole; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold',
        ROLE_BADGE[role],
        className,
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  );
}

export function InvitationStatePill({ state }: { state: InvitationState }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold',
        INVITATION_STATE_BADGE[state],
      )}
    >
      {INVITATION_STATE_LABEL[state]}
    </span>
  );
}
