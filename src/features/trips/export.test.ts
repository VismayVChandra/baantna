import { describe, expect, it } from 'vitest';
import type { SettlementRow, SpaceBalancesData } from '../balances/types';
import { dayKey } from '../expenses/format';
import type { ExpenseCategory, ExpenseRow, FeedExpense } from '../expenses/types';
import type { MemberRole, SpaceMemberProfile, TripDetails } from '../spaces/types';
import { buildTripCsv, buildTripReport, csvEscapeCell, summaryFileName, toCsv } from './export';

const V = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const GHOST = '66666666-6666-4666-8666-666666666666';

interface ExpenseOptions {
  id: string;
  title: string;
  category?: ExpenseCategory;
  paidBy: string;
  shares: Array<[userId: string, sharePaise: bigint]>;
  occurredAt: string;
  createdAt?: string;
  status?: ExpenseRow['status'];
  description?: string | null;
  originalCurrency?: string | null;
  originalAmountPaise?: string | null;
  fxRate?: string | null;
}

function feedExpense({
  id,
  title,
  category = 'general',
  paidBy,
  shares,
  occurredAt,
  createdAt = occurredAt,
  status = 'active',
  description = null,
  originalCurrency = null,
  originalAmountPaise = null,
  fxRate = null,
}: ExpenseOptions): FeedExpense {
  const total = shares.reduce((sum, [, share]) => sum + share, 0n);
  const expense: ExpenseRow = {
    id,
    space_id: 'space-1',
    title,
    description,
    category,
    amount_paise: total.toString(),
    base_amount_paise: total.toString(),
    currency: 'INR',
    occurred_at: occurredAt,
    payment_method: 'upi',
    split_method: 'equal',
    status,
    created_by: paidBy,
    version: 1,
    receipt_url: null,
    receipt_path: null,
    original_currency: originalCurrency,
    original_amount_paise: originalAmountPaise,
    fx_rate: fxRate,
    current_journal_id: null,
    voided_at: status === 'voided' ? createdAt : null,
    voided_by: status === 'voided' ? paidBy : null,
    void_reason: status === 'voided' ? 'Duplicate' : null,
    created_at: createdAt,
    updated_at: createdAt,
  };
  return {
    expense,
    payers: [{ expense_id: id, user_id: paidBy, amount_paise: total.toString() }],
    participants: shares.map(([user_id, share]) => ({
      expense_id: id,
      user_id,
      share_paise: share.toString(),
      breakdown: null,
    })),
    commentCount: 0,
  };
}

function localTime(day: number, hour = 10): string {
  return new Date(2026, 11, day, hour, 0, 0).toISOString();
}

function member(
  userId: string,
  displayName: string,
  role: MemberRole,
  status: SpaceMemberProfile['status'] = 'active',
): SpaceMemberProfile {
  return {
    space_id: 'space-1',
    user_id: userId,
    display_name: displayName,
    avatar_url: null,
    role,
    status,
  };
}

function settlement(overrides: Partial<SettlementRow>): SettlementRow {
  return {
    id: 'settlement-1',
    space_id: 'space-1',
    from_user_id: V,
    to_user_id: A,
    amount_paise: '100000',
    currency: 'INR',
    method: 'upi',
    status: 'pending',
    note: null,
    reference: null,
    idempotency_key: null,
    created_by: V,
    journal_id: null,
    reversal_journal_id: null,
    created_at: localTime(12),
    confirmed_at: null,
    disputed_at: null,
    cancelled_at: null,
    reversed_at: null,
    reversed_by: null,
    reversal_reason: null,
    ...overrides,
  };
}

