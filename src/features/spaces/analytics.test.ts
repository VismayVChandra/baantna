import { describe, expect, it } from 'vitest';
import type { ExpenseCategory, ExpenseRow, FeedExpense } from '../expenses/types';
import { computeSpaceAnalytics, monthlySpend } from './analytics';

const V = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const OUTSIDER = '44444444-4444-4444-8444-444444444444';

interface FixtureOptions {
  id: string;
  category?: ExpenseCategory;
  paidBy: string;
  shares: Array<[string, bigint]>;
  occurredAt: string;
  status?: ExpenseRow['status'];
}

function feedExpense({
  id,
  category = 'general',
  paidBy,
  shares,
  occurredAt,
  status = 'active',
}: FixtureOptions): FeedExpense {
  const total = shares.reduce((sum, [, share]) => sum + share, 0n);
  const expense: ExpenseRow = {
    id,
    space_id: 'space-1',
    title: `Expense ${id}`,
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

describe('monthlySpend', () => {
  it('groups active expenses by profile-timezone month, oldest first', () => {
    const expenses = [
      // 30 Nov 2026 20:00 UTC = 1 Dec 2026 01:30 IST.
      feedExpense({
        id: 'boundary',
        category: 'food',
        paidBy: V,
        shares: [
          [V, 5000n],
          [A, 5000n],
        ],
        occurredAt: '2026-11-30T20:00:00.000Z',
      }),
      feedExpense({
        id: 'jan',
        category: 'transport',
        paidBy: A,
        shares: [
          [V, 3000n],
          [A, 3000n],
        ],
        occurredAt: '2027-01-15T10:00:00.000Z',
      }),
      feedExpense({
        id: 'dec',
        category: 'food',
        paidBy: B,
        shares: [
          [B, 7000n],
          [V, 7000n],
        ],
        occurredAt: '2026-12-20T10:00:00.000Z',
      }),
      feedExpense({
        id: 'voided',
        category: 'food',
        paidBy: V,
        shares: [
          [V, 99900n],
          [A, 99900n],
        ],
        occurredAt: '2026-12-21T10:00:00.000Z',
        status: 'voided',
      }),
    ];

    expect(monthlySpend(expenses, 'Asia/Kolkata')).toEqual([
      { monthKey: '2026-12-01', spentPaise: 24000n },
      { monthKey: '2027-01-01', spentPaise: 6000n },
    ]);
    expect(monthlySpend(expenses, 'UTC')).toEqual([
      { monthKey: '2026-11-01', spentPaise: 10000n },
      { monthKey: '2026-12-01', spentPaise: 14000n },
      { monthKey: '2027-01-01', spentPaise: 6000n },
    ]);
  });

  it('falls back to the local calendar when the timezone is invalid', () => {
    const local = new Date(2026, 11, 31, 23, 30, 0);
    const result = monthlySpend(
      [
        feedExpense({
          id: 'local',
          paidBy: V,
          shares: [[V, 1234n]],
          occurredAt: local.toISOString(),
        }),
      ],
      'Not/AZone',
    );
    expect(result).toEqual([{ monthKey: '2026-12-01', spentPaise: 1234n }]);
  });

  it('returns an empty series when there are no active expenses', () => {
    expect(monthlySpend([], 'Asia/Kolkata')).toEqual([]);
    expect(
      monthlySpend(
        [
          feedExpense({
            id: 'voided',
            paidBy: V,
            shares: [[V, 100n]],
            occurredAt: '2026-12-01T10:00:00.000Z',
            status: 'voided',
          }),
        ],
        'UTC',
      ),
    ).toEqual([]);
  });
});

describe('computeSpaceAnalytics', () => {
  function spaceExpenses(): FeedExpense[] {
    return [
      feedExpense({
        id: 'cab',
        category: 'transport',
        paidBy: V,
        shares: [
          [V, 10000n],
          [A, 10000n],
        ],
        occurredAt: '2026-12-10T10:00:00.000Z',
      }),
      // Single-participant personal expense: A consumes but V pays.
      feedExpense({
        id: 'snack',
        category: 'food',
        paidBy: V,
        shares: [[A, 5000n]],
        occurredAt: '2026-12-11T10:00:00.000Z',
      }),
      // Paid by two members (multi-payer) and shared by two.
      feedExpense({
        id: 'dinner',
        category: 'food',
        paidBy: B,
        shares: [
          [A, 15000n],
          [B, 15000n],
        ],
        occurredAt: '2026-12-12T10:00:00.000Z',
      }),
      feedExpense({
        id: 'voided',
        category: 'shopping',
        paidBy: B,
        shares: [
          [A, 90000n],
          [B, 90000n],
        ],
        occurredAt: '2026-12-13T10:00:00.000Z',
        status: 'voided',
      }),
    ];
  }

  it('uses active expenses only and computes totals, shares and categories', () => {
    const analytics = computeSpaceAnalytics(
      spaceExpenses(),
      V,
      [V, A, B],
      'UTC',
    );

    // 200 + 50 + 300 = 550 (INR 5.50? fixtures are paise: 55,000 paise).
    expect(analytics.expenseCount).toBe(3);
    expect(analytics.totalSpentPaise).toBe(55000n);
    // V's share: 10,000 from cab; snack has A only; dinner A+B.
    expect(analytics.yourSharePaise).toBe(10000n);
    expect(analytics.participantCount).toBe(3);
    expect(analytics.costPerParticipantPaise).toBe(18333n); // half-up 55000 / 3
    expect(analytics.categories.map((slice) => [slice.category, slice.amountPaise])).toEqual([
      ['food', 35000n],
      ['transport', 20000n],
    ]);
    expect(analytics.monthly).toEqual([
      { monthKey: '2026-12-01', spentPaise: 55000n },
    ]);
  });

  it('derives paid/consumed per member from active rows only and keeps zero rows', () => {
    const analytics = computeSpaceAnalytics(
      spaceExpenses(),
      V,
      [V, A, B, OUTSIDER],
      'UTC',
    );
    const byId = new Map(analytics.memberTotals.map((row) => [row.userId, row]));

    expect(byId.get(V)).toEqual({ userId: V, paidPaise: 25000n, consumedPaise: 10000n });
    // A: paid 0, consumed 10000 + 5000 + 15000 = 30000.
    expect(byId.get(A)).toEqual({ userId: A, paidPaise: 0n, consumedPaise: 30000n });
    // B: paid 30000, consumed 15000.
    expect(byId.get(B)).toEqual({ userId: B, paidPaise: 30000n, consumedPaise: 15000n });
    expect(byId.get(OUTSIDER)).toEqual({
      userId: OUTSIDER,
      paidPaise: 0n,
      consumedPaise: 0n,
    });
  });

  it('handles an empty space without dividing by zero', () => {
    const analytics = computeSpaceAnalytics([], V, [V], 'Asia/Kolkata');
    expect(analytics.expenseCount).toBe(0);
    expect(analytics.totalSpentPaise).toBe(0n);
    expect(analytics.costPerParticipantPaise).toBe(0n);
    expect(analytics.participantCount).toBe(0);
    expect(analytics.categories).toEqual([]);
    expect(analytics.monthly).toEqual([]);
  });
});
