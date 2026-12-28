import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { requireSupabase, supabase } from '../../lib/supabase';
import { invalidateMoneyAndGoals } from '../money/queries';
import type { PersonalTransactionRow } from '../money/types';
import type {
  ChallengeCheckinRow,
  ChallengeRow,
  ChallengeWithProgress,
  CreateChallengePayload,
  SpendingDecisionPayload,
  SpendingDecisionRow,
  WishlistItemPayload,
  WishlistItemRow,
} from './types';

export const purposeKeys = {
  wishlist: (userId: string) => ['wishlist', userId] as const,
  decisions: (userId: string) => ['purpose', 'decisions', userId] as const,
  insightTransactions: (userId: string) => ['purpose', 'transactions', userId] as const,
  challenges: (userId: string) => ['challenges', userId] as const,
};

const INSIGHT_TRANSACTION_COLUMNS =
  'id, user_id, type, amount_paise, category_id, title, note, tag, occurred_at, refund_of, idempotency_key, journal_id, created_at, updated_at, deleted_at';

/** Non-deleted personal expenses for psychology insights (newest first, capped for safety). */
export function useInsightTransactions(userId: string | undefined) {
  return useQuery({
    queryKey: purposeKeys.insightTransactions(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async () => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('personal_transactions')
        .select(INSIGHT_TRANSACTION_COLUMNS)
        .eq('user_id', userId as string)
        .eq('type', 'expense')
        .is('deleted_at', null)
        .order('occurred_at', { ascending: false })
        .limit(1000);
      if (error) throw error;
      return (data ?? []) as PersonalTransactionRow[];
    },
  });
}

const WISHLIST_COLUMNS =
  'id, user_id, name, estimated_price_paise, image_url, priority, description, purchase_deadline, cooling_off_hours, cooling_off_until, status, postpone_count, ready_notified_at, purchased_at, removed_at, created_at, updated_at';

const DECISION_COLUMNS =
  'id, user_id, amount_paise, wishlist_item_id, goal_id, action, redirected_paise, avoided_paise, note, created_at';

const CHALLENGE_COLUMNS =
  'id, user_id, template_key, title, description, target_value, unit, goal_id, start_date, end_date, status, completed_at, created_at';

const CHECKIN_COLUMNS = 'id, challenge_id, user_id, checkin_date, value, note, created_at';

function invalidateNotifications(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['notifications'] });
}

function invalidatePurpose(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ['wishlist'] });
  void queryClient.invalidateQueries({ queryKey: ['challenges'] });
  void queryClient.invalidateQueries({ queryKey: ['purpose'] });
}

/** Wishlist items (newest first). Also flips due cooling-off items to `ready` and notifies. */
export function useWishlist(userId: string | undefined) {
  return useQuery({
    queryKey: purposeKeys.wishlist(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<WishlistItemRow[]> => {
      const client = requireSupabase();
      const uid = userId as string;
      const { error: dueError } = await client.rpc('process_due_wishlist');
      if (dueError) throw dueError;
      const { data, error } = await client
        .from('wishlist_items')
        .select(WISHLIST_COLUMNS)
        .eq('user_id', uid)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as WishlistItemRow[];
    },
  });
}

export function useCreateWishlistItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: WishlistItemPayload): Promise<WishlistItemRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_wishlist_item', { p_payload: payload });
      if (error) throw error;
      return data as WishlistItemRow;
    },
    onSuccess: () => {
      invalidatePurpose(queryClient);
      invalidateNotifications(queryClient);
    },
  });
}

export function useUpdateWishlistItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      payload: Partial<WishlistItemPayload>;
    }): Promise<WishlistItemRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_wishlist_item', {
        p_id: input.id,
        p_payload: input.payload,
      });
      if (error) throw error;
      return data as WishlistItemRow;
    },
    onSuccess: () => invalidatePurpose(queryClient),
  });
}

export function useDecideWishlistItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      action: 'purchased' | 'postponed' | 'removed';
      note?: string | null;
    }): Promise<WishlistItemRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('decide_wishlist_item', {
        p_id: input.id,
        p_action: input.action,
        p_note: input.note ?? null,
      });
      if (error) throw error;
      return data as WishlistItemRow;
    },
    onSuccess: () => {
      invalidatePurpose(queryClient);
      invalidateNotifications(queryClient);
    },
  });
}

