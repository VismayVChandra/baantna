import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { friendlyError } from '../lib/errors';
import type { Profile } from '../types/domain';
import { AuthContext } from './auth-context';
import { useTheme } from './theme-context';

const PROFILE_MISSING = 'We could not load your profile. Try signing out and back in.';

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { setPreference } = useTheme();

  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [profileData, setProfileData] = useState<{ userId: string; profile: Profile } | null>(null);
  const [profileErr, setProfileErr] = useState<{ userId: string; message: string } | null>(null);

  const userId = session?.user.id ?? null;

  // Restore the persisted session once, then follow every auth event (sign in/out,
  // token refresh, email-link exchanges).
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;

    client.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
        setAuthLoading(false);
      })
      .catch(() => {
        if (active) setAuthLoading(false);
      });

    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setAuthLoading(false);
      if (event === 'SIGNED_OUT') queryClient.clear();
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [queryClient]);

  // Load the signed-in user's profile (RLS: own row only) whenever the user changes.
  useEffect(() => {
    const client = supabase;
    if (!client || !userId) return;
    let cancelled = false;

    void (async () => {
      try {
        const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
        if (cancelled) return;
        if (error || !data) {
          setProfileErr({ userId, message: error ? friendlyError(error) : PROFILE_MISSING });
          return;
        }
        const next = data as Profile;
        setProfileData({ userId, profile: next });
        // The profile is the source of truth for theme across devices.
        setPreference(next.theme);
      } catch (err) {
        if (!cancelled) setProfileErr({ userId, message: friendlyError(err) });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, setPreference]);

  const applyProfile = useCallback(
    (profile: Profile) => {
      if (!userId) return;
      setProfileData({ userId, profile });
      setProfileErr(null);
      setPreference(profile.theme);
    },
    [userId, setPreference],
  );

  const refreshProfile = useCallback(async () => {
    const client = supabase;
    if (!client || !userId) return;
    setProfileErr(null);
    try {
      const { data, error } = await client.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (error || !data) {
        setProfileErr({ userId, message: error ? friendlyError(error) : PROFILE_MISSING });
        return;
      }
      const next = data as Profile;
      setProfileData({ userId, profile: next });
      setPreference(next.theme);
    } catch (err) {
      setProfileErr({ userId, message: friendlyError(err) });
    }
  }, [userId, setPreference]);

  const signOut = useCallback(async () => {
    const client = supabase;
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) throw error;
    queryClient.clear();
    setSession(null);
    setProfileData(null);
    setProfileErr(null);
  }, [queryClient]);

  const profile = profileData && profileData.userId === userId ? profileData.profile : null;
  const profileError = userId && profileErr && profileErr.userId === userId ? profileErr.message : null;
  const profileLoading = Boolean(userId) && !profile && !profileError;

  const value = useMemo(
    () => ({
      user: session?.user ?? null,
      session,
      profile,
      authLoading,
      profileLoading,
      profileError,
      applyProfile,
      refreshProfile,
      signOut,
    }),
    [session, profile, authLoading, profileLoading, profileError, applyProfile, refreshProfile, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
