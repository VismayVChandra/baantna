import { Check, Database, KeyRound, PlugZap } from 'lucide-react';
import { Logo } from '../components/ui/Logo';
import { ThemeToggle } from '../components/ui/ThemeToggle';

const STEPS = [
  {
    icon: Database,
    title: 'Create a Supabase project',
    body: 'Any free project works. Note the Project URL and the anon (publishable) key from Project Settings → API.',
  },
  {
    icon: PlugZap,
    title: 'Apply the migrations',
    body: 'Run every SQL file in supabase/migrations in name order — via the Supabase CLI (supabase db push) or the SQL editor.',
  },
  {
    icon: KeyRound,
    title: 'Add your environment variables',
    body: 'Copy .env.example to .env.local, fill in the two values below, then restart npm run dev.',
  },
];

const ENV_SNIPPET = `VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-or-publishable-key>
VITE_APP_URL=http://localhost:5173`;

/** Shown instead of the app when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are missing. */
export default function ConfigMissingScreen() {
  return (
    <div className="relative min-h-dvh overflow-hidden bg-bg text-ink">
      <div
        aria-hidden="true"
        className="bg-dot-grid pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_90%)]"
      />
      <header className="relative flex items-center justify-between px-4 py-4 sm:px-8">
        <Logo />
        <ThemeToggle />
      </header>

      <main className="relative mx-auto max-w-2xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
        <p className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink-muted shadow-card">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
          Almost there
        </p>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Connect Baantna to your Supabase project
        </h1>
        <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-muted">
          The app is running, but the backend isn&apos;t configured in this build yet. Three quick
          steps and your ledger comes alive.
        </p>

        <ol className="mt-8 space-y-4">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="flex gap-4 rounded-lg border border-border bg-surface p-5 shadow-card"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
                <step.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
                  Step {index + 1}
                </p>
                <h2 className="mt-0.5 text-lg font-bold text-ink">{step.title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-6 overflow-hidden rounded-lg border border-border bg-surface shadow-card">
          <div className="flex items-center justify-between border-b border-border bg-surface-2 px-4 py-2.5">
            <p className="text-xs font-semibold text-ink-muted">.env.local</p>
            <span className="text-[11px] text-ink-muted">restart the dev server after saving</span>
          </div>
          <pre className="overflow-x-auto px-4 py-4 text-left text-[13px] leading-relaxed text-ink">
            <code>{ENV_SNIPPET}</code>
          </pre>
        </div>

        <div className="mt-6 rounded-md border border-border bg-surface-2/60 px-4 py-3.5">
          <p className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-muted">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
            <span>
              The anon key is safe in a browser build — row-level security protects every row. Never
              put a <code className="rounded bg-surface px-1 py-0.5 text-xs text-ink">service_role</code>{' '}
              key in any <code className="rounded bg-surface px-1 py-0.5 text-xs text-ink">VITE_*</code>{' '}
              variable.
            </span>
          </p>
        </div>

        <p className="mt-6 text-sm text-ink-muted">
          Also set your Site URL and redirect URLs in Supabase Auth → URL Configuration to{' '}
          <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-ink">/auth/callback</code> and{' '}
          <code className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-ink">/auth/reset-password</code>.
        </p>
      </main>
    </div>
  );
}
