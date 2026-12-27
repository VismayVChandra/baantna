/** Shared-space domain types mirroring SQL (snake_case, as returned by Supabase). */

export const SPACE_TYPES = ['friends', 'trip', 'outing', 'hostel', 'project', 'custom'] as const;
export type SpaceType = (typeof SPACE_TYPES)[number];

export const MEMBER_ROLES = ['owner', 'admin', 'member'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export type MemberStatus = 'active' | 'left' | 'removed';
export type SpaceStatus = 'active' | 'archived';
export type InvitationState = 'active' | 'expired' | 'revoked' | 'exhausted';

/** BIGINT columns arrive as JSON numbers (occasionally strings). Normalise via BigInt. */
export type BigIntLike = number | string;

export interface TripDetails {
  space_id: string;
  destination: string | null;
  start_date: string | null;
  end_date: string | null;
  budget_paise: BigIntLike | null;
}

export interface SpaceRow {
  id: string;
  name: string;
  type: SpaceType;
  description: string | null;
  cover_image_url: string | null;
  currency: string;
  status: SpaceStatus;
  created_by: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpaceSummary {
  space_id: string;
  active_member_count: number;
  total_spent_paise: BigIntLike;
  expense_count: number;
  last_expense_at: string | null;
}

/** A space as shown on the spaces list: row + summary + trip details + the viewer's role. */
export interface SpaceListItem {
  space: SpaceRow;
  summary: SpaceSummary | null;
  trip: TripDetails | null;
  myRole: MemberRole | null;
}

export interface SpaceDetail {
  space: SpaceRow;
  summary: SpaceSummary | null;
  trip: TripDetails | null;
  /** Role of the signed-in user for this space. */
  myRole: MemberRole | null;
}

export interface SpaceMemberProfile {
  space_id: string;
  user_id: string;
  display_name: string;
  avatar_url: string | null;
  role: MemberRole;
  status: MemberStatus;
}

export interface SpaceInvitation {
  id: string;
  space_id: string;
  code: string;
  token: string;
  created_by: string;
  expires_at: string;
  max_uses: number | null;
  used_count: number;
  revoked_at: string | null;
  created_at: string;
}

export interface JoinSpaceResult {
  space_id: string;
  already_member?: boolean;
  member_id?: string;
}

/** Payload for `create_space` / `update_space` trip details (keys omitted are left untouched). */
export interface TripDetailsInput {
  destination?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  budget_paise?: string | null;
}

export interface SpaceInput {
  name: string;
  type: SpaceType;
  description: string | null;
  /** Public cover URL, or an empty string to clear / omit. */
  cover_image_url: string;
  currency: string;
  trip: TripDetailsInput | null;
}

export interface InvitationInput {
  expiresInDays: number;
  maxUses: number | null;
  revokeExisting: boolean;
}
