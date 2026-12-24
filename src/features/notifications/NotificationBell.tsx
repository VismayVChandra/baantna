import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/auth-context';
import { cn } from '../../lib/utils';
import { useUnreadCount } from './queries';

export function NotificationBell({ className }: { className?: string }) {
  const { user } = useAuth();
  const { data: unread = 0 } = useUnreadCount(user?.id);
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';

  return (
    <Link
      to="/app/notifications"
      aria-label={label}
      title={label}
      className={cn(
        'relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal',
        className,
      )}
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {unread > 0 && (
        <span
          aria-hidden="true"
          className="tnum absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary-strong px-1 text-[10px] font-bold leading-none text-primary-ink ring-2 ring-bg"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </Link>
  );
}
