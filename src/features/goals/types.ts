/** Savings goal domain types mirroring SQL (snake_case, as returned by Supabase). */

import type { BigIntLike } from '../spaces/types';

export const GOAL_STATUSES = ['active', 'completed', 'archived'] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

export const CONTRIBUTION_KINDS = [
  'manual',
  'redirect',
  'challenge',
  'withdrawal',
  'adjustment',
] as const;
export type ContributionKind = (typeof CONTRIBUTION_KINDS)[number];

export interface SavingsGoalRow {
  id: string;
  user_id: string;
  name: string;
  target_paise: BigIntLike;
  deadline: string | null;
  cover_image_url: string | null;
  description: string | null;
  status: GoalStatus;
  completed_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoalContributionRow {
  id: string;
  goal_id: string;
  user_id: string;
  amount_paise: BigIntLike;
  kind: ContributionKind;
  spending_decision_id: string | null;
  occurred_at: string;
  note: string | null;
  journal_id: string;
  created_at: string;
}

export interface GoalWithBalance {
  goal: SavingsGoalRow;
  balancePaise: bigint;
}

export interface GoalDetailData {
  goal: SavingsGoalRow;
  balancePaise: bigint;
  contributions: GoalContributionRow[];
  walletBalancePaise: bigint;
}

export interface GoalPayload {
  name: string;
  target_paise: string;
  deadline?: string | null;
  description?: string | null;
  cover_image_url?: string | null;
}

export interface ContributeToGoalResult {
  contribution_id: string;
  journal_id: string;
  goal_id: string;
  balance_paise: BigIntLike;
  target_paise?: BigIntLike;
  status?: GoalStatus;
  idempotent_replay: boolean;
}

export interface WithdrawFromGoalResult {
  contribution_id: string;
  journal_id: string;
  goal_id: string;
  balance_paise: BigIntLike;
  status?: GoalStatus;
  idempotent_replay: boolean;
}

export interface DeleteGoalResult {
  id: string;
  deleted: boolean;
}

export type GoalDeadlineTone = 'neutral' | 'warning' | 'danger' | 'success' | 'muted';

export interface GoalDeadlineChip {
  label: string;
  tone: GoalDeadlineTone;
}