function reportInput() {
  const expenses: FeedExpense[] = [
    feedExpense({
      id: 'cab',
      title: 'Cab =SUM(A1)',
      category: 'transport',
      paidBy: V,
      shares: [
        [V, 10000n],
        [A, 10000n],
      ],
      occurredAt: localTime(10, 9),
      description: '=1,2',
    }),
    feedExpense({
      id: 'hotel',
      title: 'Hotel Paris',
      category: 'accommodation',
      paidBy: A,
      shares: [
        [V, 401000n],
        [A, 401000n],
      ],
      occurredAt: localTime(11, 10),
      originalCurrency: 'USD',
      originalAmountPaise: '10000',
      fxRate: '80.20000000',
    }),
    feedExpense({
      id: 'personal',
      title: '-Dinner, "special"',
      category: 'shopping',
      paidBy: A,
      shares: [[A, 30000n]],
      occurredAt: localTime(11, 10),
      createdAt: localTime(11, 11),
    }),
    feedExpense({
      id: 'voided',
      title: 'Duplicate entry',
      category: 'food',
      paidBy: V,
      shares: [
        [V, 25000n],
        [A, 25000n],
      ],
      occurredAt: localTime(12, 10),
      status: 'voided',
    }),
  ];
  const members: SpaceMemberProfile[] = [
    member(V, 'Vismay', 'owner'),
    member(A, 'Arya', 'admin'),
    member(B, 'Bhavya', 'member'),
  ];
  const balances: SpaceBalancesData = {
    balances: [
      { space_id: 'space-1', user_id: V, net_paise: '-391000' },
      { space_id: 'space-1', user_id: A, net_paise: '391000' },
      { space_id: 'space-1', user_id: GHOST, net_paise: '0' },
    ],
    settlements: [
      settlement({
        id: 's-late',
        created_at: localTime(13),
        amount_paise: '50000',
        note: '=2+2',
      }),
      settlement({ id: 's-early', created_at: localTime(12), amount_paise: '100000' }),
    ],
    confirmations: [],
  };
  const trip: TripDetails = {
    space_id: 'space-1',
    destination: 'Goa',
    start_date: '2026-12-10',
    end_date: '2026-12-15',
    budget_paise: 900000,
  };
  const space = {
    name: 'Goa Trip',
    type: 'trip' as const,
    currency: 'INR',
    status: 'archived' as const,
    description: 'Beach and friends',
    cover_image_url: null,
  };
  return {
    space,
    trip,
    members,
    expenses,
    balances,
    currentUserId: V,
    generatedAt: new Date('2026-12-20T08:30:00.000Z'),
  };
}

describe('CSV escaping', () => {
  it('prefixes spreadsheet formula starters with an apostrophe', () => {
    expect(csvEscapeCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscapeCell('+1')).toBe("'+1");
    expect(csvEscapeCell('-1')).toBe("'-1");
    expect(csvEscapeCell('@cmd')).toBe("'@cmd");
    expect(csvEscapeCell('\t=1')).toBe("'\t=1");
    expect(csvEscapeCell('\r=1')).toBe('"\'\r=1"');
  });

  it('quotes commas, quotes and newlines and doubles embedded quotes', () => {
    expect(csvEscapeCell('hello, world')).toBe('"hello, world"');
    expect(csvEscapeCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscapeCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscapeCell('=1,2')).toBe("\"'=1,2\"");
    expect(csvEscapeCell('plain')).toBe('plain');
  });

  it('handles nullish and numeric values', () => {
    expect(csvEscapeCell(null)).toBe('');
    expect(csvEscapeCell(undefined)).toBe('');
    expect(csvEscapeCell(0)).toBe('0');
    expect(csvEscapeCell(42n)).toBe('42');
    expect(csvEscapeCell('')).toBe('');
  });

  it('serialises rows with CRLF line endings', () => {
    expect(toCsv([[1, 'a,b'], ['=x', null]])).toBe('1,"a,b"\r\n\'=x,\r\n');
  });
});

