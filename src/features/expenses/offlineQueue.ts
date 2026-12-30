import { friendlyError, rpcErrorCode } from '../../lib/errors';
import { newIdempotencyKey } from '../../lib/utils';
import type { CreateExpenseResult, ExpensePayload } from './types';

/**
 * Persistent queue for expense creates made while offline or interrupted.
 *
 * Product rule: only *creating* an expense is queued. Edits, voids, settlements, goals and
 * personal transactions require a live connection and are never stored here.
 *
 * Every queued payload carries a stable client-generated idempotency key, so retrying
 * `create_expense` after a dropped response can never create a duplicate.
 */

export const OFFLINE_QUEUE_STORAGE_KEY = 'baantna.offline.expenses.v1';

export interface QueuedExpense {
  /** Same value as `payload.idempotency_key`; unique per queued create. */
  id: string;
  userId: string;
  spaceId: string;
  spaceName: string;
  currency: string;
  payload: ExpensePayload;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  failed: boolean;
}

export interface EnqueueExpenseInput {
  userId: string;
  spaceId: string;
  spaceName: string;
  currency: string;
  payload: ExpensePayload;
}

export interface OfflineRpcClient {
  rpc: (
    fn: 'create_expense',
    args: { p_payload: ExpensePayload },
  ) => PromiseLike<{ data: unknown; error: unknown }>;
}

export interface FlushOfflineQueueResult {
  synced: number;
  failed: number;
  remaining: number;
}

export interface FlushOfflineQueueOptions {
  onSynced?: (entry: QueuedExpense, result: CreateExpenseResult) => void;
  now?: () => number;
}

type Listener = () => void;

const listeners = new Set<Listener>();

function isQueuedExpense(value: unknown): value is QueuedExpense {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<QueuedExpense>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.userId === 'string' &&
    typeof entry.spaceId === 'string' &&
    typeof entry.spaceName === 'string' &&
    typeof entry.currency === 'string' &&
    typeof entry.createdAt === 'string' &&
    typeof entry.attempts === 'number' &&
    (entry.lastError === null || typeof entry.lastError === 'string') &&
    typeof entry.failed === 'boolean' &&
    Boolean(entry.payload) &&
    typeof entry.payload === 'object' &&
    typeof (entry.payload as ExpensePayload).space_id === 'string' &&
    typeof (entry.payload as ExpensePayload).title === 'string'
  );
}

function loadQueue(): QueuedExpense[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isQueuedExpense);
  } catch {
    return [];
  }
}

function persistQueue(next: QueuedExpense[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (next.length === 0) window.localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    else window.localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or blocked (private mode); the in-memory queue still works for this tab.
  }
}

let queue: QueuedExpense[] = loadQueue();
let cachedSnapshot: readonly QueuedExpense[] = queue;

function emit(): void {
  cachedSnapshot = queue;
  for (const listener of listeners) listener();
}

function setQueue(next: QueuedExpense[]): void {
  queue = next;
  persistQueue(queue);
  emit();
}

/** Stable snapshot of all queued creates (all users on this device). */
export function getQueuedExpenseSnapshot(): readonly QueuedExpense[] {
  return cachedSnapshot;
}

export function subscribeQueuedExpenses(listener: Listener): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== OFFLINE_QUEUE_STORAGE_KEY && event.key !== null) return;
    queue = loadQueue();
    emit();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** Adds a create to the queue (deduped by idempotency key) and returns the stored entry. */
export function enqueueOfflineExpense(input: EnqueueExpenseInput): QueuedExpense {
  const idempotencyKey = input.payload.idempotency_key ?? newIdempotencyKey('web');
  const existing = queue.find((entry) => entry.id === idempotencyKey);
  if (existing) return existing;

  const entry: QueuedExpense = {
    id: idempotencyKey,
    userId: input.userId,
    spaceId: input.spaceId,
    spaceName: input.spaceName,
    currency: input.currency,
    payload: { ...input.payload, space_id: input.spaceId, idempotency_key: idempotencyKey },
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    failed: false,
  };
  setQueue([...queue, entry]);
  return entry;
}

export function removeQueuedExpense(id: string): void {
  if (!queue.some((entry) => entry.id === id)) return;
  setQueue(queue.filter((entry) => entry.id !== id));
}

