import { differenceInCalendarDays, format, isValid, parseISO } from 'date-fns';
import { formatPaise } from '../../lib/finance/money';
import type {
  ChallengeStatus,
  ChallengeUnit,
  DecisionAction,
  WishlistItemRow,
  WishlistPriority,
  WishlistStatus,
} from './types';

export { paiseToInput, toPaise } from '../money/format';

export type WishlistPhase = 'waiting' | 'ready' | 'purchased' | 'removed';

/**
 * The phase a wishlist item should be shown in. Items whose cooling-off has elapsed are treated as
 * ready even before the lazy `process_due_wishlist` call flips their stored status.
 */
export function wishlistPhase(
  item: Pick<WishlistItemRow, 'status' | 'cooling_off_until'>,
  now: Date = new Date(),
): WishlistPhase {
  if (item.status === 'purchased') return 'purchased';
  if (item.status === 'removed') return 'removed';
  if (item.status === 'ready' || item.status === 'postponed') return 'ready';
  if (!item.cooling_off_until) return 'ready';
  const until = parseISO(item.cooling_off_until);
  if (!isValid(until)) return 'ready';
  return until.getTime() <= now.getTime() ? 'ready' : 'waiting';
}

/** Friendly countdown like "23h left", "2d 4h left" or "12m left". */
export function formatCoolingOffRemaining(until: string | null, now: Date = new Date()): string {
  if (!until) return '';
  const date = parseISO(until);
  if (!isValid(date)) return '';
  const diffMs = date.getTime() - now.getTime();
  if (diffMs <= 0) return 'Cooling-off over';
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 60) return `${Math.max(1, totalMinutes)}m left`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) return `${totalHours}h left`;
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days}d ${hours}h left` : `${days}d left`;
}

export function wishlistPriorityLabel(priority: WishlistPriority): string {
  if (priority === 'high') return 'High priority';
  if (priority === 'low') return 'Low priority';
  return 'Medium priority';
}

export function wishlistStatusLabel(status: WishlistStatus | WishlistPhase): string {
  switch (status) {
    case 'waiting':
      return 'Cooling off';
    case 'ready':
      return 'Ready to decide';
    case 'postponed':
      return 'Waiting a bit longer';
    case 'purchased':
      return 'Bought';
    case 'removed':
      return 'Moved on';
    default:
      return '';
  }
}

export function coolingOffLabel(hours: number): string {
  if (hours <= 0) return 'No cooling-off';
  if (hours === 24) return '24 hours';
  if (hours === 48) return '48 hours';
  if (hours === 72) return '3 days';
  if (hours === 168) return '7 days';
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

export const DECISION_ACTION_LABEL: Record<DecisionAction, string> = {
  spent: 'Spent it',
  redirected_full: 'Redirected all to a goal',
  redirected_partial: 'Redirected part to a goal',
  skipped: 'Skipped — kept the money',
};

export const DECISION_ACTION_HINT: Record<DecisionAction, string> = {
  spent: 'You went ahead with the purchase.',
  redirected_full: 'The full amount moved into your goal.',
  redirected_partial: 'Part of the amount moved into your goal.',
  skipped: 'No money moved — the purchase was avoided.',
};

export function decisionActionLabel(action: DecisionAction): string {
  return DECISION_ACTION_LABEL[action] ?? 'Decision';
}

export function challengeStatusLabel(status: ChallengeStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'completed':
      return 'Completed';
    case 'abandoned':
      return 'Abandoned';
    case 'expired':
      return 'Expired';
    default:
      return '';
  }
}

export function challengeUnitLabel(unit: ChallengeUnit): string {
  if (unit === 'paise') return 'money saved';
  if (unit === 'days') return 'days';
  return 'check-ins';
}

/** Progress shown in the challenge's own unit (currency for paise targets). */
export function formatChallengeValue(
  value: bigint,
  unit: ChallengeUnit,
  currency = 'INR',
): string {
  if (unit === 'paise') return formatPaise(value, { currency });
  if (unit === 'days') return `${value.toString()} ${value === 1n ? 'day' : 'days'}`;
  return `${value.toString()} ${value === 1n ? 'check-in' : 'check-ins'}`;
}

export function challengeProgressPercent(progress: bigint, target: bigint): number {
  if (target <= 0n || progress <= 0n) return 0;
  if (progress >= target) return 100;
  return Math.max(1, Number((progress * 100n) / target));
}

/** True when today (local calendar day) falls inside the challenge window. */
export function isChallengeDayOpen(startDate: string, endDate: string, now: Date = new Date()): boolean {
  const todayKey = format(now, 'yyyy-MM-dd');
  return todayKey >= startDate && todayKey <= endDate;
}

export function challengeDaysLeft(endDate: string, now: Date = new Date()): number | null {
  const end = parseISO(endDate);
  if (!isValid(end)) return null;
  return differenceInCalendarDays(end, now);
}

export function localIsoDate(date: Date = new Date()): string {
  return format(date, 'yyyy-MM-dd');
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = parseISO(iso);
  return isValid(date) ? format(date, 'd MMM yyyy') : '';
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = parseISO(iso);
  return isValid(date) ? format(date, 'd MMM yyyy, h:mm a') : '';
}

/** Idempotency key for goal redirects through RecordSpendingDecision (not required, but safe). */
export function newDecisionKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `decision-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
