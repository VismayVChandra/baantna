import { describe, expect, it } from 'vitest';
import {
  contributionKindLabel,
  formatGoalDateLabel,
  goalDeadlineChip,
  goalGradient,
  goalProgress,
  goalStatusLabel,
  newGoalIdempotencyKey,
  safeGoalCover,
} from './format';
import { buildGoalPayload, goalFormDefaults, goalFormSchema } from './schemas';
import type { SavingsGoalRow } from './types';

function goal(overrides: Partial<SavingsGoalRow> = {}): SavingsGoalRow {
  return {
    id: 'g1',
    user_id: 'u1',
    name: 'Headphones',
    target_paise: '300000',
    deadline: null,
    cover_image_url: null,
    description: null,
    status: 'active',
    completed_at: null,
    archived_at: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('goal helpers', () => {
  it('computes progress, remaining and caps overfunded goals at 100%', () => {
    expect(goalProgress(50_000n, 300_000n)).toEqual({
      savedPaise: 50_000n,
      targetPaise: 300_000n,
      remainingPaise: 250_000n,
      percent: 16.66,
    });
    expect(goalProgress(300_000n, 300_000n)).toEqual({
      savedPaise: 300_000n,
      targetPaise: 300_000n,
      remainingPaise: 0n,
      percent: 100,
    });
    expect(goalProgress(400_000n, 300_000n).percent).toBe(100);
    expect(goalProgress(-5n, 0n)).toEqual({
      savedPaise: 0n,
      targetPaise: 0n,
      remainingPaise: 0n,
      percent: 0,
    });
  });

  it('labels deadlines with friendly urgency tones', () => {
    const now = new Date('2026-12-27T09:00:00');
    expect(goalDeadlineChip(goal({ deadline: '2026-12-26' }), now)).toEqual({
      label: 'Overdue by 1 day',
      tone: 'danger',
    });
    expect(goalDeadlineChip(goal({ deadline: '2026-12-25' }), now)).toEqual({
      label: 'Overdue by 2 days',
      tone: 'danger',
    });
    expect(goalDeadlineChip(goal({ deadline: '2026-12-27' }), now)).toEqual({
      label: 'Due today',
      tone: 'warning',
    });
    expect(goalDeadlineChip(goal({ deadline: '2026-12-28' }), now)).toEqual({
      label: '1 day left',
      tone: 'warning',
    });
    expect(goalDeadlineChip(goal({ deadline: '2027-01-03' }), now)).toEqual({
      label: '7 days left',
      tone: 'warning',
    });
    expect(goalDeadlineChip(goal({ deadline: '2027-01-20' }), now)).toEqual({
      label: '24 days left',
      tone: 'neutral',
    });
    expect(goalDeadlineChip(goal(), now)).toBeNull();
    expect(goalDeadlineChip(goal({ status: 'archived' }), now)).toEqual({
      label: 'Archived',
      tone: 'muted',
    });
    expect(
      goalDeadlineChip(
        goal({ status: 'completed', completed_at: '2026-12-20T10:00:00.000Z' }),
        now,
      ),
    ).toEqual({ label: 'Achieved 20 Dec 2026', tone: 'success' });
  });

  it('sanitises cover links and makes deterministic gradients', () => {
    expect(safeGoalCover('https://cdn.example.com/cover.jpg')).toBe(
      'https://cdn.example.com/cover.jpg',
    );
    expect(safeGoalCover('http://cdn.example.com/cover.jpg')).toBeNull();
    expect(safeGoalCover('javascript:alert(1)')).toBeNull();
    expect(safeGoalCover(null)).toBeNull();
    expect(goalGradient('g1')).toBe(goalGradient('g1'));
    expect(goalGradient('g1')).toMatch(/^linear-gradient\(135deg, #[0-9A-F]{6} 0%, #[0-9A-F]{6} 100%\)$/);
  });

  it('formats status, contribution kinds, dates and idempotency keys', () => {
    expect(goalStatusLabel('active')).toBe('Active');
    expect(goalStatusLabel('completed')).toBe('Achieved');
    expect(goalStatusLabel('archived')).toBe('Archived');
    expect(contributionKindLabel('manual')).toBe('Added');
    expect(contributionKindLabel('withdrawal')).toBe('Withdrawn');
    expect(formatGoalDateLabel('2026-12-20T10:00:00.000Z')).toBe('20 Dec 2026');
    expect(formatGoalDateLabel(null)).toBe('');
    const key = newGoalIdempotencyKey();
    expect(key.length).toBeGreaterThanOrEqual(8);
    expect(key.length).toBeLessThanOrEqual(100);
    expect(newGoalIdempotencyKey()).not.toBe(key);
  });
});

describe('goalFormSchema and payload', () => {
  it('accepts a valid goal and rejects invalid fields', () => {
    const schema = goalFormSchema();
    expect(
      schema.safeParse({
        name: 'Headphones',
        target: '3000',
        deadline: '2027-01-31',
        description: 'Noise cancelling',
        coverImageUrl: 'https://example.com/cover.jpg',
      }).success,
    ).toBe(true);

    const bad = schema.safeParse({
      name: '',
      target: '',
      deadline: '2027-02-30',
      description: '',
      coverImageUrl: 'http://example.com/cover.jpg',
    });
    expect(bad.success).toBe(false);
    if (!bad.success) {
      const paths = bad.error.issues.map((issue) => issue.path.join('.'));
      expect(paths).toEqual(
        expect.arrayContaining(['name', 'target', 'deadline', 'coverImageUrl']),
      );
    }
  });

  it('will not let an edit lower the target below what is already saved', () => {
    const base = {
      name: 'Headphones',
      target: '700',
      deadline: '',
      description: '',
      coverImageUrl: '',
    };
    expect(goalFormSchema(50_000n).safeParse(base).success).toBe(true); // ₹700 ≥ ₹500 saved
    const below = goalFormSchema(80_000n).safeParse(base);
    expect(below.success).toBe(false);
    if (!below.success) {
      expect(below.error.issues.some((issue) => issue.path[0] === 'target')).toBe(true);
    }
    expect(goalFormSchema(70_000n).safeParse({ ...base, target: '800' }).success).toBe(true);
  });

  it('builds create payloads with cover and edit payloads without it', () => {
    const values = {
      name: '  Headphones  ',
      target: '3000',
      deadline: '',
      description: '',
      coverImageUrl: 'https://example.com/cover.jpg',
    };
    expect(buildGoalPayload(values)).toEqual({
      name: 'Headphones',
      target_paise: '300000',
      deadline: null,
      description: null,
      cover_image_url: 'https://example.com/cover.jpg',
    });
    const edit = buildGoalPayload(values, { includeCover: false });
    expect(edit).toEqual({
      name: 'Headphones',
      target_paise: '300000',
      deadline: null,
      description: null,
    });
    expect('cover_image_url' in (edit ?? {})).toBe(false);
    expect(buildGoalPayload({ ...values, target: '0' })).toBeNull();
  });

  it('prefills defaults from an existing goal', () => {
    expect(goalFormDefaults()).toEqual({
      name: '',
      target: '',
      deadline: '',
      description: '',
      coverImageUrl: '',
    });
    expect(
      goalFormDefaults(
        goal({
          target_paise: '300000',
          deadline: '2027-01-31',
          description: 'Nice',
          cover_image_url: 'https://example.com/cover.jpg',
        }),
      ),
    ).toEqual({
      name: 'Headphones',
      target: '3000',
      deadline: '2027-01-31',
      description: 'Nice',
      coverImageUrl: 'https://example.com/cover.jpg',
    });
  });
});
