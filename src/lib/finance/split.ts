/**
 * Expense splitting engine (preview mirror of the authoritative SQL implementation).
 *
 * Contract: docs/03-financial-engine.md §5.
 * - integer paise (bigint) only
 * - deterministic tie-break: participants sorted by user id ascending
 * - Σ base shares = base amount, Σ charge allocations = charge amount, Σ final shares = total
 */
import { MAX_AMOUNT_PAISE, formatPaise } from './money';

export interface SplitError {
  path: string;
  code: string;
  message: string;
}

export type ItemRule =
  | { method: 'equal' }
  | { method: 'custom'; amounts: Record<string, bigint> }
  | { method: 'percentage'; percentagesBp: Record<string, number> }
  | { method: 'shares'; weights: Record<string, number> };

export interface ExpenseItemInput {
  name: string;
  amountPaise: bigint;
  participantIds: string[];
  /** Defaults to equal split among participantIds. */
  rule?: ItemRule;
}

export type SplitSpec =
  | { method: 'equal'; participantIds: string[] }
  | { method: 'custom'; shares: Record<string, bigint> }
  | { method: 'percentage'; percentagesBp: Record<string, number> }
  | { method: 'shares'; weights: Record<string, number> }
  | { method: 'itemized'; items: ExpenseItemInput[] };

export type ChargeKind = 'fee' | 'tax' | 'tip' | 'service' | 'discount' | 'other';
export type ChargeAllocation = 'equal' | 'proportional' | 'exact';

export interface ChargeInput {
  kind: ChargeKind;
  label?: string;
  /** Signed amount in paise. Discounts are negative. Must not be zero. */
  amountPaise: bigint;
  allocation: ChargeAllocation;
  /** Required for allocation='exact': signed amounts per user, summing to amountPaise. */
  exactAmounts?: Record<string, bigint>;
}

export interface PayerInput {
  userId: string;
  amountPaise: bigint;
}

export interface ExpenseInput {
  /** Amount to split by the split method, before charges. */
  baseAmountPaise: bigint;
  split: SplitSpec;
  charges?: ChargeInput[];
  payers: PayerInput[];
}

export interface ParticipantShare {
  userId: string;
  /** base share + charges */
  sharePaise: bigint;
  baseSharePaise: bigint;
  /** Non-zero charge allocations for this participant, by charge index. */
  chargeSharesPaise: Array<{ chargeIndex: number; amountPaise: bigint }>;
}

export type ComputeExpenseResult =
  | {
      ok: true;
      baseAmountPaise: bigint;
      totalPaise: bigint;
      shares: ParticipantShare[];
      payers: PayerInput[];
    }
  | { ok: false; errors: SplitError[] };

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Largest-remainder (Hamilton) allocation of a non-negative integer total across
 * positive integer weights. Tie-break: remainder desc, then id ascending.
 * Throws only on programmer error (negative total, no positive weights).
 */
export function allocate(
  total: bigint,
  weights: ReadonlyArray<{ id: string; weight: bigint }>,
): Map<string, bigint> {
  if (total < 0n) throw new RangeError('allocate: total must be non-negative');
  const entries = weights
    .filter((e) => e.weight > 0n)
    .map((e) => ({ id: e.id, weight: e.weight }))
    .sort((a, b) => compareIds(a.id, b.id));
  const sum = entries.reduce((acc, e) => acc + e.weight, 0n);
  if (entries.length === 0 || sum <= 0n) {
    throw new RangeError('allocate: need at least one positive weight');
  }
  if (total === 0n) {
    return new Map(entries.map((e) => [e.id, 0n]));
  }
  const result = new Map<string, bigint>();
  const remainders: Array<{ id: string; rem: bigint }> = [];
  let allocated = 0n;
  for (const e of entries) {
    const numerator = total * e.weight;
    const base = numerator / sum;
    result.set(e.id, base);
    allocated += base;
    remainders.push({ id: e.id, rem: numerator % sum });
  }
  let leftover = total - allocated; // 0 <= leftover < entries.length
  remainders.sort((a, b) => {
    if (a.rem !== b.rem) return a.rem > b.rem ? -1 : 1;
    return compareIds(a.id, b.id);
  });
  for (let i = 0; leftover > 0n; i++, leftover -= 1n) {
    const target = remainders[i]!.id;
    result.set(target, (result.get(target) ?? 0n) + 1n);
  }
  return result;
}

