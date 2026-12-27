import { format, isValid, parseISO } from 'date-fns';
import { formatPaise, paiseToDecimalString } from '../../lib/finance/money';
import type { BigIntLike } from '../spaces/types';
import type { PeriodFilter, TxType } from './types';

export function toPaise(value: BigIntLike | bigint | null | undefined): bigint {
  if (value === null || value === undefined) return 0n;
  if (typeof value === 'bigint') return value;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
}

/** Plain input value for paise, dropping ".00" for whole amounts: 15000n -> "150". */
export function paiseToInput(paise: bigint): string {
  const decimal = paiseToDecimalString(paise);
  return decimal.endsWith('.00') ? decimal.slice(0, -3) : decimal;
}

/** "27 Dec 2026" from an ISO timestamp, in the viewer's local time. */
export function formatTransactionDate(iso: string, pattern = 'd MMM yyyy'): string {
  const date = parseISO(iso);
  return isValid(date) ? format(date, pattern) : '';
}

/** "Today" / "Yesterday" / "27 Dec 2026" for recent rows. */
export function formatTransactionDay(iso: string, now: Date = new Date()): string {
  const date = parseISO(iso);
  if (!isValid(date)) return '';
  const key = format(date, 'yyyy-MM-dd');
  if (key === format(now, 'yyyy-MM-dd')) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === format(yesterday, 'yyyy-MM-dd')) return 'Yesterday';
  return format(date, 'd MMM yyyy');
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Local yyyy-MM-dd value for an <input type="date">. */
export function localDateInputValue(iso?: string | null, fallback: Date = new Date()): string {
  if (iso) {
    const date = parseISO(iso);
    if (isValid(date)) return format(date, 'yyyy-MM-dd');
  }
  return format(fallback, 'yyyy-MM-dd');
}

/**
 * Turns a yyyy-MM-dd form date into an ISO timestamp. For edits the original time of day is
 * preserved when the date is unchanged; for new entries the current local time is used.
 */
export function isoFromDateInput(
  dateValue: string,
  existingIso?: string | null,
  now: Date = new Date(),
): string | null {
  if (!isValidIsoDate(dateValue)) return null;
  const [year, month, day] = dateValue.split('-').map(Number);
  const existing = existingIso ? parseISO(existingIso) : null;
  const preserved = existing && isValid(existing) && format(existing, 'yyyy-MM-dd') === dateValue;
  const timeSource = preserved ? existing : now;
  const local = new Date(
    year!,
    month! - 1,
    day!,
    timeSource.getHours(),
    timeSource.getMinutes(),
    timeSource.getSeconds(),
    timeSource.getMilliseconds(),
  );
  return local.toISOString();
}

/** UTC month key ("YYYY-MM-01") matching personal_category_spend.month (date_trunc in DB timezone). */
export function monthKey(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export function shiftMonthKey(key: string, delta: number): string {
  const [year, month] = key.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

export function lastNMonthKeys(count: number, currentMonthKey: string): string[] {
  return Array.from({ length: count }, (_, index) => shiftMonthKey(currentMonthKey, index - (count - 1)));
}

export function utcMonthBounds(monthKeyValue: string): { startIso: string; endIso: string } {
  const [year, month] = monthKeyValue.split('-').map(Number);
  const start = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1));
  const end = new Date(Date.UTC(year ?? 1970, month ?? 1, 1));
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

export function formatMonthLabel(monthKeyValue: string, locale = 'en-IN'): string {
  const date = new Date(`${monthKeyValue.slice(0, 7)}-01T00:00:00Z`);
  if (!isValid(date)) return monthKeyValue;
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(date);
  } catch {
    return format(date, 'MMM');
  }
}

export function formatMonthLongLabel(monthKeyValue: string, locale = 'en-IN'): string {
  const date = new Date(`${monthKeyValue.slice(0, 7)}-01T00:00:00Z`);
  if (!isValid(date)) return monthKeyValue;
  try {
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
  } catch {
    return format(date, 'MMMM yyyy');
  }
}

/** Date range for the transaction-list period filter, in UTC month boundaries. */
export function periodBounds(
  period: PeriodFilter,
  now: Date = new Date(),
): { fromIso: string; toIso: string } | null {
  if (period === 'all') return null;
  const current = monthKey(now);
  if (period === 'last_3_months') {
    const start = utcMonthBounds(shiftMonthKey(current, -2));
    const end = utcMonthBounds(current);
    return { fromIso: start.startIso, toIso: end.endIso };
  }
  const bounds =
    period === 'this_month'
      ? utcMonthBounds(current)
      : utcMonthBounds(shiftMonthKey(current, -1));
  return { fromIso: bounds.startIso, toIso: bounds.endIso };
}

/** Signed display amount: expenses subtract, income and refunds add. */
export function formatSignedTransactionAmount(
  type: TxType,
  amountPaise: bigint,
  currency: string,
): string {
  const amount = amountPaise < 0n ? -amountPaise : amountPaise;
  const signed = type === 'expense' ? -amount : amount;
  return formatPaise(signed, {
    currency,
    signDisplay: type === 'expense' ? 'auto' : 'always',
  });
}

export function formatPercentValue(percent: number): string {
  if (!Number.isFinite(percent)) return '0%';
  if (Number.isInteger(percent)) return `${percent}%`;
  return `${percent.toFixed(1).replace(/\.0$/, '')}%`;
}

/**
 * Normalises timestamps returned inside RPC JSON. PostgREST normally hands back an ISO
 * string, but `to_jsonb(timestamptz)` payloads can arrive as a wrapped value; keep the
 * exact string so optimistic-lock comparisons round-trip cleanly.
 */
export function normalizeTimestamp(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['value', 'iso', 'timestamp']) {
      if (typeof record[key] === 'string') return record[key] as string;
    }
  }
  return String(value ?? '');
}
