import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useEffect, useId } from 'react';
import { requireSupabase, supabase } from '../../lib/supabase';
import { spaceKeys } from '../spaces/queries';
import type {
  CreateExpenseResult,
  DuplicateCheckResult,
  ExpenseAuditEntry,
  ExpenseComment,
  ExpenseCommentInput,
  ExpenseDetail,
  ExpenseFlag,
  ExpenseItemParticipant,
  ExpensePayer,
  ExpenseParticipant,
  ExpensePayload,
  ExpenseReaction,
  ExpenseReactionEmoji,
  ExpenseRow,
  FeedExpense,
  FlaggedExpense,
  RefundExpenseInput,
  RefundExpenseResult,
  SetReceiptResult,
  ToggleReactionResult,
  UpdateExpenseInput,
  UpdateExpenseResult,
  VoidExpenseInput,
  VoidExpenseResult,
} from './types';

/** Query keys: `['space', id, 'feed']` for the feed, `['expense', id]` for one expense. */
export const expenseKeys = {
  feed: (spaceId: string) => ['space', spaceId, 'feed'] as const,
  detail: (expenseId: string) => ['expense', expenseId] as const,
  detailPrefix: ['expense'] as const,
  audit: (expenseId: string) => ['expense', expenseId, 'audit'] as const,
  flags: (spaceId: string) => ['space', spaceId, 'flags'] as const,
  receipts: (path: string) => ['expense', 'receipt', path] as const,
};

const EXPENSE_COLUMNS =
  'id, space_id, title, description, category, amount_paise, base_amount_paise, currency, occurred_at, payment_method, split_method, status, created_by, version, receipt_url, receipt_path, original_currency, original_amount_paise, fx_rate, current_journal_id, voided_at, voided_by, void_reason, created_at, updated_at';

const FEED_LIMIT = 100;

function invalidateExpenseScope(queryClient: QueryClient, spaceId: string, expenseId?: string) {
  void queryClient.invalidateQueries({ queryKey: ['space', spaceId] });
  void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
  void queryClient.invalidateQueries({ queryKey: expenseKeys.detailPrefix });
  void queryClient.invalidateQueries({ queryKey: ['money'] });
  if (expenseId) void queryClient.invalidateQueries({ queryKey: expenseKeys.detail(expenseId) });
}

