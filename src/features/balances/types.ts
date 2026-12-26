/** Settlement domain types mirroring SQL (snake_case, as returned by Supabase). */

import type { BigIntLike } from '../spaces/types';

export const SETTLEMENT_METHODS = ['upi', 'cash', 'card', 'bank_transfer', 'other'] as const;
export type SettlementMethod = (typeof SETTLEMENT_METHODS)[number];

export const SETTLEMENT_STATUSES = [
  'pending',
  'confirmed',
  'disputed',
  'cancelled',
  'reversed',
] as const;
export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];

export type SettlementAction = 'confirmed' | 'disputed' | 'cancelled' | 'reversed';

export interface SettlementRow {
  id: string;
  space_id: string;
  from_user_id: string;
  to_user_id: string;
  amount_paise: BigIntLike;
  currency: string;
  method: SettlementMethod;
  status: SettlementStatus;
  note: string | null;
  reference: string | null;
  idempotency_key: string | null;
  created_by: string;
  journal_id: string | null;
  reversal_journal_id: string | null;
  created_at: string;
  confirmed_at: string | null;
  disputed_at: string | null;
  cancelled_at: string | null;
  reversed_at: string | null;
  reversed_by: string | null;
  reversal_reason: string | null;
}

export interface SettlementConfirmationRow {
  id: string;
  settlement_id: string;
  user_id: string;
  action: SettlementAction;
  comment: string | null;
  created_at: string;
}

export interface SpaceBalanceRow {
  space_id: string;
  user_id: string;
  net_paise: BigIntLike;
}

export interface SpaceBalancesData {
  balances: SpaceBalanceRow[];
  settlements: SettlementRow[];
  confirmations: SettlementConfirmationRow[];
}

export interface RecordSettlementInput {
  toUserId: string;
  amountPaise: bigint;
  method: SettlementMethod;
  note?: string;
  reference?: string;
  idempotencyKey: string;
}

export interface DisputeSettlementInput {
  settlementId: string;
  comment?: string;
}

export interface CancelSettlementInput {
  settlementId: string;
  comment?: string;
}

export interface ReverseSettlementInput {
  settlementId: string;
  reason: string;
}
