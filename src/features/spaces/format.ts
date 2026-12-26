import { format, formatDistanceStrict, formatDistanceToNowStrict, isValid, parseISO } from 'date-fns';

/** "30 Dec 2026" from a SQL date ("2026-12-30"). Returns '' for empty/invalid input. */
export function formatTripDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = parseISO(value);
  return isValid(date) ? format(date, 'd MMM yyyy') : value;
}

/** "30 Dec 2026" to "2 Jan 2027" (or a single date when only one end is known). */
export function formatTripDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const from = formatTripDate(start);
  const to = formatTripDate(end);
  if (from && to) return from === to ? from : `${from} – ${to}`;
  if (from) return `From ${from}`;
  if (to) return `Until ${to}`;
  return '';
}

/** "12 Jan 2027, 6:40 pm" in the viewer's local time. */
export function formatDateTime(iso: string): string {
  const date = parseISO(iso);
  return isValid(date) ? format(date, 'd MMM yyyy, h:mm a') : '';
}

/** "in 6 days" / "2 hours ago" relative to now. */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = parseISO(iso);
  if (!isValid(date)) return '';
  return formatDistanceToNowStrict(date, { addSuffix: true });
}

/** Days left until the invite expires: "Expires in 6 days", "Expires in 3 hours", "Expired". */
export function describeInviteExpiry(expiresAt: string, now: number = Date.now()): string {
  const time = parseISO(expiresAt).getTime();
  if (!Number.isFinite(time)) return '';
  if (time <= now) return 'Expired';
  return `Expires ${formatDistanceStrict(time, now, { addSuffix: true })}`;
}
