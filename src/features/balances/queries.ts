import { useId, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { requireSupabase, supabase } from '../../lib/supabase';
import { spaceKeys } from '../spaces/queries';
import type {
  CancelSettlementInput,
  DisputeSettlementInput,
  RecordSettlementInput,
  ReverseSettlementInput,
  SettlementConfirmationRow,
  SettlementRow,
  SpaceBalanceRow,
  SpaceBalancesData,
} from './types';

export const balanceKeys = {
  detail: (spaceId: string) => ['space', spaceId, 'balances'] as const,
};

const SETTLEMENT_COLUMNS =
  'id, space_id, from_user_id, to_user_id, amount_paise, currency, method, status, note, reference, idempotency_key, created_by, journal_id, reversal_journal_id, created_at, confirmed_at, disputed_at, cancelled_at, reversed_at, reversed_by, reversal_reason';

const CONFIRMATION_COLUMNS = 'id, settlement_id, user_id, action, comment, created_at';

function invalidateBalances(queryClient: ReturnType<typeof useQueryClient>, spaceId: string) {
  void queryClient.invalidateQueries({ queryKey: spaceKeys.detail(spaceId) });
  void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
  // Confirmed settlements move the wallet and receivable/payable nets on My Money.
  void queryClient.invalidateQueries({ queryKey: ['money'] });
}

/**
 * Confirmed member nets (derived from ledger postings via `space_member_balances`) plus
 * every settlement and its confirmation trail for the space.
 */
export function useSpaceBalances(spaceId: string | undefined) {
  return useQuery({
    queryKey: balanceKeys.detail(spaceId ?? 'none'),
    enabled: Boolean(spaceId && supabase),
    queryFn: async (): Promise<SpaceBalancesData> => {
      const client = requireSupabase();
      const [balancesRes, settlementsRes] = await Promise.all([
        client
          .from('space_member_balances')
          .select('space_id, user_id, net_paise')
          .eq('space_id', spaceId),
        client
          .from('settlements')
          .select(SETTLEMENT_COLUMNS)
          .eq('space_id', spaceId)
          .order('created_at', { ascending: false }),
      ]);
      if (balancesRes.error) throw balancesRes.error;
      if (settlementsRes.error) throw settlementsRes.error;

      const settlements = (settlementsRes.data ?? []) as SettlementRow[];
      let confirmations: SettlementConfirmationRow[] = [];
      if (settlements.length > 0) {
        const confirmationsRes = await client
          .from('settlement_confirmations')
          .select(CONFIRMATION_COLUMNS)
          .in(
            'settlement_id',
            settlements.map((settlement) => settlement.id),
          )
          .order('created_at', { ascending: true });
        if (confirmationsRes.error) throw confirmationsRes.error;
        confirmations = (confirmationsRes.data ?? []) as SettlementConfirmationRow[];
      }

      return {
        balances: (balancesRes.data ?? []) as SpaceBalanceRow[],
        settlements,
        confirmations,
      };
    },
  });
}

/**
 * Realtime cache invalidation for settlements and their confirmation rows.
 * Pairs with `useSpaceExpensesRealtime` on the balances page: expense changes also move nets.
 */
let settlementChannelSequence = 0;

export function useSpaceSettlementsRealtime(spaceId: string | undefined) {
  const queryClient = useQueryClient();
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    if (!spaceId || !supabase) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: spaceKeys.detail(spaceId) });
      void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['money'] });
    };
    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        invalidate();
      }, 350);
    };

    const topic = `space-settlements:${spaceId}:${instanceId}:${++settlementChannelSequence}`;
    const channel = client
      .channel(topic)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'settlements',
          filter: `space_id=eq.${spaceId}`,
        },
        schedule,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'settlement_confirmations',
        },
        schedule,
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') invalidate();
      });

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [spaceId, queryClient, instanceId]);
}

export function useRecordSettlement(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RecordSettlementInput): Promise<SettlementRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('record_settlement', {
        p_space_id: spaceId,
        p_to_user: input.toUserId,
        p_amount_paise: input.amountPaise.toString(),
        p_method: input.method,
        p_note: input.note?.trim() ? input.note.trim() : null,
        p_reference: input.reference?.trim() ? input.reference.trim() : null,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw error;
      return data as SettlementRow;
    },
    onSuccess: () => invalidateBalances(queryClient, spaceId),
  });
}

export function useConfirmSettlement(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (settlementId: string): Promise<SettlementRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('confirm_settlement', {
        p_settlement_id: settlementId,
      });
      if (error) throw error;
      return data as SettlementRow;
    },
    onSuccess: () => invalidateBalances(queryClient, spaceId),
  });
}

export function useDisputeSettlement(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: DisputeSettlementInput): Promise<SettlementRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('dispute_settlement', {
        p_settlement_id: input.settlementId,
        p_comment: input.comment?.trim() ? input.comment.trim() : null,
      });
      if (error) throw error;
      return data as SettlementRow;
    },
    onSuccess: () => invalidateBalances(queryClient, spaceId),
  });
}

export function useCancelSettlement(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CancelSettlementInput): Promise<SettlementRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('cancel_settlement', {
        p_settlement_id: input.settlementId,
        p_comment: input.comment?.trim() ? input.comment.trim() : null,
      });
      if (error) throw error;
      return data as SettlementRow;
    },
    onSuccess: () => invalidateBalances(queryClient, spaceId),
  });
}

export function useReverseSettlement(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ReverseSettlementInput): Promise<SettlementRow> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('reverse_settlement', {
        p_settlement_id: input.settlementId,
        p_reason: input.reason,
      });
      if (error) throw error;
      return data as SettlementRow;
    },
    onSuccess: () => invalidateBalances(queryClient, spaceId),
  });
}
