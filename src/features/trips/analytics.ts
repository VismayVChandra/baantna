/**
 * Trip analytics derived from existing expense/balance data.
 *
 * Definitions mirror docs/03-financial-engine.md §5 "Space analytics definitions":
 * - totals, category split, paid/consumed and daily series include active expenses only
 *   (voided expenses are excluded);
 * - net positions come from ledger-derived `space_member_balances`, not from expense rows;
 * - cost per participant divides by distinct participants, never by all members.
 */
import { roundHalfUpDiv } from '../../lib/finance/money';
import { dayKey } from '../expenses/format';
import type { BigIntLike } from '../spaces/types';
import type { ExpenseCategory, FeedExpense } from '../expenses/types';

export type TripPhase = 'undated' | 'upcoming' | 'active' | 'past';

/** Human display for a budget share: "93.3%", "100%", "0%". */
export function formatBudgetPercent(percent: number): string {
  if (!Number.isFinite(percent) || percent <= 0) return '0%';
  if (Number.isInteger(percent)) return `${percent}%`;
  return `${percent.toFixed(1).replace(/\.0$/, '')}%`;
}

export interface TripCountdown {
  phase: TripPhase;
  /** Human label for the days chip: "in 6 days", "Day 2 of 5", "Ended 3 days ago". */
  label: string;
  /** Days until start, current day number, or days since end depending on phase. */
  days: number | null;
  totalDays: number | null;
}

export interface BudgetUtilisation {
  hasBudget: boolean;
  budgetPaise: bigint | null;
  spentPaise: bigint;
  /** Budget minus spent (negative when over budget). */
  remainingPaise: bigint | null;
  overBudget: boolean;
  /** Spent / budget × 100 truncated to 2 decimals; may exceed 100. */
  percent: number;
}

export interface CategorySlice {
  category: ExpenseCategory;
  amountPaise: bigint;
  /** Share of total active spend, truncated to 1 decimal. */
  percent: number;
}

export interface MemberTotals {
  userId: string;
  paidPaise: bigint;
  consumedPaise: bigint;
}

export interface DailyCumulativePoint {
  /** Local calendar day key, e.g. "2026-12-28". */
  date: string;
  spentPaise: bigint;
  cumulativePaise: bigint;
}

export interface TripAnalytics {
  activeExpenses: FeedExpense[];
  expenseCount: number;
  totalSpentPaise: bigint;
  yourSharePaise: bigint;
  participantCount: number;
  costPerParticipantPaise: bigint;
  personalCount: number;
  budget: BudgetUtilisation;
  categories: CategorySlice[];
  memberTotals: MemberTotals[];
  daily: DailyCumulativePoint[];
}

const MS_PER_DAY = 86_400_000;

function toBigInt(value: BigIntLike | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

/** Day number for a SQL date ("YYYY-MM-DD"), or null when missing/invalid. */
function dateOnlyToDayNumber(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(ms / MS_PER_DAY);
}

function localDayNumber(now: Date): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / MS_PER_DAY);
}

/** Countdown / in-progress / ended state for the trip dates chip. */
export function tripCountdown(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  now: Date = new Date(),
): TripCountdown {
  const start = dateOnlyToDayNumber(startDate);
  const rawEnd = dateOnlyToDayNumber(endDate);
  const end = rawEnd !== null && start !== null && rawEnd < start ? null : rawEnd;
  const today = localDayNumber(now);

  if (start === null && end === null) {
    return { phase: 'undated', label: '', days: null, totalDays: null };
  }

  if (start !== null && today < start) {
    const days = start - today;
    return {
      phase: 'upcoming',
      label: days === 1 ? 'in 1 day' : `in ${days} days`,
      days,
      totalDays: end !== null ? end - start + 1 : null,
    };
  }

  if (end !== null && today > end) {
    const days = today - end;
    return {
      phase: 'past',
      label: days === 1 ? 'Ended yesterday' : `Ended ${days} days ago`,
      days,
      totalDays: start !== null ? end - start + 1 : null,
    };
  }

  if (start !== null) {
    const totalDays = end !== null ? end - start + 1 : null;
    const dayNumber = today - start + 1;
    return {
      phase: 'active',
      label: totalDays !== null ? `Day ${dayNumber} of ${totalDays}` : `Day ${dayNumber}`,
      days: dayNumber,
      totalDays,
    };
  }

  // Only an end date is known and we have not passed it.
  if (end !== null && today === end) {
    return { phase: 'active', label: 'Ends today', days: 1, totalDays: null };
  }
  return { phase: 'active', label: 'Happening now', days: null, totalDays: null };
}

/** Trip budget utilisation (never blocked; over-budget is shown with words). */
export function budgetUtilisation(
  totalSpentPaise: bigint,
  budgetPaise: BigIntLike | null | undefined,
): BudgetUtilisation {
  const budget = toBigInt(budgetPaise);
  if (budget <= 0n) {
    return {
      hasBudget: false,
      budgetPaise: null,
      spentPaise: totalSpentPaise,
      remainingPaise: null,
      overBudget: false,
      percent: 0,
    };
  }
  const spent = totalSpentPaise < 0n ? 0n : totalSpentPaise;
  return {
    hasBudget: true,
    budgetPaise: budget,
    spentPaise: spent,
    remainingPaise: budget - spent,
    overBudget: spent > budget,
    percent: Number((spent * 10_000n) / budget) / 100,
  };
}

