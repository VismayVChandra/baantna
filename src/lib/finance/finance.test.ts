import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import vectors from './vectors.json';
import {
  allocate,
  computeExpense,
  computeExpenseEffects,
  type ChargeAllocation,
  type ChargeInput,
  type ChargeKind,
  type ExpenseInput,
  type ExpenseItemInput,
  type ItemRule,
  type SplitSpec,
} from './split';
import { planSettlements } from './settle';
import {
  MAX_AMOUNT_PAISE,
  convertFxToPaise,
  formatPaise,
  parseAmountToPaise,
  parseRateToScaled,
  paiseToDecimalString,
} from './money';

// ---------------------------------------------------------------------------
// JSON vector loaders
// ---------------------------------------------------------------------------

type JsonRule =
  | { method: 'equal' }
  | { method: 'custom'; amounts: Record<string, string> }
  | { method: 'percentage'; percentagesBp: Record<string, number> }
  | { method: 'shares'; weights: Record<string, number> };

interface JsonItem {
  name: string;
  amountPaise: string;
  participantIds: string[];
  rule?: JsonRule;
}

type JsonSplit =
  | { method: 'equal'; participantIds: string[] }
  | { method: 'custom'; shares: Record<string, string> }
  | { method: 'percentage'; percentagesBp: Record<string, number> }
  | { method: 'shares'; weights: Record<string, number> }
  | { method: 'itemized'; items: JsonItem[] };

interface JsonCharge {
  kind: ChargeKind;
  label?: string;
  amountPaise: string;
  allocation: ChargeAllocation;
  exactAmounts?: Record<string, string>;
}

interface JsonExpense {
  baseAmountPaise: string;
  split: JsonSplit;
  charges?: JsonCharge[];
  payers: Array<{ userId: string; amountPaise: string }>;
}

interface SplitVector {
  name: string;
  input: JsonExpense;
  expected: { totalPaise: string; shares: Record<string, string> };
}

interface SettlementVector {
  name: string;
  balances: Record<string, string>;
  expected: Array<{ from: string; to: string; amountPaise: string }>;
}

const asBigIntRecord = (rec: Record<string, string>): Record<string, bigint> =>
  Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, BigInt(v)]));

function loadRule(rule: JsonRule): ItemRule {
  switch (rule.method) {
    case 'equal':
      return { method: 'equal' };
    case 'custom':
      return { method: 'custom', amounts: asBigIntRecord(rule.amounts) };
    case 'percentage':
      return { method: 'percentage', percentagesBp: rule.percentagesBp };
    case 'shares':
      return { method: 'shares', weights: rule.weights };
  }
}

function loadItem(item: JsonItem): ExpenseItemInput {
  return {
    name: item.name,
    amountPaise: BigInt(item.amountPaise),
    participantIds: item.participantIds,
    rule: item.rule ? loadRule(item.rule) : undefined,
  };
}

function loadSplit(split: JsonSplit): SplitSpec {
  switch (split.method) {
    case 'equal':
      return { method: 'equal', participantIds: split.participantIds };
    case 'custom':
      return { method: 'custom', shares: asBigIntRecord(split.shares) };
    case 'percentage':
      return { method: 'percentage', percentagesBp: split.percentagesBp };
    case 'shares':
      return { method: 'shares', weights: split.weights };
    case 'itemized':
      return { method: 'itemized', items: split.items.map(loadItem) };
  }
}

function loadCharge(c: JsonCharge): ChargeInput {
  return {
    kind: c.kind,
    label: c.label,
    amountPaise: BigInt(c.amountPaise),
    allocation: c.allocation,
    exactAmounts: c.exactAmounts ? asBigIntRecord(c.exactAmounts) : undefined,
  };
}

function loadExpense(json: JsonExpense): ExpenseInput {
  return {
    baseAmountPaise: BigInt(json.baseAmountPaise),
    split: loadSplit(json.split),
    charges: json.charges?.map(loadCharge),
    payers: json.payers.map((p) => ({ userId: p.userId, amountPaise: BigInt(p.amountPaise) })),
  };
}