/** All expenses in the space, newest first, with payers, participants and comment counts. */
export function useSpaceFeed(spaceId: string | undefined) {
  return useQuery({
    queryKey: expenseKeys.feed(spaceId ?? 'none'),
    enabled: Boolean(spaceId && supabase),
    queryFn: async (): Promise<FeedExpense[]> => {
      const client = requireSupabase();
      const { data: expenseRows, error } = await client
        .from('expenses')
        .select(EXPENSE_COLUMNS)
        .eq('space_id', spaceId)
        .order('occurred_at', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(FEED_LIMIT);
      if (error) throw error;
      const expenses = (expenseRows ?? []) as ExpenseRow[];
      if (expenses.length === 0) return [];
      const ids = expenses.map((expense) => expense.id);

      const [payersRes, participantsRes, commentsRes] = await Promise.all([
        client.from('expense_payers').select('expense_id, user_id, amount_paise').in('expense_id', ids),
        client
          .from('expense_participants')
          .select('expense_id, user_id, share_paise, breakdown')
          .in('expense_id', ids),
        client.from('expense_comments').select('expense_id').in('expense_id', ids),
      ]);
      if (payersRes.error) throw payersRes.error;
      if (participantsRes.error) throw participantsRes.error;
      if (commentsRes.error) throw commentsRes.error;

      const payersByExpense = new Map<string, ExpensePayer[]>();
      for (const payer of (payersRes.data ?? []) as ExpensePayer[]) {
        const list = payersByExpense.get(payer.expense_id) ?? [];
        list.push(payer);
        payersByExpense.set(payer.expense_id, list);
      }
      const participantsByExpense = new Map<string, ExpenseParticipant[]>();
      for (const participant of (participantsRes.data ?? []) as ExpenseParticipant[]) {
        const list = participantsByExpense.get(participant.expense_id) ?? [];
        list.push(participant);
        participantsByExpense.set(participant.expense_id, list);
      }
      const commentCounts = new Map<string, number>();
      for (const comment of (commentsRes.data ?? []) as { expense_id: string }[]) {
        commentCounts.set(comment.expense_id, (commentCounts.get(comment.expense_id) ?? 0) + 1);
      }

      return expenses.map((expense) => ({
        expense,
        payers: payersByExpense.get(expense.id) ?? [],
        participants: participantsByExpense.get(expense.id) ?? [],
        commentCount: commentCounts.get(expense.id) ?? 0,
      }));
    },
  });
}

/** Full detail for one expense (payers, participants, items, charges, comments). */
export function useExpenseDetail(expenseId: string | undefined) {
  return useQuery({
    queryKey: expenseKeys.detail(expenseId ?? 'none'),
    enabled: Boolean(expenseId && supabase),
    queryFn: async (): Promise<ExpenseDetail | null> => {
      const client = requireSupabase();
      const { data: expenseData, error } = await client
        .from('expenses')
        .select(EXPENSE_COLUMNS)
        .eq('id', expenseId)
        .maybeSingle();
      if (error) throw error;
      if (!expenseData) return null;
      const expense = expenseData as ExpenseRow;

      const [payersRes, participantsRes, itemsRes, chargesRes, commentsRes, reactionsRes, flagsRes] =
        await Promise.all([
          client
            .from('expense_payers')
            .select('expense_id, user_id, amount_paise')
            .eq('expense_id', expense.id),
          client
            .from('expense_participants')
            .select('expense_id, user_id, share_paise, breakdown')
            .eq('expense_id', expense.id),
          client
            .from('expense_items')
            .select('id, expense_id, name, quantity, amount_paise, position, split_method, split_config')
            .eq('expense_id', expense.id)
            .order('position', { ascending: true }),
          client
            .from('expense_charges')
            .select('id, expense_id, kind, label, amount_paise, allocation, allocation_config, position')
            .eq('expense_id', expense.id)
            .order('position', { ascending: true }),
          client
            .from('expense_comments')
            .select('id, expense_id, user_id, body, created_at, edited_at')
            .eq('expense_id', expense.id)
            .order('created_at', { ascending: true }),
          client
            .from('expense_reactions')
            .select('expense_id, user_id, emoji, created_at')
            .eq('expense_id', expense.id)
            .order('created_at', { ascending: true }),
          client
            .from('expense_flags')
            .select(
              'id, expense_id, flagged_by, reason, status, resolved_by, resolved_at, resolution, created_at',
            )
            .eq('expense_id', expense.id)
            .order('created_at', { ascending: false }),
        ]);
      if (payersRes.error) throw payersRes.error;
      if (participantsRes.error) throw participantsRes.error;
      if (itemsRes.error) throw itemsRes.error;
      if (chargesRes.error) throw chargesRes.error;
      if (commentsRes.error) throw commentsRes.error;
      if (reactionsRes.error) throw reactionsRes.error;
      if (flagsRes.error) throw flagsRes.error;

      const items = (itemsRes.data ?? []) as ExpenseDetail['items'];
      let itemParticipants: ExpenseItemParticipant[] = [];
      if (items.length > 0) {
        const itemIds = items.map((item) => item.id);
        const { data: itemParticipantData, error: itemParticipantsError } = await client
          .from('expense_item_participants')
          .select('item_id, user_id')
          .in('item_id', itemIds);
        if (itemParticipantsError) throw itemParticipantsError;
        itemParticipants = (itemParticipantData ?? []) as ExpenseItemParticipant[];
      }

      return {
        expense,
        payers: (payersRes.data ?? []) as ExpensePayer[],
        participants: (participantsRes.data ?? []) as ExpenseParticipant[],
        items,
        itemParticipants,
        charges: (chargesRes.data ?? []) as ExpenseDetail['charges'],
        comments: (commentsRes.data ?? []) as ExpenseComment[],
        reactions: (reactionsRes.data ?? []) as ExpenseReaction[],
        flags: (flagsRes.data ?? []) as ExpenseFlag[],
      };
    },
  });
}

export function useCreateExpense(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ExpensePayload): Promise<CreateExpenseResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_expense', { p_payload: payload });
      if (error) throw error;
      return data as CreateExpenseResult;
    },
    onSuccess: () => invalidateExpenseScope(queryClient, spaceId),
  });
}

