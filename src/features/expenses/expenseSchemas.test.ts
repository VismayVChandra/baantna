import { describe, expect, it } from 'vitest';
import { formatFxSnapshot, trimFxRate } from './format';
import {
  ISSUE_PATHS,
  buildExpensePayload,
  draftFromExpense,
  evaluateExpenseDraft,
  newExpenseDraft,
  type ExpenseDraft,
  type ExpenseEvalContext,
} from './expenseSchemas';
import type { ExpenseDetail, ExpenseRow } from './types';

const V = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';

const ctx: ExpenseEvalContext = {
  currency: 'INR',
  memberIds: new Set([V, A, B]),
};

function draftWith(overrides: Partial<ExpenseDraft> = {}): ExpenseDraft {
  return {
    ...newExpenseDraft({
      currentUserId: V,
      activeMemberIds: [V, A, B],
      now: new Date(2026, 0, 10, 12, 0),
    }),
    amount: '4010',
    title: 'Hotel Paris',
    payerId: V,
    includedIds: [V],
    splitMethod: 'equal',
    fxEnabled: true,
    originalCurrency: 'eur',
    originalAmount: '40',
    fxRate: '100.25',
    ...overrides,
  };
}

function expenseRow(overrides: Partial<ExpenseRow> = {}): ExpenseRow {
  return {
    id: 'expense-1',
    space_id: 'space-1',
    title: 'Hotel Paris',
    description: null,
    category: 'accommodation',
    amount_paise: '401000',
    base_amount_paise: '401000',
    currency: 'INR',
    occurred_at: '2026-01-10T06:30:00.000Z',
    payment_method: 'upi',
    split_method: 'equal',
    status: 'active',
    created_by: V,
    version: 1,
    receipt_url: null,
    receipt_path: null,
    original_currency: 'EUR',
    original_amount_paise: '4000',
    fx_rate: '100.25000000',
    current_journal_id: null,
    voided_at: null,
    voided_by: null,
    void_reason: null,
    created_at: '2026-01-10T06:30:00.000Z',
    updated_at: '2026-01-10T06:30:00.000Z',
    ...overrides,
  };
}

function detailOf(expense: ExpenseRow): ExpenseDetail {
  return {
    expense,
    payers: [{ expense_id: expense.id, user_id: V, amount_paise: expense.base_amount_paise }],
    participants: [
      {
        expense_id: expense.id,
        user_id: V,
        share_paise: expense.amount_paise,
        breakdown: null,
      },
    ],
    items: [],
    itemParticipants: [],
    charges: [],
    comments: [],
  };
}

