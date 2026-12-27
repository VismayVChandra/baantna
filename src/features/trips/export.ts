/**
 * Read-only trip/space summary report and CSV export.
 *
 * CSV cells are escaped defensively against spreadsheet formula injection:
 * values beginning with `=`, `+`, `-`, `@`, tab or carriage return get a leading `'`,
 * and fields with commas, quotes or newlines are quoted with doubled quotes (RFC 4180).
 */
import { paiseToDecimalString } from '../../lib/finance/money';
import type { SettlementRow, SpaceBalancesData } from '../balances/types';
import { dayKey, trimFxRate } from '../expenses/format';
import type { FeedExpense } from '../expenses/types';
import type {
  SpaceMemberProfile,
  SpaceRow,
  SpaceStatus,
  SpaceType,
  TripDetails,
} from '../spaces/types';
import {
  computeTripAnalytics,
  isPersonalExpense,
  memberPaidAndConsumed,
  type BudgetUtilisation,
  type TripAnalytics,
} from './analytics';

export type CsvValue = string | number | bigint | null | undefined;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function csvEscapeCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (FORMULA_PREFIX.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Serialises rows to RFC 4180 CSV with CRLF line endings. */
export function toCsv(rows: ReadonlyArray<ReadonlyArray<CsvValue>>): string {
  return `${rows.map((row) => row.map(csvEscapeCell).join(',')).join('\r\n')}\r\n`;
}

export interface TripExportInput {
  space: Pick<
    SpaceRow,
    'name' | 'type' | 'currency' | 'status' | 'description' | 'cover_image_url'
  >;
  trip: TripDetails | null;
  members: readonly SpaceMemberProfile[];
  expenses: readonly FeedExpense[];
  balances: SpaceBalancesData;
  currentUserId?: string;
  generatedAt?: Date;
}

export interface TripMemberReportRow {
  userId: string;
  name: string;
  role: SpaceMemberProfile['role'] | null;
  status: SpaceMemberProfile['status'] | 'history';
  paidPaise: bigint;
  consumedPaise: bigint;
  netPaise: bigint;
}

export interface TripReport {
  generatedAt: Date;
  analytics: TripAnalytics;
  budget: BudgetUtilisation;
  memberRows: TripMemberReportRow[];
  /** All feed expenses, oldest first (voided rows kept for audit). */
  expenses: FeedExpense[];
  /** All settlements, oldest first. */
  settlements: SettlementRow[];
}

function toBigInt(value: number | string | bigint | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

function decimal(value: bigint): string {
  return paiseToDecimalString(value);
}

function sortExpenses(expenses: readonly FeedExpense[]): FeedExpense[] {
  return [...expenses].sort((a, b) => {
    const byOccurred = a.expense.occurred_at.localeCompare(b.expense.occurred_at);
    if (byOccurred !== 0) return byOccurred;
    return a.expense.created_at.localeCompare(b.expense.created_at);
  });
}

function sortSettlements(settlements: readonly SettlementRow[]): SettlementRow[] {
  return [...settlements].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function buildTripReport(input: TripExportInput): TripReport {
  const generatedAt = input.generatedAt ?? new Date();
  const analytics = computeTripAnalytics(
    input.expenses,
    input.currentUserId ?? '',
    input.trip?.budget_paise ?? null,
    input.members.filter((member) => member.status === 'active').map((member) => member.user_id),
  );

  const netByUser = new Map<string, bigint>();
  for (const row of input.balances.balances) {
    netByUser.set(row.user_id, toBigInt(row.net_paise));
  }

  const totals = new Map(
    memberPaidAndConsumed(input.expenses).map((row) => [row.userId, row] as const),
  );
  const memberById = new Map(input.members.map((member) => [member.user_id, member] as const));
  const seen = new Set<string>();
  const memberRows: TripMemberReportRow[] = [];

  for (const member of input.members) {
    seen.add(member.user_id);
    const total = totals.get(member.user_id);
    memberRows.push({
      userId: member.user_id,
      name: member.display_name,
      role: member.role,
      status: member.status,
      paidPaise: total?.paidPaise ?? 0n,
      consumedPaise: total?.consumedPaise ?? 0n,
      netPaise: netByUser.get(member.user_id) ?? 0n,
    });
  }
  // Include anyone present in expense/balance history but absent from the member view.
  const extras = new Set<string>([
    ...totals.keys(),
    ...netByUser.keys(),
  ]);
  for (const userId of extras) {
    if (seen.has(userId)) continue;
    seen.add(userId);
    const total = totals.get(userId);
    memberRows.push({
      userId,
      name: memberById.get(userId)?.display_name ?? 'Former member',
      role: null,
      status: 'history',
      paidPaise: total?.paidPaise ?? 0n,
      consumedPaise: total?.consumedPaise ?? 0n,
      netPaise: netByUser.get(userId) ?? 0n,
    });
  }

  return {
    generatedAt,
    analytics,
    budget: analytics.budget,
    memberRows,
    expenses: sortExpenses(input.expenses),
    settlements: sortSettlements(input.balances.settlements),
  };
}

export function buildTripCsv(input: TripExportInput): string {
  const report = buildTripReport(input);
  const { space, trip, members } = input;
  const currency = space.currency;
  const nameById = new Map(members.map((member) => [member.user_id, member.display_name] as const));
  const nameOf = (userId: string) => nameById.get(userId) ?? 'Former member';

  const rows: CsvValue[][] = [];
  rows.push([space.type === 'trip' ? 'Trip summary' : 'Space summary']);
  rows.push(['Space', space.name]);
  rows.push(['Type', space.type]);
  rows.push(['Status', space.status]);
  rows.push(['Currency', currency]);
  if (space.description) rows.push(['Description', space.description]);
  if (trip) {
    rows.push(['Destination', trip.destination ?? '']);
    rows.push(['Start date', trip.start_date ?? '']);
    rows.push(['End date', trip.end_date ?? '']);
    rows.push([
      'Budget',
      report.budget.hasBudget && report.budget.budgetPaise !== null
        ? decimal(report.budget.budgetPaise)
        : '',
    ]);
  }
  rows.push(['Total spent', decimal(report.analytics.totalSpentPaise)]);
  if (report.budget.hasBudget && report.budget.remainingPaise !== null) {
    rows.push(['Budget used %', report.budget.percent]);
    rows.push(['Budget remaining', decimal(report.budget.remainingPaise)]);
  }
  rows.push(['Cost per participant', decimal(report.analytics.costPerParticipantPaise)]);
  rows.push(['Active expenses', report.analytics.expenseCount]);
  rows.push(['Participants', report.analytics.participantCount]);
  rows.push(['Personal expenses', report.analytics.personalCount]);
  rows.push(['Generated at', report.generatedAt.toISOString()]);

  rows.push([]);
  rows.push(['Expenses']);
  rows.push([
    'Date',
    'Title',
    'Category',
    'Paid by',
    'Participants',
    'Personal',
    'Status',
    `Amount (${currency})`,
    'Original amount',
    'Original currency',
    'FX rate',
    'Description',
  ]);
  for (const item of report.expenses) {
    const { expense, payers, participants } = item;
    rows.push([
      dayKey(expense.occurred_at),
      expense.title,
      expense.category,
      payers.map((payer) => nameOf(payer.user_id)).join('; '),
      participants.map((participant) => nameOf(participant.user_id)).join('; '),
      isPersonalExpense(item) ? 'Yes' : 'No',
      expense.status,
      decimal(toBigInt(expense.amount_paise)),
      expense.original_currency !== null && expense.original_amount_paise !== null
        ? decimal(toBigInt(expense.original_amount_paise))
        : '',
      expense.original_currency ?? '',
      expense.fx_rate !== null ? trimFxRate(expense.fx_rate) : '',
      expense.description ?? '',
    ]);
  }

  rows.push([]);
  rows.push(['Balances']);
  rows.push(['Member', 'Role', 'Status', 'Paid', 'Consumed', 'Net']);
  for (const member of report.memberRows) {
    rows.push([
      member.name,
      member.role ?? '',
      member.status,
      decimal(member.paidPaise),
      decimal(member.consumedPaise),
      decimal(member.netPaise),
    ]);
  }

  rows.push([]);
  rows.push(['Settlements']);
  rows.push([
    'Date',
    'From',
    'To',
    `Amount (${currency})`,
    'Method',
    'Status',
    'Note',
    'Reference',
  ]);
  for (const settlement of report.settlements) {
    rows.push([
      dayKey(settlement.created_at),
      nameOf(settlement.from_user_id),
      nameOf(settlement.to_user_id),
      decimal(toBigInt(settlement.amount_paise)),
      settlement.method,
      settlement.status,
      settlement.note ?? '',
      settlement.reference ?? '',
    ]);
  }

  return toCsv(rows);
}

/** Safe download filename, e.g. "goa-trip-2027-summary.csv". */
export function summaryFileName(spaceName: string): string {
  const slug = spaceName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'space'}-summary.csv`;
}

/** Browser-only helper: triggers a UTF-8 CSV download. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type { SpaceStatus, SpaceType };
