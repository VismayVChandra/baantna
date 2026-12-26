import { isOpenSettlement, toPaise } from './format';
import type { SettlementRow } from './types';

/**
 * Open (pending or disputed) settlement claim totals per user across a space.
 * Pending rows never move confirmed balances; they only annotate them.
 */
export interface PendingUserFlows {
  /** Open claims per payer: money they say they sent. */
  outByUser: Map<string, bigint>;
  /** Open claims per payee: money others say they sent them. */
  inByUser: Map<string, bigint>;
}

export function pendingFlows(settlements: readonly SettlementRow[]): PendingUserFlows {
  const outByUser = new Map<string, bigint>();
  const inByUser = new Map<string, bigint>();
  for (const settlement of settlements) {
    if (!isOpenSettlement(settlement)) continue;
    const amount = toPaise(settlement.amount_paise);
    outByUser.set(
      settlement.from_user_id,
      (outByUser.get(settlement.from_user_id) ?? 0n) + amount,
    );
    inByUser.set(settlement.to_user_id, (inByUser.get(settlement.to_user_id) ?? 0n) + amount);
  }
  return { outByUser, inByUser };
}

export interface PendingTotals {
  /** Open settlements where someone says they paid the current user. */
  incoming: bigint;
  /** Open settlements the current user says they paid. */
  outgoing: bigint;
  incomingBy: Map<string, bigint>;
  outgoingBy: Map<string, bigint>;
}

/**
 * Sum open (pending or disputed) settlement claims for one user.
 * Pending rows never move confirmed balances; the UI shows them as annotations.
 */
export function pendingTotals(
  settlements: readonly SettlementRow[],
  userId: string,
): PendingTotals {
  const incomingBy = new Map<string, bigint>();
  const outgoingBy = new Map<string, bigint>();
  let incoming = 0n;
  let outgoing = 0n;

  for (const settlement of settlements) {
    if (!isOpenSettlement(settlement)) continue;
    const amount = toPaise(settlement.amount_paise);
    if (settlement.to_user_id === userId) {
      incoming += amount;
      incomingBy.set(
        settlement.from_user_id,
        (incomingBy.get(settlement.from_user_id) ?? 0n) + amount,
      );
    }
    if (settlement.from_user_id === userId) {
      outgoing += amount;
      outgoingBy.set(
        settlement.to_user_id,
        (outgoingBy.get(settlement.to_user_id) ?? 0n) + amount,
      );
    }
  }

  return { incoming, outgoing, incomingBy, outgoingBy };
}

/**
 * Greatest amount the payer can still record for a payee right now, mirroring
 * `record_settlement`: min(what they still owe after pending out, what the payee
 * is still owed after pending in), clamped at zero.
 */
export function recordableMax(input: {
  fromNet: bigint;
  toNet: bigint;
  fromPendingOut: bigint;
  toPendingIn: bigint;
}): bigint {
  const available = -input.fromNet - input.fromPendingOut;
  const room = input.toNet - input.toPendingIn;
  const max = available < room ? available : room;
  return max > 0n ? max : 0n;
}
