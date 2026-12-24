import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import type { NotificationRow } from '../../types/domain';

export const notificationKeys = {
  all: (userId: string) => ['notifications', userId] as const,
  list: (userId: string) => ['notifications', userId, 'list'] as const,
  unread: (userId: string) => ['notifications', userId, 'unread'] as const,
};

export function useNotifications(userId: string | undefined) {
  return useQuery({
    queryKey: notificationKeys.list(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    queryFn: async (): Promise<NotificationRow[]> => {
      if (!supabase) return [];
      const { data, error } = await supabase
        .from('notifications')
        .select('id, user_id, category, type, title, body, data, entity_type, entity_id, read_at, created_at')
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as NotificationRow[];
    },
  });
}

export function useUnreadCount(userId: string | undefined) {
  return useQuery({
    queryKey: notificationKeys.unread(userId ?? 'anonymous'),
    enabled: Boolean(userId && supabase),
    refetchOnWindowFocus: true,
    refetchInterval: 60_000,
    queryFn: async (): Promise<number> => {
      if (!supabase) return 0;
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .is('read_at', null);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export function useMarkAllNotificationsRead(userId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (!supabase) throw new Error('supabase_not_configured');
      const { data, error } = await supabase.rpc('mark_all_notifications_read');
      if (error) throw error;
      return data as number;
    },
    onSuccess: async () => {
      if (!userId) return;
      const now = new Date().toISOString();
      queryClient.setQueryData<NotificationRow[]>(notificationKeys.list(userId), (rows) =>
        rows?.map((row) => (row.read_at ? row : { ...row, read_at: now })),
      );
      queryClient.setQueryData<number>(notificationKeys.unread(userId), 0);
      await queryClient.invalidateQueries({ queryKey: notificationKeys.all(userId) });
    },
  });
}

export function useMarkNotificationRead(userId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      if (!supabase) throw new Error('supabase_not_configured');
      const { error } = await supabase.rpc('mark_notifications_read', { p_ids: [id] });
      if (error) throw error;
    },
    onMutate: async (id) => {
      if (!userId) return;
      const listKey = notificationKeys.list(userId);
      await queryClient.cancelQueries({ queryKey: listKey });
      const previous = queryClient.getQueryData<NotificationRow[]>(listKey);
      const wasUnread = previous?.some((row) => row.id === id && !row.read_at) ?? true;
      if (previous) {
        const now = new Date().toISOString();
        queryClient.setQueryData<NotificationRow[]>(listKey, previous.map((row) =>
          row.id === id && !row.read_at ? { ...row, read_at: now } : row,
        ));
      }
      if (wasUnread) {
        queryClient.setQueryData<number>(notificationKeys.unread(userId), (count) => Math.max(0, (count ?? 1) - 1));
      }
    },
    onError: () => {
      if (!userId) return;
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all(userId) });
    },
    onSettled: () => {
      if (!userId) return;
      void queryClient.invalidateQueries({ queryKey: notificationKeys.list(userId) });
    },
  });
}
