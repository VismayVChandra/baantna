import { formatMonthLabel, lastNMonthKeys, monthKey } from '../money/format';
import type { PersonalCategoryRow, PersonalTransactionRow, TxTag } from '../money/types';
import type { SpendingDecisionRow } from './types';

/**
 * Pure behavioural-finance aggregation. Kept free of React/Supabase so the numbers can be
 * unit-tested and audited. Avoided spending and money actually redirected into goals are
 * always returned separately — avoided spending is never counted as savings.
 */

export interface TagBreakdownRow {
  tag: TxTag | null;
  amountPaise: bigint;
  count: number;
  /** Share of total personal expenses (0..100, rounded to 1 decimal). */
  share: number;
}

export interface CategoryInsightRow {
  categoryId: string | null;
  name: string;
  amountPaise: bigint;
  share: number;
}

export interface MonthlyInsightPoint {
  monthKey: string;
  label: string;
  totalPaise: bigint;
  /** necessary + planned */
  plannedPaise: bigint;
  /** unplanned + impulse */
  unplannedPaise: bigint;
  untaggedPaise: bigint;
}

export interface DecisionInsightSummary {
  decisionCount: number;
  /** Money actually transferred into goals from spending decisions. */
  redirectedPaise: bigint;
  /** Potential savings from purchases skipped or partially redirected — NOT money saved. */
  avoidedPaise: bigint;
  spentViaDecisionPaise: bigint;
  spentCount: number;
  redirectCount: number;
  skippedCount: number;
}

export interface PsychologyInsights {
  expenseTotalPaise: bigint;
  taggedTotalPaise: bigint;
  untaggedTotalPaise: bigint;
  tagBreakdown: TagBreakdownRow[];
  categoryBreakdown: CategoryInsightRow[];
  monthlyTrend: MonthlyInsightPoint[];
  decisions: DecisionInsightSummary;
}

export interface DerivePsychologyInput {
  transactions: readonly PersonalTransactionRow[];
  decisions: readonly SpendingDecisionRow[];
  categories: readonly PersonalCategoryRow[];
  now?: Date;
  months?: number;
}

const TAG_ORDER: Array<TxTag | null> = ['necessary', 'planned', 'unplanned', 'impulse', null];

function toBig(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if (value === null || value === undefined) return 0n;
  try {
    return BigInt(value as string | number);
  } catch {
    return 0n;
  }
}

function percent(part: bigint, total: bigint): number {
  if (total <= 0n) return 0;
  return Math.round((Number(part) / Number(total)) * 1000) / 10;
}

function isPlannedTag(tag: TxTag | null): boolean {
  return tag === 'necessary' || tag === 'planned';
}

function isUnplannedTag(tag: TxTag | null): boolean {
  return tag === 'unplanned' || tag === 'impulse';
}

export function derivePsychologyInsights(input: DerivePsychologyInput): PsychologyInsights {
  const { transactions, decisions, categories } = input;
  const now = input.now ?? new Date();
  const months = input.months ?? 6;
  const currentMonth = monthKey(now);
  const monthKeys = lastNMonthKeys(months, currentMonth);

  const categoryNames = new Map<string, string>();
  for (const category of categories) categoryNames.set(category.id, category.name);

  const expenses = transactions.filter(
    (tx) => tx.type === 'expense' && tx.deleted_at === null,
  );

  const tagTotals = new Map<TxTag | null, { amountPaise: bigint; count: number }>();
  for (const tag of TAG_ORDER) tagTotals.set(tag, { amountPaise: 0n, count: 0 });
  const categoryTotals = new Map<string | null, bigint>();
  const monthly = new Map<
    string,
    { totalPaise: bigint; plannedPaise: bigint; unplannedPaise: bigint; untaggedPaise: bigint }
  >();
  for (const key of monthKeys) {
    monthly.set(key, {
      totalPaise: 0n,
      plannedPaise: 0n,
      unplannedPaise: 0n,
      untaggedPaise: 0n,
    });
  }

  let expenseTotalPaise = 0n;
  for (const tx of expenses) {
    const amount = toBig(tx.amount_paise);
    if (amount <= 0n) continue;
    expenseTotalPaise += amount;

    const tag = tx.tag ?? null;
    const tagBucket = tagTotals.get(tag)!;
    tagBucket.amountPaise += amount;
    tagBucket.count += 1;

    const categoryId = tx.category_id ?? null;
    categoryTotals.set(categoryId, (categoryTotals.get(categoryId) ?? 0n) + amount);

    const txMonth = monthKey(new Date(tx.occurred_at));
    const month = monthly.get(txMonth);
    if (month) {
      month.totalPaise += amount;
      if (isPlannedTag(tag)) month.plannedPaise += amount;
      else if (isUnplannedTag(tag)) month.unplannedPaise += amount;
      else month.untaggedPaise += amount;
    }
  }

  const tagBreakdown: TagBreakdownRow[] = TAG_ORDER.map((tag) => {
    const bucket = tagTotals.get(tag)!;
    return {
      tag,
      amountPaise: bucket.amountPaise,
      count: bucket.count,
      share: percent(bucket.amountPaise, expenseTotalPaise),
    };
  });
  const taggedTotalPaise = tagBreakdown
    .filter((row) => row.tag !== null)
    .reduce((sum, row) => sum + row.amountPaise, 0n);
  const untaggedTotalPaise = expenseTotalPaise - taggedTotalPaise;

  const categoryBreakdown: CategoryInsightRow[] = [...categoryTotals.entries()]
    .map(([categoryId, amountPaise]) => ({
      categoryId,
      name: categoryId ? (categoryNames.get(categoryId) ?? 'Uncategorised') : 'Uncategorised',
      amountPaise,
      share: percent(amountPaise, expenseTotalPaise),
    }))
    .sort((a, b) => {
      if (a.amountPaise === b.amountPaise) return a.name.localeCompare(b.name);
      return a.amountPaise > b.amountPaise ? -1 : 1;
    })
    .slice(0, 6);

  const monthlyTrend: MonthlyInsightPoint[] = monthKeys.map((key) => {
    const bucket = monthly.get(key)!;
    return {
      monthKey: key,
      label: formatMonthLabel(key),
      totalPaise: bucket.totalPaise,
      plannedPaise: bucket.plannedPaise,
      unplannedPaise: bucket.unplannedPaise,
      untaggedPaise: bucket.untaggedPaise,
    };
  });

  const decisionsSummary: DecisionInsightSummary = {
    decisionCount: decisions.length,
    redirectedPaise: 0n,
    avoidedPaise: 0n,
    spentViaDecisionPaise: 0n,
    spentCount: 0,
    redirectCount: 0,
    skippedCount: 0,
  };
  for (const decision of decisions) {
    const amount = toBig(decision.amount_paise);
    const redirected = toBig(decision.redirected_paise);
    const avoided = toBig(decision.avoided_paise);
    decisionsSummary.redirectedPaise += redirected;
    decisionsSummary.avoidedPaise += avoided;
    if (decision.action === 'spent') {
      decisionsSummary.spentCount += 1;
      decisionsSummary.spentViaDecisionPaise += amount;
    } else if (decision.action === 'redirected_full' || decision.action === 'redirected_partial') {
      decisionsSummary.redirectCount += 1;
    } else if (decision.action === 'skipped') {
      decisionsSummary.skippedCount += 1;
    }
  }

  return {
    expenseTotalPaise,
    taggedTotalPaise,
    untaggedTotalPaise,
    tagBreakdown,
    categoryBreakdown,
    monthlyTrend,
    decisions: decisionsSummary,
  };
}
