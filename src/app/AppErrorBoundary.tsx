import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../components/ui/Button';
import { Logo } from '../components/ui/Logo';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

/** Last line of defence: keeps a render crash from showing a blank white screen. */
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Baantna crashed while rendering:', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-4 py-10 text-center text-ink">
        <Logo size="lg" />
        <h1 className="mt-6 text-2xl font-bold tracking-tight sm:text-3xl">Something went sideways</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-ink-muted">
          An unexpected error interrupted the page. Nothing you saved was lost — reload to pick up
          where you left off.
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button onClick={() => window.location.reload()}>Reload the page</Button>
          <Button
            variant="secondary"
            onClick={() => {
              window.location.href = '/';
            }}
          >
            Go to home
          </Button>
        </div>
      </div>
    );
  }
}
