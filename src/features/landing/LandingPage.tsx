import {
  ArrowRight,
  Check,
  PiggyBank,
  Scale,
  ShieldCheck,
  Target,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { Avatar } from '../../components/ui/Avatar';
import { Logo } from '../../components/ui/Logo';
import { ThemeToggle } from '../../components/ui/ThemeToggle';
import { buttonVariants } from '../../components/ui/button-variants';
import { useDocumentTitle } from '../../lib/useDocumentTitle';

const HERO_PEOPLE = [
  { name: 'Aarav Mehta', seed: 'u-aarav' },
  { name: 'Riya Sharma', seed: 'u-riya' },
  { name: 'Kabir Nair', seed: 'u-kabir' },
  { name: 'Meera Iyer', seed: 'u-meera' },
];

interface Pillar {
  id: string;
  icon: LucideIcon;
  tile: string;
  title: string;
  body: string;
  points: string[];
}

const PILLARS: Pillar[] = [
  {
    id: 'money',
    icon: Wallet,
    tile: 'bg-primary-soft text-primary-strong',
    title: 'My Money',
    body: 'Know what you actually have and where it went. Your available balance, income and spending live beside the shares you owe from shared bills.',
    points: [
      'Available balance kept separate from money tucked into goals',
      'Personal spending includes your share of shared bills — before settlement',
      'Refunds that make you whole, never counted as income',
    ],
  },
  {
    id: 'spaces',
    icon: Users,
    tile: 'bg-teal-soft text-link',
    title: 'Shared Spaces',
    body: 'Trips, roommates, dinners. Add a bill in seconds, split it fairly, and settle up without the awkward nudging.',
    points: [
      'Equal, custom, percentage, shares or itemized splits with tax and tips',
      'Multiple payers welcome — who paid what is recorded exactly',
      "Balances derived from double-entry postings; settlements wait for the receiver's yes",
    ],
  },
  {
    id: 'goals',
    icon: PiggyBank,
    tile: 'bg-warning-soft text-warning-ink',
    title: 'Spend With Purpose',
    body: "Give your goals a fighting chance. Put money aside, pause before impulse buys, and send the difference to what you're saving for.",
    points: [
      'Savings goals with progress you can watch grow',
      'Wishlist items with a cooling-off pause — ready to decide, never nagged',
      'Spend With Purpose: buy it, redirect part or all, or simply skip it',
    ],
  },
];

const PRINCIPLES: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: Scale,
    title: 'Every balance is derived, never guessed',
    body: 'Balances come from immutable double-entry postings. Editing an expense writes a reversal and re-posts it — nothing is quietly overwritten.',
  },
  {
    icon: ShieldCheck,
    title: 'Paise-exact, always',
    body: 'Money is stored as whole paise in integers. Shares always add up to the total, and leftover paise go to a fixed, fair rule.',
  },
  {
    icon: PiggyBank,
    title: 'Calm by default',
    body: 'No shame, no streak loss, no leaderboards. Challenges and insights are opt-in and can be ignored completely.',
  },
];

const STEPS: { number: string; title: string; body: string }[] = [
  {
    number: '01',
    title: 'Start with money you have',
    body: "Set what's in your wallet today. It becomes your opening balance — income, expenses and refunds keep it honest from there.",
  },
  {
    number: '02',
    title: 'Share life with your people',
    body: 'Create a space, pass around the invite code, and log the first bill. Baantna works out who paid, who consumed, and who owes whom.',
  },
  {
    number: '03',
    title: 'Settle calmly, then save',
    body: 'Record a payment, and the receiver confirms it. Balances update. Then send what is left toward the things you actually want.',
  },
];

const SECTION_LINKS = [
  { href: '#money', label: 'My Money' },
  { href: '#spaces', label: 'Shared Spaces' },
  { href: '#goals', label: 'Goals' },
  { href: '#how', label: 'How it works' },
];

