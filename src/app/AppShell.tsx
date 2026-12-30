import {
  ArrowDownLeft,
  ArrowLeft,
  ChevronRight,
  LogOut,
  PiggyBank,
  Plus,
  Receipt,
  Users,
} from 'lucide-react';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Logo } from '../components/ui/Logo';
import { Sheet } from '../components/ui/Sheet';
import { Skeleton } from '../components/ui/Skeleton';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { useGoals } from '../features/goals/queries';
import { toPaise } from '../features/money/format';
import { NotificationBell } from '../features/notifications/NotificationBell';
import { useNotificationsRealtime, useUnreadCount } from '../features/notifications/queries';
import { useSpaces } from '../features/spaces/queries';
import { friendlyError } from '../lib/errors';
import { formatPaise } from '../lib/finance/money';
import { cn } from '../lib/utils';
import { useAuth } from './auth-context';
import { ALL_NAV, PRIMARY_NAV, SECONDARY_NAV, type NavItem } from './nav';
import { OfflineStatusBanner } from './OfflineStatusBanner';

type QuickActionKey = 'personal-expense' | 'income' | 'shared-expense' | 'goal';
type QuickAddMode = 'menu' | 'spaces' | 'goals';

const QUICK_ACTIONS: Array<{
  key: QuickActionKey;
  label: string;
  hint: string;
  icon: typeof Receipt;
  tile: string;
}> = [
  {
    key: 'personal-expense',
    label: 'Add personal expense',
    hint: 'A chai, a cab, a bill — from your wallet',
    icon: Receipt,
    tile: 'bg-primary-soft text-primary-strong',
  },
  {
    key: 'income',
    label: 'Add income',
    hint: 'Salary, pocket money or money received',
    icon: ArrowDownLeft,
    tile: 'bg-success-soft text-success-ink',
  },
  {
    key: 'shared-expense',
    label: 'Add shared expense',
    hint: 'Split a bill with a space',
    icon: Users,
    tile: 'bg-teal-soft text-link',
  },
  {
    key: 'goal',
    label: 'Put money in a goal',
    hint: 'Move part of your balance toward a goal',
    icon: PiggyBank,
    tile: 'bg-warning-soft text-warning-ink',
  },
];

const SKIP_LINK =
  'sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-pop focus:outline-2 focus:outline-teal';

