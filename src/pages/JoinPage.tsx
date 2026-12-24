import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, MailCheck, UserPlus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../app/auth-context';
import { Button } from '../components/ui/Button';
import { Logo } from '../components/ui/Logo';
import { Spinner } from '../components/ui/Spinner';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { buttonVariants } from '../components/ui/button-variants';
import { authHref } from '../features/auth/next';
import { friendlyError } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface JoinResult {
  space_id: string;
  already_member?: boolean;
}

/**
 * Invite landing for `/join/:token` (shareable link) and `/join/code/:code` (short code).
 * Signed-out visitors are invited to sign in / sign up first and come straight back.
 */
export default function JoinPage() {
  useDocumentTitle('Join a space');
  const { token, code } = useParams<{ token?: string; code?: string }>();
  const location = useLocation();
  const { user, authLoading } = useAuth();
  const queryClient = useQueryClient();

  const startedForUser = useRef<string | null>(null);

  const joinMutation = useMutation<JoinResult, unknown, void>({
    mutationFn: async () => {
      if (!supabase) throw new Error('supabase_not_configured');
      if (token !== undefined) {
        if (!UUID_RE.test(token)) throw new Error('invitation_not_found');
        const { data, error } = await supabase.rpc('join_space_by_token', { p_token: token });
        if (error) throw error;
        return data as JoinResult;
      }
      if (code !== undefined) {
        const { data, error } = await supabase.rpc('join_space', { p_code: code });
        if (error) throw error;
        return data as JoinResult;
      }
      throw new Error('invitation_not_found');
    },
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['spaces'] });
      void queryClient.invalidateQueries({ queryKey: ['space', data.space_id] });
      if (data.already_member) {
        toast.info("You're already a member of this space");
      } else {
        toast.success("You're in! The space is now on your account.");
      }
    },
  });

  useEffect(() => {
    if (!user) return;
    if (startedForUser.current === user.id) return;
    startedForUser.current = user.id;
    joinMutation.mutate();
  }, [user, joinMutation]);

  const join = (() => {
    if (authLoading) {
      return (
        <div className="py-6">
          <Spinner className="h-7 w-7" label="Checking your session" />
          <p className="mt-4 text-sm text-ink-muted">Checking your session…</p>
        </div>
      );
    }

    if (!user) {
      const next = location.pathname;
      return (
        <>
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-teal-soft text-link">
            <UserPlus className="h-8 w-8" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            You&apos;ve been invited to a space
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            Spaces are where trips, dinners and shared tabs live. Sign in or create a free account
            to accept the invite — we&apos;ll bring you right back here.
          </p>
          <div className="mt-7 space-y-3">
            <Link to={authHref('/auth/signup', next)} className={buttonVariants({ fullWidth: true, size: 'lg' })}>
              Create an account to join
            </Link>
            <Link
              to={authHref('/auth/login', next)}
              className={buttonVariants({ variant: 'secondary', fullWidth: true, size: 'lg' })}
            >
              I already have an account
            </Link>
          </div>
        </>
      );
    }

    if (joinMutation.isSuccess && joinMutation.data) {
      const already = Boolean(joinMutation.data.already_member);
      return (
        <>
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success-soft text-success-ink">
            <MailCheck className="h-8 w-8" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {already ? "You're already in this space" : "You're in!"}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            {already
              ? "Nothing to do here — you're already a member of this space. Open it to see who's in."
              : "The invite has been accepted and the space is now on your account. Open it to see who's in and invite the rest."}
          </p>
          <div className="mt-7 space-y-3">
            <Link
              to={`/app/spaces/${joinMutation.data.space_id}`}
              className={buttonVariants({ fullWidth: true, size: 'lg' })}
            >
              Open your space
            </Link>
            <Link
              to="/app/spaces"
              className={buttonVariants({ variant: 'secondary', fullWidth: true, size: 'lg' })}
            >
              All shared spaces
            </Link>
          </div>
        </>
      );
    }

    if (joinMutation.isError) {
      return (
        <>
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
            <CircleAlert className="h-8 w-8" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            We couldn&apos;t join this space
          </h1>
          <p role="alert" className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            {friendlyError(joinMutation.error)}
          </p>
          <div className="mt-7 space-y-3">
            {token === undefined || UUID_RE.test(token) ? (
              <Button fullWidth size="lg" onClick={() => joinMutation.mutate()}>
                Try again
              </Button>
            ) : null}
            <Link
              to="/app/spaces"
              className={buttonVariants({ variant: 'secondary', fullWidth: true, size: 'lg' })}
            >
              Go to Shared Spaces
            </Link>
          </div>
        </>
      );
    }

    return (
      <div className="py-6">
        <Spinner className="h-7 w-7" label="Joining your space" />
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink">Joining your space…</h1>
        <p className="mt-2 text-sm text-ink-muted">Hang tight, we&apos;re adding you to the shared tab.</p>
      </div>
    );
  })();

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Link
          to="/"
          aria-label="Baantna home"
          className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
        >
          <Logo />
        </Link>
        <ThemeToggle />
      </header>

      <main id="main" className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="animate-rise w-full max-w-md rounded-xl border border-border bg-surface p-6 text-center shadow-card sm:p-8">
          {join}
        </div>
      </main>

      <footer className="px-4 pb-6 text-center text-xs text-ink-muted">
        Invites only work after you sign in. Never share your account with anyone.
      </footer>
    </div>
  );
}
