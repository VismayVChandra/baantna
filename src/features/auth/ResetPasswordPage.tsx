import { zodResolver } from '@hookform/resolvers/zod';
import { CircleAlert, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../../app/auth-context';
import { Button } from '../../components/ui/Button';
import { Field } from '../../components/ui/Field';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { Spinner } from '../../components/ui/Spinner';
import { buttonVariants } from '../../components/ui/button-variants';
import { friendlyError } from '../../lib/errors';
import { supabase } from '../../lib/supabase';
import { useDocumentTitle } from '../../lib/useDocumentTitle';
import { resetPasswordSchema, type ResetPasswordValues } from './authSchemas';

export default function ResetPasswordPage() {
  useDocumentTitle('Choose a new password');
  const { user, authLoading } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    if (!supabase) return;
    setFormError(null);
    const { error } = await supabase.auth.updateUser({ password: values.password });
    if (error) {
      setFormError(friendlyError(error));
      return;
    }
    toast.success('Password updated', { description: 'You are signed in with your new password.' });
    navigate('/app/money', { replace: true });
  });

  if (authLoading) {
    return (
      <div className="flex justify-center py-20">
        <Spinner label="Checking your reset link…" />
      </div>
    );
  }

  // No session means the recovery link was already used or has expired.
  if (!user) {
    return (
      <div className="text-center">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
          <KeyRound className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-3xl font-bold tracking-tight text-ink">This reset link has expired</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
          Reset links can only be used once and expire after a short while. Request a fresh one and
          we&apos;ll email it right away.
        </p>
        <div className="mt-7 space-y-3">
          <Link to="/auth/forgot-password" className={buttonVariants({ fullWidth: true })}>
            Request a new link
          </Link>
          <Link to="/auth/login" className={buttonVariants({ variant: 'secondary', fullWidth: true })}>
            Back to sign in
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-3xl font-bold tracking-tight text-ink sm:text-4xl">Choose a new password</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">
        Pick something you haven&apos;t used before. You&apos;ll stay signed in on this device.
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
        <Field
          id="password"
          label="New password"
          error={errors.password?.message}
          hint="At least 8 characters. A short phrase works great."
        >
          {(aria) => (
            <PasswordInput
              id="password"
              autoComplete="new-password"
              placeholder="New password"
              invalid={Boolean(errors.password)}
              {...aria}
              {...register('password')}
            />
          )}
        </Field>

        <Field id="confirmPassword" label="Confirm new password" error={errors.confirmPassword?.message}>
          {(aria) => (
            <PasswordInput
              id="confirmPassword"
              autoComplete="new-password"
              placeholder="Type it once more"
              invalid={Boolean(errors.confirmPassword)}
              {...aria}
              {...register('confirmPassword')}
            />
          )}
        </Field>

        <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
          Update password
        </Button>
      </form>
    </div>
  );
}
