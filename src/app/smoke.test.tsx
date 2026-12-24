// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import LoginPage from '../features/auth/LoginPage';
import ResetPasswordPage from '../features/auth/ResetPasswordPage';
import LandingPage from '../features/landing/LandingPage';
import NotFoundPage from '../pages/NotFoundPage';
import { AuthContext, type AuthContextValue } from './auth-context';
import { ThemeProvider } from './ThemeProvider';

const signedOut: AuthContextValue = {
  user: null,
  session: null,
  profile: null,
  authLoading: false,
  profileLoading: false,
  profileError: null,
  applyProfile: () => undefined,
  refreshProfile: async () => undefined,
  signOut: async () => undefined,
};

function renderAt(path: string, element: ReactNode, auth: AuthContextValue = signedOut) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={auth}>
          <MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

afterEach(cleanup);

describe('public pages render without a backend session', () => {
  it('landing page shows the promise, CTA links and skip link target', () => {
    renderAt('/', <LandingPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/Manage your money/i);
    expect(screen.getByRole('link', { name: /create your account/i }).getAttribute('href')).toBe(
      '/auth/signup',
    );
    expect(screen.getByRole('link', { name: /i already have an account/i }).getAttribute('href')).toBe(
      '/auth/login',
    );
    expect(document.getElementById('main')).not.toBeNull();
    expect(screen.getByText(/Illustrative example/i)).toBeTruthy();
  });

  it('login page validates empty fields before touching the network', async () => {
    const user = userEvent.setup();
    renderAt('/auth/login', <LoginPage />);

    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /forgot password/i }).getAttribute('href')).toBe(
      '/auth/forgot-password',
    );

    await user.click(screen.getByRole('button', { name: /^sign in$/i }));

    expect(await screen.findByText('Enter your email address')).toBeTruthy();
    expect(screen.getByText('Enter your password')).toBeTruthy();
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
  });

  it('reset page explains an expired link when there is no recovery session', () => {
    renderAt('/auth/reset-password', <ResetPasswordPage />);
    expect(screen.getByRole('heading', { name: /reset link has expired/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /request a new link/i }).getAttribute('href')).toBe(
      '/auth/forgot-password',
    );
  });

  it('not found page offers a way home', () => {
    renderAt('/nope', <NotFoundPage />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/different turn/i);
    expect(screen.getByRole('link', { name: /back to home/i }).getAttribute('href')).toBe('/');
  });
});
