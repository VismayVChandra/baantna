import { ArrowDownLeft, LogOut, Plus, Receipt, Users, PiggyBank } from 'lucide-react';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar } from '../components/ui/Avatar';
import { Logo } from '../components/ui/Logo';
import { Sheet } from '../components/ui/Sheet';
import { Skeleton } from '../components/ui/Skeleton';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { useNotificationsRealtime, useUnreadCount } from '../features/notifications/queries';
import { friendlyError } from '../lib/errors';
import { cn } from '../lib/utils';
import { useAuth } from './auth-context';
import { ALL_NAV, PRIMARY_NAV, SECONDARY_NAV, type NavItem } from './nav';

const QUICK_ACTIONS = [
  {
    label: 'Add personal expense',
    hint: 'A chai, a cab, a bill — from your wallet',
    area: 'My Money',
    icon: Receipt,
    tile: 'bg-primary-soft text-primary-strong',
  },
  {
    label: 'Add income',
    hint: 'Salary, pocket money or money received',
    area: 'My Money',
    icon: ArrowDownLeft,
    tile: 'bg-success-soft text-success-ink',
  },
  {
    label: 'Add shared expense',
    hint: 'Split a bill with a space',
    area: 'Shared Spaces',
    icon: Users,
    tile: 'bg-teal-soft text-link',
  },
  {
    label: 'Put money in a goal',
    hint: 'Move part of your balance toward a goal',
    area: 'Goals',
    icon: PiggyBank,
    tile: 'bg-warning-soft text-warning-ink',
  },
];

const SKIP_LINK =
  'sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-pop focus:outline-2 focus:outline-teal';

