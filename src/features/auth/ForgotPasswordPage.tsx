import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, CircleAlert, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { Input } from '../../components/ui/Input';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { appUrl, supabase } from '../../lib/supabase';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { forgotPasswordSchema, type ForgotPasswordValues } from './authSchemas';
import { authHref, safeNext } from './next';

export default function ForgotPasswordPage() {
  useDocumentTitle('Reset your password');
  const [searchParams] = useSearchParams();
  const next = safeNext(searchParams.get('next'));

  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (!supabase) return;
    setFormError(null);
    const email = values.email.trim();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${appUrl()}/auth/reset-password`,
    });
    if (error) {
      setFormError(friendlyError(error));
      return;
    }
    setSentTo(email);
  });

  const onResend = async () => {
    if (!supabase || !sentTo) return;
    setResending(true);
    const { error } = await supabase.auth.resetPasswordForEmail(sentTo, {
      redirectTo: `${appUrl()}/auth/reset-password`,
    });
    setResending(false);
    if (error) {
      toast.error(friendlyError(error));
      return;
    }
    toast.success('Reset link sent again', { description: `Check ${sentTo} for the email.` });
  };

  if (sentTo) {
    return (
      <div className="text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-teal-soft text-link">
          <MailCheck className="h-8 w-8" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-3xl font-bold tracking-tight text-ink">Check your inbox</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
          If an account exists for <span className="font-semibold text-ink">{sentTo}</span>, we
          just sent a link to reset your password. It can take a minute to arrive and expires after
          a short while.
        </p>
        <div className="mt-7 space-y-3">
          <Button variant="secondary" fullWidth loading={resending} onClick={() => void onResend()}>
            Resend reset link
          </Button>
          <Link to={authHref('/auth/login', next)} className={buttonVariants({ fullWidth: true })}>
            Back to sign in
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
      <Link
        to={authHref('/auth/login', next)}
        className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to sign in
      </Link>

      <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">Forgot your password?</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">
        Enter the email you signed up with and we&apos;ll send you a secure link to choose a new
        password.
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

        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          Send reset link
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ink-muted">
        Remembered it?{' '}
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
