/** Shared domain types mirroring the SQL schema (snake_case, as returned by Supabase). */

export type ThemePreference = 'light' | 'dark' | 'system';

export interface Profile {
  id: string;
  display_name: string;
  avatar_url: string | null;
  currency: string;
  timezone: string;
  theme: ThemePreference;
  onboarded_at: string | null;
  created_at: string;
  updated_at: string;
}

export const NOTIFICATION_CATEGORIES = [
  'invitations',
  'space_expenses',
  'expense_changes',
  'settlements',
  'trip_updates',
  'goal_milestones',
  'wishlist_reminders',
  'challenges',
  'comments_mentions',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export type NotificationPreferenceMap = Record<NotificationCategory, boolean>;

export const NOTIFICATION_CATEGORY_META: Record<
  NotificationCategory,
  { label: string; description: string }
> = {
  invitations: {
    label: 'Space invites & members',
    description: 'When someone joins a space you run, or an invite is about to expire.',
  },
  space_expenses: {
    label: 'New shared expenses',
    description: 'When someone adds an expense in a space you are part of.',
  },
  expense_changes: {
    label: 'Expense edits & voids',
    description: 'When a shared expense that involves you is edited or voided.',
  },
  settlements: {
    label: 'Settlements',
    description: 'Payment claims waiting for your confirmation, and confirmations of yours.',
  },
  trip_updates: {
    label: 'Trip updates',
    description: 'Date changes, budgets, and trip milestones in shared trip spaces.',
  },
  goal_milestones: {
    label: 'Goal milestones',
    description: 'Progress checkpoints and when a savings goal is completed.',
  },
  wishlist_reminders: {
    label: 'Wishlist cooling-off',
    description: 'When a wishlist item is ready for you to decide on.',
  },
  challenges: {
    label: 'Challenges',
    description: 'Gentle nudges for the personal challenges you opted into.',
  },
  comments_mentions: {
    label: 'Comments & mentions',
    description: 'When someone comments on an expense or mentions you.',
  },
};

export interface NotificationRow {
  id: string;
  user_id: string;
  category: string;
  type: string;
  title: string;
  body: string | null;
  data: Record<string, unknown>;
  entity_type: string | null;
  entity_id: string | null;
  read_at: string | null;
  created_at: string;
}
