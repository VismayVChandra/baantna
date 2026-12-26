import { describe, expect, it } from 'vitest';
import { friendlyError } from '../../lib/errors';
import { pendingFlows, pendingTotals, recordableMax } from './derive';
import {
  canReverseSettlement,
  isOpenSettlement,
  paiseToInput,
  REVERSAL_WINDOW_MS,
  settlementMethodMeta,
  settlementStatusMeta,
  toPaise,
} from './format';
import type { SettlementRow } from './types';

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);

function settlement(overrides: Partial<SettlementRow> = {}): SettlementRow {
  return {
    id: 'settlement-1',
    space_id: 'space-1',
    from_user_id: 'alice',
    to_user_id: 'bob',
    amount_paise: '15000',
    currency: 'INR',
    method: 'upi',
    status: 'pending',
    note: null,
    reference: null,
    idempotency_key: null,
    created_by: 'alice',
    journal_id: null,
    reversal_journal_id: null,
    created_at: '2026-12-20T10:00:00.000Z',
    confirmed_at: null,
    disputed_at: null,
    cancelled_at: null,
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    ...overrides,
  };
}

describe('balancing derive helpers', () => {
  it('sums only open (pending and disputed) settlements per user', () => {
    const rows = [
      settlement({ id: 'p1', from_user_id: 'alice', to_user_id: 'bob', amount_paise: '10000' }),
      settlement({
        id: 'p2',
        from_user_id: 'alice',
        to_user_id: 'bob',
        amount_paise: '5000',
        status: 'disputed',
      }),
      settlement({
        id: 'p3',
        from_user_id: 'carol',
        to_user_id: 'bob',
        amount_paise: '7000',
        status: 'confirmed',
      }),
      settlement({
        id: 'p4',
        from_user_id: 'alice',
        to_user_id: 'carol',
        amount_paise: '9000',
        status: 'cancelled',
      }),
      settlement({
        id: 'p5',
        from_user_id: 'carol',
        to_user_id: 'alice',
        amount_paise: '3000',
        status: 'reversed',
      }),
    ];

    const flows = pendingFlows(rows);
    expect(flows.outByUser.get('alice')).toBe(15000n);
    expect(flows.inByUser.get('bob')).toBe(15000n);
    expect(flows.outByUser.has('carol')).toBe(false);
    expect(flows.inByUser.has('carol')).toBe(false);

    const totals = pendingTotals(rows, 'bob');
    expect(totals.incoming).toBe(15000n);
    expect(totals.outgoing).toBe(0n);
    expect(totals.incomingBy.get('alice')).toBe(15000n);
    expect(totals.incomingBy.has('carol')).toBe(false);

    const aliceTotals = pendingTotals(rows, 'alice');
    expect(aliceTotals.outgoing).toBe(15000n);
    expect(aliceTotals.outgoingBy.get('bob')).toBe(15000n);
    expect(aliceTotals.incoming).toBe(0n);
  });

  it('ignores non-open rows for pending flows', () => {
    const rows = [
      settlement({ status: 'confirmed' }),
      settlement({ id: 'c', status: 'cancelled' }),
      settlement({ id: 'r', status: 'reversed' }),
    ];
    const flows = pendingFlows(rows);
    expect(flows.outByUser.size).toBe(0);
    expect(flows.inByUser.size).toBe(0);
    expect(isOpenSettlement(rows[0]!)).toBe(false);
    expect(isOpenSettlement(settlement())).toBe(true);
    expect(isOpenSettlement(settlement({ status: 'disputed' }))).toBe(true);
  });

  it('clamps the maximum recordable amount to both debt and payee room', () => {
    expect(
      recordableMax({
        fromNet: -15000n,
        toNet: 15000n,
        fromPendingOut: 0n,
        toPendingIn: 0n,
      }),
    ).toBe(15000n);

    expect(
      recordableMax({
        fromNet: -15000n,
        toNet: 15000n,
        fromPendingOut: 5000n,
        toPendingIn: 0n,
      }),
    ).toBe(10000n);

    expect(
      recordableMax({
        fromNet: -15000n,
        toNet: 15000n,
        fromPendingOut: 0n,
        toPendingIn: 12000n,
      }),
    ).toBe(3000n);

    expect(
      recordableMax({
        fromNet: -15000n,
        toNet: 15000n,
        fromPendingOut: 15000n,
        toPendingIn: 0n,
      }),
    ).toBe(0n);

    expect(
      recordableMax({
        fromNet: 3000n,
        toNet: -3000n,
        fromPendingOut: 0n,
        toPendingIn: 0n,
      }),
    ).toBe(0n);
  });
});

describe('balance formatting helpers', () => {
  it('converts BigIntLike values to paise', () => {
    expect(toPaise('15000')).toBe(15000n);
    expect(toPaise(15000)).toBe(15000n);
    expect(toPaise(null)).toBe(0n);
    expect(toPaise(undefined)).toBe(0n);
    expect(paiseToInput(15000n)).toBe('150');
    expect(paiseToInput(24950n)).toBe('249.50');
  });

  it('falls back for unknown settlement methods and statuses', () => {
    expect(settlementMethodMeta('upi').label).toBe('UPI');
    expect(settlementMethodMeta('cash').label).toBe('Cash');
    expect(settlementMethodMeta('crypto').label).toBe('Other');
    expect(settlementStatusMeta('pending').label).toBe('Awaiting confirmation');
    expect(settlementStatusMeta('unknown').label).toBe('unknown');
  });

  it('only lets the payee reverse a confirmed payment within 7 days', () => {
    const confirmedAt = new Date(NOW - 60 * 60 * 1000).toISOString();
    const confirmed = settlement({
      status: 'confirmed',
      confirmed_at: confirmedAt,
      to_user_id: 'bob',
    });

    expect(canReverseSettlement(confirmed, 'bob', NOW)).toBe(true);
    expect(canReverseSettlement(confirmed, 'alice', NOW)).toBe(false);
    expect(
      canReverseSettlement(
        { ...confirmed, confirmed_at: new Date(NOW - REVERSAL_WINDOW_MS - 1).toISOString() },
        'bob',
        NOW,
      ),
    ).toBe(false);
    expect(canReverseSettlement({ ...confirmed, status: 'reversed' }, 'bob', NOW)).toBe(false);
    expect(canReverseSettlement({ ...confirmed, confirmed_at: null }, 'bob', NOW)).toBe(false);
    expect(canReverseSettlement({ ...confirmed, status: 'pending' }, 'bob', NOW)).toBe(false);
  });

  it('maps settlement RPC error codes to friendly copy', () => {
    expect(friendlyError({ message: 'settlement_exceeds_balance', code: 'P0001' })).toMatch(
      /more than what you currently owe/i,
    );
    expect(friendlyError({ message: 'not_settlement_payee', code: '42501' })).toMatch(
      /person who was paid/i,
    );
    expect(friendlyError({ message: 'duplicate_pending_settlement' })).toMatch(
      /already recorded this payment/i,
    );
    expect(friendlyError({ message: 'reversal_window_expired' })).toMatch(
      /within 7 days/i,
    );
  });
});
