import { differenceInCalendarDays, format, isValid, parseISO, startOfDay } from 'date-fns';
import { formatPaise } from '../../lib/finance/money';
import { paiseToInput, toPaise } from '../money/format';
import type {
  ContributionKind,
  GoalDeadlineChip,
  GoalStatus,
  SavingsGoalRow,
} from './types';

export { paiseToInput, toPaise };

export interface GoalProgress {
  /** Saved amount clamped at zero (a goal balance should never be negative). */
  savedPaise: bigint;
  targetPaise: bigint;
  /** Amount still needed to reach the target (0 once reached). */
  remainingPaise: bigint;
  /** 0..100, rounded to 2 decimals and capped at 100. */
  percent: number;
}

export function goalProgress(balancePaise: bigint, targetPaiseInput: bigint): GoalProgress {
  const saved = balancePaise > 0n ? balancePaise : 0n;
  const target = targetPaiseInput > 0n ? targetPaiseInput : 0n;
  const remaining = target > saved ? target - saved : 0n;
  let percent = 0;
  if (target > 0n) {
    if (saved >= target) {
      percent = 100;
    } else {
      percent = Number((saved * 10000n) / target) / 100;
    }
  }
  return { savedPaise: saved, targetPaise: target, remainingPaise: remaining, percent };
}

export function goalStatusLabel(status: GoalStatus): string {
  if (status === 'completed') return 'Achieved';
  if (status === 'archived') return 'Archived';
  return 'Active';
}

export const CONTRIBUTION_KIND_LABEL: Record<ContributionKind, string> = {
  manual: 'Added',
  redirect: 'Redirected',
  challenge: 'Challenge',
  withdrawal: 'Withdrawn',
  adjustment: 'Adjustment',
};

export function contributionKindLabel(kind: ContributionKind): string {
  return CONTRIBUTION_KIND_LABEL[kind] ?? 'Added';
}

function formatGoalDate(value: string | null | undefined, pattern = 'd MMM yyyy'): string {
  if (!value) return '';
  const date = parseISO(value);
  return isValid(date) ? format(date, pattern) : '';
}

/** Deadline/status chip shown on goal cards and the detail screen. */
export function goalDeadlineChip(
  goal: Pick<SavingsGoalRow, 'status' | 'deadline' | 'completed_at'>,
  now: Date = new Date(),
): GoalDeadlineChip | null {
  if (goal.status === 'archived') return { label: 'Archived', tone: 'muted' };
  if (goal.status === 'completed') {
    const when = formatGoalDate(goal.completed_at);
    return { label: when ? `Achieved ${when}` : 'Achieved', tone: 'success' };
  }
  if (!goal.deadline) return null;
  const deadline = parseISO(goal.deadline);
  if (!isValid(deadline)) return null;
  const days = differenceInCalendarDays(deadline, startOfDay(now));
  if (days < 0) {
    const overdue = Math.abs(days);
    return {
      label: `Overdue by ${overdue} ${overdue === 1 ? 'day' : 'days'}`,
      tone: 'danger',
    };
  }
  if (days === 0) return { label: 'Due today', tone: 'warning' };
  if (days <= 7) {
    return { label: `${days} ${days === 1 ? 'day' : 'days'} left`, tone: 'warning' };
  }
  return { label: `${days} days left`, tone: 'neutral' };
}

export const DEADLINE_CHIP_CLASS: Record<GoalDeadlineChip['tone'], string> = {
  neutral: 'bg-surface-2 text-ink-muted',
  warning: 'bg-warning-soft text-warning-ink',
  danger: 'bg-danger-soft text-danger-ink',
  success: 'bg-success-soft text-success-ink',
  muted: 'bg-surface-2 text-ink-muted',
};

/** Warm deterministic cover gradients when a goal has no cover image. */
const GOAL_GRADIENTS = [
  ['#E4572E', '#F2B441'],
  ['#0F8B8D', '#1E8E5A'],
  ['#5E60CE', '#2A6F97'],
  ['#C43D5B', '#E4572E'],
  ['#7B4B94', '#C43D5B'],
  ['#B7791F', '#E4572E'],
  ['#2563EB', '#0F8B8D'],
  ['#1E8E5A', '#2A6F97'],
] as const;

export function goalGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  const [from, to] = GOAL_GRADIENTS[Math.abs(hash) % GOAL_GRADIENTS.length]!;
  return `linear-gradient(135deg, ${from} 0%, ${to} 100%)`;
}

/** True when the cover link is already known to be a safe https URL from our database. */
export function safeGoalCover(url: string | null | undefined): string | null {
  if (!url) return null;
  return /^https:\/\//.test(url) ? url : null;
}

/** Signed display for a contribution row (withdrawals are negative in the ledger). */
export function formatContributionAmount(amountPaise: bigint, currency: string): string {
  return formatPaise(amountPaise, { currency, signDisplay: 'always' });
}

export function formatGoalDateLabel(value: string | null | undefined): string {
  return formatGoalDate(value);
}

/** Idempotency key for goal contribution/withdrawal RPCs (8–100 characters). */
export function newGoalIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `goal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
