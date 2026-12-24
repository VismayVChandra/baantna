import { Link } from 'react-router-dom';
import { useAuth } from '../app/auth-context';
import { Logo } from '../components/ui/Logo';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { buttonVariants } from '../components/ui/button-variants';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  const { user } = useAuth();

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <header className="flex items-center justify-between gap-3 px-4 py-4 sm:px-8">
        <Link
          to="/"
          aria-label="Baantna home"
          className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
        >
          <Logo />
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="max-w-md text-center">
          <p className="font-display text-7xl font-extrabold tracking-tight text-primary-strong">404</p>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-ink">This page took a different turn</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            The link may be old, or the page may have moved. Your money is right where you left it.
          </p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to={user ? '/app/money' : '/'} className={buttonVariants()}>
              {user ? 'Back to My Money' : 'Back to home'}
            </Link>
            {!user && (
              <Link to="/auth/login" className={buttonVariants({ variant: 'secondary' })}>
                Sign in
              </Link>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