export default function LandingPage() {
  useDocumentTitle();
  const { user, authLoading } = useAuth();

  // Signed-in visitors go straight to the app.
  if (!authLoading && user) return <Navigate to="/app/money" replace />;

  return (
    <div className="min-h-dvh bg-bg text-ink">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-pop focus:outline-2 focus:outline-teal"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-border/70 bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            to="/"
            aria-label="Baantna home"
            className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
          >
            <Logo />
          </Link>
          <nav className="ml-4 hidden items-center gap-1 md:flex" aria-label="Page sections">
            {SECTION_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-full px-3.5 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            <Link
              to="/auth/login"
              className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'hidden sm:inline-flex' })}
            >
              Sign in
            </Link>
            <Link to="/auth/signup" className={buttonVariants({ size: 'sm' })}>
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="bg-dot-grid pointer-events-none absolute inset-0 opacity-70 [mask-image:linear-gradient(to_bottom,black,transparent_88%)]"
          />
          <div className="relative mx-auto grid max-w-6xl gap-12 px-4 pb-16 pt-12 sm:px-6 sm:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-12 lg:px-8 lg:pb-24 lg:pt-24">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-ink-muted shadow-card">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                Personal money + shared tabs, in one place
              </p>
              <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-[56px]">
                Manage your money.
                <br />
                <span className="text-primary-strong">Share</span> your expenses.
                <br />
                Spend with purpose.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
                Baantna keeps your wallet and your group tabs in one honest ledger. Split lunch with
                friends, see what you actually consumed, and pause before the impulse buy — every
                paisa adds up.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link to="/auth/signup" className={buttonVariants({ size: 'lg', className: 'sm:min-w-56' })}>
                  Create your account
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link to="/auth/login" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
                  I already have an account
                </Link>
              </div>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-muted">
                {['Free to start', 'No card needed', 'Lovely on your phone'].map((item) => (
                  <li key={item} className="flex items-center gap-1.5">
                    <Check className="h-4 w-4 text-teal" aria-hidden="true" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <HeroVisual />
          </div>
        </section>

        {/* Pillars */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-24" aria-labelledby="pillars-heading">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-strong">
              One ledger, three views
            </p>
            <h2 id="pillars-heading" className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              Three sides of one money life
            </h2>
            <p className="mt-3 text-base leading-relaxed text-ink-muted sm:text-lg">
              Most apps make you choose between tracking your own spending and splitting bills with
              friends. Baantna keeps both honest.
            </p>
          </div>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {PILLARS.map((pillar) => (
              <article
                key={pillar.id}
                id={pillar.id}
                className="flex scroll-mt-24 flex-col rounded-xl border border-border bg-surface p-6 shadow-card"
              >
                <span className={`flex h-12 w-12 items-center justify-center rounded-lg ${pillar.tile}`}>
                  <pillar.icon className="h-6 w-6" aria-hidden="true" />
                </span>
                <h3 className="mt-5 text-xl font-bold text-ink">{pillar.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{pillar.body}</p>
                <ul className="mt-5 space-y-2.5 text-sm text-ink">
                  {pillar.points.map((point) => (
                    <li key={point} className="flex gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-teal" aria-hidden="true" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* Honest math */}
        <section className="border-y border-border bg-surface-2/60">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-start lg:px-8 lg:py-24">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-strong">
                Why Baantna
              </p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
                Built on honest math
              </h2>
              <p className="mt-3 text-base leading-relaxed text-ink-muted">
                Splitting a bill isn&apos;t just arithmetic — it changes what you can afford next.
                So the numbers underneath have to be right, every single time.
              </p>
              <blockquote className="mt-6 rounded-lg border border-border bg-surface p-5 font-display text-lg font-semibold leading-relaxed text-ink shadow-card">
                &ldquo;Every shared rupee is split into what you consumed and what you&apos;re owed
                — so your personal spending is always true.&rdquo;
              </blockquote>
            </div>
            <ul className="space-y-4">
              {PRINCIPLES.map((principle) => (
                <li
                  key={principle.title}
                  className="flex gap-4 rounded-lg border border-border bg-surface p-5 shadow-card"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-strong">
                    <principle.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-lg font-bold text-ink">{principle.title}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-ink-muted">{principle.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-16 sm:px-6 lg:px-8 lg:py-24" aria-labelledby="how-heading">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-strong">
              How it works
            </p>
            <h2 id="how-heading" className="mt-2 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
              From first chai to the big trip
            </h2>
            <p className="mt-3 text-base leading-relaxed text-ink-muted sm:text-lg">
              Three small habits, one clear picture. Start wherever your money is today.
            </p>
          </div>
          <ol className="mt-10 grid gap-5 md:grid-cols-3">
            {STEPS.map((step) => (
              <li key={step.number} className="rounded-xl border border-border bg-surface p-6 shadow-card">
                <p className="font-display text-4xl font-extrabold tracking-tight text-primary-strong/80">
                  {step.number}
                </p>
                <h3 className="mt-4 text-xl font-bold text-ink">{step.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Closing CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6 lg:px-8 lg:pb-24">
          <div className="relative overflow-hidden rounded-xl bg-ink px-6 py-12 text-center sm:px-12 sm:py-16">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-20 -top-24 h-64 w-64 rounded-full bg-primary opacity-30 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 -right-16 h-64 w-64 rounded-full bg-teal opacity-25 blur-3xl"
            />
            <h2 className="relative text-3xl font-bold tracking-tight text-bg sm:text-4xl">
              Start with your first chai.
            </h2>
            <p className="relative mx-auto mt-3 max-w-xl text-base leading-relaxed text-bg/80">
              Create your account in under a minute. Log a wallet balance, a lunch, a goal — and
              see how calm money can feel.
            </p>
            <div className="relative mt-7 flex flex-col justify-center gap-3 sm:flex-row">
              <Link to="/auth/signup" className={buttonVariants({ size: 'lg' })}>
                Get started free
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                to="/auth/login"
                className="inline-flex h-13 items-center justify-center rounded-md border border-bg/25 px-6 text-base font-semibold text-bg transition-colors hover:bg-bg/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
              >
                Sign in instead
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div>
            <Logo size="sm" />
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-ink-muted">
              Manage your money. Share your expenses. Spend with purpose.
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-muted">
            {SECTION_LINKS.slice(0, 3).map((link) => (
              <a key={link.href} href={link.href} className="transition-colors hover:text-ink">
                {link.label}
              </a>
            ))}
            <Link to="/auth/login" className="transition-colors hover:text-ink">
              Sign in
            </Link>
            <Link to="/auth/signup" className="transition-colors hover:text-ink">
              Create account
            </Link>
          </nav>
        </div>
        <div className="border-t border-border">
          <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-4 py-5 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
            <p>© {new Date().getFullYear()} Baantna. Made for life in India.</p>
            <p>Integer paise. Double-entry ledger. No funny business.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** Decorative, illustrative example cards. Not live data. */
function HeroVisual() {
  return (
    <div aria-hidden="true" className="relative mx-auto w-full max-w-md lg:max-w-none">
      {/* Goal card peeking from behind */}
      <div className="absolute right-0 top-0 z-0 w-60 rounded-lg border border-border bg-surface p-4 shadow-card">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-semibold text-ink">
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary-soft text-primary-strong">
              <Target className="h-4 w-4" />
            </span>
            Headphones
          </span>
          <span className="tnum rounded-full bg-teal-soft px-2 py-0.5 text-[11px] font-semibold text-link">
            75%
          </span>
        </div>
        <p className="tnum mt-3 text-sm text-ink-muted">
          <span className="font-semibold text-ink">₹4,500</span> of ₹6,000
        </p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full w-3/4 rounded-full bg-teal" />
        </div>
      </div>

      {/* Expense ticket */}
      <div className="relative z-10 mt-24 rounded-xl border border-border bg-surface p-5 pb-10 shadow-pop sm:p-6 sm:pb-11">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary-strong">
              Goa Trip · Shared lunch
            </p>
            <h3 className="mt-1 font-display text-xl font-bold text-ink">Lunch at Ravi&apos;s</h3>
          </div>
          <span className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs font-medium text-ink-muted">
            <Users className="h-3.5 w-3.5" />
            4 people
          </span>
        </div>
        <p className="tnum mt-4 font-display text-4xl font-extrabold tracking-tight text-ink">₹1,200</p>
        <p className="mt-1 text-sm text-ink-muted">You paid the full bill</p>
        <div className="my-5 border-t border-dashed border-border" />
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-md bg-surface-2 p-3">
            <dt className="text-xs font-medium text-ink-muted">Your share</dt>
            <dd className="tnum mt-1 text-lg font-bold text-ink">₹300</dd>
          </div>
          <div className="rounded-md bg-success-soft p-3">
            <dt className="text-xs font-medium text-success-ink">You&apos;re owed back</dt>
            <dd className="tnum mt-1 text-lg font-bold text-success-ink">₹900</dd>
          </div>
        </dl>
        <div className="mt-5 flex items-center gap-3">
          <div className="flex -space-x-2">
            {HERO_PEOPLE.map((person) => (
              <Avatar key={person.seed} name={person.name} seed={person.seed} size="sm" className="ring-2 ring-surface" />
            ))}
          </div>
          <p className="text-xs text-ink-muted">Equal split, recorded to the paisa</p>
        </div>
      </div>

      {/* Spend With Purpose mini card */}
      <div className="relative z-20 -mt-5 ml-2 flex w-fit max-w-[calc(100%-0.5rem)] items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 shadow-card sm:ml-4">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-warning-soft text-warning-ink">
          <PiggyBank className="h-5 w-5" />
        </span>
        <div>
          <p className="text-xs font-medium text-ink-muted">Paused an impulse buy</p>
          <p className="text-sm font-semibold text-ink">₹499 redirected to Headphones</p>
        </div>
      </div>

      <p className="mt-5 text-center text-xs text-ink-muted">
        Illustrative example — not real account data.
      </p>
    </div>
  );
}