function sumMap(m: Map<string, bigint>): bigint {
  let s = 0n;
  for (const v of m.values()) s += v;
  return s;
}

function addToMap(m: Map<string, bigint>, id: string, amount: bigint): void {
  if (amount === 0n) return;
  m.set(id, (m.get(id) ?? 0n) + amount);
}

function sameIdSet(keys: string[], ids: string[]): boolean {
  const a = [...new Set(keys)].sort(compareIds);
  const b = [...new Set(ids)].sort(compareIds);
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

interface RuleResult {
  shares: Map<string, bigint>;
  error?: { code: string; message: string };
}

/** Weighted (percentage / shares) split over an explicit participant list. */
function resolveWeighted(
  amount: bigint,
  method: 'percentage' | 'shares',
  raw: Record<string, number>,
  participants: string[],
): RuleResult {
  const keys = Object.keys(raw);
  if (!sameIdSet(keys, participants)) {
    return {
      shares: new Map(),
      error: {
        code: 'participant_mismatch',
        message: 'Every participant needs a value (and nobody else)',
      },
    };
  }
  const entries: Array<{ id: string; weight: bigint }> = [];
  let totalWeight = 0;
  for (const id of keys) {
    const v = raw[id];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
      return {
        shares: new Map(),
        error: {
          code: 'invalid_weight',
          message:
            method === 'percentage'
              ? 'Percentages must be whole numbers (use up to 2 decimals like 33.33)'
              : 'Shares must be whole numbers of zero or more',
        },
      };
    }
    if (method === 'percentage' && v > 10000) {
      return {
        shares: new Map(),
        error: { code: 'invalid_weight', message: 'A percentage cannot exceed 100%' },
      };
    }
    totalWeight += v;
    entries.push({ id, weight: BigInt(v) });
  }
  if (method === 'percentage' && totalWeight !== 10000) {
    return {
      shares: new Map(),
      error: { code: 'percentage_sum', message: 'Percentages must add up to exactly 100%' },
    };
  }
  if (method === 'shares' && totalWeight <= 0) {
    return {
      shares: new Map(),
      error: { code: 'shares_sum', message: 'Add at least one share to someone' },
    };
  }
  return { shares: allocate(amount, entries) };
}

function resolveCustom(amount: bigint, raw: Record<string, bigint>, participants: string[]): RuleResult {
  const keys = Object.keys(raw);
  if (!sameIdSet(keys, participants)) {
    return {
      shares: new Map(),
      error: { code: 'participant_mismatch', message: 'Every participant needs an amount (and nobody else)' },
    };
  }
  const shares = new Map<string, bigint>();
  let total = 0n;
  for (const id of keys) {
    const v = raw[id];
    if (typeof v !== 'bigint' || v < 0n) {
      return {
        shares: new Map(),
        error: { code: 'invalid_amount', message: 'Amounts must be zero or more' },
      };
    }
    total += v;
    if (v > 0n) shares.set(id, v);
  }
  if (total !== amount) {
    const diff = amount - total;
    return {
      shares: new Map(),
      error: {
        code: 'sum_mismatch',
        message:
          diff > 0n
            ? `Amounts are short by ${formatPaise(diff)}`
            : `Amounts are over by ${formatPaise(-diff)}`,
      },
    };
  }
  return { shares };
}

function validateIdList(ids: string[]): { error?: { code: string; message: string }; clean: string[] } {
  if (!Array.isArray(ids) || ids.length === 0) {
    return { error: { code: 'required', message: 'Choose at least one participant' }, clean: [] };
  }
  const seen = new Set<string>();
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0) {
      return { error: { code: 'invalid_participant', message: 'Invalid participant' }, clean: [] };
    }
    if (seen.has(id)) {
      return { error: { code: 'duplicate_participant', message: 'A participant is listed twice' }, clean: [] };
    }
    seen.add(id);
  }
  return { clean: [...ids] };
}

