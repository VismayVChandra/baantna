import { describe, expect, it } from 'vitest';
import type { PersonalCategoryRow, PersonalTransactionRow } from '../money/types';
import { derivePsychologyInsights } from './derive';
import type { SpendingDecisionRow } from './types';

const now = new Date('2026-12-15T12:00:00Z');

function tx(partial: Partial<PersonalTransactionRow>): PersonalTransactionRow {
  return {
    id: Math.random().toString(36),
    user_id: 'u1',
    type: 'expense',
    amount_paise: '10000',
    category_id: 'c-food',
    title: 'Item',
    note: null,
    tag: null,
    occurred_at: '2026-12-10T10:00:00Z',
    refund_of: null,
    idempotency_key: null,
    journal_id: null,
    created_at: '2026-12-10T10:00:00Z',
    updated_at: '2026-12-10T10:00:00Z',
    deleted_at: null,
    ...partial,
  };
}

const categories: PersonalCategoryRow[] = [
  {
    id: 'c-food',
    user_id: null,
    system_key: 'food',
    kind: 'expense',
    name: 'Food',
    icon: 'utensils',
    color: '#E4572E',
    sort_order: 1,
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'c-fun',
    user_id: 'u1',
    system_key: null,
    kind: 'expense',
    name: 'Fun',
    icon: 'ticket',
    color: '#5E60CE',
    sort_order: 2,
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
  },
];

function decision(partial: Partial<SpendingDecisionRow>): SpendingDecisionRow {
  return {
    id: Math.random().toString(36),
    user_id: 'u1',
    amount_paise: '50000',
    wishlist_item_id: null,
    goal_id: null,
    action: 'skipped',
    redirected_paise: '0',
    avoided_paise: '50000',
    note: null,
    created_at: '2026-12-14T10:00:00Z',
    ...partial,
  };
}

describe('derivePsychologyInsights', () => {
  it('breaks down tags and keeps avoid vs redirected separate', () => {
    const transactions = [
      tx({ amount_paise: '20000', tag: 'necessary', category_id: 'c-food', occurred_at: '2026-12-10T10:00:00Z' }),
      tx({ amount_paise: '10000', tag: 'planned', category_id: 'c-food', occurred_at: '2026-11-10T10:00:00Z' }),
      tx({ amount_paise: '5000', tag: 'unplanned', category_id: 'c-fun', occurred_at: '2026-12-11T10:00:00Z' }),
      tx({ amount_paise: '3000', tag: 'impulse', category_id: 'c-fun', occurred_at: '2026-12-12T10:00:00Z' }),
      tx({ amount_paise: '2000', tag: null, category_id: null, occurred_at: '2026-10-12T10:00:00Z' }),
      // Ignored: income, refund and deleted expense
      tx({ amount_paise: '99999', type: 'income', tag: 'planned' }),
      tx({ amount_paise: '99999', type: 'refund', tag: 'planned' }),
      tx({ amount_paise: '99999', tag: 'planned', deleted_at: '2026-12-01T00:00:00Z' }),
    ];
    const decisions = [
      // skipped: avoided 500, redirected 0
      decision({ action: 'skipped', amount_paise: '50000', avoided_paise: '50000', redirected_paise: '0' }),
      // full redirect: redirected 300, avoided 0 (not avoided)
      decision({ action: 'redirected_full', amount_paise: '30000', avoided_paise: '0', redirected_paise: '30000' }),
      // partial redirect: redirected 200, avoided 0
      decision({ action: 'redirected_partial', amount_paise: '50000', avoided_paise: '0', redirected_paise: '20000' }),
      // spent
      decision({ action: 'spent', amount_paise: '15000', avoided_paise: '0', redirected_paise: '0' }),
    ];

    const result = derivePsychologyInsights({ transactions, decisions, categories, now, months: 6 });

    expect(result.expenseTotalPaise).toBe(40000n);
    expect(result.taggedTotalPaise).toBe(38000n);
    expect(result.untaggedTotalPaise).toBe(2000n);

    const byTag = Object.fromEntries(result.tagBreakdown.map((row) => [row.tag, row]));
    expect(byTag.necessary?.amountPaise).toBe(20000n);
    expect(byTag.planned?.amountPaise).toBe(10000n);
    expect(byTag.unplanned?.amountPaise).toBe(5000n);
    expect(byTag.impulse?.amountPaise).toBe(3000n);
    expect(byTag.null?.amountPaise).toBe(2000n);
    expect(byTag.necessary?.count).toBe(1);
    expect(byTag.necessary?.share).toBe(50);

    // Avoided and redirected must not be conflated.
    expect(result.decisions.redirectedPaise).toBe(50000n);
    expect(result.decisions.avoidedPaise).toBe(50000n);
    expect(result.decisions.spentViaDecisionPaise).toBe(15000n);
    expect(result.decisions.decisionCount).toBe(4);
    expect(result.decisions.redirectCount).toBe(2);
    expect(result.decisions.skippedCount).toBe(1);
    expect(result.decisions.spentCount).toBe(1);

    // Category breakdown ordered by amount
    expect(result.categoryBreakdown[0]).toMatchObject({ name: 'Food', amountPaise: 30000n });
    expect(result.categoryBreakdown[1]).toMatchObject({ name: 'Fun', amountPaise: 8000n });
    expect(result.categoryBreakdown[2]).toMatchObject({ name: 'Uncategorised', amountPaise: 2000n });

    // Six-month trend includes the current month and the older untagged expense
    expect(result.monthlyTrend).toHaveLength(6);
    const current = result.monthlyTrend[result.monthlyTrend.length - 1]!;
    expect(current.monthKey).toBe('2026-12-01');
    expect(current.totalPaise).toBe(28000n);
    expect(current.plannedPaise).toBe(20000n);
    expect(current.unplannedPaise).toBe(8000n);
    const october = result.monthlyTrend.find((point) => point.monthKey === '2026-10-01')!;
    expect(october.untaggedPaise).toBe(2000n);
    expect(october.plannedPaise).toBe(0n);
  });

  it('returns zeroed output for no transactions or decisions', () => {
    const result = derivePsychologyInsights({ transactions: [], decisions: [], categories, now });
    expect(result.expenseTotalPaise).toBe(0n);
    expect(result.categoryBreakdown).toEqual([]);
    expect(result.decisions).toMatchObject({
      decisionCount: 0,
      redirectedPaise: 0n,
      avoidedPaise: 0n,
    });
    expect(result.monthlyTrend).toHaveLength(6);
  });
});