export function useUpdateExpense(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpdateExpenseInput): Promise<UpdateExpenseResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('update_expense', {
        p_expense_id: input.expenseId,
        p_expected_version: input.expectedVersion,
        p_payload: input.payload,
      });
      if (error) throw error;
      return data as UpdateExpenseResult;
    },
    onSuccess: (_result, input) =>
      invalidateExpenseScope(queryClient, spaceId, input.expenseId),
  });
}

export function useVoidExpense(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: VoidExpenseInput): Promise<VoidExpenseResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('void_expense', {
        p_expense_id: input.expenseId,
        p_reason: input.reason,
        p_expected_version: input.expectedVersion,
      });
      if (error) throw error;
      return data as VoidExpenseResult;
    },
    onSuccess: (_result, input) =>
      invalidateExpenseScope(queryClient, spaceId, input.expenseId),
  });
}

export function useAddExpenseComment(spaceId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: ExpenseCommentInput): Promise<ExpenseComment> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('add_expense_comment', {
        p_expense_id: input.expenseId,
        p_body: input.body,
      });
      if (error) throw error;
      return data as ExpenseComment;
    },
    onSuccess: () => invalidateExpenseScope(queryClient, spaceId, expenseId),
  });
}

export function useSetExpenseReceipt(spaceId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      receiptPath: string | null;
      expectedVersion: number;
    }): Promise<SetReceiptResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('set_expense_receipt', {
        p_expense_id: expenseId,
        p_receipt_path: input.receiptPath,
        p_expected_version: input.expectedVersion,
      });
      if (error) throw error;
      return data as SetReceiptResult;
    },
    onSuccess: () => invalidateExpenseScope(queryClient, spaceId, expenseId),
  });
}

export function useToggleExpenseReaction(expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (emoji: ExpenseReactionEmoji): Promise<ToggleReactionResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('toggle_expense_reaction', {
        p_expense_id: expenseId,
        p_emoji: emoji,
      });
      if (error) throw error;
      return data as ToggleReactionResult;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: expenseKeys.detail(expenseId) });
    },
  });
}

export function useCreateExpenseFlag(spaceId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (reason: string): Promise<ExpenseFlag> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('create_expense_flag', {
        p_expense_id: expenseId,
        p_reason: reason,
      });
      if (error) throw error;
      return data as ExpenseFlag;
    },
    onSuccess: () => {
      invalidateExpenseScope(queryClient, spaceId, expenseId);
      void queryClient.invalidateQueries({ queryKey: expenseKeys.flags(spaceId) });
    },
  });
}

export function useResolveExpenseFlag(spaceId: string, expenseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      flagId: string;
      resolution: string;
      dismiss: boolean;
    }): Promise<ExpenseFlag> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('resolve_expense_flag', {
        p_flag_id: input.flagId,
        p_resolution: input.resolution,
        p_dismiss: input.dismiss,
      });
      if (error) throw error;
      return data as ExpenseFlag;
    },
    onSuccess: () => {
      invalidateExpenseScope(queryClient, spaceId, expenseId);
      void queryClient.invalidateQueries({ queryKey: expenseKeys.flags(spaceId) });
    },
  });
}

