import { format, isValid, parseISO } from 'date-fns';
import { formatPaise } from '../../lib/finance/money';
import type { SpaceMemberProfile } from '../spaces/types';
import type { ExpenseRow } from './types';

/** Narrow currency symbol for an input prefix, e.g. "₹" or "$". Falls back to the code. */
export function currencySymbol(currency: string): string {
  try {
    const part = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      maximumFractionDigits: 0,
    })
      .formatToParts(0)
      .find((candidate) => candidate.type === 'currency');
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}

/** "7:30 PM" in the viewer's local time. */
export function formatTimeOfDay(iso: string): string {
  const date = parseISO(iso);
  return isValid(date) ? format(date, 'h:mm a') : '';
}

/** Numeric FX rates arrive as numeric strings; trim trailing zeros for display. */
export function trimFxRate(value: number | string): string {
  return String(value).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

/**
 * "€40.00 ≈ ₹4,010.00 @ 100.25" for a stored FX snapshot, or null when absent.
 * The converted side uses the server-stored base amount in the space currency.
 */
export function formatFxSnapshot(
  expense: Pick<ExpenseRow, 'original_currency' | 'original_amount_paise' | 'fx_rate' | 'base_amount_paise'>,
  currency: string,
): string | null {
  if (
    !expense.original_currency ||
    expense.original_amount_paise === null ||
    expense.fx_rate === null
  ) {
    return null;
  }
  try {
    const original = BigInt(expense.original_amount_paise);
    const base = BigInt(expense.base_amount_paise);
    return `${formatPaise(original, {
      currency: expense.original_currency,
      showZeroPaise: true,
    })} ≈ ${formatPaise(base, { currency, showZeroPaise: true })} @ ${trimFxRate(expense.fx_rate)}`;
  } catch {
    return null;
  }
}

/** Local calendar day key ("2027-01-02") used to group the feed. */
export function dayKey(iso: string): string {
  const date = parseISO(iso);
  return isValid(date) ? format(date, 'yyyy-MM-dd') : iso;
}

/** "Today" / "Yesterday" / "Sat, 27 Dec 2026" for feed day headings. */
export function formatDayLabel(iso: string, now: Date = new Date()): string {
  const date = parseISO(iso);
  if (!isValid(date)) return '';
  const key = format(date, 'yyyy-MM-dd');
  if (key === format(now, 'yyyy-MM-dd')) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === format(yesterday, 'yyyy-MM-dd')) return 'Yesterday';
  return format(date, 'EEE, d MMM yyyy');
}

export function memberLookup(members: SpaceMemberProfile[]): Map<string, SpaceMemberProfile> {
  return new Map(members.map((member) => [member.user_id, member]));
}

export function memberName(
  byId: ReadonlyMap<string, SpaceMemberProfile>,
  userId: string,
  fallback = 'Member',
): string {
  return byId.get(userId)?.display_name ?? fallback;
}

export function memberAvatar(
  byId: ReadonlyMap<string, SpaceMemberProfile>,
  userId: string,
): string | null {
  return byId.get(userId)?.avatar_url ?? null;
}
