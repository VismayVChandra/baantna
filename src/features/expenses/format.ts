import { format, isValid, parseISO } from 'date-fns';
import type { SpaceMemberProfile } from '../spaces/types';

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
