import { describe, expect, it } from 'vitest';
import {
  budgetToInput,
  buildInvitationInput,
  buildSpaceInput,
  inviteFormDefaults,
  inviteFormSchema,
  isValidIsoDate,
  joinCodeSchema,
  normalizeInviteCode,
  spaceFormDefaults,
  spaceFormSchema,
  type SpaceFormValues,
} from './spaceSchemas';

const tripValues: SpaceFormValues = {
  name: '  Goa Trip  ',
  type: 'trip',
  currency: 'inr',
  description: '  5 days in Goa  ',
  coverImageUrl: '  ',
  destination: '  Goa  ',
  startDate: '2026-12-28',
  endDate: '2027-01-02',
  budget: '25,000.50',
};

describe('spaceFormSchema', () => {
  it('accepts a complete trip space and normalises text fields', () => {
    const parsed = spaceFormSchema.safeParse(tripValues);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.name).toBe('Goa Trip');
    expect(parsed.data.currency).toBe('INR');
    expect(parsed.data.description).toBe('5 days in Goa');

    expect(buildSpaceInput(parsed.data)).toEqual({
      name: 'Goa Trip',
      type: 'trip',
      description: '5 days in Goa',
      cover_image_url: '',
      currency: 'INR',
      trip: {
        destination: 'Goa',
        start_date: '2026-12-28',
        end_date: '2027-01-02',
        budget_paise: '2500050',
      },
    });
  });

  it('accepts an https cover image URL and rejects insecure or overlong links', () => {
    const good = spaceFormSchema.safeParse({
      ...tripValues,
      coverImageUrl: ' https://cdn.example.com/covers/photo.webp ',
    });
    expect(good.success).toBe(true);
    if (good.success) {
      expect(buildSpaceInput(good.data).cover_image_url).toBe(
        'https://cdn.example.com/covers/photo.webp',
      );
    }
    for (const coverImageUrl of [
      'http://example.com/cover.jpg',
      'javascript:alert(1)',
      'not a url',
      `https://example.com/${'x'.repeat(500)}`,
    ]) {
      expect(spaceFormSchema.safeParse({ ...tripValues, coverImageUrl }).success).toBe(false);
    }
  });

  it('sends no trip details and null description for non-trip spaces', () => {
    const parsed = spaceFormSchema.safeParse({
      ...tripValues,
      type: 'friends',
      description: '   ',
      // Hidden trip fields must not block a non-trip space.
      destination: 'x'.repeat(200),
      startDate: 'not-a-date',
      endDate: '1999-01-01',
      budget: 'abc',
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(buildSpaceInput(parsed.data)).toEqual({
      name: 'Goa Trip',
      type: 'friends',
      description: null,
      cover_image_url: '',
      currency: 'INR',
      trip: null,
    });
  });

  it('allows a trip without optional details and sends explicit nulls to clear', () => {
    const parsed = spaceFormSchema.safeParse({
      ...tripValues,
      destination: '',
      startDate: '',
      endDate: '',
      budget: '',
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(buildSpaceInput(parsed.data).trip).toEqual({
      destination: null,
      start_date: null,
      end_date: null,
      budget_paise: null,
    });
  });

  it('requires a name of 1 to 80 characters and a description of at most 500', () => {
    expect(spaceFormSchema.safeParse({ ...tripValues, name: '   ' }).success).toBe(false);
    expect(spaceFormSchema.safeParse({ ...tripValues, name: 'x'.repeat(81) }).success).toBe(false);
    expect(spaceFormSchema.safeParse({ ...tripValues, name: 'x'.repeat(80) }).success).toBe(true);
    const longDescription = spaceFormSchema.safeParse({ ...tripValues, description: 'x'.repeat(501) });
    expect(longDescription.success).toBe(false);
    if (!longDescription.success) {
      expect(longDescription.error.issues[0]?.path).toEqual(['description']);
    }
  });

  it('validates currency as a 3-letter code', () => {
    expect(spaceFormSchema.safeParse({ ...tripValues, currency: 'rupees' }).success).toBe(false);
    expect(spaceFormSchema.safeParse({ ...tripValues, currency: 'US' }).success).toBe(false);
    const parsed = spaceFormSchema.safeParse({ ...tripValues, currency: 'usd' });
    expect(parsed.success && parsed.data.currency).toBe('USD');
  });

  it('rejects trip dates that are invalid or in the wrong order', () => {
    const reversed = spaceFormSchema.safeParse({ ...tripValues, endDate: '2026-12-27' });
    expect(reversed.success).toBe(false);
    if (!reversed.success) {
      expect(reversed.error.issues.some((issue) => issue.path[0] === 'endDate')).toBe(true);
    }

    const impossible = spaceFormSchema.safeParse({ ...tripValues, startDate: '2026-02-31' });
    expect(impossible.success).toBe(false);

    const sameDay = spaceFormSchema.safeParse({
      ...tripValues,
      startDate: '2026-12-28',
      endDate: '2026-12-28',
    });
    expect(sameDay.success).toBe(true);

    const openEnded = spaceFormSchema.safeParse({
      ...tripValues,
      startDate: '',
      endDate: '2027-01-02',
    });
    expect(openEnded.success).toBe(true);
  });

  it('rejects zero, negative, malformed and oversized budgets', () => {
    for (const budget of ['0', '0.00', '-100', 'abc', '1.234', '1000000001']) {
      const result = spaceFormSchema.safeParse({ ...tripValues, budget });
      expect(result.success, `budget ${budget} should be rejected`).toBe(false);
    }
    const noDecimals = spaceFormSchema.safeParse({ ...tripValues, budget: '25000' });
    expect(noDecimals.success).toBe(true);
    if (noDecimals.success) {
      expect(buildSpaceInput(noDecimals.data).trip?.budget_paise).toBe('2500000');
    }
  });

  it('rejects destinations longer than 120 characters', () => {
    const result = spaceFormSchema.safeParse({ ...tripValues, destination: 'x'.repeat(121) });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path[0] === 'destination')).toBe(true);
    }
    expect(
      spaceFormSchema.safeParse({ ...tripValues, destination: 'x'.repeat(120) }).success,
    ).toBe(true);
  });
});

