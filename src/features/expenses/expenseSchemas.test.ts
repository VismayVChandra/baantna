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
    reactions: [],
    flags: [],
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

describe('charges, multi-payer and itemized drafts', () => {
  it('builds a tax charge and multi-payer payload from a simple draft', () => {
    const draft = draftWith({
      fxEnabled: false,
      payerId: V,
      includedIds: [V, A],
      amount: '100',
      charges: [
        { kind: 'tax', label: 'GST', amount: '10', allocation: 'proportional', exact: {} },
      ],
      extraPayers: [{ userId: A, amount: '40' }],
    });
    const evaluation = evaluateExpenseDraft(draft, ctx);
    expect(evaluation.ok).toBe(true);
    expect(evaluation.preview?.totalPaise).toBe(11000n);
    const payload = buildExpensePayload(draft, { spaceId: 'space-1' });
    expect(payload.payers).toEqual([
      { user_id: V, amount_paise: '7000' },
      { user_id: A, amount_paise: '4000' },
    ]);
    expect(payload.charges).toEqual([
      {
        kind: 'tax',
        label: 'GST',
        amount_paise: '1000',
        allocation: 'proportional',
        allocation_config: {},
      },
    ]);
  });

  it('derives a negative charge for discounts and splits exact charges', () => {
    const draft = draftWith({
      fxEnabled: false,
      amount: '100',
      includedIds: [V, A],
      charges: [
        {
          kind: 'discount',
          label: 'Coupon',
          amount: '20',
          allocation: 'exact',
          exact: { [V]: '12', [A]: '8' },
        },
      ],
    });
    const evaluation = evaluateExpenseDraft(draft, ctx);
    expect(evaluation.ok).toBe(true);
    expect(evaluation.preview?.totalPaise).toBe(8000n);
    const payload = buildExpensePayload(draft, { spaceId: 'space-1' });
    expect(payload.charges).toEqual([
      {
        kind: 'discount',
        label: 'Coupon',
        amount_paise: '-2000',
        allocation: 'exact',
        allocation_config: { [V]: '-1200', [A]: '-800' },
      },
    ]);
    expect(payload.payers).toEqual([{ user_id: V, amount_paise: '8000' }]);
  });

  it('reports issues for bad charges, duplicate payers and over-assigned extras', () => {
    const badCharge = draftWith({
      fxEnabled: false,
      amount: '100',
      includedIds: [V, A],
      charges: [
        { kind: 'tax', label: 'Tax', amount: '0', allocation: 'equal', exact: {} },
        { kind: 'fee', label: 'Fee', amount: '5', allocation: 'exact', exact: { [V]: '2' } },
      ],
    });
    const chargeEval = evaluateExpenseDraft(badCharge, ctx);
    expect(chargeEval.ok).toBe(false);
    expect(chargeEval.issues.some((i) => i.path === 'charges.0.amount')).toBe(true);
    expect(chargeEval.issues.some((i) => i.path === 'charges.1.exact')).toBe(true);

    const duplicatePayer = draftWith({
      fxEnabled: false,
      amount: '100',
      includedIds: [V],
      extraPayers: [
        { userId: A, amount: '10' },
        { userId: A, amount: '20' },
      ],
    });
    const duplicateEval = evaluateExpenseDraft(duplicatePayer, ctx);
    expect(duplicateEval.ok).toBe(false);
    expect(duplicateEval.issues.some((i) => i.path === ISSUE_PATHS.payer)).toBe(true);

    const overExtras = draftWith({
      fxEnabled: false,
      amount: '100',
      includedIds: [V],
      extraPayers: [{ userId: A, amount: '100' }],
    });
    const overEval = evaluateExpenseDraft(overExtras, ctx);
    expect(overEval.ok).toBe(false);
    expect(overEval.issues.find((i) => i.path === ISSUE_PATHS.payer)?.message).toContain(
      'Other payers cover the whole total',
    );
  });

  it('supports itemized drafts with equal and custom item rules', () => {
    const draft = draftWith({
      fxEnabled: false,
      amount: '100',
      splitMethod: 'itemized',
      includedIds: [V, A, B],
      items: [
        {
          name: 'Pizza',
          amount: '60',
          participantIds: [V, A],
          ruleMethod: 'equal',
          custom: {},
        },
        {
          name: 'Salad',
          amount: '40',
          participantIds: [V, B],
          ruleMethod: 'custom',
          custom: { [V]: '15', [B]: '25' },
        },
      ],
    });
    const evaluation = evaluateExpenseDraft(draft, ctx);
    expect(evaluation.ok).toBe(true);
    expect(evaluation.preview?.totalPaise).toBe(10000n);
    expect(evaluation.preview?.shares).toEqual([
      expect.objectContaining({ userId: V, sharePaise: 4500n }),
      expect.objectContaining({ userId: A, sharePaise: 3000n }),
      expect.objectContaining({ userId: B, sharePaise: 2500n }),
    ]);
    const payload = buildExpensePayload(draft, { spaceId: 'space-1' });
    expect(payload.split_method).toBe('itemized');
    expect(payload.split_config).toEqual({});
    expect(payload.items).toEqual([
      {
        name: 'Pizza',
        amount_paise: '6000',
        participant_ids: [V, A],
        rule: { method: 'equal' },
      },
      {
        name: 'Salad',
        amount_paise: '4000',
        participant_ids: [V, B],
        rule: { method: 'custom', amounts: { [V]: '1500', [B]: '2500' } },
      },
    ]);
  });

  it('reports item issues for missing names, empty participants and mismatched custom totals', () => {
    const draft = draftWith({
      fxEnabled: false,
      amount: '100',
      splitMethod: 'itemized',
      includedIds: [V, A, B],
      items: [
        { name: '', amount: '60', participantIds: [], ruleMethod: 'equal', custom: {} },
        {
          name: 'Salad',
          amount: '40',
          participantIds: [V, B],
          ruleMethod: 'custom',
          custom: { [V]: '15', [B]: '20' },
        },
      ],
    });
    const evaluation = evaluateExpenseDraft(draft, ctx);
    expect(evaluation.ok).toBe(false);
    expect(evaluation.issues.some((i) => i.path === 'items.0.name')).toBe(true);
    expect(evaluation.issues.some((i) => i.path === 'items.0.participants')).toBe(true);
    expect(evaluation.issues.some((i) => i.path === 'items.1.rule')).toBe(true);
  });

  it('round-trips an itemized multi-payer expense with charges through draftFromExpense', () => {
    const detail: ExpenseDetail = {
      ...detailOf(
        expenseRow({
          split_method: 'itemized',
          base_amount_paise: '10000',
          amount_paise: '11000',
          original_currency: null,
          original_amount_paise: null,
          fx_rate: null,
        }),
      ),
      payers: [
        { expense_id: 'expense-1', user_id: V, amount_paise: '7000' },
        { expense_id: 'expense-1', user_id: A, amount_paise: '4000' },
      ],
      participants: [
        { expense_id: 'expense-1', user_id: V, share_paise: '4500', breakdown: null },
        { expense_id: 'expense-1', user_id: A, share_paise: '3500', breakdown: null },
        { expense_id: 'expense-1', user_id: B, share_paise: '3000', breakdown: null },
      ],
      items: [
        {
          id: 'item-1',
          expense_id: 'expense-1',
          name: 'Pizza',
          quantity: 1,
          amount_paise: '6000',
          position: 0,
          split_method: 'equal',
          split_config: {},
        },
        {
          id: 'item-2',
          expense_id: 'expense-1',
          name: 'Salad',
          quantity: 1,
          amount_paise: '4000',
          position: 1,
          split_method: 'percentage',
          split_config: { percentages_bp: { [V]: 5000, [B]: 5000 } },
        },
      ],
      itemParticipants: [
        { item_id: 'item-1', user_id: V },
        { item_id: 'item-1', user_id: A },
        { item_id: 'item-2', user_id: V },
        { item_id: 'item-2', user_id: B },
      ],
      charges: [
        {
          id: 'charge-1',
          expense_id: 'expense-1',
          kind: 'tax',
          label: 'GST',
          amount_paise: '1000',
          allocation: 'proportional',
          allocation_config: null,
          position: 0,
        },
      ],
    };
    const draft = draftFromExpense(detail);
    expect(draft.splitMethod).toBe('itemized');
    expect(draft.extraPayers).toEqual([{ userId: A, amount: '40' }]);
    expect(draft.charges).toEqual([
      { kind: 'tax', label: 'GST', amount: '10', allocation: 'proportional', exact: {} },
    ]);
    expect(draft.items[1]).toMatchObject({
      name: 'Salad',
      ruleMethod: 'custom',
      custom: { [V]: '20', [B]: '20' },
    });
    const evaluation = evaluateExpenseDraft(draft, ctx);
    expect(evaluation.ok).toBe(true);
    expect(evaluation.preview?.totalPaise).toBe(11000n);
    const payload = buildExpensePayload(draft, { spaceId: 'space-1' });
    expect(payload.payers).toEqual([
      { user_id: V, amount_paise: '7000' },
      { user_id: A, amount_paise: '4000' },
    ]);
    expect(payload.split_method).toBe('itemized');
    expect(payload.items?.[1]?.rule).toEqual({
      method: 'custom',
      amounts: { [V]: '2000', [B]: '2000' },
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