/** Moves a failed entry back to waiting so the next online pass tries again. */
export function retryQueuedExpense(id: string): void {
  let changed = false;
  const next = queue.map((entry) => {
    if (entry.id !== id || !entry.failed) return entry;
    changed = true;
    return { ...entry, failed: false, lastError: null, attempts: 0 };
  });
  if (changed) setQueue(next);
}

/** Clears queued creates, optionally only for one user (used by tests). */
export function clearOfflineExpenseQueue(userId?: string): void {
  const next = userId ? queue.filter((entry) => entry.userId !== userId) : [];
  if (next.length !== queue.length) setQueue(next);
}

function patchEntry(id: string, patch: Partial<QueuedExpense>): void {
  let changed = false;
  const next = queue.map((entry) => {
    if (entry.id !== id) return entry;
    changed = true;
    return { ...entry, ...patch };
  });
  if (changed) setQueue(next);
}

function messageOf(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  const err = error as { message?: string; name?: string; details?: string };
  return [err.name, err.message, err.details].filter(Boolean).join(' ');
}

/**
 * True for dropped connections, DNS/fetch failures, timeouts and 5xx responses — i.e. the
 * request may have reached the server, so it must stay queued and retry with the same key.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const err = error as { name?: string; message?: string; details?: string; code?: string; status?: number };
  if (err.name === 'AuthRetryableFetchError') return true;
  const code = typeof err.code === 'string' ? err.code : '';
  if (/^[0-9A-Z]{5}$/.test(code)) return false; // Postgres SQLSTATE: the server answered.
  if (typeof err.status === 'number' && err.status >= 400 && err.status < 500) return false;
  if (typeof err.status === 'number' && err.status >= 500) return true;
  const text = messageOf(error).toLowerCase();
  return (
    text.includes('failed to fetch') ||
    text.includes('networkerror') ||
    text.includes('network error') ||
    text.includes('network request failed') ||
    text.includes('load failed') ||
    text.includes('fetch failed') ||
    text.includes('err_network') ||
    text.includes('econnrefused') ||
    text.includes('timed out') ||
    text.includes('timeout') ||
    text.includes('offline')
  );
}

/**
 * Retryable server answers are auth/session or rate-limit/5xx glitches: keep the create
 * queued and let the user retry after signing in or waiting. Validation failures are
 * permanent and shown in the queue sheet so the user can review and remove them.
 */
function isRetryableServerError(error: unknown): boolean {
  const err = error as { code?: string; status?: number };
  if (typeof err.status === 'number' && [401, 408, 429].includes(err.status)) return true;
  if (typeof err.status === 'number' && err.status >= 500) return true;
  const code = typeof err.code === 'string' ? err.code : '';
  if (['PGRST301', 'PGRST302', 'PGRST303', 'PGRST304'].includes(code)) return true;
  const token = rpcErrorCode(error);
  return token === 'not_authenticated';
}

let activeFlush: Promise<FlushOfflineQueueResult> | null = null;

/**
 * Sends queued creates for one user, in the order they were made. Stops at the first
 * network/retryable failure so entries stay in order; permanent validation failures are
 * marked failed and skipped on later automatic passes.
 */
export function flushOfflineExpenseQueue(
  client: OfflineRpcClient,
  userId: string,
  options: FlushOfflineQueueOptions = {},
): Promise<FlushOfflineQueueResult> {
  if (activeFlush) return activeFlush;

  const run = async (): Promise<FlushOfflineQueueResult> => {
    const pending = queue.filter((entry) => entry.userId === userId && !entry.failed);
    let synced = 0;
    let failed = 0;

    for (const entry of pending) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      try {
        const { data, error } = await client.rpc('create_expense', { p_payload: entry.payload });
        if (error) throw error;
        removeQueuedExpense(entry.id);
        synced += 1;
        options.onSynced?.(entry, data as CreateExpenseResult);
      } catch (err) {
        if (isNetworkError(err) || isRetryableServerError(err)) {
          patchEntry(entry.id, { attempts: entry.attempts + 1, lastError: null, failed: false });
          break;
        }
        patchEntry(entry.id, {
          attempts: entry.attempts + 1,
          lastError: friendlyError(err),
          failed: true,
        });
        failed += 1;
      }
    }

    return {
      synced,
      failed,
      remaining: queue.filter((entry) => entry.userId === userId).length,
    };
  };

  activeFlush = run().finally(() => {
    activeFlush = null;
  });
  return activeFlush;
}
