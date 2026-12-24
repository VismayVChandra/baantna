import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const rawKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

function looksConfigured(url: string, key: string): boolean {
  if (!url || !key) return false;
  if (url.includes('your-project-ref') || key.includes('your-anon')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** True when both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY look like real project values. */
export const isSupabaseConfigured = looksConfigured(rawUrl, rawKey);

/**
 * Single browser Supabase client. `null` until the project is configured; the app renders a
 * friendly setup screen in that case instead of crashing.
 */
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new Error('supabase_not_configured');
  return supabase;
}

/** Base URL the app is served from (used for auth email redirects). */
export function appUrl(): string {
  const fromEnv = (import.meta.env.VITE_APP_URL ?? '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}