/** Compute authoritative shares for an expense input. */
export function computeExpense(input: ExpenseInput): ComputeExpenseResult {
  const errors: SplitError[] = [];
  const add = (path: string, code: string, message: string) => {
    errors.push({ path, code, message });
  };

  const base = input.baseAmountPaise;
  if (typeof base !== 'bigint' || base < 0n) {
    add('baseAmountPaise', 'invalid', 'Enter a valid amount');
    return { ok: false, errors };
  }
  if (base > MAX_AMOUNT_PAISE) add('baseAmountPaise', 'too_large', 'That amount is too large');

  let baseShares = new Map<string, bigint>();
  let participants: string[] = [];

  // ---------- base split ----------
  const split = input.split;
  if (split.method === 'equal') {
    const v = validateIdList(split.participantIds);
    if (v.error) add('split.participants', v.error.code, v.error.message);
    else {
      participants = v.clean;
      baseShares = allocate(
        base,
        participants.map((id) => ({ id, weight: 1n })),
      );
    }
  } else if (split.method === 'custom') {
    participants = Object.keys(split.shares);
    if (participants.length === 0) add('split.shares', 'required', 'Choose at least one participant');
    else {
      const r = resolveCustom(base, split.shares, participants);
      if (r.error) add('split.shares', r.error.code, r.error.message);
      else {
        baseShares = r.shares;
        // zero entries are not real participants
        participants = participants.filter((id) => (split.shares[id] ?? 0n) > 0n);
      }
    }
  } else if (split.method === 'percentage') {
    participants = Object.keys(split.percentagesBp);
    if (participants.length === 0) add('split.percentages', 'required', 'Choose at least one participant');
    else {
      const r = resolveWeighted(base, 'percentage', split.percentagesBp, participants);
      if (r.error) add('split.percentages', r.error.code, r.error.message);
      else {
        baseShares = r.shares;
        participants = participants.filter((id) => (split.percentagesBp[id] ?? 0) > 0);
      }
    }
  } else if (split.method === 'shares') {
    participants = Object.keys(split.weights);
    if (participants.length === 0) add('split.shares', 'required', 'Choose at least one participant');
    else {
      const r = resolveWeighted(base, 'shares', split.weights, participants);
      if (r.error) add('split.shares', r.error.code, r.error.message);
      else {
        baseShares = r.shares;
        participants = participants.filter((id) => (split.weights[id] ?? 0) > 0);
      }
    }
  } else {
    // itemized
    const items = split.items;
    const participantSet = new Set<string>();
    if (!Array.isArray(items) || items.length === 0) {
      add('split.items', 'required', 'Add at least one item');
    } else {
      let itemSum = 0n;
      items.forEach((item, idx) => {
        const p = `split.items[${idx}]`;
        if (typeof item.amountPaise !== 'bigint' || item.amountPaise < 0n) {
          add(`${p}.amountPaise`, 'invalid', 'Item amount must be zero or more');
        } else {
          itemSum += item.amountPaise;
        }
        const v = validateIdList(item.participantIds);
        if (v.error) {
          add(`${p}.participants`, v.error.code, v.error.message);
          return;
        }
        const ids = v.clean;
        ids.forEach((id) => participantSet.add(id));
        const amount = item.amountPaise;
        if (typeof amount !== 'bigint' || amount < 0n) return;

        const rule: ItemRule = item.rule ?? { method: 'equal' };
        let itemShares: Map<string, bigint>;
        if (rule.method === 'equal') {
          itemShares = allocate(
            amount,
            ids.map((id) => ({ id, weight: 1n })),
          );
        } else if (rule.method === 'custom') {
          const r = resolveCustom(amount, rule.amounts, ids);
          if (r.error) {
            add(`${p}.rule`, r.error.code, `${item.name || 'Item'}: ${r.error.message}`);
            return;
          }
          itemShares = r.shares;
        } else if (rule.method === 'percentage') {
          const r = resolveWeighted(amount, 'percentage', rule.percentagesBp, ids);
          if (r.error) {
            add(`${p}.rule`, r.error.code, `${item.name || 'Item'}: ${r.error.message}`);
            return;
          }
          itemShares = r.shares;
        } else {
          const r = resolveWeighted(amount, 'shares', rule.weights, ids);
          if (r.error) {
            add(`${p}.rule`, r.error.code, `${item.name || 'Item'}: ${r.error.message}`);
            return;
          }
          itemShares = r.shares;
        }
        for (const [id, amt] of itemShares) addToMap(baseShares, id, amt);
      });
      if (itemSum !== base) {
        const diff = base - itemSum;
        add(
          'split.items',
          'sum_mismatch',
          diff > 0n
            ? `Items are short of the base amount by ${formatPaise(diff)}`
            : `Items exceed the base amount by ${formatPaise(-diff)}`,
        );
      }
      participants = [...participantSet].sort(compareIds);
    }
    if (participants.length === 0) add('split.participants', 'required', 'Choose participants for the items');
  }

  // ---------- charges ----------
  const chargeShares = new Map<string, bigint>();
  const chargePerUser = new Map<string, Map<number, bigint>>();
  const charges = input.charges ?? [];
  let chargesTotal = 0n;

  charges.forEach((charge, idx) => {
    const p = `charges[${idx}]`;
    if (typeof charge.amountPaise !== 'bigint' || charge.amountPaise === 0n) {
      add(`${p}.amountPaise`, 'invalid', 'Charge amount must not be zero');
      return;
    }
    const amount = charge.amountPaise;
    chargesTotal += amount;

    if (participants.length === 0) return; // base errors already reported

    let allocated: Map<string, bigint>;
    if (charge.allocation === 'exact') {
      const rec = charge.exactAmounts;
      if (!rec) {
        add(`${p}.exactAmounts`, 'required', 'Enter how this charge is shared');
        return;
      }
      const keys = Object.keys(rec);
      const participantSet = new Set(participants);
      const unknown = keys.find((k) => !participantSet.has(k));
      if (unknown !== undefined) {
        add(`${p}.exactAmounts`, 'unknown_participant', 'A charge is assigned to someone not in the split');
        return;
      }
      let total = 0n;
      const positive = amount > 0n;
      for (const k of keys) {
        const v = rec[k];
        if (typeof v !== 'bigint') {
          add(`${p}.exactAmounts`, 'invalid', 'Charge amounts must be valid');
          return;
        }
        if ((positive && v < 0n) || (!positive && v > 0n)) {
          add(
            `${p}.exactAmounts`,
            'invalid_sign',
            positive
              ? 'A charge cannot have negative amounts'
              : 'A discount cannot have positive amounts',
          );
          return;
        }
        total += v;
      }
      if (total !== amount) {
        add(`${p}.exactAmounts`, 'sum_mismatch', 'Charge amounts must add up to the charge total');
        return;
      }
      allocated = new Map(keys.filter((k) => rec[k] !== 0n).map((k) => [k, rec[k]!]));
    } else {
      let weighted: Array<{ id: string; weight: bigint }>;
      if (charge.allocation === 'equal') {
        weighted = participants.map((id) => ({ id, weight: 1n }));
      } else {
        // proportional to base share; fall back to equal when every base share is zero
        weighted = participants.map((id) => ({ id, weight: baseShares.get(id) ?? 0n }));
        const wSum = weighted.reduce((acc, w) => acc + w.weight, 0n);
        if (wSum === 0n) weighted = participants.map((id) => ({ id, weight: 1n }));
      }
      const abs = amount < 0n ? -amount : amount;
      const positiveAlloc = allocate(abs, weighted);
      allocated = new Map(positiveAlloc);
      if (amount < 0n) {
        for (const [id, v] of allocated) allocated.set(id, -v);
      }
    }

    for (const [id, amt] of allocated) {
      addToMap(chargeShares, id, amt);
      let per = chargePerUser.get(id);
      if (!per) {
        per = new Map();
        chargePerUser.set(id, per);
      }
      per.set(idx, (per.get(idx) ?? 0n) + amt);
    }
  });

  // ---------- totals & final shares ----------
  const total = base + chargesTotal;
  if (total <= 0n) add('total', 'not_positive', 'The total must be more than zero');
  if (total > MAX_AMOUNT_PAISE) add('total', 'too_large', 'The total is too large');

  const allIds = [...new Set([...participants, ...chargeShares.keys()])].sort(compareIds);
  const shares: ParticipantShare[] = [];
  let finalSum = 0n;
  for (const id of allIds) {
    const b = baseShares.get(id) ?? 0n;
    const c = chargeShares.get(id) ?? 0n;
    const f = b + c;
    if (f < 0n) {
      add(
        'shares',
        'negative_share',
        'A discount makes someone’s share negative. Reduce the discount or change how it is shared.',
      );
    }
    if (f > 0n) {
      finalSum += f;
      const chargeList: Array<{ chargeIndex: number; amountPaise: bigint }> = [];
      const per = chargePerUser.get(id);
      if (per) {
        for (const [chargeIndex, amt] of [...per.entries()].sort((a, b2) => a[0] - b2[0])) {
          if (amt !== 0n) chargeList.push({ chargeIndex, amountPaise: amt });
        }
      }
      shares.push({ userId: id, sharePaise: f, baseSharePaise: b, chargeSharesPaise: chargeList });
    }
  }
  if (total > 0n && errors.length === 0 && finalSum !== total) {
    // Should be mathematically impossible; surfaces an engine bug during tests.
    add('shares', 'internal_mismatch', 'Shares do not add up to the total');
  }

  // ---------- payers ----------
  const seenPayers = new Set<string>();
  let payerSum = 0n;
  if (!Array.isArray(input.payers) || input.payers.length === 0) {
    add('payers', 'required', 'Select who paid');
  } else {
    input.payers.forEach((payer, idx) => {
      const p = `payers[${idx}]`;
      if (typeof payer.userId !== 'string' || payer.userId.length === 0) {
        add(`${p}.userId`, 'invalid', 'Invalid payer');
      } else if (seenPayers.has(payer.userId)) {
        add(`${p}.userId`, 'duplicate_payer', 'A payer is listed twice — combine their amounts');
      } else {
        seenPayers.add(payer.userId);
      }
      if (typeof payer.amountPaise !== 'bigint' || payer.amountPaise <= 0n) {
        add(`${p}.amountPaise`, 'invalid', 'Each payer amount must be more than zero');
      } else if (payer.amountPaise > MAX_AMOUNT_PAISE) {
        add(`${p}.amountPaise`, 'too_large', 'That amount is too large');
      } else {
        payerSum += payer.amountPaise;
      }
    });
    if (total > 0n && errors.every((e) => !e.path.startsWith('payers')) && payerSum !== total) {
      const diff = total - payerSum;
      add(
        'payers',
        'sum_mismatch',
        diff > 0n
          ? `Payments are short by ${formatPaise(diff)}`
          : `Payments are over by ${formatPaise(-diff)}`,
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    baseAmountPaise: base,
    totalPaise: total,
    shares,
    payers: input.payers.map((p) => ({ userId: p.userId, amountPaise: p.amountPaise })),
  };
}

/** Net position of each member for a single expense: paid − share. Sums to 0. */
export function computeExpenseEffects(result: Extract<ComputeExpenseResult, { ok: true }>): Map<string, bigint> {
  const net = new Map<string, bigint>();
  for (const p of result.payers) addToMap(net, p.userId, p.amountPaise);
  for (const s of result.shares) addToMap(net, s.userId, -s.sharePaise);
  return net;
}

export { sumMap as sumShareMap };
