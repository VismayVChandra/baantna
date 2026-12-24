import { describe, expect, it } from 'vitest';
import { friendlyError, hasAuthCode } from './errors';

describe('friendlyError', () => {
  it('maps RPC business codes raised as exception messages', () => {
    expect(friendlyError({ message: 'insufficient_wallet', code: 'P0001' })).toBe(
      'Not enough available balance for that amount.',
    );
    expect(friendlyError({ message: 'invitation_expired' })).toMatch(/expired/i);
    expect(friendlyError({ message: 'target_below_saved: The target cannot be less than saved.' })).toBe(
      'The target cannot be less than what is already saved.',
    );
  });

  it('maps Supabase Auth codes whether passed as strings, codes or messages', () => {
    expect(friendlyError('invalid_credentials')).toBe('Email or password is incorrect.');
    expect(friendlyError({ code: 'email_not_confirmed', message: 'Email not confirmed' })).toBe(
      'Please confirm your email first — check your inbox for the link.',
    );
    expect(friendlyError({ message: 'Invalid login credentials', status: 400 })).toBe(
      'Email or password is incorrect.',
    );
  });

  it('falls back to generic messages for network, RLS and unknown errors', () => {
    expect(friendlyError({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toMatch(
      /could not reach the server/i,
    );
    expect(friendlyError({ message: 'permission denied for table balances', code: '42501' })).toBe(
      'You do not have permission to do that.',
    );
    expect(friendlyError({ message: 'relation "public.nope" does not exist', code: '42P01' })).toBe(
      'Something went wrong. Please try again.',
    );
    expect(friendlyError('some_unknown_code')).toBe('Something went wrong. Please try again.');
    expect(friendlyError(null)).toBe('Something went wrong. Please try again.');
  });

  it('never leaks raw Postgres internals', () => {
    const leaked = friendlyError({
      message: 'new row violates row-level security policy for table "expenses"',
      code: '42501',
    });
    expect(leaked).not.toMatch(/row-level|expenses/);
  });
});

describe('hasAuthCode', () => {
  it('matches an explicit code', () => {
    expect(hasAuthCode({ code: 'email_not_confirmed', message: 'whatever' }, 'email_not_confirmed')).toBe(true);
  });

  it('matches the human-readable Supabase message form', () => {
    expect(hasAuthCode({ code: 'unexpected_failure', message: 'Email not confirmed' }, 'email_not_confirmed')).toBe(
      true,
    );
  });

  it('is false for unrelated codes and non-objects', () => {
    expect(hasAuthCode({ code: 'invalid_credentials', message: 'Invalid login credentials' }, 'email_not_confirmed')).toBe(
      false,
    );
    expect(hasAuthCode(null, 'email_not_confirmed')).toBe(false);
    expect(hasAuthCode('email_not_confirmed', 'email_not_confirmed')).toBe(false);
  });
});