describe('FX expense draft evaluation', () => {
  it('accepts a valid snapshot and builds the correct RPC payload', () => {
    const draft = draftWith({ originalCurrency: ' eur ', originalAmount: ' 40 ', fxRate: ' 100.25 ' });
    const evaluation = evaluateExpenseDraft(draft, ctx);

    expect(evaluation.ok).toBe(true);
    expect(evaluation.issues).toEqual([]);
    expect(evaluation.basePaise).toBe(401000n);
    expect(evaluation.preview?.totalPaise).toBe(401000n);

    const payload = buildExpensePayload(
      draft,
      { spaceId: 'space-1' },
      { idempotencyKey: 'fx-key-0001' },
    );
    expect(payload).toMatchObject({
      space_id: 'space-1',
      base_amount_paise: '401000',
      original_currency: 'EUR',
      original_amount_paise: '4000',
      fx_rate: '100.25',
      idempotency_key: 'fx-key-0001',
    });
    expect(payload.payers).toEqual([{ user_id: V, amount_paise: '401000' }]);
  });

  it('omits FX fields when the snapshot is disabled', () => {
    const draft = draftWith({ fxEnabled: false });
    expect(evaluateExpenseDraft(draft, ctx).ok).toBe(true);
    const payload = buildExpensePayload(draft, { spaceId: 'space-1' });
    expect(payload.original_currency).toBeNull();
    expect(payload.original_amount_paise).toBeNull();
    expect(payload.fx_rate).toBeNull();
  });

  it.each([
    [
      'invalid currency code',
      { originalCurrency: 'EU' },
      ISSUE_PATHS.originalCurrency,
      'Use a 3-letter currency code',
    ],
    [
      'currency same as space',
      { originalCurrency: 'INR' },
      ISSUE_PATHS.originalCurrency,
      'Choose a currency different from the space currency',
    ],
    [
      'missing original amount',
      { originalAmount: '' },
      ISSUE_PATHS.originalAmount,
      'Enter the original amount',
    ],
    [
      'zero original amount',
      { originalAmount: '0' },
      ISSUE_PATHS.originalAmount,
      'Original amount must be more than zero',
    ],
    [
      'malformed original amount',
      { originalAmount: 'abc' },
      ISSUE_PATHS.originalAmount,
      'Enter an amount like 250',
    ],
    [
      'missing rate',
      { fxRate: '' },
      ISSUE_PATHS.fxRate,
      'Enter an exchange rate like 100.25',
    ],
    [
      'too many rate decimals',
      { fxRate: '1.123456789' },
      ISSUE_PATHS.fxRate,
      'Enter an exchange rate like 100.25',
    ],
    [
      'zero rate',
      { fxRate: '0' },
      ISSUE_PATHS.fxRate,
      'Exchange rate must be more than zero',
    ],
    [
      'converted amount mismatch',
      { fxRate: '100' },
      ISSUE_PATHS.fxRate,
      'At this rate it converts to',
    ],
  ])('reports %s', (_label, overrides, path, message) => {
    const evaluation = evaluateExpenseDraft(draftWith(overrides), ctx);
    expect(evaluation.ok).toBe(false);
    const issue = evaluation.issues.find((candidate) => candidate.path === path);
    expect(issue).toBeDefined();
    expect(issue?.message).toContain(message);
  });

  it('reports the converted base amount on mismatch', () => {
    const issue = evaluateExpenseDraft(draftWith({ fxRate: '100' }), ctx).issues.find(
      (candidate) => candidate.path === ISSUE_PATHS.fxRate,
    );
    expect(issue?.message).toBe(
      'At this rate it converts to ₹4,000 — match the amount above or update it',
    );
  });

  it('rounds converted paise half up and rejects a mismatched rounded base', () => {
    const halfUp = draftWith({
      amount: '0.02',
      originalCurrency: 'USD',
      originalAmount: '0.01',
      fxRate: '1.5',
    });
    expect(evaluateExpenseDraft(halfUp, ctx).ok).toBe(true);
    expect(buildExpensePayload(halfUp, { spaceId: 'space-1' })).toMatchObject({
      base_amount_paise: '2',
      original_amount_paise: '1',
      fx_rate: '1.5',
    });

    const roundedDown = draftWith({
      amount: '0.01',
      originalCurrency: 'USD',
      originalAmount: '0.01',
      fxRate: '1.49',
    });
    expect(evaluateExpenseDraft(roundedDown, ctx).ok).toBe(true);

    const mismatch = draftWith({
      amount: '0.01',
      originalCurrency: 'USD',
      originalAmount: '0.01',
      fxRate: '1.5',
    });
    expect(evaluateExpenseDraft(mismatch, ctx).ok).toBe(false);

    const highPrecision = draftWith({
      amount: '83.12',
      originalCurrency: 'USD',
      originalAmount: '1',
      fxRate: '83.12345678',
    });
    expect(evaluateExpenseDraft(highPrecision, ctx).ok).toBe(true);
    expect(buildExpensePayload(highPrecision, { spaceId: 'space-1' }).fx_rate).toBe(
      '83.12345678',
    );
  });

  it('refuses to build a payload from an invalid FX draft', () => {
    expect(() =>
      buildExpensePayload(draftWith({ fxRate: '100' }), { spaceId: 'space-1' }),
    ).toThrow('invalid_expense_draft');
    expect(() =>
      buildExpensePayload(draftWith({ originalCurrency: 'EU' }), { spaceId: 'space-1' }),
    ).toThrow('invalid_expense_draft');
  });
});

describe('draftFromExpense FX restore', () => {
  it('restores an FX snapshot into editable fields', () => {
    const draft = draftFromExpense(detailOf(expenseRow()));
    expect(draft).toMatchObject({
      amount: '4010',
      fxEnabled: true,
      originalCurrency: 'EUR',
      originalAmount: '40',
      fxRate: '100.25',
    });
    expect(buildExpensePayload(draft, { spaceId: 'space-1' })).toMatchObject({
      base_amount_paise: '401000',
      original_currency: 'EUR',
      original_amount_paise: '4000',
      fx_rate: '100.25',
    });
  });

  it('marks a non-FX expense as disabled with empty snapshot fields', () => {
    const plain = expenseRow({
      original_currency: null,
      original_amount_paise: null,
      fx_rate: null,
    });
    const draft = draftFromExpense(detailOf(plain));
    expect(draft).toMatchObject({
      fxEnabled: false,
      originalCurrency: '',
      originalAmount: '',
      fxRate: '',
    });
  });
});

describe('FX display formatting', () => {
  it('formats the stored snapshot as "€40.00 ≈ ₹4,010.00 @ 100.25"', () => {
    expect(formatFxSnapshot(expenseRow(), 'INR')).toBe('€40.00 ≈ ₹4,010.00 @ 100.25');
  });

  it('returns null when the snapshot is incomplete or malformed', () => {
    expect(
      formatFxSnapshot(expenseRow({ original_currency: null }), 'INR'),
    ).toBeNull();
    expect(
      formatFxSnapshot(expenseRow({ original_amount_paise: null }), 'INR'),
    ).toBeNull();
    expect(formatFxSnapshot(expenseRow({ fx_rate: null }), 'INR')).toBeNull();
    expect(
      formatFxSnapshot(
        expenseRow({ original_amount_paise: 'not-a-number' }),
        'INR',
      ),
    ).toBeNull();
  });

  it('trims trailing zeros from stored numeric rates', () => {
    expect(trimFxRate('100.25000000')).toBe('100.25');
    expect(trimFxRate('100.00000000')).toBe('100');
    expect(trimFxRate('1.50000000')).toBe('1.5');
    expect(trimFxRate(100)).toBe('100');
  });
});
