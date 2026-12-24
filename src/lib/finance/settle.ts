/**
 * Settlement planner (preview mirror of the authoritative SQL implementation).
 *
 * Contract: docs/03-financial-engine.md §6.
 * Greedy largest-creditor / largest-debtor matching with exact-amount priority.
 * Deterministic. Produces at most n-1 transfers for n non-zero members.
 */
export interface Transfer {
  fromUserId: string;
  toUserId: string;
  amountPaise: bigint;
}

export type SettlementPlan =
  | { ok: true; transfers: Transfer[] }
  | { ok: false; code: 'unbalanced' | 'invalid'; message: string };

interface Entry {
  id: string;
  amount: bigint; // always positive
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sortEntries(list: Entry[]): Entry[] {
  return list.sort((x, y) => {
    if (x.amount !== y.amount) return x.amount > y.amount ? -1 : 1;
    return compareIds(x.id, y.id);
  });
}

export function planSettlements(balances: ReadonlyMap<string, bigint>): SettlementPlan {
  let sum = 0n;
  const creditors: Entry[] = [];
  const debtors: Entry[] = [];
  const seen = new Set<string>();
  for (const [id, raw] of balances) {
    if (seen.has(id)) return { ok: false, code: 'invalid', message: 'Duplicate member in balances' };
    seen.add(id);
    if (typeof raw !== 'bigint') {
      return { ok: false, code: 'invalid', message: 'Balances must be integer paise' };
    }
    sum += raw;
    if (raw > 0n) creditors.push({ id, amount: raw });
    else if (raw < 0n) debtors.push({ id, amount: -raw });
  }
  if (sum !== 0n) {
    return { ok: false, code: 'unbalanced', message: 'Balances do not add up to zero' };
  }

  const transfers: Transfer[] = [];
  let cs = sortEntries(creditors);
  let ds = sortEntries(debtors);

  while (cs.length > 0 && ds.length > 0) {
    // 1) Prefer an exact-amount match (closes two members with one transfer).
    let exact: { c: Entry; d: Entry } | null = null;
    for (const c of cs) {
      const d = ds.find((x) => x.amount === c.amount);
      if (d) {
        exact = { c, d };
        break;
      }
    }
    const c = exact ? exact.c : cs[0]!;
    const d = exact ? exact.d : ds[0]!;
    const x = c.amount < d.amount ? c.amount : d.amount;
    transfers.push({ fromUserId: d.id, toUserId: c.id, amountPaise: x });

    // Subtract and drop settled members, then restore deterministic order.
    const nextCs: Entry[] = [];
    for (const e of cs) {
      if (e.id === c.id) {
        if (e.amount > x) nextCs.push({ id: e.id, amount: e.amount - x });
      } else nextCs.push(e);
    }
    const nextDs: Entry[] = [];
    for (const e of ds) {
      if (e.id === d.id) {
        if (e.amount > x) nextDs.push({ id: e.id, amount: e.amount - x });
      } else nextDs.push(e);
    }
    cs = sortEntries(nextCs);
    ds = sortEntries(nextDs);
  }

  return { ok: true, transfers };
}
