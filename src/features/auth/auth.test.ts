import { describe, expect, it } from 'vitest';
import {
  forgotPasswordSchema,
  loginSchema,
  resetPasswordSchema,
  signupSchema,
} from './authSchemas';
import { authHref, safeNext } from './next';

describe('authSchemas', () => {
  it('accepts a valid login and trims the email', () => {
    const parsed = loginSchema.safeParse({ email: '  you@example.com ', password: 'x' });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.email).toBe('you@example.com');
  });

  it('rejects bad emails and missing passwords', () => {
    expect(loginSchema.safeParse({ email: 'nope', password: 'secret123' }).success).toBe(false);
    expect(loginSchema.safeParse({ email: 'you@example.com', password: '' }).success).toBe(false);
  });

  it('enforces name and password rules on signup', () => {
    const ok = signupSchema.safeParse({
      displayName: ' Vismay ',
      email: 'you@example.com',
      password: 'longenough',
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.displayName).toBe('Vismay');

    expect(
      signupSchema.safeParse({ displayName: '   ', email: 'you@example.com', password: 'longenough' }).success,
    ).toBe(false);
    expect(
      signupSchema.safeParse({ displayName: 'Vi', email: 'you@example.com', password: 'short' }).success,
    ).toBe(false);
    expect(
      signupSchema.safeParse({ displayName: 'Vi', email: 'you@example.com', password: 'a'.repeat(73) }).success,
    ).toBe(false);
  });

  it('requires matching passwords on reset', () => {
    const mismatch = resetPasswordSchema.safeParse({ password: 'longenough', confirmPassword: 'different1' });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) expect(mismatch.error.issues[0]?.path).toEqual(['confirmPassword']);

    expect(resetPasswordSchema.safeParse({ password: 'longenough', confirmPassword: 'longenough' }).success).toBe(true);
  });

  it('validates the forgot-password email', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'you@example.com' }).success).toBe(true);
    expect(forgotPasswordSchema.safeParse({ email: '' }).success).toBe(false);
  });
});

describe('safeNext', () => {
  it('allows only absolute same-origin paths', () => {
    expect(safeNext('/app/spaces?tab=balances')).toBe('/app/spaces?tab=balances');
    expect(safeNext('//evil.com/phish')).toBeNull();
    expect(safeNext('/\\evil.com')).toBeNull();
    expect(safeNext('https://evil.com')).toBeNull();
    expect(safeNext('javascript:alert(1)')).toBeNull();
    expect(safeNext('/app/money\nfoo')).toBeNull();
    expect(safeNext('')).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});

describe('authHref', () => {
  it('appends an encoded next parameter only when safe', () => {
    expect(authHref('/auth/login', '/join/code/AB12CD34')).toBe('/auth/login?next=%2Fjoin%2Fcode%2FAB12CD34');
    expect(authHref('/auth/signup', '//evil.com')).toBe('/auth/signup');
    expect(authHref('/auth/login')).toBe('/auth/login');
  });
});