// ---------------------------------------------------------------------------
// Vector tests (shared with SQL parity tests)
// ---------------------------------------------------------------------------

describe('split vectors', () => {
  for (const v of vectors.splits as unknown as SplitVector[]) {
    it(v.name, () => {
      const result = computeExpense(loadExpense(v.input));
      if (!result.ok) {
        throw new Error(`expected ok, got errors: ${JSON.stringify(result.errors)}`);
      }
      expect(result.totalPaise).toBe(BigInt(v.expected.totalPaise));
      const actual = Object.fromEntries(result.shares.map((s) => [s.userId, s.sharePaise.toString()]));
      expect(actual).toEqual(v.expected.shares);
      const sum = result.shares.reduce((acc, s) => acc + s.sharePaise, 0n);
      expect(sum).toBe(result.totalPaise);
    });
  }
});

describe('settlement vectors', () => {
  for (const v of vectors.settlements as unknown as SettlementVector[]) {
    it(v.name, () => {
      const balances = new Map(
        Object.entries(v.balances).map(([id, amt]) => [id, BigInt(amt)] as const),
      );
      const plan = planSettlements(balances);
      if (!plan.ok) throw new Error(plan.message);
      expect(
        plan.transfers.map((t) => ({
          from: t.fromUserId,
          to: t.toUserId,
          amountPaise: t.amountPaise.toString(),
        })),
      ).toEqual(v.expected);
    });
  }
});

// ---------------------------------------------------------------------------
// Worked examples specific to the product
// ---------------------------------------------------------------------------

const ids = {
  vismay: 'vismay',
  a: 'friend-a',
  b: 'friend-b',
  c: 'friend-c',
};

describe('expense effects (paid − share)', () => {
  it('lunch: payer is owed 300, others owe 100 each', () => {
    const result = computeExpense({
      baseAmountPaise: 40000n,
      split: { method: 'equal', participantIds: [ids.vismay, ids.a, ids.b, ids.c] },
      payers: [{ userId: ids.vismay, amountPaise: 40000n }],
    });
    if (!result.ok) throw new Error('expected ok');
    const effects = computeExpenseEffects(result);
    expect(effects.get('vismay')).toBe(30000n);
    expect(effects.get('friend-a')).toBe(-10000n);
    expect(effects.get('friend-b')).toBe(-10000n);
    expect(effects.get('friend-c')).toBe(-10000n);
    const total = [...effects.values()].reduce((a, b) => a + b, 0n);
    expect(total).toBe(0n);
  });

  it('multiple payers: V +300, A +100, B -200, C -200', () => {
    const result = computeExpense({
      baseAmountPaise: 80000n,
      split: { method: 'equal', participantIds: ['a', 'b', 'c', 'd'] },
      payers: [
        { userId: 'a', amountPaise: 50000n },
        { userId: 'b', amountPaise: 30000n },
      ],
    });
    if (!result.ok) throw new Error('expected ok');
    const effects = computeExpenseEffects(result);
    expect(effects.get('a')).toBe(30000n);
    expect(effects.get('b')).toBe(10000n);
    expect(effects.get('c')).toBe(-20000n);
    expect(effects.get('d')).toBe(-20000n);
  });

  it('payer who is not a participant carries a pure receivable', () => {
    const result = computeExpense({
      baseAmountPaise: 9000n,
      split: { method: 'equal', participantIds: [ids.a] },
      payers: [{ userId: ids.vismay, amountPaise: 9000n }],
    });
    if (!result.ok) throw new Error('expected ok');
    const effects = computeExpenseEffects(result);
    expect(effects.get('vismay')).toBe(9000n);
    expect(effects.get('friend-a')).toBe(-9000n);
  });
});

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

