import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { requireSupabase, supabase } from '../../lib/supabase';
import {
  monthKey,
  normalizeTimestamp,
  periodBounds,
  shiftMonthKey,
  toPaise,
  utcMonthBounds,
} from './format';
import type {
  CreatePersonalTransactionResult,
  DeletePersonalTransactionResult,
  GoalBalanceRow,
  IncomeSourceRow,
  MoneyDashboard,
  PersonalCategoryRow,
  PersonalCategorySpendRow,
  PersonalTransactionPayload,
  PersonalTransactionRow,
  RecordOpeningBalanceResult,
  SpaceLiteRow,
  SpaceMemberBalanceRow,
  TransactionFilters,
  UpdatePersonalTransactionResult,
  WalletBalanceRow,
} from './types';
import { deriveMoneyDashboard } from './derive';

export const moneyKeys = {
  all: ['money'] as const,
  overview: (userId: string, currency: string, currentMonthKey: string) =>
    ['money', 'overview', userId, currency, currentMonthKey] as const,
  categories: (userId: string) => ['money', 'categories', userId] as const,
  transactions: (userId: string, filterKey: string, limit: number) =>
    ['money', 'transactions', userId, filterKey, limit] as const,
  transaction: (userId: string, transactionId: string) =>
    ['money', 'transaction', userId, transactionId] as const,
};

/** Invalidate every My Money + Goals view; wallet changes move goal contribution limits too. */
export function invalidateMoneyAndGoals(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: moneyKeys.all });
  void queryClient.invalidateQueries({ queryKey: ['goals'] });
  // Spending decisions, wishlist and challenges read wallet/goal figures too.
  void queryClient.invalidateQueries({ queryKey: ['purpose'] });
  void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
  void queryClient.invalidateQueries({ queryKey: ['challenges'] });
}

const TRANSACTION_COLUMNS =
  'id, user_id, type, amount_paise, category_id, title, note, tag, occurred_at, refund_of, idempotency_key, journal_id, created_at, updated_at, deleted_at';

const CATEGORY_COLUMNS =
  'id, user_id, system_key, kind, name, icon, color, sort_order, is_archived, created_at';

const GOAL_BALANCE_COLUMNS = 'goal_id, user_id, currency, balance_paise';
const SPACE_BALANCE_COLUMNS = 'space_id, user_id, net_paise';

/** All visible categories (system defaults + the user's own), ordered for pickers and lists. */
export function usePersonalCategories(userId: string | undefined) {
  return useQuery({
    queryKey: moneyKeys.categories(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<PersonalCategoryRow[]> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('personal_categories')
        .select(CATEGORY_COLUMNS)
        .order('kind', { ascending: true })
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as PersonalCategoryRow[];
    },
  });
}

export interface MoneyOverviewData {
  dashboard: MoneyDashboard;
  categories: PersonalCategoryRow[];
}

/**
 * Aggregates the wallet, goal balances, personal consumption view, space nets, current-month
 * income and recent transactions for the My Money dashboard, then derives every figure client-side.
 */
