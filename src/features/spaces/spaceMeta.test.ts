import { describe, expect, it } from 'vitest';
import {
  describeInviteExpiry,
  formatDateTime,
  formatRelativeTime,
  formatTripDate,
  formatTripDateRange,
} from './format';
import {
  invitationState,
  inviteCodeLink,
  inviteLink,
  spaceTypeMeta,
} from './spaceMeta';
import type { SpaceInvitation } from './types';

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

function invitation(overrides: Partial<SpaceInvitation> = {}): SpaceInvitation {
  return {
    id: 'inv-1',
    space_id: 'space-1',
    code: 'K7M2QW9X',
    token: '11111111-1111-4111-8111-111111111111',
    created_by: 'user-1',
    expires_at: new Date(NOW + 3 * 24 * 60 * 60 * 1000).toISOString(),
    max_uses: null,
    used_count: 0,
    revoked_at: null,
    created_at: new Date(NOW - 60 * 60 * 1000).toISOString(),
    ...overrides,
  };
}

describe('invitationState', () => {
  it('is active before expiry with uses remaining', () => {
    expect(invitationState(invitation(), NOW)).toBe('active');
    expect(invitationState(invitation({ max_uses: 5, used_count: 4 }), NOW)).toBe('active');
  });

  it('is active regardless of uses when unlimited', () => {
    expect(invitationState(invitation({ max_uses: null, used_count: 500 }), NOW)).toBe('active');
  });

  it('is revoked as soon as revoked_at is set, even before expiry', () => {
    expect(invitationState(invitation({ revoked_at: new Date(NOW - 1000).toISOString() }), NOW)).toBe(
      'revoked',
    );
  });

  it('is exhausted when used_count reaches max_uses', () => {
    expect(invitationState(invitation({ max_uses: 2, used_count: 2 }), NOW)).toBe('exhausted');
  });

  it('is expired once expires_at has passed', () => {
    expect(invitationState(invitation({ expires_at: new Date(NOW).toISOString() }), NOW)).toBe(
      'expired',
    );
    expect(invitationState(invitation({ expires_at: new Date(NOW - 1).toISOString() }), NOW)).toBe(
      'expired',
    );
  });

  it('prefers revoked over expired and exhausted', () => {
    expect(
      invitationState(
        invitation({
          revoked_at: new Date(NOW - 5000).toISOString(),
          expires_at: new Date(NOW - 1000).toISOString(),
          max_uses: 1,
          used_count: 1,
        }),
        NOW,
      ),
    ).toBe('revoked');
  });
});

describe('invite link helpers', () => {
  it('builds absolute join URLs without double slashes', () => {
    expect(inviteLink('abc', 'https://baantna.com')).toBe('https://baantna.com/join/abc');
    expect(inviteLink('abc', 'https://baantna.com///')).toBe('https://baantna.com/join/abc');
    expect(inviteCodeLink('K7M2QW9X', 'http://localhost:5173/')).toBe(
      'http://localhost:5173/join/code/K7M2QW9X',
    );
  });
});

describe('spaceTypeMeta', () => {
  it('returns metadata for known types and falls back to custom', () => {
    expect(spaceTypeMeta('trip').label).toBe('Trip');
    expect(spaceTypeMeta('hostel').label).toBe('Hostel / flat');
    expect(spaceTypeMeta('something-new').label).toBe('Custom');
  });
});

describe('date formatting helpers', () => {
  it('formats ISO trip dates without shifting the day', () => {
    expect(formatTripDate('2026-12-30')).toBe('30 Dec 2026');
    expect(formatTripDate(null)).toBe('');
    expect(formatTripDate('not-a-date')).toBe('not-a-date');
  });

  it('formats a trip date range from any combination of endpoints', () => {
    expect(formatTripDateRange('2026-12-30', '2027-01-02')).toBe('30 Dec 2026 – 2 Jan 2027');
    expect(formatTripDateRange('2026-12-30', '2026-12-30')).toBe('30 Dec 2026');
    expect(formatTripDateRange('2026-12-30', null)).toBe('From 30 Dec 2026');
    expect(formatTripDateRange(null, '2027-01-02')).toBe('Until 2 Jan 2027');
    expect(formatTripDateRange(null, null)).toBe('');
  });

  it('formats timestamps and relative times', () => {
    expect(formatDateTime('2026-12-24T12:00:00.000Z')).toMatch(/2026/);
    expect(
      formatRelativeTime(new Date(Date.now() - (2 * 60 + 5) * 60 * 1000).toISOString()),
    ).toBe('2 hours ago');
    expect(formatRelativeTime(null)).toBe('');
    expect(formatRelativeTime('garbage')).toBe('');
  });

  it('describes invite expiry relative to now', () => {
    const inThreeDays = new Date(NOW + 3 * 24 * 60 * 60 * 1000).toISOString();
    expect(describeInviteExpiry(inThreeDays, NOW)).toBe('Expires in 3 days');
    expect(describeInviteExpiry(new Date(NOW - 1).toISOString(), NOW)).toBe('Expired');
    expect(describeInviteExpiry(new Date(NOW).toISOString(), NOW)).toBe('Expired');
  });
});
