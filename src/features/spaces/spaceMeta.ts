import {
  Briefcase,
  Home,
  PartyPopper,
  Plane,
  Shapes,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { InvitationState, MemberRole, SpaceInvitation, SpaceType } from './types';

export interface SpaceTypeMeta {
  label: string;
  plural: string;
  hint: string;
  icon: LucideIcon;
  /** Soft tile colours for badges and list rows. */
  tile: string;
}

export const SPACE_TYPE_META: Record<SpaceType, SpaceTypeMeta> = {
  trip: {
    label: 'Trip',
    plural: 'Trip',
    hint: 'Travel, stay, food and a shared budget',
    icon: Plane,
    tile: 'bg-info-soft text-info-ink',
  },
  friends: {
    label: 'Friends',
    plural: 'Friends',
    hint: 'Dinners, outings and everyday splits',
    icon: Users,
    tile: 'bg-teal-soft text-link',
  },
  outing: {
    label: 'Outing',
    plural: 'Outing',
    hint: 'One day out, one shared tab',
    icon: PartyPopper,
    tile: 'bg-primary-soft text-primary-strong',
  },
  hostel: {
    label: 'Hostel / flat',
    plural: 'Home',
    hint: 'Rent, groceries, utilities and chores',
    icon: Home,
    tile: 'bg-warning-soft text-warning-ink',
  },
  project: {
    label: 'Project',
    plural: 'Project',
    hint: 'Team spends for a build, event or club',
    icon: Briefcase,
    tile: 'bg-success-soft text-success-ink',
  },
  custom: {
    label: 'Custom',
    plural: 'Space',
    hint: 'Anything else you want to share',
    icon: Shapes,
    tile: 'bg-surface-2 text-ink-muted',
  },
};

export const SPACE_TYPE_ORDER: SpaceType[] = ['friends', 'trip', 'outing', 'hostel', 'project', 'custom'];

export function spaceTypeMeta(type: string): SpaceTypeMeta {
  return SPACE_TYPE_META[type as SpaceType] ?? SPACE_TYPE_META.custom;
}

export const ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
};

export const ROLE_BADGE: Record<MemberRole, string> = {
  owner: 'bg-primary-soft text-primary-strong',
  admin: 'bg-teal-soft text-link',
  member: 'bg-surface-2 text-ink-muted',
};

export const ROLE_HINT: Record<MemberRole, string> = {
  owner: 'Full control — members, invites, settings and archiving.',
  admin: 'Can invite people, edit space details and remove members.',
  member: 'Can view the space, add expenses and settle up.',
};

/** Currency choices offered when creating or editing a space. */
export const CURRENCY_LABELS: Record<string, string> = {
  INR: 'INR — Indian Rupee (₹)',
  USD: 'USD — US Dollar ($)',
  EUR: 'EUR — Euro (€)',
  GBP: 'GBP — British Pound (£)',
  AED: 'AED — UAE Dirham',
  SGD: 'SGD — Singapore Dollar',
  AUD: 'AUD — Australian Dollar',
  CAD: 'CAD — Canadian Dollar',
  JPY: 'JPY — Japanese Yen',
  CHF: 'CHF — Swiss Franc',
  NPR: 'NPR — Nepalese Rupee',
  LKR: 'LKR — Sri Lankan Rupee',
  BDT: 'BDT — Bangladeshi Taka',
};

export function currencyLabel(code: string): string {
  return CURRENCY_LABELS[code] ?? code;
}

/** Status of an invitation at a point in time. Mirrors join_space_internal checks. */
export function invitationState(inv: SpaceInvitation, now: number = Date.now()): InvitationState {
  if (inv.revoked_at) return 'revoked';
  if (new Date(inv.expires_at).getTime() <= now) return 'expired';
  if (inv.max_uses !== null && inv.used_count >= inv.max_uses) return 'exhausted';
  return 'active';
}

export const INVITATION_STATE_LABEL: Record<InvitationState, string> = {
  active: 'Active',
  expired: 'Expired',
  revoked: 'Revoked',
  exhausted: 'Used up',
};

export const INVITATION_STATE_BADGE: Record<InvitationState, string> = {
  active: 'bg-success-soft text-success-ink',
  expired: 'bg-surface-2 text-ink-muted',
  revoked: 'bg-surface-2 text-ink-muted',
  exhausted: 'bg-warning-soft text-warning-ink',
};

export function inviteLink(token: string, base: string): string {
  return `${base.replace(/\/+$/, '')}/join/${token}`;
}

export function inviteCodeLink(code: string, base: string): string {
  return `${base.replace(/\/+$/, '')}/join/code/${code}`;
}
