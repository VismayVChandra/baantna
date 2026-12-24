import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { Spinner } from '../../components/ui/Spinner';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError, hasAuthCode } from '../../lib/errors';
import { appUrl, supabase } from '../../lib/supabase';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { signupSchema, type SignupValues } from './authSchemas';
import { authHref, safeNext } from './next';

export default function SignupPage() {
  useDocumentTitle('Create your account');
  const { user, authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNext(searchParams.get('next')) ?? '/app/money';

  const [formError, setFormError] = useState<string | null>(null);
  const [alreadyExists, setAlreadyExists] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { displayName: '', email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (!supabase) return;
    setFormError(null);
    setAlreadyExists(false);
    const email = values.email.trim();
    const displayName = values.displayName.trim();

    const { data, error } = await supabase.auth.signUp({
      email,
      password: values.password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: `${appUrl()}/auth/callback`,
      },
    });

    if (error) {
      if (hasAuthCode(error, 'user_already_exists') || hasAuthCode(error, 'email_exists')) {
        setAlreadyExists(true);
      }
      setFormError(friendlyError(error));
      return;
    }

    // If email confirmation is turned off in the Supabase project, we get a session immediately.
    if (data.session) {
      toast.success(`Welcome to Baantna, ${displayName.split(/\s+/)[0]}!`);
      navigate(next, { replace: true });
      return;
    }
    setSentTo(email);
  });

  const onResend = async () => {
    if (!supabase || !sentTo) return;
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: sentTo,
      options: { emailRedirectTo: `${appUrl()}/auth/callback` },
    });
    setResending(false);
    if (error) {
      toast.error(friendlyError(error));
      return;
    }
    toast.success('Confirmation email sent', { description: `Check ${sentTo} for the link.` });
  };

  if (authLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner label="Checking your session…" />
      </div>
    );
  }
  if (user) return <Navigate to={next} replace />;

  if (sentTo) {
    return (
      <div className="text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-teal-soft text-link">
          <MailCheck className="h-8 w-8" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-3xl font-bold tracking-tight text-ink">Check your inbox</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
          We sent a confirmation link to <span className="font-semibold text-ink">{sentTo}</span>.
          Open it to activate your Baantna account, then come back and sign in.
        </p>
        <div className="mt-7 space-y-3">
          <Button variant="secondary" fullWidth loading={resending} onClick={() => void onResend()}>
            Resend confirmation email
          </Button>
          <Link to={authHref('/auth/login', next)} className={buttonVariants({ fullWidth: true })}>
            Go to sign in
          </Link>
        </div>
        <p className="mt-5 text-sm text-ink-muted">
          Wrong address?{' '}
          <button
            type="button"
            onClick={() => setSentTo(null)}
            className="rounded-sm font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-teal"
          >
            Use a different email
          </button>
        </p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Create your account</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">
        One place for your wallet, shared tabs, and the things you&apos;re saving for.
      </p>

      {formError && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-md border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger-ink"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {formError}
            {alreadyExists && (
              <>
                {' '}
                <Link
                  to={authHref('/auth/login', next)}
                  className="font-semibold underline underline-offset-2"
                >
                  Sign in instead
                </Link>
              </>
            )}
          </span>
        </div>
      )}

      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
        <Field id="displayName" label="Your name" error={errors.displayName?.message}>
          {(aria) => (
            <Input
              id="displayName"
              type="text"
              autoComplete="name"
              placeholder="e.g. Vismay Chandra"
              invalid={Boolean(errors.displayName)}
              {...aria}
              {...register('displayName')}
            />
          )}
        </Field>

        <Field id="email" label="Email" error={errors.email?.message}>
          {(aria) => (
            <Input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@example.com"
              invalid={Boolean(errors.email)}
              {...aria}
              {...register('email')}
            />
          )}
        </Field>

        <Field
          id="password"
          label="Password"
          error={errors.password?.message}
          hint="At least 8 characters. A short phrase works great."
        >
          {(aria) => (
            <PasswordInput
              id="password"
              autoComplete="new-password"
              placeholder="Create a password"
              invalid={Boolean(errors.password)}
              {...aria}
              {...register('password')}
            />
          )}
        </Field>

        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          Create my account
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-muted">
        Already have an account?{' '}
        <Link
          to={authHref('/auth/login', next)}
          className="rounded-sm font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-teal"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