export function useRefundExpense(spaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: RefundExpenseInput): Promise<RefundExpenseResult> => {
      const client = requireSupabase();
      const { data, error } = await client.rpc('refund_expense', {
        p_expense_id: input.expenseId,
        p_amount_paise: input.amountPaise,
        p_expected_version: input.expectedVersion,
        p_note: input.note,
      });
      if (error) throw error;
      return data as RefundExpenseResult;
    },
    onSuccess: (_result, input) =>
      invalidateExpenseScope(queryClient, spaceId, input.expenseId),
  });
}

/** Soft duplicate check before create_expense (same title + amount + payers within 24h). */
export async function findDuplicateExpense(payload: ExpensePayload): Promise<DuplicateCheckResult> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('find_duplicate_expense', { p_payload: payload });
  if (error) throw error;
  return data as DuplicateCheckResult;
}

/** Edit-history entries for an expense (from the audit log). */
export function useExpenseAudit(expenseId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: expenseKeys.audit(expenseId ?? 'none'),
    enabled: Boolean(expenseId && supabase && enabled),
    queryFn: async (): Promise<ExpenseAuditEntry[]> => {
      const client = requireSupabase();
      const { data, error } = await client
        .from('transaction_audit_logs')
        .select('id, actor_id, space_id, entity_type, entity_id, action, before, after, created_at')
        .eq('entity_type', 'expense')
        .eq('entity_id', expenseId)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as ExpenseAuditEntry[];
    },
  });
}

/** Open flags in a space with their expense summary (for owners/admins). */
export function useOpenSpaceFlags(spaceId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: expenseKeys.flags(spaceId ?? 'none'),
    enabled: Boolean(spaceId && supabase && enabled),
    queryFn: async (): Promise<FlaggedExpense[]> => {
      const client = requireSupabase();
      // Filter through the expense join so the 50-row cap applies within this space,
      // not across every space the user belongs to.
      const { data: flagRows, error } = await client
        .from('expense_flags')
        .select(
          'id, expense_id, flagged_by, reason, status, resolved_by, resolved_at, resolution, created_at, expenses!inner(id, title, amount_paise, currency, status, space_id)',
        )
        .eq('status', 'open')
        .eq('expenses.space_id', spaceId)
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      const rows = (flagRows ?? []) as Array<
        ExpenseFlag & { expenses: FlaggedExpense['expense'] | FlaggedExpense['expense'][] }
      >;
      const out: FlaggedExpense[] = [];
      for (const row of rows) {
        const expense = Array.isArray(row.expenses) ? row.expenses[0] : row.expenses;
        if (!expense) continue;
        const { expenses: _joined, ...flag } = row;
        out.push({ flag, expense });
      }
      return out;
    },
  });
}

let channelSequence = 0;

/**
 * Realtime invalidation for a space's expenses and their child rows.
 *
 * Child tables have no `space_id`, so they subscribe unfiltered; RLS on the realtime
 * publication limits delivery to rows the viewer may see. Events are debounced and
 * coalesced into prefix invalidations of the space + expense queries.
 */
export function useSpaceExpensesRealtime(spaceId: string | undefined) {
  const queryClient = useQueryClient();
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    if (!spaceId || !supabase) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: ['space', spaceId] });
      void queryClient.invalidateQueries({ queryKey: spaceKeys.all });
      void queryClient.invalidateQueries({ queryKey: expenseKeys.detailPrefix });
      // Shared-expense own shares move personal consumption and space nets on My Money.
      void queryClient.invalidateQueries({ queryKey: ['money'] });
    };
    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        invalidate();
      }, 350);
    };

    const topic = `space-expenses:${spaceId}:${instanceId}:${++channelSequence}`;
    const channel = client
      .channel(topic)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses', filter: `space_id=eq.${spaceId}` },
        schedule,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_payers' }, schedule)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_participants' },
        schedule,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_charges' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_items' }, schedule)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_item_participants' },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_comments' },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expense_reactions' },
        schedule,
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expense_flags' }, schedule)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') invalidate();
      });

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [spaceId, queryClient, instanceId]);
}
