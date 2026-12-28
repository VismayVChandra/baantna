import type { ChallengeUnit } from '../purpose/types';

export interface ChallengeTemplate {
  key: string;
  title: string;
  description: string;
  unit: ChallengeUnit;
  /** Target in paise for money challenges, or a count for days/check-ins. */
  targetValue: bigint;
  durationDays: number;
  /** Money challenges must be linked to a savings goal in the database. */
  needsGoal: boolean;
}

/**
 * Opt-in challenge templates. They are intentionally gentle: no streaks, no leaderboards and no
 * penalties for abandoning. Progress is recorded through check-ins.
 */
export const CHALLENGE_TEMPLATES: ChallengeTemplate[] = [
  {
    key: 'save_week',
    title: 'Save ₹100 this week',
    description: 'Set aside a little each day and check in with what you saved. Link a goal if you want.',
    unit: 'paise',
    targetValue: 10_000n,
    durationDays: 7,
    needsGoal: true,
  },
  {
    key: 'two_no_spend_days',
    title: 'Two no-spend days',
    description: 'Pick two days with no discretionary spending this week. Check in on each day.',
    unit: 'days',
    targetValue: 2n,
    durationDays: 7,
    needsGoal: false,
  },
  {
    key: 'no_unplanned_week',
    title: '7 days without unplanned shopping',
    description: 'A week of pausing before buying. Check in each day you kept to it.',
    unit: 'days',
    targetValue: 7n,
    durationDays: 7,
    needsGoal: false,
  },
  {
    key: 'daily_save_twenty',
    title: 'Save ₹20 a day for 30 days',
    description: 'Small and steady. Check in with ₹20 each day you set aside toward a goal.',
    unit: 'paise',
    targetValue: 60_000n,
    durationDays: 30,
    needsGoal: true,
  },
];

export const CUSTOM_TEMPLATE_KEY = 'custom';