/** Protected application shell: desktop sidebar, mobile header + bottom tabs, quick-add sheet. */
export default function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);
  const isFirstRender = useRef(true);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddMode, setQuickAddMode] = useState<QuickAddMode>('menu');
  const closeQuickAdd = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddMode('menu');
  }, []);
  const openQuickAdd = useCallback(() => {
    setQuickAddMode('menu');
    setQuickAddOpen(true);
  }, []);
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

  const handleQuickAction = (key: QuickActionKey) => {
    if (key === 'personal-expense') {
      closeQuickAdd();
      navigate('/app/money/transactions/new?type=expense');
      return;
    }
    if (key === 'income') {
      closeQuickAdd();
      navigate('/app/money/transactions/new?type=income');
      return;
    }
    if (key === 'shared-expense') {
      setQuickAddMode('spaces');
      return;
    }
    setQuickAddMode('goals');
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
          <OfflineStatusBanner />
          <Suspense fallback={<PageSkeleton />}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <BottomNav onAdd={openQuickAdd} />

      <QuickAddSheet
        open={quickAddOpen}
        mode={quickAddMode}
        onModeChange={setQuickAddMode}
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

const QUICK_SHEET_META: Record<QuickAddMode, { title: string; description: string }> = {
  menu: {
    title: 'Add something',
    description: 'What would you like to record?',
  },
  spaces: {
    title: 'Choose a space',
    description: 'Pick the shared space this expense belongs to.',
  },
  goals: {
    title: 'Choose a goal',
    description: 'Pick a goal to move money into from your available balance.',
  },
};

const PICKER_ITEM_CLASS =
  'flex w-full items-center gap-3.5 rounded-md border border-border bg-surface-2/60 px-3.5 py-3 text-left transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-teal';

function QuickAddSheet({
  open,
  mode,
  onModeChange,
  onClose,
  onPick,
}: {
  open: boolean;
  mode: QuickAddMode;
  onModeChange: (mode: QuickAddMode) => void;
  onClose: () => void;
  onPick: (key: QuickActionKey) => void;
}) {
  const meta = QUICK_SHEET_META[mode];

  return (
    <Sheet open={open} onClose={onClose} title={meta.title} description={meta.description}>
      {mode === 'menu' ? (
        <>
          <ul className="mt-1 space-y-2">
            {QUICK_ACTIONS.map((action) => (
              <li key={action.key}>
                <button
                  type="button"
                  onClick={() => onPick(action.key)}
                  className={PICKER_ITEM_CLASS}
                >
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md ${action.tile}`}
                  >
                    <action.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-ink">
                      {action.label}
                    </span>
                    <span className="block text-xs text-ink-muted">{action.hint}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs leading-relaxed text-ink-muted">
            Personal entries go straight into your ledger. Shared expenses split across the space
            you pick, and goal contributions stay yours.
          </p>
        </>
      ) : (
        <>
          <button
            type="button"
            autoFocus
            onClick={() => onModeChange('menu')}
            className="-ml-1.5 mb-3 inline-flex h-10 items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-teal"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back
          </button>
          {mode === 'spaces' ? <SpacePicker onClose={onClose} /> : <GoalPicker onClose={onClose} />}
        </>
      )}
    </Sheet>
  );
}

function PickerSkeleton() {
  return (
    <div aria-hidden="true">
      <span role="status" className="sr-only">
        Loading options…
      </span>
      <div className="space-y-2">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-16 rounded-md" />
        ))}
      </div>
    </div>
  );
}

function PickerMessage({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="rounded-md border border-dashed border-border bg-surface-2/40 px-4 py-5 text-center">
      <p className="text-sm leading-relaxed text-ink-muted">{message}</p>
      <Button variant="secondary" size="sm" className="mt-3" onClick={onAction}>
        {actionLabel}
      </Button>
    </div>
  );
}

/** Picks one of the user's active shared spaces and opens its add-expense screen. */
function SpacePicker({ onClose }: { onClose: () => void }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const spacesQuery = useSpaces(user?.id);
  const spaces = (spacesQuery.data ?? []).filter((item) => item.space.status === 'active');

  if (spacesQuery.isLoading) return <PickerSkeleton />;

  if (spacesQuery.isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-md border border-danger/25 bg-danger-soft px-4 py-5 text-center"
      >
        <p className="text-sm text-danger-ink">{friendlyError(spacesQuery.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => void spacesQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  if (spaces.length === 0) {
    return (
      <PickerMessage
        message="No active shared spaces yet. Create one to split bills with friends, a flat or a trip."
        actionLabel="Create a space"
        onAction={() => {
          onClose();
          navigate('/app/spaces/new');
        }}
      />
    );
  }

  return (
    <ul className="space-y-2">
      {spaces.map((item) => {
        const count = item.summary?.active_member_count ?? 0;
        return (
          <li key={item.space.id}>
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(`/app/spaces/${item.space.id}/expenses/new`);
              }}
              className={PICKER_ITEM_CLASS}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-teal-soft text-link">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-ink">
                  {item.space.name}
                </span>
                <span className="block truncate text-xs text-ink-muted">
                  {item.space.currency}
                  {count > 0 ? ` · ${count} ${count === 1 ? 'member' : 'members'}` : ''}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Picks an active goal and opens its detail page with the contribute sheet. */
function GoalPicker({ onClose }: { onClose: () => void }) {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const currency = profile?.currency ?? 'INR';
  const goalsQuery = useGoals(user?.id, currency);
  const goals = (goalsQuery.data ?? []).filter((item) => item.goal.status === 'active');

  if (goalsQuery.isLoading) return <PickerSkeleton />;

  if (goalsQuery.isError) {
    return (
      <div
        role="alert"
        className="flex flex-col items-center gap-3 rounded-md border border-danger/25 bg-danger-soft px-4 py-5 text-center"
      >
        <p className="text-sm text-danger-ink">{friendlyError(goalsQuery.error)}</p>
        <Button variant="secondary" size="sm" onClick={() => void goalsQuery.refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  if (goals.length === 0) {
    return (
      <PickerMessage
        message="No active goals to add to yet. Create a goal first, then move money into it from your available balance."
        actionLabel="Create a goal"
        onAction={() => {
          onClose();
          navigate('/app/goals/new');
        }}
      />
    );
  }

  return (
    <>
      <ul className="space-y-2">
        {goals.map((item) => (
          <li key={item.goal.id}>
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(`/app/goals/${item.goal.id}?contribute=1`);
              }}
              className={PICKER_ITEM_CLASS}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-warning-soft text-warning-ink">
                <PiggyBank className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold text-ink">
                  {item.goal.name}
                </span>
                <span className="block truncate text-xs text-ink-muted">
                  {formatPaise(item.balancePaise, { currency })} of{' '}
                  {formatPaise(toPaise(item.goal.target_paise), { currency })} saved
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <Button
        variant="secondary"
        fullWidth
        className="mt-3"
        onClick={() => {
          onClose();
          navigate('/app/goals/new');
        }}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        New goal
      </Button>
    </>
  );
}
