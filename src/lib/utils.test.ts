import { describe, expect, it } from 'vitest';
import { avatarTone, cn, initials, newIdempotencyKey } from './utils';

describe('initials', () => {
  it('takes first and last initials for multi-word names', () => {
    expect(initials('Vismay V Chandra')).toBe('VC');
    expect(initials('  aarav   mehta ')).toBe('AM');
  });

  it('uses up to two letters for single names and falls back for empty values', () => {
    expect(initials('Riya')).toBe('RI');
    expect(initials('  ')).toBe('?');
    expect(initials(null)).toBe('?');
    expect(initials(undefined)).toBe('?');
  });
});

describe('avatarTone', () => {
  it('is deterministic for the same seed', () => {
    expect(avatarTone('user-123')).toBe(avatarTone('user-123'));
    expect(avatarTone('user-123').length).toBeGreaterThan(0);
  });

  it('differs across varying seeds', () => {
    const tones = new Set(Array.from({ length: 20 }, (_, i) => avatarTone(`seed-${i}`)));
    expect(tones.size).toBeGreaterThan(1);
  });
});

describe('cn', () => {
  it('joins truthy classes', () => {
    expect(cn('a', false, undefined, 'c')).toBe('a c');
    expect(cn('a', false, undefined, null, 0, 'c')).toBe('a c');
  });
});

describe('newIdempotencyKey', () => {
  it('returns unique keys within the database length limits', () => {
    const first = newIdempotencyKey();
    const second = newIdempotencyKey();
    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThanOrEqual(8);
    expect(first.length).toBeLessThanOrEqual(100);
    expect(first.startsWith('baantna-')).toBe(true);
  });

  it('honours a custom prefix', () => {
    expect(newIdempotencyKey('expense').startsWith('expense-')).toBe(true);
  });
});
