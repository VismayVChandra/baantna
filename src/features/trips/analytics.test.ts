import { describe, expect, it } from 'vitest';
import { dayKey } from '../expenses/format';
import type { ExpenseCategory, ExpenseRow, FeedExpense } from '../expenses/types';
import {
  activeExpenses,
  budgetUtilisation,
  categoryBreakdown,
  computeTripAnalytics,
  formatBudgetPercent,
  isPersonalExpense,
  tripCountdown,
} from './analytics';

const V = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const C = '44444444-4444-4444-8444-444444444444';
const D = '55555555-5555-4555-8555-555555555555';

interface FixtureOptions {
  id: string;
  title: string;
  category?: ExpenseCategory;
  paidBy: string;
  shares: Array<[userId: string, sharePaise: bigint]>;
  occurredAt: string;
  status?: ExpenseRow['status'];
}

function feedExpense({
  id,
  title,
  category = 'general',
  paidBy,
  shares,
  occurredAt,
  status = 'active',
}: FixtureOptions): FeedExpense {
  const total = shares.reduce((sum, [, share]) => sum + share, 0n);
  const expense: ExpenseRow = {
    id,
    space_id: 'trip-space',
    title,
    description: null,
    category,
    amount_paise: total.toString(),
    base_amount_paise: total.toString(),
    currency: 'INR',
    occurred_at: occurredAt,
    payment_method: 'upi',
    split_method: 'equal',
    status,
    created_by: paidBy,
    version: 1,
    receipt_url: null,
    receipt_path: null,
    original_currency: null,
    original_amount_paise: null,
    fx_rate: null,
    current_journal_id: null,
    voided_at: status === 'voided' ? occurredAt : null,
    voided_by: status === 'voided' ? paidBy : null,
    void_reason: status === 'voided' ? 'Duplicate' : null,
    created_at: occurredAt,
    updated_at: occurredAt,
  };
  return {
    expense,
    payers: [{ expense_id: id, user_id: paidBy, amount_paise: total.toString() }],
    participants: shares.map(([user_id, share]) => ({
      expense_id: id,
      user_id,
      share_paise: share.toString(),
      breakdown: null,
    })),
    commentCount: 0,
  };
}

/** Local-time timestamp so day-key grouping is stable in any test timezone. */
function localNoon(day: number): string {
  return new Date(2026, 11, day, 12, 0, 0).toISOString();
}

function fiveFriendsExpenses(): FeedExpense[] {
  return [
    feedExpense({
      id: 'cab',
      title: 'Cab from airport',
      category: 'transport',
      paidBy: V,
      shares: [
        [V, 10000n],
        [A, 10000n],
        [B, 10000n],
        [C, 10000n],
        [D, 10000n],
      ],
      occurredAt: localNoon(10),
    }),
    feedExpense({
      id: 'breakfast',
      title: 'Breakfast',
      category: 'food',
      paidBy: A,
      shares: [
        [V, 10000n],
        [A, 10000n],
        [B, 10000n],
        [C, 10000n],
      ],
      occurredAt: localNoon(11),
    }),
    feedExpense({
      id: 'water-sports',
      title: 'Water sports',
      category: 'activities',
      paidBy: B,
      shares: [
        [V, 20000n],
        [C, 20000n],
        [D, 20000n],
      ],
      occurredAt: localNoon(12),
    }),
    feedExpense({
      id: 'dinner',
      title: 'Dinner',
      category: 'food',
      paidBy: C,
      shares: [
        [V, 20000n],
        [A, 20000n],
        [B, 20000n],
        [C, 20000n],
        [D, 20000n],
      ],
      occurredAt: localNoon(12),
    }),
    feedExpense({
      id: 'shopping',
      title: 'Personal shopping',
      category: 'shopping',
      paidBy: D,
      shares: [[D, 30000n]],
      occurredAt: localNoon(13),
    }),
  ];
}

