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

  it('maps shared-space management business codes', () => {
    expect(friendlyError({ message: 'invalid_space_name', code: 'P0001' })).toBe(
      'Space name must be 1 to 80 characters.',
    );
    expect(friendlyError({ message: 'description_too_long' })).toBe(
      'Keep the description to 500 characters or fewer.',
    );
    expect(friendlyError({ message: 'invalid_trip_dates: End date cannot be before start date' })).toBe(
      'The end date cannot be before the start date.',
    );
    expect(friendlyError({ message: 'invalid_budget' })).toBe('Enter a budget greater than zero.');
    expect(friendlyError({ message: 'trip_details_require_trip_space' })).toMatch(/only available for trip/i);
    expect(friendlyError({ message: 'invalid_expiry: Expiry must be between 1 and 30 days' })).toBe(
      'Invites can last between 1 and 30 days.',
    );
    expect(friendlyError({ message: 'invalid_max_uses' })).toMatch(/1 and 500/);
    expect(friendlyError({ message: 'owner_cannot_leave: Make someone else the owner before leaving' })).toBe(
      'Make someone else the owner before leaving this space.',
    );
    expect(
      friendlyError({ message: 'nonzero_balance: This member still has an unsettled balance' }),
    ).toBe('Settle all balances first — this member still has an unsettled balance.');
    expect(friendlyError({ message: 'cannot_remove_owner' })).toMatch(/owner cannot be removed/i);
    expect(friendlyError({ message: 'member_not_found' })).toMatch(/no longer active/i);
    expect(friendlyError({ message: 'cannot_remove_self' })).toMatch(/leave space/i);
    expect(friendlyError({ message: 'cannot_change_owner_role' })).toMatch(/transfer ownership/i);
    expect(friendlyError({ message: 'already_owner' })).toMatch(/already own/i);
    expect(friendlyError({ message: 'invalid_role' })).toMatch(/admin or member/i);
    expect(friendlyError({ message: 'space_currency_locked' })).toMatch(/currency cannot change/i);
    expect(friendlyError({ message: 'space_archived' })).toMatch(/archived/i);
    expect(friendlyError({ message: 'too_many_active_invitations' })).toMatch(/5 active invites/i);
    expect(friendlyError({ message: 'could_not_generate_code' })).toMatch(/invite code/i);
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