describe('validation errors', () => {
  const payer = (amount: bigint) => [{ userId: 'a', amountPaise: amount }];

  it('rejects percentages that do not sum to 100%', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'percentage', percentagesBp: { a: 5000, b: 4000 } },
      payers: payer(10000n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === 'percentage_sum')).toBe(true);
  });

  it('rejects custom shares that do not match the base', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'custom', shares: { a: 6000n, b: 3000n } },
      payers: payer(10000n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === 'sum_mismatch')).toBe(true);
  });

  it('rejects payers that do not sum to the total', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'equal', participantIds: ['a', 'b'] },
      payers: payer(9000n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === 'payers' && e.code === 'sum_mismatch')).toBe(true);
  });

  it('rejects duplicate participants and duplicate payers', () => {
    const dupParticipants = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'equal', participantIds: ['a', 'a'] },
      payers: payer(10000n),
    });
    expect(dupParticipants.ok).toBe(false);
    const dupPayers = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'equal', participantIds: ['a', 'b'] },
      payers: [
        { userId: 'a', amountPaise: 5000n },
        { userId: 'a', amountPaise: 5000n },
      ],
    });
    expect(dupPayers.ok).toBe(false);
    if (!dupPayers.ok) expect(dupPayers.errors.some((e) => e.code === 'duplicate_payer')).toBe(true);
  });

  it('rejects itemized expenses whose items do not add to the base', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: {
        method: 'itemized',
        items: [{ name: 'Tea', amountPaise: 9000n, participantIds: ['a'] }],
      },
      payers: payer(10000n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === 'sum_mismatch')).toBe(true);
  });

  it('rejects a discount that would make a share negative', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'custom', shares: { a: 9000n, b: 1000n } },
      charges: [{ kind: 'discount', amountPaise: -5000n, allocation: 'equal' }],
      payers: payer(5000n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === 'negative_share')).toBe(true);
  });

  it('rejects a total that is zero or negative', () => {
    const r = computeExpense({
      baseAmountPaise: 5000n,
      split: { method: 'equal', participantIds: ['a'] },
      charges: [{ kind: 'discount', amountPaise: -5000n, allocation: 'equal' }],
      payers: payer(100n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === 'not_positive')).toBe(true);
  });

  it('rejects an exact charge whose amounts do not match its total', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'equal', participantIds: ['a', 'b'] },
      charges: [
        { kind: 'tip', amountPaise: 1000n, allocation: 'exact', exactAmounts: { a: 600n, b: 300n } },
      ],
      payers: payer(11000n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.path === 'charges[0].exactAmounts')).toBe(true);
  });

  it('rejects a zero charge amount and an empty payer list', () => {
    const r = computeExpense({
      baseAmountPaise: 10000n,
      split: { method: 'equal', participantIds: ['a'] },
      charges: [{ kind: 'fee', amountPaise: 0n, allocation: 'equal' }],
      payers: [],
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.path === 'charges[0].amountPaise')).toBe(true);
      expect(r.errors.some((e) => e.path === 'payers')).toBe(true);
    }
  });

  it('rejects amounts above the cap', () => {
    const r = computeExpense({
      baseAmountPaise: MAX_AMOUNT_PAISE + 1n,
      split: { method: 'equal', participantIds: ['a'] },
      payers: payer(MAX_AMOUNT_PAISE + 1n),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.code === 'too_large')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Money parsing, formatting, FX
// ---------------------------------------------------------------------------

describe('money', () => {
  it('parses valid amounts strictly into paise', () => {
    expect(parseAmountToPaise('250')).toEqual({ ok: true, paise: 25000n });
    expect(parseAmountToPaise('249.5')).toEqual({ ok: true, paise: 24950n });
    expect(parseAmountToPaise('₹1,200.75')).toEqual({ ok: true, paise: 120075n });
    expect(parseAmountToPaise('Rs. 40')).toEqual({ ok: true, paise: 4000n });
    expect(parseAmountToPaise('0')).toEqual({ ok: true, paise: 0n });
    expect(parseAmountToPaise('0.05')).toEqual({ ok: true, paise: 5n });
  });

  it('rejects malformed, negative, over-precise and oversized amounts', () => {
    for (const bad of ['', '   ', 'abc', '12.345', '-50', '1e3', '12.', '.5', '12,3.4.5', '12 34']) {
      const r = parseAmountToPaise(bad);
      expect(r.ok, `expected "${bad}" to be rejected`).toBe(false);
    }
    const negative = parseAmountToPaise('-50');
    if (!negative.ok) expect(negative.code).toBe('negative');
    const tooBig = parseAmountToPaise('9999999999999');
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) expect(tooBig.code).toBe('too_large');
  });

  it('formats INR with Indian grouping and exact paise', () => {
    expect(formatPaise(40000n)).toBe('₹400');
    expect(formatPaise(123456789n)).toBe('₹12,34,567.89');
    expect(formatPaise(-30000n)).toBe('-₹300');
    expect(formatPaise(5000n, { showZeroPaise: true })).toBe('₹50.00');
    expect(formatPaise(5000n, { signDisplay: 'always' })).toBe('+₹50');
    expect(formatPaise(0n)).toBe('₹0');
  });

  it('paiseToDecimalString round-trips with parseAmountToPaise', () => {
    for (const p of [0n, 1n, 99n, 100n, 10001n, 123456789n, MAX_AMOUNT_PAISE]) {
      const parsed = parseAmountToPaise(paiseToDecimalString(p));
      expect(parsed).toEqual({ ok: true, paise: p });
    }
  });

  it('converts foreign currency with a single half-up rounding', () => {
    const rate = parseRateToScaled('100.25');
    expect(rate).toBe(10025000000n);
    expect(convertFxToPaise(4000n, rate!)).toBe(401000n); // €40.00 -> ₹4,010.00
    expect(parseRateToScaled('0.5')).toBe(50000000n);
    expect(convertFxToPaise(1n, 50000000n)).toBe(1n); // 0.5 paise rounds half up to 1
    expect(parseRateToScaled('abc')).toBeNull();
    expect(parseRateToScaled('1.123456789')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

describe('allocate() properties', () => {
  it('always sums to the total and stays within one paise of the exact share', () => {
    const weightsArb = fc.array(fc.integer({ min: 0, max: 100 }), { minLength: 1, maxLength: 10 });
    const totalArb = fc.bigInt({ min: 0n, max: 10_000_000_000n });
    fc.assert(
      fc.property(totalArb, weightsArb, (total, weights) => {
        if (weights.every((w) => w === 0)) return;
        const entries = weights.map((w, i) => ({ id: `u${String(i).padStart(2, '0')}`, weight: BigInt(w) }));
        const result = allocate(total, entries);
        const sum = [...result.values()].reduce((a, b) => a + b, 0n);
        if (sum !== total) return false;
        const S = weights.reduce((a, b) => a + b, 0);
        for (const e of entries) {
          if (e.weight === 0n) {
            if (result.has(e.id)) return false;
            continue;
          }
          const share = result.get(e.id) ?? 0n;
          // share = floor(total*w/S) or ceil; never negative; difference < 1 paise
          const scaled = total * e.weight;
          const floor = scaled / BigInt(S);
          if (share !== floor && share !== floor + 1n) return false;
        }
        return true;
      }),
      { numRuns: 300 },
    );
  });

  it('is deterministic regardless of input order', () => {
    const entries = [
      { id: 'b', weight: 1n },
      { id: 'a', weight: 1n },
      { id: 'c', weight: 1n },
    ];
    const r1 = allocate(100n, entries);
    const r2 = allocate(100n, [...entries].reverse());
    expect([...r1.entries()].sort()).toEqual([...r2.entries()].sort());
    expect(r1.get('a')).toBe(34n);
    expect(r1.get('b')).toBe(33n);
    expect(r1.get('c')).toBe(33n);
  });
});

describe('computeExpense() properties', () => {
  it('equal splits conserve paise and differ by at most one paise for any group size', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        fc.integer({ min: 1, max: 12 }),
        (total, n) => {
          const participantIds = Array.from({ length: n }, (_, i) => `user-${i}`);
          const result = computeExpense({
            baseAmountPaise: total,
            split: { method: 'equal', participantIds },
            payers: [{ userId: 'user-0', amountPaise: total }],
          });
          if (!result.ok) return false;
          if (result.totalPaise !== total) return false;
          const shareOf = new Map(result.shares.map((s) => [s.userId, s.sharePaise]));
          let sum = 0n;
          let min = total;
          let max = 0n;
          let positive = 0;
          for (const id of participantIds) {
            const share = shareOf.get(id) ?? 0n; // zero shares are omitted from result.shares
            if (share < 0n) return false;
            if (share > 0n) positive += 1;
            sum += share;
            if (share < min) min = share;
            if (share > max) max = share;
          }
          // every listed user is accounted for; nobody extra; conserved; differ by ≤ 1 paise
          if (result.shares.length !== positive) return false;
          if (sum !== total) return false;
          return positive >= 1 && max - min <= 1n;
        },
      ),
      { numRuns: 300 },
    );
  });

  it('weights splits conserve the total for random share weights', () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10_000_000_000n }),
        fc.uniqueArray(fc.integer({ min: 1, max: 50 }), { minLength: 1, maxLength: 10 }),
        (total, weightList) => {
          const weights: Record<string, number> = {};
          weightList.forEach((w, i) => {
            weights[`w${i}`] = w;
          });
          const result = computeExpense({
            baseAmountPaise: total,
            split: { method: 'shares', weights },
            payers: [{ userId: 'w0', amountPaise: total }],
          });
          if (!result.ok) return false;
          const sum = result.shares.reduce((a, s) => a + s.sharePaise, 0n);
          return sum === total && result.totalPaise === total;
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('planSettlements() properties', () => {
  it('conserves balances, only moves debtor→creditor, and uses at most n-1 transfers', () => {
    fc.assert(
      fc.property(
        fc.array(fc.bigInt({ min: -1_000_000n, max: 1_000_000n }), { minLength: 1, maxLength: 12 }),
        (raw) => {
          const balances = new Map<string, bigint>();
          const ids2 = raw.map((_, i) => `m${String(i).padStart(2, '0')}`);
          let sum = 0n;
          raw.forEach((v, i) => {
            if (i < raw.length - 1) {
              balances.set(ids2[i]!, v);
              sum += v;
            }
          });
          balances.set(ids2[raw.length - 1]!, -sum); // force zero-sum
          const plan = planSettlements(balances);
          if (!plan.ok) return false;

          const nonZero = [...balances.values()].filter((v) => v !== 0n).length;
          if (plan.transfers.length > Math.max(0, nonZero - 1)) return false;

          // Track net movement: inflow − outflow should equal the balance change.
          const net = new Map<string, bigint>();
          for (const t of plan.transfers) {
            if (t.amountPaise <= 0n) return false;
            if ((balances.get(t.fromUserId) ?? 0n) >= 0n) return false; // sender must be a debtor
            if ((balances.get(t.toUserId) ?? 0n) <= 0n) return false; // receiver must be a creditor
            net.set(t.fromUserId, (net.get(t.fromUserId) ?? 0n) - t.amountPaise);
            net.set(t.toUserId, (net.get(t.toUserId) ?? 0n) + t.amountPaise);
          }
          for (const [id, bal] of balances) {
            if ((net.get(id) ?? 0n) !== bal) return false;
          }
          return true;
        },
      ),
      { numRuns: 300 },
    );
  });

  it('rejects unbalanced or non-integer input', () => {
    const unbalanced = planSettlements(new Map([['a', 100n], ['b', -50n]]));
    expect(unbalanced.ok).toBe(false);
    if (!unbalanced.ok) expect(unbalanced.code).toBe('unbalanced');
    const bad = planSettlements(new Map([['a', 1 as unknown as bigint]]));
    expect(bad.ok).toBe(false);
  });
});
