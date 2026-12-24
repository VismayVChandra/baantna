import { Check } from 'lucide-react';
import { Suspense } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { Logo } from '../../components/ui/Logo';
import { Spinner } from '../../components/ui/Spinner';
import { ThemeToggle } from '../../components/ui/ThemeToggle';

const HIGHLIGHTS = [
  'Split bills five ways — equal, custom, percentage, shares or itemized.',
  'Settle up only when the receiver confirms the money arrived.',
  'Redirect impulse buys toward the goals you actually care about.',
];

export default function AuthLayout() {
  return (
    <div className="min-h-dvh bg-bg text-ink lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
      <a
        href="#auth-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-pop focus:outline-2 focus:outline-teal"
      >
        Skip to content
      </a>

      <div className="flex min-h-dvh flex-col px-4 py-5 sm:px-8 lg:px-12">
        <header className="flex items-center justify-between gap-3">
          <Link
            to="/"
            aria-label="Baantna home"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
          >
            <Logo />
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <Link
              to="/"
              className="hidden rounded-md px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-teal sm:inline-flex"
            >
              Back to home
            </Link>
          </div>
        </header>

        <main id="auth-main" className="flex flex-1 items-center justify-center py-10">
          <div className="animate-rise w-full max-w-md">
            <Suspense
              fallback={
                <div className="flex justify-center py-20">
                  <Spinner label="Loading…" />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </main>

        <footer className="text-center text-xs text-ink-muted lg:text-left">
          © {new Date().getFullYear()} Baantna · Manage your money. Share your expenses. Spend with
          purpose.
        </footer>
      </div>

      <aside className="relative hidden overflow-hidden bg-ink p-12 text-bg lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-primary opacity-30 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 h-80 w-80 rounded-full bg-teal opacity-25 blur-3xl"
        />
        <p className="relative text-xs font-semibold uppercase tracking-[0.18em] text-bg/60">
          The Baantna way
        </p>
        <div className="relative">
          <p className="font-display text-3xl font-bold leading-tight xl:text-4xl">
            &ldquo;Every shared rupee splits into what you consumed and what you&apos;re owed.&rdquo;
          </p>
          <ul className="mt-9 space-y-4">
            {HIGHLIGHTS.map((item) => (
              <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-bg/85">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink">
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-bg/60">
          Integer paise. Double-entry ledger. No funny business.
        </p>
      </aside>
    </div>
  );
}