describe('buildTripReport', () => {
  it('builds analytics, member rows (including history), expenses and settlements', () => {
    const input = reportInput();
    const report = buildTripReport(input);

    expect(report.generatedAt).toEqual(input.generatedAt);
    expect(report.analytics.expenseCount).toBe(3);
    expect(report.analytics.totalSpentPaise).toBe(852000n);
    expect(report.analytics.yourSharePaise).toBe(411000n);
    expect(report.analytics.participantCount).toBe(2);
    expect(report.analytics.costPerParticipantPaise).toBe(426000n);
    expect(report.analytics.personalCount).toBe(1);
    expect(report.budget).toMatchObject({
      hasBudget: true,
      budgetPaise: 900000n,
      remainingPaise: 48000n,
      overBudget: false,
      percent: 94.66,
    });
    expect(report.analytics.categories[0]).toMatchObject({
      category: 'accommodation',
      amountPaise: 802000n,
    });

    expect(report.memberRows.map((row) => row.userId)).toEqual([V, A, B, GHOST]);
    expect(report.memberRows.find((row) => row.userId === V)).toMatchObject({
      name: 'Vismay',
      role: 'owner',
      status: 'active',
      paidPaise: 20000n,
      consumedPaise: 411000n,
      netPaise: -391000n,
    });
    expect(report.memberRows.find((row) => row.userId === A)).toMatchObject({
      name: 'Arya',
      role: 'admin',
      paidPaise: 832000n,
      consumedPaise: 441000n,
      netPaise: 391000n,
    });
    expect(report.memberRows.find((row) => row.userId === B)).toMatchObject({
      paidPaise: 0n,
      consumedPaise: 0n,
      netPaise: 0n,
    });
    expect(report.memberRows.find((row) => row.userId === GHOST)).toEqual({
      userId: GHOST,
      name: 'Former member',
      role: null,
      status: 'history',
      paidPaise: 0n,
      consumedPaise: 0n,
      netPaise: 0n,
    });

    // All expenses (including voided) remain in the audit report, oldest first.
    expect(report.expenses.map((item) => item.expense.id)).toEqual([
      'cab',
      'hotel',
      'personal',
      'voided',
    ]);
    expect(report.settlements.map((row) => row.id)).toEqual(['s-early', 's-late']);
  });
});

describe('buildTripCsv', () => {
  it('exports archived trips with summary, expenses, balances and settlements', () => {
    const csv = buildTripCsv(reportInput());
    const lines = csv.split('\r\n');

    expect(lines[0]).toBe('Trip summary');
    expect(lines).toContain('Space,Goa Trip');
    expect(lines).toContain('Status,archived');
    expect(lines).toContain('Budget,9000.00');
    expect(lines).toContain('Total spent,8520.00');
    expect(lines).toContain('Budget used %,94.66');
    expect(lines).toContain('Budget remaining,480.00');
    expect(lines).toContain('Cost per participant,4260.00');
    expect(lines).toContain('Active expenses,3');
    expect(lines).toContain('Participants,2');
    expect(lines).toContain('Personal expenses,1');

    // Formula-leading description and personal title are both escaped.
    expect(csv).toContain("\"'=1,2\"");
    expect(csv).toContain(`"'-Dinner, ""special"""`);
    expect(csv).toContain('Yes,active');
    expect(csv).toContain('No,active,8020.00,100.00,USD,80.2');
    expect(csv).toContain('voided');
    // Negative amounts are also formula-prefixed, then quoted if needed.
    expect(csv).toContain("Vismay,owner,active,200.00,4110.00,'-3910.00");
    expect(csv).toContain('Arya,admin,active,8320.00,4410.00,3910.00');
    expect(csv).toContain('Former member,,history,0.00,0.00,0.00');
    expect(csv).toContain("'=2+2");
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('uses local day keys and includes FX details for active expenses', () => {
    const input = reportInput();
    const csv = buildTripCsv(input);
    const hotelRow = csv
      .split('\r\n')
      .find((line) => line.includes('Hotel Paris'))!;
    expect(hotelRow.startsWith(`${dayKey(localTime(11, 10))},Hotel Paris`)).toBe(true);
    expect(hotelRow).toContain('100.00,USD,80.2');
  });

  it('labels non-trip space summaries without trip-specific rows', () => {
    const input = reportInput();
    const csv = buildTripCsv({
      ...input,
      space: { ...input.space, type: 'friends', status: 'active' },
      trip: null,
    });
    expect(csv.split('\r\n')[0]).toBe('Space summary');
    expect(csv).toContain('Type,friends');
    expect(csv).not.toContain('Destination');
    expect(csv).toContain('Total spent,8520.00');
  });
});

describe('summaryFileName', () => {
  it('slugifies a safe CSV filename and falls back for empty names', () => {
    expect(summaryFileName('  Goa Trip 2027!  ')).toBe('goa-trip-2027-summary.csv');
    expect(summaryFileName('!!!')).toBe('space-summary.csv');
    expect(summaryFileName('   ')).toBe('space-summary.csv');
    const long = summaryFileName('x'.repeat(100));
    expect(long).toBe(`${'x'.repeat(60)}-summary.csv`);
  });
});
