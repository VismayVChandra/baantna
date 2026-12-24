import { MailWarning } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Spinner } from '../../components/ui/Spinner';
import { buttonVariants } from '../../components/ui/button-variants';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

const EXPIRED_CODES = new Set(['otp_expired', 'flow_state_expired', 'flow_state_not_found']);

/**
 * Landing spot for email confirmation links. Supabase's browser client exchanges the
 * one-time code automatically (detectSessionInUrl); this page just waits for the result.
 */
export default function CallbackPage() {
  useDocumentTitle('Confirming your email');
  const { user, authLoading } = useAuth();
  const location = useLocation();

  const search = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const errorCode = hash.get('error_code') ?? search.get('error_code');
  const plainError = hash.get('error') ?? search.get('error');

  if (authLoading) {
    return (
      <div className="text-center">
        <div className="flex justify-center">
          <Spinner className="h-7 w-7" label="Confirming your email" />
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink">Confirming your email…</h1>
        <p className="mt-2 text-sm text-ink-muted">Hang tight, this only takes a second.</p>
      </div>
    );
  }

  // A successful exchange signs the user in and fires SIGNED_IN.
  if (user && !errorCode && !plainError) {
    return <Navigate to="/app/money" replace />;
  }

  const expired = (errorCode ? EXPIRED_CODES.has(errorCode) : false) || plainError === 'access_denied';

  return (
    <div className="text-center">
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
        <MailWarning className="h-7 w-7" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-3xl font-bold tracking-tight text-ink">
        {expired ? 'This link has expired' : "This link didn't work"}
      </h1>
      <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
        {expired
          ? "Email confirmation links only work once and expire after a short while. Sign in and we'll help you send a fresh one."
          : 'It may have already been used, or it was opened on a different device. Try signing in — if your email still needs confirming, we can resend the link.'}
      </p>
      <div className="mt-7 space-y-3">
        <Link to={user ? '/app/money' : '/auth/login'} className={buttonVariants({ fullWidth: true })}>
          {user ? 'Continue to the app' : 'Go to sign in'}
        </Link>
        {!user && (
          <Link to="/auth/signup" className={buttonVariants({ variant: 'secondary', fullWidth: true })}>
            Create a new account
          </Link>
        )}
      </div>
    </div>
  );
}