/** Spending decisions, newest first (used by insights and recent decisions lists). */
export function useSpendingDecisions(userId: string | undefined) {
  return useQuery({
    queryKey: purposeKeys.decisions(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<SpendingDecisionRow[]> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('spending_decisions')
        .select(DECISION_COLUMNS)
        .eq('user_id', userId as string)
        .order('created_at', { ascending: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as SpendingDecisionRow[];
    },
  });
}

export type RecordSpendingDecisionResult = SpendingDecisionRow & {
  journal_id?: string | null;
  goal_contribution_id?: string | null;
};

export function useRecordSpendingDecision() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: SpendingDecisionPayload): Promise<RecordSpendingDecisionResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('record_spending_decision', { p_payload: payload });
      if (error) throw error;
      return data as RecordSpendingDecisionResult;
    },
    onSuccess: () => {
      invalidateMoneyAndGoals(queryClient);
      invalidatePurpose(queryClient);
    },
  });
}

/** Challenges with their check-ins and summed progress. */
export function useChallenges(userId: string | undefined) {
  return useQuery({
    queryKey: purposeKeys.challenges(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<ChallengeWithProgress[]> => {
      const client = requireSupabase();
      const uid = userId as string;
      const [challengesRes, checkinsRes] = await Promise.all([
        client
          .from('personal_challenges')
          .select(CHALLENGE_COLUMNS)
          .eq('user_id', uid)
          .order('created_at', { ascending: false }),
        client
          .from('challenge_checkins')
          .select(CHECKIN_COLUMNS)
          .eq('user_id', uid)
          .order('checkin_date', { ascending: false }),
      ]);
      if (challengesRes.error) throw challengesRes.error;
      if (checkinsRes.error) throw checkinsRes.error;

      const checkins = (checkinsRes.data ?? []) as ChallengeCheckinRow[];
      const byChallenge = new Map<string, ChallengeCheckinRow[]>();
      for (const checkin of checkins) {
        const list = byChallenge.get(checkin.challenge_id) ?? [];
        list.push(checkin);
        byChallenge.set(checkin.challenge_id, list);
      }

      return ((challengesRes.data ?? []) as ChallengeRow[]).map((challenge) => {
        const list = byChallenge.get(challenge.id) ?? [];
        let progress = 0n;
        for (const checkin of list) {
          try {
            progress += BigInt(checkin.value as string | number);
          } catch {
            // Ignore malformed values — the database guarantees they are integers.
          }
        }
        return { ...challenge, checkins: list, progressValue: progress };
      });
    },
  });
}

export function useCreateChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateChallengePayload): Promise<ChallengeRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_challenge', { p_payload: payload });
      if (error) throw error;
      return data as ChallengeRow;
    },
    onSuccess: () => {
      invalidatePurpose(queryClient);
      invalidateNotifications(queryClient);
    },
  });
}

export type CheckinChallengeResult = ChallengeCheckinRow & {
  progress_value?: string | number;
  target_value?: string | number;
  challenge_status?: ChallengeRow['status'];
};

export function useCheckinChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      challengeId: string;
      date?: string;
      value: bigint;
      note?: string | null;
    }): Promise<CheckinChallengeResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('checkin_challenge', {
        p_challenge_id: input.challengeId,
        p_date: input.date ?? null,
        p_value: input.value.toString(),
        p_note: input.note?.trim() ? input.note.trim() : null,
      });
      if (error) throw error;
      return data as CheckinChallengeResult;
    },
    onSuccess: () => {
      invalidatePurpose(queryClient);
      invalidateNotifications(queryClient);
    },
  });
}

export function useAbandonChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (challengeId: string): Promise<ChallengeRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('abandon_challenge', {
        p_challenge_id: challengeId,
      });
      if (error) throw error;
      return data as ChallengeRow;
    },
    onSuccess: () => {
      invalidatePurpose(queryClient);
      invalidateNotifications(queryClient);
    },
  });
}
