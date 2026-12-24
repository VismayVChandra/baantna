import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import { Logo } from '../components/ui/Logo';
import { buttonVariants } from '../components/ui/button-variants';
import { useDocumentTitle } from '../lib/useDocumentTitle';

/** Router-level error boundary (thrown loaders/renders outside the React error boundary). */
export default function RouteErrorPage() {
  useDocumentTitle('Something went wrong');
  const error = useRouteError();
  const notFound = isRouteErrorResponse(error) && error.status === 404;

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-ink">
      <header className="px-4 py-4 sm:px-8">
        <Link
          to="/"
          aria-label="Baantna home"
          className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal"
        >
          <Logo />
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <div className="max-w-md text-center">
          <p className="font-display text-6xl font-extrabold tracking-tight text-primary-strong">
            {notFound ? '404' : 'Oops'}
          </p>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {notFound ? 'This page took a different turn' : 'Something went sideways'}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-muted">
            {notFound
              ? 'The link may be old, or the page may have moved.'
              : 'The page hit an unexpected snag. Reloading usually sorts it out — your data on the server is safe.'}
          </p>
          <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
            <button type="button" className={buttonVariants()} onClick={() => window.location.reload()}>
              Reload the page
            </button>
            <Link to="/" className={buttonVariants({ variant: 'secondary' })}>
              Go to home
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