describe('tripCountdown', () => {
  it('labels upcoming, active, past and undated trips', () => {
    expect(tripCountdown('2026-12-28', '2027-01-02', new Date(2026, 11, 27, 12))).toEqual({
      phase: 'upcoming',
      label: 'in 1 day',
      days: 1,
      totalDays: 6,
    });
    expect(tripCountdown('2026-12-28', '2027-01-02', new Date(2026, 11, 20, 12))).toMatchObject({
      phase: 'upcoming',
      label: 'in 8 days',
      days: 8,
      totalDays: 6,
    });
    expect(tripCountdown('2026-12-28', '2027-01-02', new Date(2026, 11, 29, 12))).toEqual({
      phase: 'active',
      label: 'Day 2 of 6',
      days: 2,
      totalDays: 6,
    });
    expect(tripCountdown('2026-12-28', '2026-12-28', new Date(2026, 11, 28, 12))).toEqual({
      phase: 'active',
      label: 'Day 1 of 1',
      days: 1,
      totalDays: 1,
    });
    expect(tripCountdown('2027-01-02', '2027-01-02', new Date(2027, 0, 4, 12))).toEqual({
      phase: 'past',
      label: 'Ended 2 days ago',
      days: 2,
      totalDays: 1,
    });
    expect(tripCountdown('2027-01-02', '2027-01-02', new Date(2027, 0, 3, 12)).label).toBe(
      'Ended yesterday',
    );
    expect(tripCountdown(null, null, new Date(2026, 11, 27, 12))).toEqual({
      phase: 'undated',
      label: '',
      days: null,
      totalDays: null,
    });
  });

  it('handles open-ended trips and ignores invalid or reversed dates', () => {
    expect(tripCountdown('2026-12-28', null, new Date(2026, 11, 28, 12))).toEqual({
      phase: 'active',
      label: 'Day 1',
      days: 1,
      totalDays: null,
    });
    expect(tripCountdown(null, '2026-12-28', new Date(2026, 11, 28, 12))).toEqual({
      phase: 'active',
      label: 'Ends today',
      days: 1,
      totalDays: null,
    });
    expect(tripCountdown(null, '2026-12-28', new Date(2026, 11, 27, 12))).toEqual({
      phase: 'active',
      label: 'Happening now',
      days: null,
      totalDays: null,
    });
    expect(tripCountdown('2026-12-30', '2026-12-28', new Date(2026, 11, 27, 12))).toEqual({
      phase: 'upcoming',
      label: 'in 3 days',
      days: 3,
      totalDays: null,
    });
    expect(tripCountdown('2026-02-31', 'not-a-date', new Date(2026, 11, 27, 12)).phase).toBe(
      'undated',
    );
  });
});

describe('budget utilisation', () => {
  it('computes hand-checked percentages, remaining amount and over-budget state', () => {
    expect(budgetUtilisation(280000n, 300000)).toEqual({
      hasBudget: true,
      budgetPaise: 300000n,
      spentPaise: 280000n,
      remainingPaise: 20000n,
      overBudget: false,
      percent: 93.33,
    });
    expect(budgetUtilisation(280000n, '300000')).toMatchObject({
      percent: 93.33,
      overBudget: false,
    });
    expect(budgetUtilisation(250000n, 300000)).toEqual({
      hasBudget: true,
      budgetPaise: 300000n,
      spentPaise: 250000n,
      remainingPaise: 50000n,
      overBudget: false,
      percent: 83.33,
    });
    expect(budgetUtilisation(350000n, 300000)).toEqual({
      hasBudget: true,
      budgetPaise: 300000n,
      spentPaise: 350000n,
      remainingPaise: -50000n,
      overBudget: true,
      percent: 116.66,
    });
    expect(budgetUtilisation(280000n, 280000)).toMatchObject({
      percent: 100,
      overBudget: false,
      remainingPaise: 0n,
    });
  });

  it('has no budget when budget is missing, zero or negative and clamps spend at zero', () => {
    for (const budget of [null, undefined, 0, '0', -100]) {
      expect(budgetUtilisation(12345n, budget)).toEqual({
        hasBudget: false,
        budgetPaise: null,
        spentPaise: 12345n,
        remainingPaise: null,
        overBudget: false,
        percent: 0,
      });
    }
    expect(budgetUtilisation(-500n, 10000).spentPaise).toBe(0n);
  });

  it('formats budget percentages for display', () => {
    expect(formatBudgetPercent(93.33)).toBe('93.3%');
    expect(formatBudgetPercent(100)).toBe('100%');
    expect(formatBudgetPercent(25)).toBe('25%');
    expect(formatBudgetPercent(0)).toBe('0%');
    expect(formatBudgetPercent(-3)).toBe('0%');
    expect(formatBudgetPercent(Number.NaN)).toBe('0%');
  });
});