export function activeExpenses(expenses: readonly FeedExpense[]): FeedExpense[] {
  return expenses.filter((item) => item.expense.status === 'active');
}

/** Single-participant expenses are personal purchases inside the shared trip. */
export function isPersonalExpense(item: Pick<FeedExpense, 'participants'>): boolean {
  return item.participants.length === 1;
}

export function categoryBreakdown(
  expenses: readonly FeedExpense[],
  totalSpentPaise: bigint,
): CategorySlice[] {
  const totals = new Map<ExpenseCategory, bigint>();
  for (const { expense } of expenses) {
    if (expense.status !== 'active') continue;
    totals.set(expense.category, (totals.get(expense.category) ?? 0n) + toBigInt(expense.amount_paise));
  }
  const slices: CategorySlice[] = [...totals.entries()]
    .filter(([, amount]) => amount > 0n)
    .map(([category, amountPaise]) => ({
      category,
      amountPaise,
      percent:
        totalSpentPaise > 0n ? Number((amountPaise * 1_000n) / totalSpentPaise) / 10 : 0,
    }));
  slices.sort((a, b) => {
    if (a.amountPaise !== b.amountPaise) return a.amountPaise > b.amountPaise ? -1 : 1;
    return a.category.localeCompare(b.category);
  });
  return slices;
}

/** Paid (payers) and consumed (participant shares) per member over active expenses. */
export function memberPaidAndConsumed(
  expenses: readonly FeedExpense[],
  memberIds: Iterable<string> = [],
): MemberTotals[] {
  const totals = new Map<string, { paid: bigint; consumed: bigint }>();
  const ensure = (userId: string) => {
    let row = totals.get(userId);
    if (!row) {
      row = { paid: 0n, consumed: 0n };
      totals.set(userId, row);
    }
    return row;
  };
  for (const id of memberIds) ensure(id);
  for (const { expense, payers, participants } of expenses) {
    if (expense.status !== 'active') continue;
    for (const payer of payers) {
      ensure(payer.user_id).paid += toBigInt(payer.amount_paise);
    }
    for (const participant of participants) {
      ensure(participant.user_id).consumed += toBigInt(participant.share_paise);
    }
  }
  return [...totals.entries()]
    .map(([userId, row]) => ({ userId, paidPaise: row.paid, consumedPaise: row.consumed }))
    .sort((a, b) => {
      if (a.consumedPaise !== b.consumedPaise) return a.consumedPaise > b.consumedPaise ? -1 : 1;
      if (a.paidPaise !== b.paidPaise) return a.paidPaise > b.paidPaise ? -1 : 1;
      return a.userId.localeCompare(b.userId);
    });
}

/** Active spend per local day with a running cumulative total (chronological). */
export function dailyCumulative(expenses: readonly FeedExpense[]): DailyCumulativePoint[] {
  const byDay = new Map<string, bigint>();
  for (const { expense } of expenses) {
    if (expense.status !== 'active') continue;
    const key = dayKey(expense.occurred_at);
    byDay.set(key, (byDay.get(key) ?? 0n) + toBigInt(expense.amount_paise));
  }
  const days = [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  let running = 0n;
  return days.map(([date, spentPaise]) => {
    running += spentPaise;
    return { date, spentPaise, cumulativePaise: running };
  });
}

export function computeTripAnalytics(
  expenses: readonly FeedExpense[],
  currentUserId: string,
  budgetPaise: BigIntLike | null | undefined,
  memberIds: Iterable<string> = [],
): TripAnalytics {
  const active = activeExpenses(expenses);
  let totalSpentPaise = 0n;
  let yourSharePaise = 0n;
  let personalCount = 0;
  const participants = new Set<string>();

  for (const item of active) {
    totalSpentPaise += toBigInt(item.expense.amount_paise);
    if (item.participants.length === 1) personalCount += 1;
    for (const participant of item.participants) {
      participants.add(participant.user_id);
      if (participant.user_id === currentUserId) {
        yourSharePaise += toBigInt(participant.share_paise);
      }
    }
  }

  const participantCount = participants.size;
  const costPerParticipantPaise =
    participantCount > 0
      ? roundHalfUpDiv(totalSpentPaise, BigInt(participantCount))
      : 0n;

  return {
    activeExpenses: active,
    expenseCount: active.length,
    totalSpentPaise,
    yourSharePaise,
    participantCount,
    costPerParticipantPaise,
    personalCount,
    budget: budgetUtilisation(totalSpentPaise, budgetPaise),
    categories: categoryBreakdown(active, totalSpentPaise),
    memberTotals: memberPaidAndConsumed(active, memberIds),
    daily: dailyCumulative(active),
  };
}
