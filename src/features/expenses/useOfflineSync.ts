import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { supabase } from '../../lib/supabase';
import { useOnlineStatus } from '../../lib/useOnlineStatus';
import {
  flushOfflineExpenseQueue,
  getQueuedExpenseSnapshot,
  subscribeQueuedExpenses,
  type OfflineRpcClient,
  type QueuedExpense,
} from './offlineQueue';

/** The signed-in user's queued offline expense creates. */
export function useQueuedExpenses(userId: string | undefined): readonly QueuedExpense[] {
  const snapshot = useSyncExternalStore(
    subscribeQueuedExpenses,
    getQueuedExpenseSnapshot,
    getQueuedExpenseSnapshot,
  );
  return useMemo(
    () => (userId ? snapshot.filter((entry) => entry.userId === userId) : []),
    [snapshot, userId],
  );
}

/**
 * Keeps the signed-in user's offline queue in sync: flushes automatically on mount,
 * when connectivity returns and whenever the pending set changes. Retries reuse the
 * stored idempotency key, so a dropped response never double-creates an expense.
 */
export function useOfflineSync(userId: string | undefined) {
  const queryClient = useQueryClient();
  const online = useOnlineStatus();
  const entries = useQueuedExpenses(userId);
  const [syncing, setSyncing] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const syncedRef = useRef<number>(0);

  const pendingKey = useMemo(
    () =>
      entries
        .filter((entry) => !entry.failed)
        .map((entry) => entry.id)
        .join('|'),
    [entries],
  );

  const maybeSync = useCallback(async () => {
    if (!userId || !online || !supabase) return;
    if (syncing) return;
    setSyncing(true);
    syncedRef.current = 0;
    try {
      const result = await flushOfflineExpenseQueue(
        supabase as unknown as OfflineRpcClient,
        userId,
        {
          onSynced: (entry) => {
            syncedRef.current += 1;
            void queryClient.invalidateQueries({ queryKey: ['space', entry.spaceId] });
            void queryClient.invalidateQueries({ queryKey: ['spaces'] });
            void queryClient.invalidateQueries({ queryKey: ['expense'] });
            void queryClient.invalidateQueries({ queryKey: ['money'] });
            void queryClient.invalidateQueries({ queryKey: ['notifications'] });
          },
        },
      );
      if (result.synced > 0 && syncedRef.current === 1) {
        toast.success(
          syncedRef.current === 1
            ? 'Offline expense synced'
            : `${syncedRef.current} offline expenses synced`,
        );
      }
    } catch {
      // Keep the queue intact; the banner lets the user retry when ready.
    } finally {
      setSyncing(false);
    }
  }, [userId, online, syncing, queryClient]);

  // Effect: auto-sync when pending set changes and online
  useEffect(() => {
    if (!userId || !online || !supabase || pendingKey === '') return;
    // Debounce rapid changes (user toggles offline/online quickly)
    const timer = setTimeout(async () => {
      await maybeSync();
    }, 300);
    return () => clearTimeout(timer);
  }, [userId, online, pendingKey, retryTick, maybeSync]);

  const retryNow = useCallback(() => {
    if (online) setRetryTick((tick) => tick + 1);
  }, [online]);

  return { entries, online, syncing, retryNow };
}
