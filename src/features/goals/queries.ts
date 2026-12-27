import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { requireSupabase, supabase } from '../../lib/supabase';
import { toPaise } from '../money/format';
import type { GoalBalanceRow } from '../money/types';
import { invalidateMoneyAndGoals } from '../money/queries';
import type {
  ContributeToGoalResult,
  DeleteGoalResult,
  GoalContributionRow,
  GoalDetailData,
  GoalPayload,
  GoalWithBalance,
  SavingsGoalRow,
  WithdrawFromGoalResult,
} from './types';

export const goalKeys = {
  all: ['goals'] as const,
  list: (userId: string, currency: string) => ['goals', 'list', userId, currency] as const,
  detail: (userId: string, goalId: string, currency: string) =>
    ['goals', 'detail', userId, goalId, currency] as const,
};

const GOAL_COLUMNS =
  'id, user_id, name, target_paise, deadline, cover_image_url, description, status, completed_at, archived_at, created_at, updated_at';

const CONTRIBUTION_COLUMNS =
  'id, goal_id, user_id, amount_paise, kind, spending_decision_id, occurred_at, note, journal_id, created_at';

/** All of the user's goals with their current balance in the primary currency. */
export function useGoals(userId: string | undefined, currency: string) {
  return useQuery({
    queryKey: goalKeys.list(userId ?? 'anonymous', currency),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<GoalWithBalance[]> => {
      const client = requireSupabase();
      const uid = userId as string;
      const [goalsRes, balancesRes] = await Promise.all([
        client
          .from('savings_goals')
          .select(GOAL_COLUMNS)
          .eq('user_id', uid)
          .order('created_at', { ascending: false }),
        client
          .from('goal_balances')
          .select('goal_id, user_id, currency, balance_paise')
          .eq('user_id', uid)
          .eq('currency', currency),
      ]);
      if (goalsRes.error) throw goalsRes.error;
      if (balancesRes.error) throw balancesRes.error;

      const balanceByGoal = new Map<string, bigint>();
      for (const row of (balancesRes.data ?? []) as GoalBalanceRow[]) {
        balanceByGoal.set(row.goal_id, toPaise(row.balance_paise));
      }
      return ((goalsRes.data ?? []) as SavingsGoalRow[]).map((goal) => ({
        goal,
        balancePaise: balanceByGoal.get(goal.id) ?? 0n,
      }));
    },
  });
}

/** One goal with its balance, wallet balance and full contribution history. */
export function useGoalDetail(
  userId: string | undefined,
  goalId: string | undefined,
  currency: string,
) {
  return useQuery({
    queryKey: goalKeys.detail(userId ?? 'anonymous', goalId ?? 'none', currency),
    enabled: Boolean(userId && goalId && supabase),
    queryFn: async (): Promise<GoalDetailData | null> => {
      const client = requireSupabase();
      const uid = userId as string;
      const id = goalId as string;

      const [goalRes, balanceRes, contributionsRes, walletRes] = await Promise.all([
        client.from('savings_goals').select(GOAL_COLUMNS).eq('id', id).eq('user_id', uid).maybeSingle(),
        client
          .from('goal_balances')
          .select('goal_id, user_id, currency, balance_paise')
          .eq('goal_id', id)
          .eq('user_id', uid)
          .eq('currency', currency)
          .maybeSingle(),
        client
          .from('goal_contributions')
          .select(CONTRIBUTION_COLUMNS)
          .eq('goal_id', id)
          .eq('user_id', uid)
          .order('occurred_at', { ascending: false })
          .order('created_at', { ascending: false }),
        client
          .from('wallet_balances')
          .select('balance_paise')
          .eq('user_id', uid)
          .eq('currency', currency)
          .maybeSingle(),
      ]);
      if (goalRes.error) throw goalRes.error;
      if (balanceRes.error) throw balanceRes.error;
      if (contributionsRes.error) throw contributionsRes.error;
      if (walletRes.error) throw walletRes.error;

      const goal = (goalRes.data as SavingsGoalRow | null) ?? null;
      if (!goal) return null;
      const balanceRow = (balanceRes.data as GoalBalanceRow | null) ?? null;
      const walletRow = (walletRes.data as { balance_paise?: number | string } | null) ?? null;
      return {
        goal,
        balancePaise: balanceRow ? toPaise(balanceRow.balance_paise) : 0n,
        contributions: (contributionsRes.data ?? []) as GoalContributionRow[],
        walletBalancePaise: walletRow ? toPaise(walletRow.balance_paise) : 0n,
      };
    },
  });
}

export function useCreateGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: GoalPayload): Promise<SavingsGoalRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_goal', { p_payload: payload });
      if (error) throw error;
      return data as SavingsGoalRow;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useUpdateGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; payload: GoalPayload }): Promise<SavingsGoalRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_goal', {
        p_id: input.id,
        p_payload: input.payload,
      });
      if (error) throw error;
      return data as SavingsGoalRow;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useArchiveGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<SavingsGoalRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('archive_goal', { p_id: id });
      if (error) throw error;
      return data as SavingsGoalRow;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useDeleteGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<DeleteGoalResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('delete_goal', { p_id: id });
      if (error) throw error;
      return data as DeleteGoalResult;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useContributeToGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      goalId: string;
      amountPaise: bigint;
      note?: string | null;
      idempotencyKey: string;
    }): Promise<ContributeToGoalResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('contribute_to_goal', {
        p_goal_id: input.goalId,
        p_amount_paise: input.amountPaise.toString(),
        p_note: input.note?.trim() ? input.note.trim() : null,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
      return data as ContributeToGoalResult;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}

export function useWithdrawFromGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      goalId: string;
      amountPaise: bigint;
      idempotencyKey: string;
    }): Promise<WithdrawFromGoalResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('withdraw_from_goal', {
        p_goal_id: input.goalId,
        p_amount_paise: input.amountPaise.toString(),
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
      return data as WithdrawFromGoalResult;
    },
    onSuccess: () => invalidateMoneyAndGoals(queryClient),
  });
}
