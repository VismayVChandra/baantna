import { createContext, useContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import type { Profile } from '../types/domain';

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  /** True while the initial session is being restored from storage. */
  authLoading: boolean;
  /** True while the signed-in user's profile row is being fetched. */
  profileLoading: boolean;
  /** Friendly message when the profile could not be loaded. */
  profileError: string | null;
  /** Store a fresh profile row returned by an RPC (e.g. update_profile). */
  applyProfile: (profile: Profile) => void;
  /** Retry loading the profile. */
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}
