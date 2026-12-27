import { describe, expect, it } from 'vitest';
import type { NotificationRow } from '../../types/domain';
import { notificationTarget } from './links';

function notification(overrides: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: 'n1',
    user_id: 'u1',
    category: 'space_expenses',
    type: 'expense.created',
    title: 'New expense: Lunch',
    body: 'Tap to see how it was split',
    data: {},
    entity_type: 'expense',
    entity_id: 'e1',
    read_at: null,
    created_at: '2026-12-26T10:00:00.000Z',
    ...overrides,
  };
}

describe('notificationTarget', () => {
  it('links expenses to their detail page in the space', () => {
    expect(
      notificationTarget(
        notification({ data: { space_id: 's1', expense_id: 'e2' }, entity_id: 'e1' }),
      ),
    ).toBe('/app/spaces/s1/expenses/e2');
    expect(notificationTarget(notification({ data: { space_id: 's1' }, entity_id: 'e1' }))).toBe(
      '/app/spaces/s1/expenses/e1',
    );
  });

  it('links settlement events to the balances page', () => {
    const base = {
      type: 'settlement.recorded',
      entity_type: 'settlement',
      entity_id: 'st1',
      data: { space_id: 's1', settlement_id: 'st1' },
    };
    expect(notificationTarget(notification(base))).toBe('/app/spaces/s1/balances');
    expect(notificationTarget(notification({ ...base, data: { space_id: 's1' } }))).toBe(
      '/app/spaces/s1/balances',
    );
  });

  it('links space and membership events to the space overview', () => {
    expect(
      notificationTarget(
        notification({
          type: 'member.joined',
          category: 'invitations',
          entity_type: 'space',
          entity_id: 's1',
          data: { space_id: 's1' },
        }),
      ),
    ).toBe('/app/spaces/s1');
    expect(
      notificationTarget(
        notification({
          type: 'space.archived',
          category: 'trip_updates',
          entity_type: 'space',
          entity_id: 's1',
          data: { space_id: 's1' },
        }),
      ),
    ).toBe('/app/spaces/s1');
  });

  it('links goal events to the goal detail and wishlist/challenge events to Goals', () => {
    expect(
      notificationTarget(
        notification({
          type: 'goal.completed',
          entity_type: 'goal',
          entity_id: 'g1',
          data: { goal_id: 'g1' },
        }),
      ),
    ).toBe('/app/goals/g1');
    expect(
      notificationTarget(
        notification({
          type: 'goal.completed',
          entity_type: 'goal',
          entity_id: 'g2',
          data: {},
        }),
      ),
    ).toBe('/app/goals/g2');
    expect(
      notificationTarget(
        notification({ type: 'goal.completed', entity_type: null, entity_id: null, data: {} }),
      ),
    ).toBe('/app/goals');
    for (const type of ['wishlist.ready', 'challenge.completed']) {
      expect(notificationTarget(notification({ type, entity_type: null, entity_id: null }))).toBe(
        '/app/goals',
      );
    }
  });

  it('returns null when there is no useful destination or ids are malformed', () => {
    expect(
      notificationTarget(
        notification({ type: 'unknown.event', entity_type: null, entity_id: null, data: {} }),
      ),
    ).toBeNull();
    expect(
      notificationTarget(
        notification({
          type: 'expense.created',
          entity_type: 'expense',
          entity_id: null,
          data: { space_id: 42, expense_id: '   ' },
        }),
      ),
    ).toBeNull();
    expect(
      notificationTarget(
        notification({
          type: 'expense.created',
          entity_type: 'expense',
          entity_id: 'e1',
          data: { space_id: '   ' },
        }),
      ),
    ).toBeNull();
  });
});