describe('spaceFormDefaults & budgetToInput', () => {
  it('builds editable defaults from an existing space', () => {
    expect(
      spaceFormDefaults({
        name: 'Flat 402',
        type: 'hostel',
        currency: 'INR',
        description: 'Rent and groceries',
        cover_image_url: null,
        trip: null,
      }),
    ).toEqual({
      name: 'Flat 402',
      type: 'hostel',
      currency: 'INR',
      description: 'Rent and groceries',
      coverImageUrl: '',
      destination: '',
      startDate: '',
      endDate: '',
      budget: '',
    });
  });

  it('fills cover url from an existing space', () => {
    const defaults = spaceFormDefaults({
      name: 'Goa',
      type: 'trip',
      currency: 'INR',
      description: null,
      cover_image_url: 'https://cdn.example.com/cover.jpg',
    });
    expect(defaults.coverImageUrl).toBe('https://cdn.example.com/cover.jpg');
  });

  it('fills trip fields and trims trailing zero paise from the budget input', () => {
    const defaults = spaceFormDefaults({
      name: 'Goa',
      type: 'trip',
      currency: 'INR',
      description: null,
      trip: {
        destination: 'Goa',
        start_date: '2026-12-28',
        end_date: '2027-01-02',
        budget_paise: 2500000,
      },
    });
    expect(defaults.destination).toBe('Goa');
    expect(defaults.startDate).toBe('2026-12-28');
    expect(defaults.endDate).toBe('2027-01-02');
    expect(defaults.budget).toBe('25000');
  });

  it('formats budget paise into a plain decimal input value', () => {
    expect(budgetToInput(2500000)).toBe('25000');
    expect(budgetToInput(2500050)).toBe('25000.50');
    expect(budgetToInput('12345')).toBe('123.45');
    expect(budgetToInput(null)).toBe('');
    expect(budgetToInput('')).toBe('');
  });

  it('round-trips a budget string through the input formatter', () => {
    const paise = BigInt(budgetToInput(2500050).replace('.', '')) * 1n;
    expect(paise).toBe(2500050n);
    expect(spaceFormSchema.safeParse({ ...tripValues, budget: budgetToInput(2500050) }).success).toBe(
      true,
    );
  });
});

describe('isValidIsoDate', () => {
  it('accepts real calendar dates and rejects impossible ones', () => {
    expect(isValidIsoDate('2026-12-31')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-1-1')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });
});

describe('inviteFormSchema & buildInvitationInput', () => {
  it('accepts the defaults: 7 days, unlimited uses, keep existing invites', () => {
    const parsed = inviteFormSchema.safeParse(inviteFormDefaults());
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(buildInvitationInput(parsed.data)).toEqual({
      expiresInDays: 7,
      maxUses: null,
      revokeExisting: false,
    });
  });

  it('parses a bounded number of uses', () => {
    const parsed = inviteFormSchema.safeParse({
      expiresInDays: 3,
      maxUses: ' 12 ',
      revokeExisting: true,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(buildInvitationInput(parsed.data)).toEqual({
      expiresInDays: 3,
      maxUses: 12,
      revokeExisting: true,
    });
  });

  it('rejects out-of-range expiry and bad use limits', () => {
    for (const expiresInDays of [0, 31, 1.5, Number.NaN]) {
      expect(
        inviteFormSchema.safeParse({ ...inviteFormDefaults(), expiresInDays }).success,
        `expiry ${expiresInDays}`,
      ).toBe(false);
    }
    for (const maxUses of ['0', '501', '-3', '1.5', 'abc', '1e3']) {
      expect(
        inviteFormSchema.safeParse({ ...inviteFormDefaults(), maxUses }).success,
        `maxUses ${maxUses}`,
      ).toBe(false);
    }
    for (const maxUses of ['', '1', '500']) {
      expect(inviteFormSchema.safeParse({ ...inviteFormDefaults(), maxUses }).success).toBe(true);
    }
  });
});

describe('joinCodeSchema & normalizeInviteCode', () => {
  it('normalises case, spaces and dashes', () => {
    expect(normalizeInviteCode(' k7m2-qw9x ')).toBe('K7M2QW9X');
    expect(normalizeInviteCode('ab cd 23 45')).toBe('ABCD2345');
  });

  it('accepts codes from the allowed alphabet after normalisation', () => {
    expect(joinCodeSchema.safeParse({ code: 'k7m2 qw9x' }).success).toBe(true);
    expect(joinCodeSchema.safeParse({ code: 'ABCD-2345' }).success).toBe(true);
  });

  it('rejects empty, short and lookalike-containing codes', () => {
    for (const code of ['', '   ', 'ABC', 'ABCD234', 'ABCD23456', 'ABCD1234', 'ABCD0O45', 'ABCDI234']) {
      expect(joinCodeSchema.safeParse({ code }).success, `code "${code}"`).toBe(false);
    }
  });
});
