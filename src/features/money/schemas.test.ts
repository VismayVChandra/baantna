import { describe, expect, it } from 'vitest';
import { formatMonthLabel, monthKey, periodBounds, shiftMonthKey, utcMonthBounds } from './format';
import { categoryFormSchema, openingBalanceSchema, transactionFormSchema } from './schemas';

describe('money format helpers', () => {
  it('derives UTC month keys and shifts across year boundaries', () => {
    expect(monthKey(new Date('2026-12-27T23:30:00.000Z'))).toBe('2026-12-01');
    expect(monthKey(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01-01');
    expect(shiftMonthKey('2026-01-01', -1)).toBe('2025-12-01');
    expect(shiftMonthKey('2026-12-01', 1)).toBe('2027-01-01');
    expect(shiftMonthKey('2026-03-01', -2)).toBe('2026-01-01');
  });

  it('computes UTC month bounds', () => {
    expect(utcMonthBounds('2026-12-01')).toEqual({
      startIso: '2026-12-01T00:00:00.000Z',
      endIso: '2027-01-01T00:00:00.000Z',
    });
  });

  it('builds period filter bounds, including a true three-month window', () => {
    const now = new Date('2026-12-15T12:00:00.000Z');
    expect(periodBounds('all', now)).toBeNull();
    expect(periodBounds('this_month', now)).toEqual({
      fromIso: '2026-12-01T00:00:00.000Z',
      toIso: '2027-01-01T00:00:00.000Z',
    });
    expect(periodBounds('last_month', now)).toEqual({
      fromIso: '2026-11-01T00:00:00.000Z',
      toIso: '2026-12-01T00:00:00.000Z',
    });
    expect(periodBounds('last_3_months', now)).toEqual({
      fromIso: '2026-10-01T00:00:00.000Z',
      toIso: '2027-01-01T00:00:00.000Z',
    });
  });

  it('formats month labels for the trend chart', () => {
    expect(formatMonthLabel('2026-12-01', 'en-US')).toMatch(/Dec/);
  });
});

describe('transactionFormSchema', () => {
  const valid = {
    type: 'expense',
    amount: '120.50',
    title: 'Chai and snack',
    categoryId: 'c-food',
    date: '2026-12-27',
    note: '',
    tag: '',
    refundOf: '',
  };

  it('accepts a valid expense and income', () => {
    expect(transactionFormSchema.safeParse(valid).success).toBe(true);
    expect(
      transactionFormSchema.safeParse({ ...valid, type: 'income', categoryId: 'c-salary' }).success,
    ).toBe(true);
  });

  it('rejects missing title, amount, invalid date and missing category', () => {
    const result = transactionFormSchema.safeParse({
      ...valid,
      title: '   ',
      amount: '',
      categoryId: '',
      date: '2026-02-30',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path.join('.'));
      expect(paths).toEqual(expect.arrayContaining(['title', 'amount', 'categoryId', 'date']));
    }
  });

  it('rejects zero and non-positive amounts', () => {
    expect(transactionFormSchema.safeParse({ ...valid, amount: '0' }).success).toBe(false);
    expect(transactionFormSchema.safeParse({ ...valid, amount: '-5' }).success).toBe(false);
  });

  it('requires a refund reference for refunds and does not require a category', () => {
    const refund = {
      ...valid,
      type: 'refund',
      categoryId: '',
      refundOf: '',
      tag: '',
    };
    const missingRef = transactionFormSchema.safeParse(refund);
    expect(missingRef.success).toBe(false);
    if (!missingRef.success) {
      expect(missingRef.error.issues.some((issue) => issue.path[0] === 'refundOf')).toBe(true);
    }
    expect(
      transactionFormSchema.safeParse({ ...refund, refundOf: 'tx-original' }).success,
    ).toBe(true);
  });
});

describe('openingBalanceSchema', () => {
  it('validates positive amounts and explains empty vs zero', () => {
    expect(openingBalanceSchema.safeParse({ amount: '1500' }).success).toBe(true);
    const empty = openingBalanceSchema.safeParse({ amount: '' });
    expect(empty.success).toBe(false);
    if (!empty.success) expect(empty.error.issues[0]?.message).toBe('Enter an amount');
    const zero = openingBalanceSchema.safeParse({ amount: '0' });
    expect(zero.success).toBe(false);
    if (!zero.success) {
      expect(zero.error.issues[0]?.message).toBe('Enter an amount greater than zero');
    }
  });
});

describe('categoryFormSchema', () => {
  it('validates name, kind, icon and hex colour', () => {
    expect(
      categoryFormSchema.safeParse({
        name: 'Pets',
        kind: 'expense',
        icon: 'paw-print',
        color: '#1E8E5A',
      }).success,
    ).toBe(true);
    expect(
      categoryFormSchema.safeParse({
        name: '',
        kind: 'refund',
        icon: 'x',
        color: 'green',
      }).success,
    ).toBe(false);
  });
});