describe('five-friends trip analytics', () => {
  it('matches the hand-calculated totals, shares, member totals and daily series', () => {
    const expenses = fiveFriendsExpenses();
    const analytics = computeTripAnalytics(expenses, V, 300000, [V, A, B, C, D]);

    expect(analytics.expenseCount).toBe(5);
    expect(analytics.activeExpenses).toHaveLength(5);
    expect(analytics.totalSpentPaise).toBe(280000n);
    expect(analytics.yourSharePaise).toBe(60000n);
    expect(analytics.participantCount).toBe(5);
    expect(analytics.costPerParticipantPaise).toBe(56000n);
    expect(analytics.personalCount).toBe(1);
    expect(analytics.budget).toMatchObject({
      hasBudget: true,
      budgetPaise: 300000n,
      remainingPaise: 20000n,
      overBudget: false,
      percent: 93.33,
    });

    expect(
      analytics.categories.map((slice) => [
        slice.category,
        slice.amountPaise,
        slice.percent,
      ]),
    ).toEqual([
      ['food', 140000n, 50],
      ['activities', 60000n, 21.4],
      ['transport', 50000n, 17.8],
      ['shopping', 30000n, 10.7],
    ]);

    const members = Object.fromEntries(
      analytics.memberTotals.map((row) => [
        row.userId,
        [row.paidPaise, row.consumedPaise] as const,
      ]),
    );
    expect(members[V]).toEqual([50000n, 60000n]);
    expect(members[A]).toEqual([40000n, 40000n]);
    expect(members[B]).toEqual([60000n, 40000n]);
    expect(members[C]).toEqual([100000n, 60000n]);
    expect(members[D]).toEqual([30000n, 80000n]);

    const dayOf = (iso: string) => dayKey(iso);
    expect(
      analytics.daily.map((point) => [
        point.date,
        point.spentPaise,
        point.cumulativePaise,
      ]),
    ).toEqual([
      [dayOf(localNoon(10)), 50000n, 50000n],
      [dayOf(localNoon(11)), 40000n, 90000n],
      [dayOf(localNoon(12)), 160000n, 250000n],
      [dayOf(localNoon(13)), 30000n, 280000n],
    ]);
  });

  it('excludes voided expenses from every spending chart and total', () => {
    const expenses = fiveFriendsExpenses();
    const voided = feedExpense({
      id: 'voided-dinner',
      title: 'Duplicate dinner',
      category: 'food',
      paidBy: C,
      shares: [
        [V, 20000n],
        [A, 20000n],
        [B, 20000n],
        [C, 20000n],
        [D, 20000n],
      ],
      occurredAt: localNoon(12),
      status: 'voided',
    });
    const analytics = computeTripAnalytics([...expenses, voided], V, 300000, [V, A, B, C, D]);

    expect(analytics.expenseCount).toBe(5);
    expect(analytics.totalSpentPaise).toBe(280000n);
    expect(analytics.yourSharePaise).toBe(60000n);
    expect(analytics.personalCount).toBe(1);
    expect(activeExpenses([...expenses, voided]).map((item) => item.expense.id)).not.toContain(
      'voided-dinner',
    );
    expect(analytics.categories.find((slice) => slice.category === 'food')?.amountPaise).toBe(
      140000n,
    );
    expect(analytics.memberTotals.find((row) => row.userId === C)?.paidPaise).toBe(100000n);
    expect(analytics.daily.at(-1)?.cumulativePaise).toBe(280000n);
  });

  it('keeps zero-activity members and marks single-participant expenses as personal', () => {
    const expenses = fiveFriendsExpenses();
    const zeroMember = '66666666-6666-4666-8666-666666666666';
    const analytics = computeTripAnalytics(expenses, zeroMember, null, [V, A, B, C, D, zeroMember]);

    expect(analytics.memberTotals.find((row) => row.userId === zeroMember)).toEqual({
      userId: zeroMember,
      paidPaise: 0n,
      consumedPaise: 0n,
    });
    expect(analytics.yourSharePaise).toBe(0n);
    expect(analytics.budget.hasBudget).toBe(false);
    expect(isPersonalExpense(expenses.at(-1)!)).toBe(true);
    expect(isPersonalExpense(expenses[0]!)).toBe(false);
  });

  it('returns empty analytics cleanly when there are no active expenses', () => {
    const analytics = computeTripAnalytics([], V, 300000, [V, A]);
    expect(analytics.totalSpentPaise).toBe(0n);
    expect(analytics.costPerParticipantPaise).toBe(0n);
    expect(analytics.participantCount).toBe(0);
    expect(analytics.categories).toEqual([]);
    expect(analytics.daily).toEqual([]);
    expect(categoryBreakdown([], 0n)).toEqual([]);
  });
});
