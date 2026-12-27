/** Personal ledger domain types mirroring SQL (snake_case, as returned by Supabase). */

import type { BigIntLike } from '../spaces/types';

export const TX_TYPES = ['income', 'expense', 'refund'] as const;
export type TxType = (typeof TX_TYPES)[number];

export const TX_TAGS = ['necessary', 'planned', 'unplanned', 'impulse'] as const;
export type TxTag = (typeof TX_TAGS)[number];

export const CATEGORY_KINDS = ['expense', 'income'] as const;
export type CategoryKind = (typeof CATEGORY_KINDS)[number];

export type TxFilterType = 'all' | TxType;
export type PeriodFilter = 'all' | 'this_month' | 'last_month' | 'last_3_months';

export interface PersonalCategoryRow {
  id: string;
  user_id: string | null;
  system_key: string | null;
  kind: CategoryKind;
  name: string;
  icon: string | null;
  color: string | null;
  sort_order: number;
  is_archived: boolean;
  created_at: string;
}

export interface PersonalTransactionRow {
  id: string;
  user_id: string;
  type: TxType;
  amount_paise: BigIntLike;
  category_id: string | null;
  title: string;
  note: string | null;
  tag: TxTag | null;
  occurred_at: string;
  refund_of: string | null;
  idempotency_key: string | null;
  journal_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface WalletBalanceRow {
  user_id: string;
  currency: string;
  balance_paise: BigIntLike;
}

export interface GoalBalanceRow {
  goal_id: string;
  user_id: string;
  currency: string;
  balance_paise: BigIntLike;
}

export interface PersonalCategorySpendRow {
  user_id: string;
  category_id: string | null;
  currency: string;
  month: string;
  spent_paise: BigIntLike;
}

export interface SpaceMemberBalanceRow {
  space_id: string;
  user_id: string;
  net_paise: BigIntLike;
}

export interface SpaceLiteRow {
  id: string;
  name: string;
  currency: string;
  status: 'active' | 'archived';
  type: string;
}

export interface IncomeSourceRow {
  type: TxType | string;
  amount_paise: BigIntLike;
  deleted_at?: string | null;
}

export interface TransactionFilters {
  type: TxFilterType;
  categoryId: string;
  period: PeriodFilter;
  search: string;
}

export const DEFAULT_TRANSACTION_FILTERS: TransactionFilters = {
  type: 'all',
  categoryId: 'all',
  period: 'all',
  search: '',
};

export interface CreatePersonalTransactionResult {
  id: string;
  journal_id: string;
  idempotent_replay: boolean;
}

export interface UpdatePersonalTransactionResult {
  id: string;
  journal_id: string;
  reversal_journal_id: string;
  updated_at: string;
}

export interface DeletePersonalTransactionResult {
  id: string;
  reversal_journal_id: string;
}

export interface RecordOpeningBalanceResult {
  journal_id: string;
  wallet_balance_paise: BigIntLike;
}

export interface MoneyCategorySlice {
  categoryId: string;
  name: string;
  color: string;
  icon: string;
  amountPaise: bigint;
  percent: number;
}

export interface MoneyTrendPoint {
  monthKey: string;
  label: string;
  spentPaise: bigint;
  isCurrent: boolean;
}

export type WhereMoneyKey = 'available' | 'goals' | 'owedBy' | 'owedTo';

export interface WhereMoneySegment {
  key: WhereMoneyKey;
  label: string;
  amountPaise: bigint;
}

export interface SpaceNetSummary {
  spaceId: string;
  name: string;
  currency: string;
  netPaise: bigint;
}

export interface MoneyDashboard {
  currency: string;
  currentMonthKey: string;
  availablePaise: bigint;
  savedInGoalsPaise: bigint;
  moneyInHandPaise: bigint;
  incomeThisMonthPaise: bigint;
  consumptionThisMonthPaise: bigint;
  owedByFriendsPaise: bigint;
  owedToFriendsPaise: bigint;
  netWorthPaise: bigint;
  categorySlices: MoneyCategorySlice[];
  monthlyTrend: MoneyTrendPoint[];
  whereMoney: WhereMoneySegment[];
  spaceNets: SpaceNetSummary[];
  recentTransactions: PersonalTransactionRow[];
  hasOpeningBalance: boolean;
  needsOpeningPrompt: boolean;
}

export interface PersonalTransactionPayload {
  type: TxType;
  amount_paise: string;
  title: string;
  category_id?: string;
  note?: string | null;
  tag?: TxTag | null;
  occurred_at?: string;
  refund_of?: string;
  idempotency_key?: string;
}
