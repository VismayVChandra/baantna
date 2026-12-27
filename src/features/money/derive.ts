import { DEFAULT_CATEGORY_COLOR, categoryVisual } from './categories';
import {
  formatMonthLabel,
  formatPercentValue,
  lastNMonthKeys,
  toPaise,
} from './format';
import type {
  GoalBalanceRow,
  IncomeSourceRow,
  MoneyCategorySlice,
  MoneyDashboard,
  MoneyTrendPoint,
  PersonalCategoryRow,
  PersonalCategorySpendRow,
  PersonalTransactionRow,
  SpaceLiteRow,
  SpaceMemberBalanceRow,
  SpaceNetSummary,
  WhereMoneySegment,
} from './types';

export interface DeriveMoneyInput {
  userId: string;
  currency: string;
  currentMonthKey: string;
  walletBalancePaise: bigint | number | string | null;
  goalBalances: readonly GoalBalanceRow[];
  spendRows: readonly PersonalCategorySpendRow[];
  spaceBalances: readonly SpaceMemberBalanceRow[];
  spaces: readonly SpaceLiteRow[];
  /** Current-month income candidates; only type='income' rows that aren't deleted count. */
  incomeRows: readonly IncomeSourceRow[];
  recentTransactions: readonly PersonalTransactionRow[];
  hasOpeningBalance: boolean;
  categories: readonly PersonalCategoryRow[];
  locale?: string;
}

function rowMonthKey(value: string): string {
  return `${String(value).slice(0, 7)}-01`;
}

/** Sum current-month income, ignoring settlements (never in this table) and refunds. */
export function sumIncomePaise(rows: readonly IncomeSourceRow[]): bigint {
  let total = 0n;
  for (const row of rows) {
    if (row.type !== 'income' || row.deleted_at) continue;
    total += toPaise(row.amount_paise);
  }
  return total;
}

/** Sum current-month consumption from personal_category_spend rows (refunds reduce, shared shares included). */
export function sumConsumptionForMonth(
  rows: readonly PersonalCategorySpendRow[],
  currency: string,
  monthKeyValue: string,
  userId?: string,
): bigint {
  let total = 0n;
  for (const row of rows) {
    if (row.currency !== currency) continue;
    if (userId && row.user_id !== userId) continue;
    if (rowMonthKey(row.month) !== monthKeyValue) continue;
    total += toPaise(row.spent_paise);
  }
  return total;
}

export function buildMonthlyTrend(
  rows: readonly PersonalCategorySpendRow[],
  currency: string,
  currentMonthKey: string,
  locale = 'en-IN',
  userId?: string,
): MoneyTrendPoint[] {
  const months = lastNMonthKeys(6, currentMonthKey);
  const totals = new Map<string, bigint>(months.map((key) => [key, 0n]));
  for (const row of rows) {
    if (row.currency !== currency) continue;
    if (userId && row.user_id !== userId) continue;
    const key = rowMonthKey(row.month);
    if (totals.has(key)) {
      totals.set(key, (totals.get(key) ?? 0n) + toPaise(row.spent_paise));
    }
  }
  return months.map((key) => ({
    monthKey: key,
    label: formatMonthLabel(key, locale),
    spentPaise: totals.get(key) ?? 0n,
    isCurrent: key === currentMonthKey,
  }));
}

