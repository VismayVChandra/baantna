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
import { friendlyError, hasAuthCode } from '../../lib/errors';
import { appUrl, supabase } from '../../lib/supabase';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { loginSchema, type LoginValues } from './authSchemas';
import { authHref, safeNext } from './next';

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const { user, authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNext(searchParams.get('next')) ?? '/app/money';

  const [formError, setFormError] = useState<string | null>(null);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (!supabase) return;
    setFormError(null);
    setUnconfirmedEmail(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: values.email.trim(),
      password: values.password,
    });
    if (error) {
      if (hasAuthCode(error, 'email_not_confirmed')) {
        setUnconfirmedEmail(values.email.trim());
      } else {
        setFormError(friendlyError(error));
      }
      return;
    }
    if (data.session) {
      toast.success('Welcome back!');
      navigate(next, { replace: true });
    }
  });

  const onResend = async () => {
    if (!supabase || !unconfirmedEmail) return;
    setResending(true);
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: { emailRedirectTo: `${appUrl()}/auth/callback` },
    });
    setResending(false);
    if (error) {
      toast.error(friendlyError(error));
      return;
    }
    toast.success('Confirmation email sent', {
      description: `Check ${unconfirmedEmail} for the link.`,
    });
  };

  if (authLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner label="Checking your session…" />
      </div>
    );
  }
  if (user) return <Navigate to={next} replace />;

  return (
    <div>
      <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Welcome back</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">
        Sign in to pick up right where your money left off.
      </p>

      {formError && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-md border border-danger/25 bg-danger-soft px-4 py-3 text-sm text-danger-ink"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      {unconfirmedEmail && (
        <div
          role="status"
          className="mt-5 rounded-md border border-warning/30 bg-warning-soft px-4 py-3.5 text-sm text-warning-ink"
        >
          <p className="flex items-start gap-2.5">
            <MailCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              We still need to verify <span className="font-semibold">{unconfirmedEmail}</span>.
              Check your inbox for the confirmation link.
            </span>
          </p>
          <Button variant="secondary" size="sm" className="mt-3" loading={resending} onClick={() => void onResend()}>
            Resend confirmation email
          </Button>
        </div>
      )}

      <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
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

        <Field id="password" label="Password" error={errors.password?.message}>
          {(aria) => (
            <PasswordInput
              id="password"
              autoComplete="current-password"
              placeholder="Your password"
              invalid={Boolean(errors.password)}
              {...aria}
              {...register('password')}
            />
          )}
        </Field>

        <div className="flex justify-end">
          <Link
            to="/auth/forgot-password"
            className="rounded-sm text-sm font-medium text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-teal"
          >
            Forgot password?
          </Link>
        </div>

        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          Sign in
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-muted">
        New to Baantna?{' '}
        <Link
          to={authHref('/auth/signup', next)}
          className="rounded-sm font-semibold text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-teal"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}
