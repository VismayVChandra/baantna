import { useQuery } from '@tanstack/react-query';
import { requireSupabase, supabase } from '../../lib/supabase';
import type {
  ExpenseParticipant,
  ExpensePayer,
  ExpenseRow,
  FeedExpense,
} from '../expenses/types';

/** Query keys under `['space', id, ...]` so existing realtime invalidations refresh analytics. */
export const spaceAnalyticsKeys = {
  detail: (spaceId: string) => ['space', spaceId, 'analytics'] as const,
};

const EXPENSE_COLUMNS =
  'id, space_id, title, description, category, amount_paise, base_amount_paise, currency, occurred_at, payment_method, split_method, status, created_by, version, receipt_url, receipt_path, original_currency, original_amount_paise, fx_rate, current_journal_id, voided_at, voided_by, void_reason, created_at, updated_at';

const PAGE_SIZE = 1000;
const MAX_PAGES = 50;
const CHUNK_SIZE = 200;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

async function fetchAllExpenseRows(spaceId: string): Promise<ExpenseRow[]> {
  const client = requireSupabase();
  const rows: ExpenseRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE_SIZE;
    const { data, error } = await client
      .from('expenses')
      .select(EXPENSE_COLUMNS)
      .eq('space_id', spaceId)
      .order('occurred_at', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    const batch = (data ?? []) as ExpenseRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchAllExpensesWithSplits(spaceId: string): Promise<FeedExpense[]> {
  const client = requireSupabase();
  const expenses = await fetchAllExpenseRows(spaceId);
  if (expenses.length === 0) return [];

  const ids = expenses.map((expense) => expense.id);
  const payersByExpense = new Map<string, ExpensePayer[]>();
  const participantsByExpense = new Map<string, ExpenseParticipant[]>();

  for (const idChunk of chunk(ids, CHUNK_SIZE)) {
    const [payersRes, participantsRes] = await Promise.all([
      client
        .from('expense_payers')
        .select('expense_id, user_id, amount_paise')
        .in('expense_id', idChunk),
      client
        .from('expense_participants')
        .select('expense_id, user_id, share_paise, breakdown')
        .in('expense_id', idChunk),
    ]);
    if (payersRes.error) throw payersRes.error;
    if (participantsRes.error) throw participantsRes.error;
    for (const payer of (payersRes.data ?? []) as ExpensePayer[]) {
      const list = payersByExpense.get(payer.expense_id) ?? [];
      list.push(payer);
      payersByExpense.set(payer.expense_id, list);
    }
    for (const participant of (participantsRes.data ?? []) as ExpenseParticipant[]) {
      const list = participantsByExpense.get(participant.expense_id) ?? [];
      list.push(participant);
      participantsByExpense.set(participant.expense_id, list);
    }
  }

  return expenses.map((expense) => ({
    expense,
    payers: payersByExpense.get(expense.id) ?? [],
    participants: participantsByExpense.get(expense.id) ?? [],
    commentCount: 0,
  }));
}

/**
 * Every expense in a space with payers and participants, used by the analytics page so
 * charts are not capped at the 100-row feed limit. Realtime hooks on the page invalidate
 * `['space', spaceId, ...]` keys when expenses or settlements change.
 */
export function useSpaceAnalyticsData(spaceId: string | undefined) {
  return useQuery({
    queryKey: spaceAnalyticsKeys.detail(spaceId ?? 'none'),
    enabled: Boolean(spaceId && supabase),
    queryFn: async (): Promise<FeedExpense[]> => {
      if (!spaceId) return [];
      return fetchAllExpensesWithSplits(spaceId);
    },
  });
}
