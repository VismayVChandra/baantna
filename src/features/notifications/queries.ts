import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import type { NotificationRow } from '../../types/domain';
import { notificationTarget } from './links';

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

let notificationChannelSequence = 0;

/**
 * Realtime invalidation for the signed-in user's notifications. Mounted once
 * in the app shell so both the bell badge and the notification centre refresh.
 * New notifications also raise a quiet toast so the user notices them anywhere.
 */
export function useNotificationsRealtime(userId: string | undefined) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const instanceId = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    if (!userId || !supabase) return;
    const client = supabase;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.all(userId) });
    };
    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        invalidate();
      }, 300);
    };

    const topic = `notifications:${userId}:${instanceId}:${++notificationChannelSequence}`;
    const filter = `user_id=eq.${userId}`;
    const channel = client
      .channel(topic)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter },
        (payload) => {
          const row = (payload.new ?? {}) as Partial<NotificationRow>;
          if (typeof row.title === 'string' && row.title.trim() !== '') {
            const target =
              typeof row.type === 'string'
                ? notificationTarget({
                    type: row.type,
                    entity_type: row.entity_type ?? null,
                    entity_id: row.entity_id ?? null,
                    data: row.data ?? {},
                  })
                : null;
            toast(row.title, {
              description: typeof row.body === 'string' && row.body.trim() ? row.body : undefined,
              action: target
                ? {
                    label: 'View',
                    onClick: () => navigate(target),
                  }
                : undefined,
            });
          }
          schedule();
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'notifications', filter },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'notifications', filter },
        schedule,
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') invalidate();
      });

    return () => {
      if (timer !== undefined) clearTimeout(timer);
      void client.removeChannel(channel);
    };
  }, [userId, queryClient, instanceId, navigate]);
}
