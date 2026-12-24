import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, LogOut, Mail, Save, ShieldCheck } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAuth } from '../../app/auth-context';
import { useSyncedTheme } from '../../app/useSyncedTheme';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/ui/Card';
import { Field } from '../../components/ui/Field';
import { Input, Select } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { ThemeSegmented } from '../../components/ui/ThemeSegmented';
import { friendlyError } from '../../lib/errors';
import { appUrl, supabase } from '../../lib/supabase';
import { cn } from '../../lib/utils';
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_META,
  type NotificationCategory,
  type NotificationPreferenceMap,
  type Profile,
} from '../../types/domain';

const CURRENCY_LABELS: Record<string, string> = {
  INR: 'INR — Indian Rupee (₹)',
  USD: 'USD — US Dollar ($)',
  EUR: 'EUR — Euro (€)',
  GBP: 'GBP — British Pound (£)',
  AED: 'AED — UAE Dirham',
  SGD: 'SGD — Singapore Dollar',
  AUD: 'AUD — Australian Dollar',
  CAD: 'CAD — Canadian Dollar',
  JPY: 'JPY — Japanese Yen',
  CHF: 'CHF — Swiss Franc',
  NPR: 'NPR — Nepalese Rupee',
  LKR: 'LKR — Sri Lankan Rupee',
  BDT: 'BDT — Bangladeshi Taka',
};

const FALLBACK_TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
  'Pacific/Auckland',
  'UTC',
];

function listTimezones(current: string): string[] {
  let zones: string[] = [];
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf;
    if (typeof supported === 'function') zones = supported('timeZone');
  } catch {
    zones = [];
  }
  if (zones.length === 0) zones = FALLBACK_TIMEZONES;
  return current && !zones.includes(current) ? [current, ...zones] : zones;
}

function safeHttps(value: string): string | null {
  const trimmed = value.trim();
  return /^https:\/\/\S+$/.test(trimmed) ? trimmed : null;
}

const profileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1, 'Enter your name')
    .max(80, 'Keep your name to 80 characters or fewer'),
  avatarUrl: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .max(500, 'Keep the link under 500 characters')
      .regex(/^https:\/\/\S+$/, 'Use a full https:// image link'),
  ]),
  currency: z.string().regex(/^[A-Z]{3}$/, 'Pick a 3-letter currency code'),
  timezone: z.string().min(1, 'Pick a timezone').max(64, 'That timezone name is too long'),
});

type ProfileValues = z.infer<typeof profileSchema>;

export default function SettingsPage() {
  const { profile, user } = useAuth();
  if (!profile || !user) return null;
  return <SettingsContent profile={profile} userId={user.id} email={user.email ?? ''} />;
}

function SettingsContent({ profile, userId, email }: { profile: Profile; userId: string; email: string }) {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Your profile, notifications, appearance and account — all in one calm place."
      />
      <div className="max-w-3xl space-y-6">
        <ProfileCard profile={profile} userId={userId} email={email} />
        <NotificationPreferencesCard userId={userId} />
        <ThemeCard />
        <AccountCard email={email} />
        <p className="text-xs leading-relaxed text-ink-muted">
          Baantna v0.1.0 · Amounts are stored as whole paise in a double-entry ledger.
        </p>
      </div>
    </>
  );
}

