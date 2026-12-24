import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Logo } from '../components/ui/Logo';
import { FullPageLoader } from '../components/ui/Spinner';
import { useAuth } from './auth-context';

/**
 * Gate for everything under /app: waits for the restored session and the profile row,
 * then renders the shell. Signed-out visitors are sent to login with a `next` target.
 */
export default function RequireAuth() {
  const { user, authLoading, profile, profileLoading, profileError, refreshProfile, signOut } = useAuth();
  const location = useLocation();

  if (authLoading) return <FullPageLoader label="Checking your session…" />;

  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/auth/login?next=${next}`} replace />;
  }

  if (profileLoading) return <FullPageLoader label="Opening your ledger…" />;

  if (!profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
        <div className="w-full max-w-md rounded-lg border border-border bg-surface p-6 text-center shadow-card sm:p-8">
          <div className="flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="mt-5 text-2xl font-bold text-ink">We couldn&apos;t open your profile</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-muted">
            {profileError ?? 'Something went wrong while loading your account.'}
          </p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <Button fullWidth onClick={() => void refreshProfile()}>
              Try again
            </Button>
            <Button fullWidth variant="secondary" onClick={() => void signOut().catch(() => undefined)}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <Outlet />;
}
