import type { NotificationRow } from '../../types/domain';

function textField(
  data: Record<string, unknown> | null | undefined,
  key: string,
): string | null {
  const value = data?.[key];
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

type TargetLike = Pick<
  NotificationRow,
  'type' | 'entity_type' | 'entity_id' | 'data'
>;

/**
 * Where tapping a notification should take the user, or null when there is
 * nowhere useful to go. Goal events open that goal; wishlist and challenges
 * share the Goals hub.
 */
export function notificationTarget(item: TargetLike): string | null {
  const data = item.data ?? {};
  const spaceId = textField(data, 'space_id');
  const expenseId =
    textField(data, 'expense_id') ??
    (item.entity_type === 'expense' ? item.entity_id : null);
  const settlementId =
    textField(data, 'settlement_id') ??
    (item.entity_type === 'settlement' ? item.entity_id : null);

  if (spaceId && expenseId) return `/app/spaces/${spaceId}/expenses/${expenseId}`;
  if (spaceId && settlementId) return `/app/spaces/${spaceId}/balances`;
  if (spaceId && item.entity_type === 'space') return `/app/spaces/${spaceId}`;
  if (spaceId && (item.type.startsWith('space.') || item.type.startsWith('member.'))) {
    return `/app/spaces/${spaceId}`;
  }
  if (item.type.startsWith('goal.')) {
    const goalId =
      textField(data, 'goal_id') ?? (item.entity_type === 'goal' ? item.entity_id : null);
    return goalId ? `/app/goals/${goalId}` : '/app/goals';
  }
  if (item.type.startsWith('wishlist.') || item.type.startsWith('challenge.')) {
    return '/app/goals';
  }
  if (spaceId) return `/app/spaces/${spaceId}`;
  return null;
}