export function useMoneyOverview(
  userId: string | undefined,
  currency: string,
  locale?: string,
) {
  const currentMonth = monthKey();
  return useQuery({
    queryKey: moneyKeys.overview(userId ?? 'anonymous', currency, currentMonth),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<MoneyOverviewData> => {
      const client = requireSupabase();
      const uid = userId as string;
      const { startIso, endIso } = utcMonthBounds(currentMonth);
      const earliestMonth = shiftMonthKey(currentMonth, -5);

      const [
        walletRes,
        goalsRes,
        spendRes,
        spaceBalancesRes,
        spacesRes,
        incomeRes,
        recentRes,
        openingRes,
        categoriesRes,
      ] = await Promise.all([
        client
          .from('wallet_balances')
          .select('user_id, currency, balance_paise')
          .eq('user_id', uid)
          .eq('currency', currency)
          .maybeSingle(),
        client
          .from('goal_balances')
          .select(GOAL_BALANCE_COLUMNS)
          .eq('user_id', uid)
          .eq('currency', currency),
        client
          .from('personal_category_spend')
          .select('user_id, category_id, currency, month, spent_paise')
          .eq('user_id', uid)
          .eq('currency', currency)
          .gte('month', earliestMonth),
        client.from('space_member_balances').select(SPACE_BALANCE_COLUMNS).eq('user_id', uid),
        client.from('spaces').select('id, name, currency, status, type'),
        client
          .from('personal_transactions')
          .select('type, amount_paise, deleted_at')
          .eq('user_id', uid)
          .eq('type', 'income')
          .is('deleted_at', null)
          .gte('occurred_at', startIso)
          .lt('occurred_at', endIso),
        client
          .from('personal_transactions')
          .select(TRANSACTION_COLUMNS)
          .eq('user_id', uid)
          .is('deleted_at', null)
          .order('occurred_at', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(6),
        client
          .from('journal_entries')
          .select('id')
          .eq('actor_id', uid)
          .eq('kind', 'opening_balance')
          .is('space_id', null)
          .limit(1),
        client
          .from('personal_categories')
          .select(CATEGORY_COLUMNS)
          .order('kind', { ascending: true })
          .order('sort_order', { ascending: true })
          .order('name', { ascending: true }),
      ]);

      if (walletRes.error) throw walletRes.error;
      if (goalsRes.error) throw goalsRes.error;
      if (spendRes.error) throw spendRes.error;
      if (spaceBalancesRes.error) throw spaceBalancesRes.error;
      if (spacesRes.error) throw spacesRes.error;
      if (incomeRes.error) throw incomeRes.error;
      if (recentRes.error) throw recentRes.error;
      if (openingRes.error) throw openingRes.error;
      if (categoriesRes.error) throw categoriesRes.error;

      const walletRow = (walletRes.data as WalletBalanceRow | null) ?? null;
      const goalRows = (goalsRes.data ?? []) as GoalBalanceRow[];
      const spendRows = (spendRes.data ?? []) as PersonalCategorySpendRow[];
      const spaceBalances = (spaceBalancesRes.data ?? []) as SpaceMemberBalanceRow[];
      const spaces = ((spacesRes.data ?? []) as SpaceLiteRow[]).filter(
        (space) => space.currency === currency,
      );
      const incomeRows = (incomeRes.data ?? []) as IncomeSourceRow[];
      const recentTransactions = (recentRes.data ?? []) as PersonalTransactionRow[];
      const categories = (categoriesRes.data ?? []) as PersonalCategoryRow[];
      const hasOpeningBalance = (openingRes.data ?? []).length > 0;

      const dashboard = deriveMoneyDashboard({
        userId: uid,
        currency,
        currentMonthKey: currentMonth,
        walletBalancePaise: walletRow ? toPaise(walletRow.balance_paise) : 0n,
        goalBalances: goalRows,
        spendRows,
        spaceBalances,
        spaces,
        incomeRows,
        recentTransactions,
        hasOpeningBalance,
        categories,
        locale,
      });

      return { dashboard, categories };
    },
  });
}

function buildFilterKey(filters: TransactionFilters): string {
  return [
    filters.type,
    filters.categoryId,
    filters.period,
    filters.search.trim().toLowerCase(),
  ].join('|');
}

/** Personal transactions (excluding soft-deleted), filterable by type, category, period and search. */
export function usePersonalTransactions(
  userId: string | undefined,
  filters: TransactionFilters,
  options: { enabled?: boolean; limit?: number } = {},
) {
  const { enabled = true, limit = 100 } = options;
  const filterKey = buildFilterKey(filters);
  return useQuery({
    queryKey: moneyKeys.transactions(userId ?? 'anonymous', filterKey, limit),
    enabled: Boolean(userId && supabase && enabled),
    queryFn: async (): Promise<PersonalTransactionRow[]> => {
      const client = requireSupabase();
      let query = client
        .from('personal_transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('user_id', userId ?? '')
        .is('deleted_at', null);
      if (filters.type !== 'all') query = query.eq('type', filters.type);
      if (filters.categoryId !== 'all') query = query.eq('category_id', filters.categoryId);
      const bounds = periodBounds(filters.period);
      if (bounds) {
        query = query.gte('occurred_at', bounds.fromIso).lt('occurred_at', bounds.toIso);
      }
      const search = filters.search.trim();
      if (search !== '') {
        query = query.ilike('title', `%${search.replace(/[%_]/g, '\\$&')}%`);
      }
      const { data, error } = await query
        .order('occurred_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []) as PersonalTransactionRow[];
    },
  });
}

/**
 * Fetches every personal transaction matching the current list filters for CSV export.
 * The on-screen list is capped at 100 rows; exports page through all matching rows with
 * the same ordering/filter semantics as `usePersonalTransactions`.
 */
export async function fetchPersonalTransactionsForExport(
  userId: string,
  filters: TransactionFilters,
): Promise<PersonalTransactionRow[]> {
  const client = requireSupabase();
  const PAGE_SIZE = 1000;
  const MAX_PAGES = 100;
  const rows: PersonalTransactionRow[] = [];

  for (let page = 0; page < MAX_PAGES; page += 1) {
    let query = client
      .from('personal_transactions')
      .select(TRANSACTION_COLUMNS)
      .eq('user_id', userId)
      .is('deleted_at', null);
    if (filters.type !== 'all') query = query.eq('type', filters.type);
    if (filters.categoryId !== 'all') query = query.eq('category_id', filters.categoryId);
    const bounds = periodBounds(filters.period);
    if (bounds) {
      query = query.gte('occurred_at', bounds.fromIso).lt('occurred_at', bounds.toIso);
    }
    const search = filters.search.trim();
    if (search !== '') {
      query = query.ilike('title', `%${search.replace(/[%_]/g, '\\$&')}%`);
    }
    const from = page * PAGE_SIZE;
    const { data, error } = await query
      .order('occurred_at', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as PersonalTransactionRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  return rows;
}

/** One active personal transaction (for editing / refund prefill). Resolves null when missing. */
export function usePersonalTransaction(
  userId: string | undefined,
  transactionId: string | null | undefined,
  options: { enabled?: boolean } = {},
) {
  const { enabled = true } = options;
  return useQuery({
    queryKey: moneyKeys.transaction(userId ?? 'anonymous', transactionId ?? 'none'),
    enabled: Boolean(userId && transactionId && supabase && enabled),
    queryFn: async (): Promise<PersonalTransactionRow | null> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('personal_transactions')
        .select(TRANSACTION_COLUMNS)
        .eq('id', transactionId)
        .eq('user_id', userId ?? '')
        .is('deleted_at', null)
        .maybeSingle();
      if (error) throw error;
      return (data as PersonalTransactionRow | null) ?? null;
    },
  });
}

/** Raw wallet balance for the signed-in user's primary currency. */
export function useWalletBalance(userId: string | undefined, currency: string) {
  return useQuery({
    queryKey: ['money', 'wallet', userId ?? 'anonymous', currency] as const,
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<bigint> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('wallet_balances')
        .select('balance_paise')
        .eq('user_id', userId ?? '')
        .eq('currency', currency)
        .maybeSingle();
      if (error) throw error;
      const row = (data as { balance_paise?: number | string } | null) ?? null;
      return row ? toPaise(row.balance_paise) : 0n;
    },
  });
}

export function useRecordOpeningBalance() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (amountPaise: bigint): Promise<RecordOpeningBalanceResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('record_opening_balance', {
        p_amount_paise: amountPaise.toString(),
      });
      if (error) throw error;
      return data as RecordOpeningBalanceResult;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useCreatePersonalTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: PersonalTransactionPayload): Promise<CreatePersonalTransactionResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_personal_transaction', {
        p_payload: payload,
      });
      if (error) throw error;
      return data as CreatePersonalTransactionResult;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useUpdatePersonalTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      expectedUpdatedAt: string;
      payload: PersonalTransactionPayload;
    }): Promise<UpdatePersonalTransactionResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_personal_transaction', {
        p_id: input.id,
        p_expected_updated_at: input.expectedUpdatedAt,
        p_payload: input.payload,
      });
      if (error) throw error;
      const result = data as UpdatePersonalTransactionResult;
      return { ...result, updated_at: normalizeTimestamp(result.updated_at) };
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useDeletePersonalTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<DeletePersonalTransactionResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('delete_personal_transaction', { p_id: id });
      if (error) throw error;
      return data as DeletePersonalTransactionResult;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useCreatePersonalCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      kind: 'expense' | 'income';
      icon: string | null;
      color: string | null;
    }): Promise<PersonalCategoryRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_personal_category', {
        p_name: input.name,
        p_kind: input.kind,
        p_icon: input.icon,
        p_color: input.color,
      });
      if (error) throw error;
      return data as PersonalCategoryRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: moneyKeys.all });
    },
  });
}

export function useArchivePersonalCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<PersonalCategoryRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('archive_personal_category', { p_id: id });
      if (error) throw error;
      return data as PersonalCategoryRow;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: moneyKeys.all });
    },
  });
}
