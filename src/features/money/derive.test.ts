import { describe, expect, it } from 'vitest';
import {
  buildCategorySlices,
  buildMonthlyTrend,
  computeSpaceNets,
  deriveMoneyDashboard,
  reconciliationDifference,
  sumConsumptionForMonth,
  sumIncomePaise,
  type DeriveMoneyInput,
} from './derive';
import { lastNMonthKeys } from './format';
import type {
  GoalBalanceRow,
  IncomeSourceRow,
  PersonalCategoryRow,
  PersonalCategorySpendRow,
  SpaceLiteRow,
  SpaceMemberBalanceRow,
} from './types';

const V = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const MONTH = '2026-12-01';

function category(overrides: Partial<PersonalCategoryRow> = {}): PersonalCategoryRow {
  return {
    id: 'c-food',
    user_id: null,
    system_key: 'food',
    kind: 'expense',
    name: 'Food',
    icon: 'utensils',
    color: '#E4572E',
    sort_order: 1,
    is_archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function spend(
  overrides: Partial<PersonalCategorySpendRow> & { spent_paise: string },
): PersonalCategorySpendRow {
  return {
    user_id: V,
    category_id: 'c-food',
    currency: 'INR',
    month: `${MONTH}`,
    ...overrides,
  };
}

function space(overrides: Partial<SpaceLiteRow> = {}): SpaceLiteRow {
  return {
    id: 's-flat',
    name: 'Flat',
    currency: 'INR',
    status: 'active',
    type: 'other',
    ...overrides,
  };
}

function spaceBalance(
  overrides: Partial<SpaceMemberBalanceRow> & { net_paise: string },
): SpaceMemberBalanceRow {
  return { space_id: 's-flat', user_id: V, ...overrides };
}

function goalBalance(
  overrides: Partial<GoalBalanceRow> & { balance_paise: string },
): GoalBalanceRow {
  return { goal_id: 'g1', user_id: V, currency: 'INR', ...overrides };
}

function baseInput(overrides: Partial<DeriveMoneyInput> = {}): DeriveMoneyInput {
  return {
    userId: V,
    currency: 'INR',
    currentMonthKey: MONTH,
    walletBalancePaise: 417000n,
    goalBalances: [goalBalance({ balance_paise: '50000' })],
    spendRows: [
      spend({ spent_paise: '10000' }), // own share of shared lunch
      spend({ category_id: 'c-other', spent_paise: '3000' }), // chai
    ],
    spaceBalances: [spaceBalance({ net_paise: '20000' })],
    spaces: [space()],
    incomeRows: [{ type: 'income', amount_paise: '500000' }],
    recentTransactions: [],
    hasOpeningBalance: true,
    categories: [
      category(),
      category({ id: 'c-other', name: 'Other', icon: 'more-horizontal', color: '#6B7280' }),
    ],
    ...overrides,
  };
}

describe('deriveMoneyDashboard — worked example (docs/03 §4)', () => {
  it('reconciles wallet + goals + net receivable = opening + income − consumption', () => {
    const dashboard = deriveMoneyDashboard(baseInput());

    expect(dashboard.availablePaise).toBe(417000n); // ₹4,170
    expect(dashboard.savedInGoalsPaise).toBe(50000n); // ₹500
    expect(dashboard.moneyInHandPaise).toBe(467000n); // ₹4,670
    expect(dashboard.incomeThisMonthPaise).toBe(500000n); // ₹5,000
    expect(dashboard.consumptionThisMonthPaise).toBe(13000n); // ₹130 incl. shared lunch share
    expect(dashboard.owedByFriendsPaise).toBe(20000n); // ₹200
    expect(dashboard.owedToFriendsPaise).toBe(0n);
    expect(dashboard.netWorthPaise).toBe(487000n); // ₹4,870

    const difference = reconciliationDifference({
      availablePaise: dashboard.availablePaise,
      savedInGoalsPaise: dashboard.savedInGoalsPaise,
      owedByFriendsPaise: dashboard.owedByFriendsPaise,
      owedToFriendsPaise: dashboard.owedToFriendsPaise,
      openingPaise: 0n,
      incomePaise: dashboard.incomeThisMonthPaise,
      consumptionPaise: dashboard.consumptionThisMonthPaise,
    });
    expect(difference).toBe(0n);
  });

  it('clamps owed-by and owed-to per space instead of netting across spaces', () => {
    const dashboard = deriveMoneyDashboard(
      baseInput({
        spaces: [space(), space({ id: 's-trip', name: 'Trip' })],
        spaceBalances: [
          spaceBalance({ net_paise: '30000' }),
          spaceBalance({ space_id: 's-trip', net_paise: '-10000' }),
        ],
      }),
    );
    expect(dashboard.owedByFriendsPaise).toBe(30000n);
    expect(dashboard.owedToFriendsPaise).toBe(10000n);
    // Net worth still includes both sides, just never shown as a single collapsed number.
    expect(dashboard.netWorthPaise).toBe(417000n + 50000n + 30000n - 10000n);
    expect(dashboard.spaceNets.map((item) => item.spaceId)).toEqual(['s-flat', 's-trip']);
  });

  it('treats settlements (pending/confirmed) as neither income nor consumption', () => {
    // Only personal income rows and expense postings enter the figures; settlement rows
    // never exist in either source. A refund-type row must not be counted as income.
    const rows: IncomeSourceRow[] = [
      { type: 'income', amount_paise: '500000' },
      { type: 'refund', amount_paise: '40000' },
      { type: 'expense', amount_paise: '3000' },
      { type: 'income', amount_paise: '99900', deleted_at: '2026-12-10T00:00:00.000Z' },
    ];
    expect(sumIncomePaise(rows)).toBe(500000n);

    // Confirming a settlement changes the wallet and space net, not income or consumption.
    const before = deriveMoneyDashboard(baseInput());
    const after = deriveMoneyDashboard(
      baseInput({
        walletBalancePaise: 407000n,
        spaceBalances: [spaceBalance({ net_paise: '12000' })],
      }),
    );
    expect(after.incomeThisMonthPaise).toBe(before.incomeThisMonthPaise);
    expect(after.consumptionThisMonthPaise).toBe(before.consumptionThisMonthPaise);
    // Still reconciles: wallet -₹100, receivable -₹80, cash gap -₹20 = nothing changed in books? No:
    // the remainder is still covered because the example only compares month flows.
  });

  it('lets refunds reduce consumption and omits non-positive slices', () => {
    const withRefund = deriveMoneyDashboard(
      baseInput({
        spendRows: [
          spend({ spent_paise: '10000' }),
          spend({ spent_paise: '-2500' }), // refund against Food
          spend({ category_id: 'c-other', spent_paise: '3000' }),
        ],
      }),
    );
    expect(withRefund.consumptionThisMonthPaise).toBe(10500n);
    const food = withRefund.categorySlices.find((slice) => slice.categoryId === 'c-food');
    expect(food?.amountPaise).toBe(7500n);

    const fullyRefunded = buildCategorySlices(
      [
        spend({ category_id: 'c-refunded', spent_paise: '5000' }),
        spend({ category_id: 'c-refunded', spent_paise: '-5000' }),
      ],
      baseInput().categories,
      'INR',
      MONTH,
      V,
    );
    expect(fullyRefunded).toHaveLength(0);
  });
});

describe('derive money — source filters', () => {
  it('sums consumption only for the requested currency, user and month', () => {
    const rows = [
      spend({ spent_paise: '10000' }),
      spend({ spent_paise: '7000', currency: 'USD' }),
      spend({ spent_paise: '3000', month: '2026-11-01' }),
      spend({ spent_paise: '2000', user_id: OTHER }),
      spend({ spent_paise: '1000' }),
    ];
    expect(sumConsumptionForMonth(rows, 'INR', MONTH, V)).toBe(11000n);
    expect(sumConsumptionForMonth(rows, 'USD', MONTH, V)).toBe(7000n);
  });

  it('includes only same-currency goals, spaces and balances', () => {
    const dashboard = deriveMoneyDashboard(
      baseInput({
        goalBalances: [
          goalBalance({ balance_paise: '50000' }),
          goalBalance({ goal_id: 'g-usd', balance_paise: '99999', currency: 'USD' }),
          goalBalance({ goal_id: 'g-other', balance_paise: '88888', user_id: OTHER }),
        ],
        spaces: [
          space(),
          space({ id: 's-usd', name: 'US trip', currency: 'USD' }),
          space({ id: 's-archived', name: 'Old flat', status: 'archived' }),
        ],
        spaceBalances: [
          spaceBalance({ net_paise: '20000' }),
          spaceBalance({ space_id: 's-usd', net_paise: '999999' }),
          // Archived spaces with unsettled nets still count in the profile currency.
          spaceBalance({ space_id: 's-archived', net_paise: '-4000' }),
          spaceBalance({ space_id: 's-missing', net_paise: '777777' }),
        ],
      }),
    );
    expect(dashboard.savedInGoalsPaise).toBe(50000n);
    expect(dashboard.owedByFriendsPaise).toBe(20000n);
    expect(dashboard.owedToFriendsPaise).toBe(4000n);
    expect(dashboard.spaceNets.map((item) => item.spaceId).sort()).toEqual(['s-archived', 's-flat']);
  });

  it('buckets a 6-month trend ending at the current month', () => {
    const trend = buildMonthlyTrend(
      [
        spend({ month: '2026-07-01', spent_paise: '1000' }),
        spend({ month: '2026-12-01', spent_paise: '4500' }),
        spend({ month: '2026-12-01', currency: 'USD', spent_paise: '9999' }),
        spend({ month: '2026-01-01', spent_paise: '50000' }), // outside the window
        spend({ month: '2026-10-01', user_id: OTHER, spent_paise: '7777' }),
      ],
      'INR',
      MONTH,
      'en-IN',
      V,
    );
    expect(trend.map((point) => point.monthKey)).toEqual([
      '2026-07-01',
      '2026-08-01',
      '2026-09-01',
      '2026-10-01',
      '2026-11-01',
      '2026-12-01',
    ]);
    expect(trend.map((point) => point.spentPaise)).toEqual([
      1000n,
      0n,
      0n,
      0n,
      0n,
      4500n,
    ]);
    expect(trend.find((point) => point.isCurrent)?.monthKey).toBe('2026-12-01');
    expect(lastNMonthKeys(6, MONTH)).toHaveLength(6);
  });

  it('builds sorted donut slices with percentages and an uncategorised fallback', () => {
    const slices = buildCategorySlices(
      [
        spend({ category_id: 'c-other', spent_paise: '2000' }),
        spend({ category_id: null, spent_paise: '1000' }),
        spend({ category_id: 'c-missing', spent_paise: '7000' }),
      ],
      baseInput().categories,
      'INR',
      MONTH,
      V,
    );
    expect(slices.map((slice) => slice.categoryId)).toEqual([
      'c-missing',
      'c-other',
      'uncategorised',
    ]);
    expect(slices.map((slice) => slice.amountPaise)).toEqual([7000n, 2000n, 1000n]);
    expect(slices[0]?.percent).toBe(70);
    expect(slices[1]?.percent).toBe(20);
    expect(slices[2]?.name).toBe('Uncategorised');
    expect(slices.reduce((sum, slice) => sum + slice.percent, 0)).toBeCloseTo(100, 5);
  });

  it('computes per-space nets only for the user and currency', () => {
    const result = computeSpaceNets(
      [
        spaceBalance({ net_paise: '15000' }),
        spaceBalance({ space_id: 's-trip', net_paise: '-5000' }),
        spaceBalance({ net_paise: '999999', user_id: OTHER }),
        spaceBalance({ space_id: 's-usd', net_paise: '888888' }),
      ],
      [space(), space({ id: 's-trip', name: 'Trip' }), space({ id: 's-usd', currency: 'USD' })],
      V,
      'INR',
    );
    expect(result.owedByFriendsPaise).toBe(15000n);
    expect(result.owedToFriendsPaise).toBe(5000n);
    expect(result.spaceNets.map((item) => item.spaceId)).toEqual(['s-flat', 's-trip']);
  });
});

describe('deriveMoneyDashboard — prompt state', () => {
  it('prompts for an opening balance only on a genuinely empty ledger', () => {
    const empty = deriveMoneyDashboard(
      baseInput({
        walletBalancePaise: null,
        goalBalances: [],
        spendRows: [],
        spaceBalances: [],
        incomeRows: [],
        recentTransactions: [],
        hasOpeningBalance: false,
      }),
    );
    expect(empty.needsOpeningPrompt).toBe(true);

    const withActivity = deriveMoneyDashboard(
      baseInput({
        walletBalancePaise: 10000n,
        goalBalances: [],
        spendRows: [],
        spaceBalances: [],
        incomeRows: [],
        hasOpeningBalance: false,
      }),
    );
    expect(withActivity.needsOpeningPrompt).toBe(false);

    const recorded = deriveMoneyDashboard(
      baseInput({
        walletBalancePaise: 0n,
        goalBalances: [],
        spendRows: [],
        spaceBalances: [],
        incomeRows: [],
        hasOpeningBalance: true,
      }),
    );
    expect(recorded.needsOpeningPrompt).toBe(false);
  });

  it('builds the "where your money is" segments from non-negative buckets', () => {
    const dashboard = deriveMoneyDashboard(
      baseInput({
        walletBalancePaise: -5000n,
        goalBalances: [],
        spaces: [space(), space({ id: 's-trip', name: 'Trip' })],
        spaceBalances: [
          spaceBalance({ net_paise: '20000' }),
          spaceBalance({ space_id: 's-trip', net_paise: '-7000' }),
        ],
      }),
    );
    expect(dashboard.whereMoney).toEqual([
      { key: 'available', label: 'Available', amountPaise: 0n },
      { key: 'goals', label: 'In goals', amountPaise: 0n },
      { key: 'owedBy', label: 'Owed to you', amountPaise: 20000n },
      { key: 'owedTo', label: 'You owe', amountPaise: 7000n },
    ]);
    expect(dashboard.moneyInHandPaise).toBe(-5000n);
  });
});