export function buildCategorySlices(
  rows: readonly PersonalCategorySpendRow[],
  categories: readonly PersonalCategoryRow[],
  currency: string,
  currentMonthKey: string,
  userId?: string,
): MoneyCategorySlice[] {
  const totals = new Map<string | null, bigint>();
  for (const row of rows) {
    if (row.currency !== currency) continue;
    if (userId && row.user_id !== userId) continue;
    if (rowMonthKey(row.month) !== currentMonthKey) continue;
    const key = row.category_id ?? null;
    totals.set(key, (totals.get(key) ?? 0n) + toPaise(row.spent_paise));
  }
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const slices: Array<Omit<MoneyCategorySlice, 'percent'>> = [];
  for (const [categoryId, amount] of totals) {
    if (amount <= 0n) continue;
    const category = categoryId ? categoryById.get(categoryId) : null;
    const visual = categoryVisual(category, 'Uncategorised');
    slices.push({
      categoryId: categoryId ?? 'uncategorised',
      name: visual.name,
      icon: visual.iconKey,
      color: category ? visual.color : DEFAULT_CATEGORY_COLOR,
      amountPaise: amount,
    });
  }
  slices.sort((a, b) => {
    if (a.amountPaise !== b.amountPaise) return a.amountPaise > b.amountPaise ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  let positiveTotal = 0n;
  for (const slice of slices) positiveTotal += slice.amountPaise;
  return slices.map((slice) => ({
    ...slice,
    percent:
      positiveTotal > 0n ? Number((slice.amountPaise * 10_000n) / positiveTotal) / 100 : 0,
  }));
}

export function computeSpaceNets(
  balances: readonly SpaceMemberBalanceRow[],
  spaces: readonly SpaceLiteRow[],
  userId: string,
  currency: string,
): { spaceNets: SpaceNetSummary[]; owedByFriendsPaise: bigint; owedToFriendsPaise: bigint } {
  const spacesById = new Map(spaces.map((space) => [space.id, space]));
  const spaceNets: SpaceNetSummary[] = [];
  let owedBy = 0n;
  let owedTo = 0n;
  for (const row of balances) {
    if (row.user_id !== userId) continue;
    const space = spacesById.get(row.space_id);
    if (!space || space.currency !== currency) continue;
    const net = toPaise(row.net_paise);
    spaceNets.push({
      spaceId: space.id,
      name: space.name,
      currency: space.currency,
      netPaise: net,
    });
    if (net > 0n) owedBy += net;
    else if (net < 0n) owedTo += -net;
  }
  spaceNets.sort((a, b) => {
    const absA = a.netPaise < 0n ? -a.netPaise : a.netPaise;
    const absB = b.netPaise < 0n ? -b.netPaise : b.netPaise;
    if (absA !== absB) return absA > absB ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return { spaceNets, owedByFriendsPaise: owedBy, owedToFriendsPaise: owedTo };
}

export function deriveMoneyDashboard(input: DeriveMoneyInput): MoneyDashboard {
  const { userId, currency, currentMonthKey } = input;
  const locale = input.locale ?? 'en-IN';
  const available = toPaise(input.walletBalancePaise);

  let savedInGoals = 0n;
  for (const row of input.goalBalances) {
    if (row.user_id !== userId || row.currency !== currency) continue;
    savedInGoals += toPaise(row.balance_paise);
  }

  const incomeThisMonth = sumIncomePaise(input.incomeRows);
  const consumptionThisMonth = sumConsumptionForMonth(
    input.spendRows,
    currency,
    currentMonthKey,
    userId,
  );
  const { spaceNets, owedByFriendsPaise, owedToFriendsPaise } = computeSpaceNets(
    input.spaceBalances,
    input.spaces,
    userId,
    currency,
  );

  const moneyInHand = available + savedInGoals;
  const netWorth = moneyInHand + owedByFriendsPaise - owedToFriendsPaise;

  const categorySlices = buildCategorySlices(
    input.spendRows,
    input.categories,
    currency,
    currentMonthKey,
    userId,
  );
  const monthlyTrend = buildMonthlyTrend(input.spendRows, currency, currentMonthKey, locale, userId);

  const whereMoney: WhereMoneySegment[] = [
    { key: 'available', label: 'Available', amountPaise: available > 0n ? available : 0n },
    { key: 'goals', label: 'In goals', amountPaise: savedInGoals > 0n ? savedInGoals : 0n },
    { key: 'owedBy', label: 'Owed to you', amountPaise: owedByFriendsPaise },
    { key: 'owedTo', label: 'You owe', amountPaise: owedToFriendsPaise },
  ];

  const recentTransactions = [...input.recentTransactions];
  const hasNoActivity =
    available === 0n &&
    savedInGoals === 0n &&
    owedByFriendsPaise === 0n &&
    owedToFriendsPaise === 0n &&
    recentTransactions.length === 0;
  const needsOpeningPrompt = !input.hasOpeningBalance && hasNoActivity;

  return {
    currency,
    currentMonthKey,
    availablePaise: available,
    savedInGoalsPaise: savedInGoals,
    moneyInHandPaise: moneyInHand,
    incomeThisMonthPaise: incomeThisMonth,
    consumptionThisMonthPaise: consumptionThisMonth,
    owedByFriendsPaise,
    owedToFriendsPaise,
    netWorthPaise: netWorth,
    categorySlices,
    monthlyTrend,
    whereMoney,
    spaceNets,
    recentTransactions,
    hasOpeningBalance: input.hasOpeningBalance,
    needsOpeningPrompt,
  };
}

/**
 * The reconciliation invariant for the primary currency:
 * available + goals + owedBy − owedTo = opening + income − consumption.
 */
export function reconciliationDifference(input: {
  availablePaise: bigint;
  savedInGoalsPaise: bigint;
  owedByFriendsPaise: bigint;
  owedToFriendsPaise: bigint;
  openingPaise: bigint;
  incomePaise: bigint;
  consumptionPaise: bigint;
}): bigint {
  const assets =
    input.availablePaise +
    input.savedInGoalsPaise +
    input.owedByFriendsPaise -
    input.owedToFriendsPaise;
  const books = input.openingPaise + input.incomePaise - input.consumptionPaise;
  return assets - books;
}

export function describeConsumptionShare(percent: number): string {
  return formatPercentValue(percent);
}
