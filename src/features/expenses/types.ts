/** Shared-expense domain types mirroring SQL (snake_case, as returned by Supabase). */

import type {
  ChargeAllocation,
  ChargeInput,
  ChargeKind,
  ComputeExpenseResult,
  PayerInput,
  SplitSpec,
} from '../../lib/finance/split';

export const EXPENSE_CATEGORIES = [
  'food',
  'groceries',
  'transport',
  'accommodation',
  'activities',
  'shopping',
  'utilities',
  'entertainment',
  'health',
  'education',
  'rent',
  'bills',
  'gifts',
  'general',
  'other',
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const PAYMENT_METHODS = ['upi', 'cash', 'card', 'bank_transfer', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Split methods the app can create and edit. */
export const EDITABLE_SPLIT_METHODS = ['equal', 'custom', 'percentage', 'shares', 'itemized'] as const;
export type ExpenseSplitMethod = (typeof EDITABLE_SPLIT_METHODS)[number];
export type AnySplitMethod = ExpenseSplitMethod;

export type BigIntLike = number | string;
export type ExpenseStatus = 'active' | 'voided';

export interface ExpenseRow {
  id: string;
  space_id: string;
  title: string;
  description: string | null;
  category: ExpenseCategory;
  amount_paise: BigIntLike;
  base_amount_paise: BigIntLike;
  currency: string;
  occurred_at: string;
  payment_method: PaymentMethod;
  split_method: AnySplitMethod;
  status: ExpenseStatus;
  created_by: string;
  version: number;
  receipt_url: string | null;
  receipt_path: string | null;
  original_currency: string | null;
  original_amount_paise: BigIntLike | null;
  fx_rate: number | string | null;
  current_journal_id: string | null;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpensePayer {
  expense_id: string;
  user_id: string;
  amount_paise: BigIntLike;
}

export interface ParticipantBreakdown {
  base_paise?: BigIntLike;
  charges?: Array<{ index: number; amount_paise: BigIntLike }>;
}

export interface ExpenseParticipant {
  expense_id: string;
  user_id: string;
  share_paise: BigIntLike;
  breakdown: ParticipantBreakdown | null;
}

export interface ExpenseItem {
  id: string;
  expense_id: string;
  name: string;
  quantity: number | string;
  amount_paise: BigIntLike;
  position: number;
  split_method: AnySplitMethod;
  split_config: Record<string, unknown>;
}

export interface ExpenseItemParticipant {
  item_id: string;
  user_id: string;
}

export interface ExpenseCharge {
  id: string;
  expense_id: string;
  kind: ChargeKind;
  label: string | null;
  amount_paise: BigIntLike;
  allocation: ChargeAllocation;
  allocation_config: Record<string, string | number> | null;
  position: number;
}

export interface ExpenseComment {
  id: string;
  expense_id: string;
  user_id: string;
  body: string;
  created_at: string;
  edited_at: string | null;
}

export const EXPENSE_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '🙏', '🎉', '😅'] as const;
export type ExpenseReactionEmoji = (typeof EXPENSE_REACTION_EMOJIS)[number];

export interface ExpenseReaction {
  expense_id: string;
  user_id: string;
  emoji: ExpenseReactionEmoji;
  created_at: string;
}

export type ExpenseFlagStatus = 'open' | 'resolved' | 'dismissed';

export interface ExpenseFlag {
  id: string;
  expense_id: string;
  flagged_by: string;
  reason: string;
  status: ExpenseFlagStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution: string | null;
  created_at: string;
}

export interface ExpenseAuditEntry {
  id: number;
  actor_id: string | null;
  space_id: string | null;
  entity_type: string;
  entity_id: string;
  action: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
}

/** An open flag joined with its expense summary, for the "needs attention" surface. */
export interface FlaggedExpense {
  flag: ExpenseFlag;
  expense: Pick<ExpenseRow, 'id' | 'title' | 'amount_paise' | 'currency' | 'status' | 'space_id'>;
}

/** Everything shown on the expense detail page. */
export interface ExpenseDetail {
  expense: ExpenseRow;
  payers: ExpensePayer[];
  participants: ExpenseParticipant[];
  items: ExpenseItem[];
  itemParticipants: ExpenseItemParticipant[];
  charges: ExpenseCharge[];
  comments: ExpenseComment[];
  reactions: ExpenseReaction[];
  flags: ExpenseFlag[];
}

/** One row in the space's expense feed. */
export interface FeedExpense {
  expense: ExpenseRow;
  payers: ExpensePayer[];
  participants: ExpenseParticipant[];
  commentCount: number;
}

/** Wire payload for `create_expense` / `update_expense` (shares are computed server-side). */
export interface ExpensePayload {
  space_id: string;
  title: string;
  description: string | null;
  category: ExpenseCategory;
  occurred_at: string;
  payment_method: PaymentMethod;
  base_amount_paise: string;
  split_method: AnySplitMethod;
  split_config: Record<string, unknown>;
  charges?: Array<{
    kind: ChargeKind;
    label: string;
    amount_paise: string;
    allocation: ChargeAllocation;
    allocation_config: Record<string, string>;
  }>;
  items?: Array<{
    name: string;
    amount_paise: string;
    participant_ids: string[];
    rule:
      | { method: 'equal' }
      | { method: 'custom'; amounts: Record<string, string> };
  }>;
  payers: Array<{ user_id: string; amount_paise: string }>;
  /** Optional FX snapshot (all three or none). */
  original_currency?: string | null;
  original_amount_paise?: string | null;
  fx_rate?: string | null;
  idempotency_key?: string;
}

export interface CreateExpenseResult {
  id: string;
  version: number;
  journal_id?: string;
  total_paise?: BigIntLike;
  /** True when the same idempotency key was retried after the expense was already saved. */
  idempotent_replay?: boolean;
}

export interface UpdateExpenseResult {
  id: string;
  version: number;
  journal_id: string;
  reversal_journal_id: string;
  total_paise: BigIntLike;
}

export interface VoidExpenseResult {
  id: string;
  status: 'voided';
  version: number;
  reversal_journal_id: string;
}

export interface ExpenseCommentInput {
  expenseId: string;
  body: string;
}

export interface VoidExpenseInput {
  expenseId: string;
  reason: string;
  expectedVersion: number;
}

export interface UpdateExpenseInput {
  expenseId: string;
  expectedVersion: number;
  payload: ExpensePayload;
}

export interface SetReceiptResult {
  id: string;
  version: number;
  receipt_path: string | null;
  receipt_url: string | null;
}

export interface ToggleReactionResult {
  expense_id: string;
  user_id: string;
  emoji: ExpenseReactionEmoji;
  active: boolean;
}

export interface RefundExpenseInput {
  expenseId: string;
  amountPaise: string;
  expectedVersion: number;
  note: string;
}

export interface RefundExpenseResult {
  id: string;
  status: 'active' | 'voided';
  version: number;
  refund_paise: BigIntLike;
  total_paise: BigIntLike;
  journal_id?: string;
  reversal_journal_id: string;
}

export interface DuplicateCheckResult {
  duplicate: boolean;
  expense_id?: string;
  title?: string;
  created_at?: string;
}

/** Successful preview from the client split engine. */
export type ExpensePreview = Extract<ComputeExpenseResult, { ok: true }>;

export type { ChargeInput, PayerInput, SplitSpec };