function ProfileCard({ profile, userId, email }: { profile: Profile; userId: string; email: string }) {
  const { applyProfile } = useAuth();

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      displayName: profile.display_name,
      avatarUrl: profile.avatar_url ?? '',
      currency: profile.currency,
      timezone: profile.timezone,
    },
  });

  const watchedName = useWatch({ control, name: 'displayName' });
  const watchedAvatar = useWatch({ control, name: 'avatarUrl' });
  const previewSrc = safeHttps(watchedAvatar ?? '');

  const currencyCodes = useMemo(() => {
    const codes = Object.keys(CURRENCY_LABELS);
    return codes.includes(profile.currency) ? codes : [profile.currency, ...codes];
  }, [profile.currency]);

  const timezones = useMemo(() => listTimezones(profile.timezone), [profile.timezone]);

  const onSubmit = handleSubmit(async (values) => {
    if (!supabase) return;
    const avatar = values.avatarUrl.trim();
    const { data, error } = await supabase.rpc('update_profile', {
      p_display_name: values.displayName.trim(),
      p_avatar_url: avatar === '' ? null : avatar,
      p_currency: values.currency,
      p_timezone: values.timezone,
    });
    if (error) {
      toast.error(friendlyError(error));
      return;
    }
    const next = data as Profile;
    applyProfile(next);
    reset({
      displayName: next.display_name,
      avatarUrl: next.avatar_url ?? '',
      currency: next.currency,
      timezone: next.timezone,
    });
    toast.success('Profile saved');
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>How you appear to people you share spaces with, and how amounts are shown.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <div className="flex items-center gap-4 rounded-md border border-border bg-surface-2/60 p-4">
            <Avatar
              name={watchedName || profile.display_name}
              src={previewSrc}
              seed={userId}
              size="xl"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{profile.display_name}</p>
              <p className="truncate text-xs text-ink-muted">{email}</p>
              <p className="mt-1 text-xs text-ink-muted">
                Your initials are used whenever there&apos;s no picture.
              </p>
            </div>
          </div>

          <Field id="displayName" label="Display name" error={errors.displayName?.message}>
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

          <Field
            id="avatarUrl"
            label="Avatar image URL"
            optional
            error={errors.avatarUrl?.message}
            hint="Paste a public https:// link to change your picture. Leave blank to keep the current one."
          >
            {(aria) => (
              <Input
                id="avatarUrl"
                type="url"
                inputMode="url"
                autoComplete="photo"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="https://example.com/me.jpg"
                invalid={Boolean(errors.avatarUrl)}
                {...aria}
                {...register('avatarUrl')}
              />
            )}
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="currency"
              label="Currency"
              error={errors.currency?.message}
              hint="Used for new spaces and personal amounts."
            >
              {(aria) => (
                <Select id="currency" invalid={Boolean(errors.currency)} {...aria} {...register('currency')}>
                  {currencyCodes.map((code) => (
                    <option key={code} value={code}>
                      {CURRENCY_LABELS[code] ?? code}
                    </option>
                  ))}
                </Select>
              )}
            </Field>

            <Field id="timezone" label="Timezone" error={errors.timezone?.message} hint="Dates and reminders follow this.">
              {(aria) => (
                <Select id="timezone" invalid={Boolean(errors.timezone)} {...aria} {...register('timezone')}>
                  {timezones.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <div className="flex flex-col-reverse items-stretch gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-ink-muted" aria-live="polite">
              {isDirty ? 'You have unsaved changes.' : 'Everything is up to date.'}
            </p>
            <Button type="submit" loading={isSubmitting} disabled={!isDirty} className="sm:min-w-40">
              {!isSubmitting && <Save className="h-4 w-4" aria-hidden="true" />}
              Save changes
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function NotificationPreferencesCard({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const prefsKey = useMemo(() => ['notification-preferences', userId] as const, [userId]);

  const prefsQuery = useQuery({
    queryKey: prefsKey,
    queryFn: async (): Promise<NotificationPreferenceMap> => {
      if (!supabase) throw new Error('supabase_not_configured');
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('category, in_app')
        .eq('user_id', userId);
      if (error) throw error;
      const map = Object.fromEntries(NOTIFICATION_CATEGORIES.map((c) => [c, true])) as NotificationPreferenceMap;
      for (const row of (data ?? []) as { category: string; in_app: boolean }[]) {
        if ((NOTIFICATION_CATEGORIES as readonly string[]).includes(row.category)) {
          map[row.category as NotificationCategory] = row.in_app;
        }
      }
      return map;
    },
  });

  const prefsMutation = useMutation({
    mutationFn: async ({ category, value }: { category: NotificationCategory; value: boolean }) => {
      if (!supabase) throw new Error('supabase_not_configured');
      const { data, error } = await supabase.rpc('set_notification_preferences', {
        p_prefs: { [category]: value },
      });
      if (error) throw error;
      return data as Record<string, boolean>;
    },
    onMutate: async ({ category, value }) => {
      await queryClient.cancelQueries({ queryKey: prefsKey });
      const previous = queryClient.getQueryData<NotificationPreferenceMap>(prefsKey);
      if (previous) {
        queryClient.setQueryData<NotificationPreferenceMap>(prefsKey, { ...previous, [category]: value });
      }
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(prefsKey, ctx.previous);
      toast.error(friendlyError(err));
    },
    onSuccess: (stored) => {
      const next = Object.fromEntries(
        NOTIFICATION_CATEGORIES.map((c) => [c, stored?.[c] ?? true]),
      ) as NotificationPreferenceMap;
      queryClient.setQueryData(prefsKey, next);
    },
  });

  const prefs = prefsQuery.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          Choose what shows up in your Baantna inbox. Switch off anything you&apos;d rather not hear about.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {prefsQuery.isLoading ? (
          <div className="space-y-4" aria-hidden="true">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex items-start justify-between gap-4">
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-full max-w-xs" />
                </div>
                <Skeleton className="h-7 w-12 rounded-full" />
              </div>
            ))}
          </div>
        ) : prefsQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-3 rounded-md border border-danger/25 bg-danger-soft px-4 py-3.5 text-sm text-danger-ink sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2.5">
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {friendlyError(prefsQuery.error)}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void prefsQuery.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {NOTIFICATION_CATEGORIES.map((category) => {
              const meta = NOTIFICATION_CATEGORY_META[category];
              const checked = prefs ? prefs[category] : true;
              const pending = prefsMutation.isPending && prefsMutation.variables?.category === category;
              return (
                <PreferenceRow
                  key={category}
                  label={meta.label}
                  description={meta.description}
                  checked={checked}
                  disabled={pending}
                  onToggle={(value) => prefsMutation.mutate({ category, value })}
                />
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PreferenceRow({
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <li className="flex items-start justify-between gap-4 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <label htmlFor={id} className="cursor-pointer text-[15px] font-medium text-ink">
          {label}
        </label>
        <p id={`${id}-desc`} className="mt-0.5 text-sm leading-relaxed text-ink-muted">
          {description}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-desc`}
        disabled={disabled}
        onClick={() => onToggle(!checked)}
        className={cn(
          'relative mt-0.5 inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-60',
          checked ? 'border-teal bg-teal' : 'border-border bg-surface-2',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-5 w-5 rounded-full bg-surface shadow-card transition-transform',
            checked ? 'translate-x-6' : 'translate-x-1',
          )}
        />
      </button>
    </li>
  );
}

function ThemeCard() {
  const { preference, resolved, setPreference } = useSyncedTheme();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Appearance</CardTitle>
        <CardDescription>
          System follows your device setting. Right now you&apos;re seeing the {resolved} theme.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ThemeSegmented value={preference} onChange={setPreference} />
      </CardContent>
    </Card>
  );
}

function AccountCard({ email }: { email: string }) {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [sendingReset, setSendingReset] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handlePasswordReset = async () => {
    if (!supabase) return;
    setSendingReset(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${appUrl()}/auth/reset-password`,
    });
    setSendingReset(false);
    if (error) {
      toast.error(friendlyError(error));
      return;
    }
    toast.success('Reset link sent', { description: `Check ${email} for the link.` });
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      toast.success('Signed out. See you soon!');
      navigate('/', { replace: true });
    } catch (err) {
      setSigningOut(false);
      toast.error(friendlyError(err));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Account</CardTitle>
        <CardDescription>Your sign-in details and the session on this device.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface-2/60 px-4 py-3">
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Email</p>
            <p className="truncate text-sm font-semibold text-ink">{email}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-success-ink">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Signed in
          </span>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button variant="secondary" loading={sendingReset} onClick={() => void handlePasswordReset()}>
            {!sendingReset && <Mail className="h-4 w-4" aria-hidden="true" />}
            Email me a password reset link
          </Button>
          <Button variant="danger" loading={signingOut} onClick={() => void handleSignOut()}>
            {!signingOut && <LogOut className="h-4 w-4" aria-hidden="true" />}
            Sign out
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
