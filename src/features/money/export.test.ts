import { describe, expect, it } from 'vitest';
import { buildPersonalTransactionsCsv, personalTransactionsFileName } from './export';
import type { PersonalCategoryRow, PersonalTransactionRow } from './types';

const USER = '11111111-1111-4111-8111-111111111111';

function category(overrides: Partial<PersonalCategoryRow> = {}): PersonalCategoryRow {
  return {
    id: 'c-food',
    user_id: null,
    system_key: 'food',
    kind: 'expense',
    name: 'Food',
    icon: 'utensils',
    color: '#E4572E',
    sort_order: 1,
    is_archived: false,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function tx(overrides: Partial<PersonalTransactionRow> = {}): PersonalTransactionRow {
  return {
    id: 'tx-1',
    user_id: USER,
    type: 'expense',
    amount_paise: '12345',
    category_id: 'c-food',
    title: 'Lunch',
    note: null,
    tag: null,
    occurred_at: '2026-12-20T10:00:00.000Z',
    refund_of: null,
    idempotency_key: null,
    journal_id: null,
    created_at: '2026-12-20T10:00:00.000Z',
    updated_at: '2026-12-20T10:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

describe('buildPersonalTransactionsCsv', () => {
  it('writes a header row and newest-first transaction rows', () => {
    const csv = buildPersonalTransactionsCsv({
      transactions: [
        tx({
          id: 'older',
          title: 'Chai',
          amount_paise: '2000',
          occurred_at: '2026-12-18T10:00:00.000Z',
          created_at: '2026-12-18T10:00:00.000Z',
        }),
        tx({
          id: 'newer',
          type: 'income',
          title: 'Stipend',
          amount_paise: '500000',
          category_id: 'c-income',
          occurred_at: '2026-12-21T10:00:00.000Z',
          created_at: '2026-12-21T10:00:00.000Z',
        }),
      ],
      categories: [category(), category({ id: 'c-income', name: 'Stipend', kind: 'income' })],
      currency: 'INR',
    });

    const lines = csv.split('\r\n');
    expect(lines[0]).toBe(
      'Date,Type,Title,Category,Amount,Currency,Tag,Note,Refund of,Refund of transaction ID,Recorded at,Transaction ID',
    );
    expect(lines[1]!.split(',')).toEqual([
      '2026-12-21',
      'income',
      'Stipend',
      'Stipend',
      '5000.00',
      'INR',
      '',
      '',
      '',
      '',
      '2026-12-21T10:00:00.000Z',
      'newer',
    ]);
    expect(lines[2]!.split(',')).toEqual([
      '2026-12-18',
      'expense',
      'Chai',
      'Food',
      '20.00',
      'INR',
      '',
      '',
      '',
      '',
      '2026-12-18T10:00:00.000Z',
      'older',
    ]);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('escapes formula-injection starters and quotes free text', () => {
    const csv = buildPersonalTransactionsCsv({
      transactions: [
        tx({
          id: 'danger',
          title: '=SUM(A1:A2)',
          note: '+cmd|calc',
          tag: 'unplanned',
          amount_paise: '10000',
        }),
      ],
      categories: [category()],
      currency: 'INR',
    });

    const cells = csv.split('\r\n')[1]!.split(',');
    // The CSV row has commas inside the quoted note and formula title stays quoted.
    expect(csv).toContain(`'=SUM(A1:A2)`);
    expect(csv).toContain(`'+cmd|calc`);
    expect(cells[0]).toBe('2026-12-20');
    expect(cells[2]).toBe(`'=SUM(A1:A2)`);
  });

  it('resolves refund titles, tags and missing categories', () => {
    const csv = buildPersonalTransactionsCsv({
      transactions: [
        tx({
          id: 'refund',
          type: 'refund',
          title: 'Refund, partial',
          amount_paise: '500',
          category_id: 'missing',
          refund_of: 'tx-1',
          tag: null,
          note: 'line1\nline2',
        }),
        tx({ id: 'tx-1', title: 'Original' }),
      ],
      categories: [],
      currency: 'USD',
    });
    const lines = csv.split('\r\n');
    expect(lines[1]).toContain('Refund, partial');
    expect(lines[1]).toContain('Uncategorised');
    expect(lines[1]).toContain('5.00');
    expect(lines[1]).toContain('USD');
    expect(lines[1]).toContain('Original');
    expect(lines[1]).toContain('"line1\nline2"');
  });

  it('handles integer paise and bigint amounts without floating point', () => {
    const csv = buildPersonalTransactionsCsv({
      transactions: [
        tx({ id: 'a', amount_paise: '1', occurred_at: '2026-12-20T10:00:00.000Z' }),
        tx({ id: 'b', amount_paise: '999999999999', occurred_at: '2026-12-21T10:00:00.000Z' }),
      ],
      categories: [category()],
      currency: 'INR',
    });
    const lines = csv.split('\r\n');
    expect(lines[1]!.split(',')[4]).toBe('9999999999.99');
    expect(lines[2]!.split(',')[4]).toBe('0.01');
  });
});

describe('personalTransactionsFileName', () => {
  it('uses a local yyyy-mm-dd date and safe prefix', () => {
    expect(personalTransactionsFileName(new Date(2026, 11, 28))).toBe(
      'baantna-transactions-2026-12-28.csv',
    );
    expect(personalTransactionsFileName(new Date(2027, 0, 5))).toBe(
      'baantna-transactions-2027-01-05.csv',
    );
  });
});
