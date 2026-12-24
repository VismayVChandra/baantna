import { useCallback } from 'react';
import { supabase } from '../lib/supabase';
import type { Profile, ThemePreference } from '../types/domain';
import { useAuth } from './auth-context';
import { useTheme } from './theme-context';

/**
 * Theme preference with profile sync: applies instantly on the device, then quietly
 * persists `profiles.theme` when signed in so the choice follows the user across devices.
 */
export function useSyncedTheme() {
  const { preference, resolved, setPreference } = useTheme();
  const { user, profile, applyProfile } = useAuth();

  const chooseTheme = useCallback(
    (next: ThemePreference) => {
      setPreference(next);
      if (!supabase || !user || profile?.theme === next) return;
      void (async () => {
        try {
          const { data, error } = await supabase.rpc('update_profile', { p_theme: next });
          if (!error && data) applyProfile(data as Profile);
        } catch {
          // Non-fatal: the choice still applies on this device.
        }
      })();
    },
    [user, profile?.theme, setPreference, applyProfile],
  );

  return { preference, resolved, setPreference: chooseTheme };
}