/** Protected application shell: desktop sidebar, mobile header + bottom tabs, quick-add sheet. */
export default function AppShell() {
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const isFirstRender = useRef(true);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const closeQuickAdd = useCallback(() => setQuickAddOpen(false), []);
  const { user } = useAuth();
  useNotificationsRealtime(user?.id);

  // Move focus to the content and announce the new screen after client-side navigation.
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [location.pathname]);

  const currentSection = ALL_NAV.find(
    (item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`),
  );

  const handleQuickAction = (label: string, area: string) => {
    closeQuickAdd();
    toast.info(`${label} is coming next`, {
      description: `${area} screens arrive in the next phase — the ledger behind them is already live.`,
    });
  };

  return (
    <div className="min-h-dvh bg-bg text-ink">
      <a href="#main" className={SKIP_LINK}>
        Skip to content
      </a>

      <Sidebar />

      <div className="lg:pl-[268px]">
        <MobileHeader />
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto w-full max-w-[1120px] px-4 pb-28 pt-6 outline-none sm:px-6 lg:px-10 lg:pb-16 lg:pt-10"
        >
          <div aria-live="polite" className="sr-only">
            {currentSection ? `${currentSection.label} page` : ''}
          </div>
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <BottomNav onAdd={() => setQuickAddOpen(true)} />

      <QuickAddSheet
        open={quickAddOpen}
        onClose={closeQuickAdd}
        onPick={handleQuickAction}
      />
    </div>
  );
}

function PageSkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading page…
      </span>
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-3 h-9 w-56" />
      <Skeleton className="mt-3 h-4 w-full max-w-md" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-44 rounded-lg" />
        <Skeleton className="h-44 rounded-lg" />
      </div>
    </div>
  );
}

function sidebarLinkClass({ isActive }: { isActive: boolean }): string {
  return cn(
    'flex h-11 items-center gap-3 rounded-md px-3 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
    isActive
      ? 'bg-primary-soft text-primary-strong'
      : 'text-ink-muted hover:bg-surface-2 hover:text-ink',
  );
}

function Sidebar() {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);
  const { data: unread = 0 } = useUnreadCount(user?.id);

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
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[268px] flex-col border-r border-border bg-surface lg:flex">
      <div className="px-5 pb-2 pt-6">
        <Link
          to="/app/money"
          aria-label="Baantna home"
          className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
        >
          <Logo />
        </Link>
      </div>

      <nav aria-label="Primary" className="flex-1 overflow-y-auto px-3 py-4">
        <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
          Your money
        </p>
        <ul className="space-y-1">
          {PRIMARY_NAV.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className={sidebarLinkClass}>
                <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>

        <p className="mt-6 px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-muted">
          Account
        </p>
        <ul className="space-y-1">
          {SECONDARY_NAV.map((item) => (
            <li key={item.to}>
              <NavLink to={item.to} className={sidebarLinkClass}>
                <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="flex-1">{item.label}</span>
                {item.to === '/app/notifications' && unread > 0 && (
                  <span className="tnum rounded-full bg-primary-strong px-2 py-0.5 text-[11px] font-bold leading-none text-primary-ink">
                    {unread > 99 ? '99+' : unread}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-border p-4">
        <div className="flex items-center gap-3">
          <Avatar name={profile?.display_name} src={profile?.avatar_url} seed={user?.id} size="md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{profile?.display_name}</p>
            <p className="truncate text-xs text-ink-muted">{user?.email}</p>
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <Link
            to="/app/settings"
            className="rounded-md px-1 py-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
          >
            Manage account
          </Link>
          <div className="flex items-center gap-0.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

function MobileHeader() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-bg/90 px-4 backdrop-blur lg:hidden">
      <Link
        to="/app/money"
        aria-label="Baantna home"
        className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
      >
        <Logo size="sm" />
      </Link>
      <div className="ml-auto flex items-center gap-0.5">
        <NotificationBell />
        <ThemeToggle />
      </div>
    </header>
  );
}

function BottomTab({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      className={({ isActive }) =>
        cn(
          'flex h-full min-w-0 flex-col items-center justify-center gap-1 rounded-md px-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal',
          isActive ? 'text-primary-strong' : 'text-ink-muted hover:text-ink',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'flex h-7 w-12 items-center justify-center rounded-full transition-colors',
              isActive && 'bg-primary-soft',
            )}
          >
            <item.icon className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="max-w-full truncate">{item.shortLabel ?? item.label}</span>
        </>
      )}
    </NavLink>
  );
}

function BottomNav({ onAdd }: { onAdd: () => void }) {
  return (
    <nav
      aria-label="Primary"
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 backdrop-blur lg:hidden"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-stretch px-1">
        <BottomTab item={PRIMARY_NAV[0]!} />
        <BottomTab item={PRIMARY_NAV[1]!} />
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onAdd}
            aria-label="Add a transaction"
            className="-mt-7 flex h-14 w-14 items-center justify-center rounded-full bg-primary-strong text-primary-ink shadow-pop transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
          >
            <Plus className="h-7 w-7" aria-hidden="true" />
          </button>
        </div>
        <BottomTab item={PRIMARY_NAV[2]!} />
        <BottomTab item={SECONDARY_NAV[1]!} />
      </div>
    </nav>
  );
}

function QuickAddSheet({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (label: string, area: string) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add something"
      description="What would you like to record?"
    >
      <ul className="mt-1 space-y-2">
        {QUICK_ACTIONS.map((action) => (
          <li key={action.label}>
            <button
              type="button"
              onClick={() => onPick(action.label, action.area)}
              className="flex w-full items-center gap-3.5 rounded-md border border-border bg-surface-2/60 px-4 py-3.5 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-teal"
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${action.tile}`}>
                <action.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-ink">{action.label}</span>
                <span className="block text-xs text-ink-muted">{action.hint}</span>
              </span>
              <span className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-muted ring-1 ring-border">
                Soon
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs leading-relaxed text-ink-muted">
        The ledger behind these buttons is already live and tested. These entry screens arrive in
        the next phase.
      </p>
    </Sheet>
  );
}
