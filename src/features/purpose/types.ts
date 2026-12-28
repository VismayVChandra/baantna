/** Behavioural-finance domain types mirroring SQL (snake_case, as returned by Supabase). */

import type { BigIntLike } from '../spaces/types';

export const WISHLIST_STATUSES = [
  'waiting',
  'ready',
  'postponed',
  'purchased',
  'removed',
] as const;
export type WishlistStatus = (typeof WISHLIST_STATUSES)[number];

export const WISHLIST_PRIORITIES = ['low', 'medium', 'high'] as const;
export type WishlistPriority = (typeof WISHLIST_PRIORITIES)[number];

export interface WishlistItemRow {
  id: string;
  user_id: string;
  name: string;
  estimated_price_paise: BigIntLike | null;
  image_url: string | null;
  priority: WishlistPriority;
  description: string | null;
  purchase_deadline: string | null;
  cooling_off_hours: number;
  cooling_off_until: string | null;
  status: WishlistStatus;
  postpone_count: number;
  ready_notified_at: string | null;
  purchased_at: string | null;
  removed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WishlistItemPayload {
  name: string;
  estimated_price_paise?: string | null;
  description?: string | null;
  priority: WishlistPriority;
  purchase_deadline?: string | null;
  cooling_off_hours: number;
}

export const DECISION_ACTIONS = [
  'spent',
  'redirected_full',
  'redirected_partial',
  'skipped',
] as const;
export type DecisionAction = (typeof DECISION_ACTIONS)[number];

export interface SpendingDecisionRow {
  id: string;
  user_id: string;
  amount_paise: BigIntLike;
  wishlist_item_id: string | null;
  goal_id: string | null;
  action: DecisionAction;
  redirected_paise: BigIntLike;
  avoided_paise: BigIntLike;
  note: string | null;
  created_at: string;
}

export interface SpendingDecisionPayload {
  amount_paise: string;
  action: DecisionAction;
  redirected_paise?: string;
  avoided_paise?: string;
  goal_id?: string;
  wishlist_item_id?: string;
  note?: string | null;
}

export const CHALLENGE_STATUSES = ['active', 'completed', 'abandoned', 'expired'] as const;
export type ChallengeStatus = (typeof CHALLENGE_STATUSES)[number];

export const CHALLENGE_UNITS = ['paise', 'days', 'count'] as const;
export type ChallengeUnit = (typeof CHALLENGE_UNITS)[number];

export interface ChallengeRow {
  id: string;
  user_id: string;
  template_key: string;
  title: string;
  description: string | null;
  target_value: BigIntLike;
  unit: ChallengeUnit;
  goal_id: string | null;
  start_date: string;
  end_date: string;
  status: ChallengeStatus;
  completed_at: string | null;
  created_at: string;
}

export interface ChallengeCheckinRow {
  id: string;
  challenge_id: string;
  user_id: string;
  checkin_date: string;
  value: BigIntLike;
  note: string | null;
  created_at: string;
}

export interface ChallengeWithProgress extends ChallengeRow {
  checkins: ChallengeCheckinRow[];
  progressValue: bigint;
}

export interface CreateChallengePayload {
  template_key: string;
  title: string;
  description?: string | null;
  target_value: string;
  unit: ChallengeUnit;
  goal_id?: string | null;
  start_date: string;
  end_date: string;
}
