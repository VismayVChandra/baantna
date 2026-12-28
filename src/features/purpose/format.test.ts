import { describe, expect, it } from 'vitest';
import {
  challengeDaysLeft,
  challengeProgressPercent,
  challengeUnitLabel,
  coolingOffLabel,
  decisionActionLabel,
  formatChallengeValue,
  formatCoolingOffRemaining,
  isChallengeDayOpen,
  wishlistPhase,
  wishlistPriorityLabel,
  wishlistStatusLabel,
} from './format';

describe('wishlist helpers', () => {
  const now = new Date('2026-12-28T10:00:00.000Z');

  it('treats waiting items as waiting until cooling-off ends, then ready', () => {
    expect(
      wishlistPhase({ status: 'waiting', cooling_off_until: '2026-12-28T12:00:00.000Z' }, now),
    ).toBe('waiting');
    expect(
      wishlistPhase({ status: 'waiting', cooling_off_until: '2026-12-28T09:00:00.000Z' }, now),
    ).toBe('ready');
  });

  it('keeps terminal and ready states stable', () => {
    expect(wishlistPhase({ status: 'ready', cooling_off_until: null }, now)).toBe('ready');
    expect(wishlistPhase({ status: 'postponed', cooling_off_until: null }, now)).toBe('ready');
    expect(wishlistPhase({ status: 'purchased', cooling_off_until: null }, now)).toBe('purchased');
    expect(wishlistPhase({ status: 'removed', cooling_off_until: null }, now)).toBe('removed');
    expect(
      wishlistPhase({ status: 'waiting', cooling_off_until: null }, now),
    ).toBe('ready');
  });

  it('formats cooling-off countdowns', () => {
    expect(formatCoolingOffRemaining('2026-12-28T10:30:00.000Z', now)).toBe('30m left');
    expect(formatCoolingOffRemaining('2026-12-28T15:00:00.000Z', now)).toBe('5h left');
    expect(formatCoolingOffRemaining('2026-12-30T12:00:00.000Z', now)).toBe('2d 2h left');
    expect(formatCoolingOffRemaining('2026-12-30T10:00:00.000Z', now)).toBe('2d left');
    expect(formatCoolingOffRemaining('2026-12-28T09:00:00.000Z', now)).toBe('Cooling-off over');
    expect(formatCoolingOffRemaining(null, now)).toBe('');
  });

  it('labels cooling-off durations, priorities and statuses', () => {
    expect(coolingOffLabel(0)).toBe('No cooling-off');
    expect(coolingOffLabel(24)).toBe('24 hours');
    expect(coolingOffLabel(168)).toBe('7 days');
    expect(coolingOffLabel(5)).toBe('5 hours');
    expect(wishlistPriorityLabel('high')).toBe('High priority');
    expect(wishlistPriorityLabel('low')).toBe('Low priority');
    expect(wishlistStatusLabel('waiting')).toBe('Cooling off');
    expect(wishlistStatusLabel('ready')).toBe('Ready to decide');
    expect(wishlistStatusLabel('removed')).toBe('Moved on');
  });
});

describe('decision labels', () => {
  it('labels all four actions', () => {
    expect(decisionActionLabel('spent')).toMatch(/Spent/);
    expect(decisionActionLabel('redirected_full')).toMatch(/Redirected all/);
    expect(decisionActionLabel('redirected_partial')).toMatch(/Redirected part/);
    expect(decisionActionLabel('skipped')).toMatch(/Skipped/);
  });
});

describe('challenge helpers', () => {
  const now = new Date('2026-12-28T10:00:00');

  it('formats progress values by unit', () => {
    expect(formatChallengeValue(2000n, 'paise')).toBe('₹20');
    expect(formatChallengeValue(1n, 'days')).toBe('1 day');
    expect(formatChallengeValue(3n, 'days')).toBe('3 days');
    expect(formatChallengeValue(2n, 'count')).toBe('2 check-ins');
    expect(challengeUnitLabel('paise')).toBe('money saved');
    expect(challengeUnitLabel('days')).toBe('days');
  });

  it('computes clamped progress percentages', () => {
    expect(challengeProgressPercent(0n, 100n)).toBe(0);
    expect(challengeProgressPercent(50n, 100n)).toBe(50);
    expect(challengeProgressPercent(150n, 100n)).toBe(100);
    expect(challengeProgressPercent(1n, 100n)).toBe(1);
    expect(challengeProgressPercent(5n, 0n)).toBe(0);
  });

  it('checks challenge windows', () => {
    expect(isChallengeDayOpen('2026-12-28', '2026-12-30', now)).toBe(true);
    expect(isChallengeDayOpen('2026-12-29', '2026-12-30', now)).toBe(false);
    expect(isChallengeDayOpen('2026-12-20', '2026-12-27', now)).toBe(false);
    expect(challengeDaysLeft('2026-12-30', now)).toBe(2);
    expect(challengeDaysLeft('not-a-date', now)).toBeNull();
  });
});
