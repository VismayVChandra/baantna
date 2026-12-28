/**
 * Space analytics derived from active expenses, matching docs/03-financial-engine.md:
 * - totals, category split, paid/consumed and monthly spend include active expenses only;
 * - net positions come from ledger-derived `space_member_balances`, never from expense rows;
 * - cost per participant divides by distinct participants, not all members;
 * - monthly spend groups by `occurred_at` in the viewer's profile timezone.
 */
import { format, isValid, parseISO } from 'date-fns';
import { computeTripAnalytics } from '../trips/analytics';
import type {
  CategorySlice,
  MemberTotals,
} from '../trips/analytics';
import type { FeedExpense } from '../expenses/types';

export interface SpaceMonthlyPoint {
  /** First day of the month, e.g. "2026-12-01". */
  monthKey: string;
  spentPaise: bigint;
}

export interface SpaceAnalytics {
  activeExpenses: FeedExpense[];
  expenseCount: number;
  totalSpentPaise: bigint;
  yourSharePaise: bigint;
  participantCount: number;
  costPerParticipantPaise: bigint;
  categories: CategorySlice[];
  memberTotals: MemberTotals[];
  monthly: SpaceMonthlyPoint[];
}

function toBigInt(value: number | string | bigint | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function monthKeyFormatter(timeZone: string): Intl.DateTimeFormat | null {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
    });
  } catch {
    return null;
  }
}

function monthKeyInTimeZone(
  iso: string,
  formatter: Intl.DateTimeFormat | null,
): string | null {
  const date = parseISO(iso);
  if (!isValid(date)) return null;
  if (!formatter) {
    const local = format(date, 'yyyy-MM');
    return `${local}-01`;
  }
  let year = '';
  let month = '';
  for (const part of formatter.formatToParts(date)) {
    if (part.type === 'year') year = part.value;
    if (part.type === 'month') month = part.value;
  }
  if (!year || !month) return null;
  return `${year.padStart(4, '0')}-${month.padStart(2, '0')}-01`;
}

/** Active expenses grouped by calendar month in the supplied IANA timezone, oldest first. */
export function monthlySpend(
  expenses: readonly FeedExpense[],
  timeZone = 'UTC',
): SpaceMonthlyPoint[] {
  const formatter = monthKeyFormatter(timeZone);
  const totals = new Map<string, bigint>();
  for (const { expense } of expenses) {
    if (expense.status !== 'active') continue;
    const monthKey = monthKeyInTimeZone(expense.occurred_at, formatter);
    if (!monthKey) continue;
    totals.set(monthKey, (totals.get(monthKey) ?? 0n) + toBigInt(expense.amount_paise));
  }
  return [...totals.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([monthKey, spentPaise]) => ({ monthKey, spentPaise }));
}

export function computeSpaceAnalytics(
  expenses: readonly FeedExpense[],
  currentUserId: string,
  memberIds: Iterable<string> = [],
  timeZone = 'UTC',
): SpaceAnalytics {
  const base = computeTripAnalytics(expenses, currentUserId, null, memberIds);
  return {
    activeExpenses: base.activeExpenses,
    expenseCount: base.expenseCount,
    totalSpentPaise: base.totalSpentPaise,
    yourSharePaise: base.yourSharePaise,
    participantCount: base.participantCount,
    costPerParticipantPaise: base.costPerParticipantPaise,
    categories: base.categories,
    memberTotals: base.memberTotals,
    monthly: monthlySpend(base.activeExpenses, timeZone),
  };
}
