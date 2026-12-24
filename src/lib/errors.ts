/**
 * Maps database RPC error codes (raised as `raise exception 'code'`) and Supabase Auth
 * error codes/messages to friendly, non-technical copy. Never show raw Postgres messages.
 */

const RPC_MESSAGES: Record<string, string> = {
  not_authenticated: 'Please sign in again to continue.',
  profile_not_found: 'We could not find your profile. Try signing out and back in.',
  invalid_display_name: 'Your name must be 1 to 80 characters.',
  invalid_currency: 'Use a 3-letter currency code such as INR.',
  invalid_timezone: 'That timezone does not look right.',
  invalid_theme: 'Pick light, dark, or system.',
  invalid_avatar_url: 'Avatar URL must start with https:// and be under 500 characters.',
  unknown_notification_category: 'One of those notification settings is not recognised.',
  invalid_preferences: 'Notification settings could not be saved. Please try again.',

  invitation_not_found: "This invite link isn't valid. Ask for a fresh one.",
  invitation_revoked: 'This invite was revoked by a space admin.',
  invitation_expired: 'This invite has expired. Ask for a new link.',
  invitation_exhausted: 'This invite has reached its limit. Ask for a new link.',
  too_many_active_invitations: 'This space already has 5 active invites. Revoke one before creating another.',
  not_space_admin: 'Only space owners and admins can do that.',
  not_space_owner: 'Only the space owner can do that.',
  not_space_member: 'You are not an active member of this space.',
  space_not_found: 'That space could not be found.',
  space_archived: 'This space is archived. Unarchive it to make changes.',
  space_currency_locked: 'Currency cannot change after financial activity starts in a space.',
  invalid_space_name: 'Space name must be 1 to 80 characters.',
  description_too_long: 'Keep the description to 500 characters or fewer.',
  invalid_date: 'Use a valid date (for example 2026-12-31).',
  invalid_trip_details: 'Trip details did not look right. Please try again.',
  invalid_destination: 'Destination must be 120 characters or fewer.',
  invalid_budget: 'Enter a budget greater than zero.',
  invalid_trip_dates: 'The end date cannot be before the start date.',
  trip_details_require_trip_space: 'Trip details are only available for trip spaces.',
  invalid_expiry: 'Invites can last between 1 and 30 days.',
  invalid_max_uses: 'Lets between 1 and 500 people use an invite, or leave it unlimited.',
  could_not_generate_code: 'We could not create an invite code just now. Please try again.',
  owner_cannot_leave: 'Make someone else the owner before leaving this space.',
  nonzero_balance: 'Settle all balances first — this member still has an unsettled balance.',
  member_not_found: 'That member is no longer active in this space.',
  cannot_remove_self: 'Use "Leave space" to remove yourself.',
  cannot_remove_owner: 'The owner cannot be removed. Transfer ownership first.',
  cannot_change_owner_role: 'Transfer ownership instead of changing the owner’s role.',
  already_owner: 'You already own this space.',
  invalid_role: 'Pick admin or member for that person.',

  version_conflict: 'This changed while you were editing. Reload to see the latest version.',
  insufficient_wallet: 'Not enough available balance for that amount.',
  insufficient_goal_balance: 'You cannot withdraw more than this goal has saved.',
  goal_has_balance: 'Withdraw the saved money before archiving or deleting this goal.',
  goal_has_history: 'This goal has contribution history — archive it instead.',
  goal_not_found: 'We could not find that goal.',
  goal_archived: 'This goal is archived.',
  target_below_saved: 'The target cannot be less than what is already saved.',
  invalid_amount: 'Enter an amount greater than zero.',
  amount_too_large: 'That amount is larger than we can safely record.',
  invalid_expense: 'That expense does not look valid.',
  unknown_error: 'Something went wrong. Please try again.',
};

/** Supabase Auth error codes (lower snake case), distinct from 5-char Postgres codes. */
const AUTH_CODE_MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  email_not_confirmed: 'Please confirm your email first — check your inbox for the link.',
  user_already_exists: 'An account with this email already exists. Try signing in instead.',
  email_exists: 'An account with this email already exists. Try signing in instead.',
  weak_password: 'Choose a stronger password — at least 8 characters.',
  same_password: 'Your new password must be different from the current one.',
  over_email_send_rate_limit: 'We just sent an email. Please wait a minute before trying again.',
  over_request_rate_limit: 'Too many attempts. Please wait a moment and try again.',
  otp_expired: 'That link has expired. Please request a new one.',
  flow_state_expired: 'That link has expired. Please request a new one.',
  flow_state_not_found: 'That link has expired. Please request a new one.',
  email_address_invalid: 'Enter a valid email address.',
  signup_disabled: 'New sign-ups are paused right now. Please try again later.',
  email_address_not_authorized: 'We could not send an email to that address.',
  session_not_found: 'Your session has ended. Please sign in again.',
  reauthentication_needed: 'Please sign in again to continue.',
};

export interface DbErrorLike {
  message?: string;
  details?: string | null;
  hint?: string | null;
  code?: string;
  name?: string;
  status?: number;
}

/** True when the error (Supabase Auth or RPC) carries the given auth error code. */
export function hasAuthCode(error: unknown, code: string): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as DbErrorLike;
  if (err.code === code) return true;
  return typeof err.message === 'string' && err.message.toLowerCase().includes(code.replace(/_/g, ' '));
}

/** Extract the readable message from an RPC or Supabase Auth error. */
export function friendlyError(error: unknown): string {
  if (!error) return RPC_MESSAGES.unknown_error;

  if (typeof error === 'string') {
    return AUTH_CODE_MESSAGES[error] ?? RPC_MESSAGES[error] ?? RPC_MESSAGES.unknown_error;
  }

  const err = error as DbErrorLike;
  const raw = (err.message ?? '').trim();
  const rawCode = typeof err.code === 'string' ? err.code : '';

  if (rawCode && AUTH_CODE_MESSAGES[rawCode]) return AUTH_CODE_MESSAGES[rawCode];
  if (raw && AUTH_CODE_MESSAGES[raw]) return AUTH_CODE_MESSAGES[raw];

  if (raw) {
    // Our RPCs raise the code itself as the message; PostgREST may append ": detail".
    const colonAt = raw.indexOf(':');
    const token = (colonAt === -1 ? raw : raw.slice(0, colonAt)).trim();
    const detail = colonAt === -1 ? '' : raw.slice(colonAt + 1).trim();
    if (RPC_MESSAGES[token]) return RPC_MESSAGES[token];
    if (AUTH_CODE_MESSAGES[token]) return AUTH_CODE_MESSAGES[token];
    // An unrecognised "code: Detail prose" is still safe to show when the detail is a sentence.
    if (detail && /^[A-Z]/.test(detail) && !/^[A-Z]{2,}/.test(detail.replace(/^[A-Z][a-z]/, ''))) {
      return detail;
    }
  }

  if (rawCode === '23505') return 'That already exists.';
  if (rawCode === '42501' || err.status === 401 || err.status === 403) {
    return 'You do not have permission to do that.';
  }
  if (err.name === 'AuthRetryableFetchError' || /failed to fetch|networkerror|load failed/i.test(raw)) {
    return 'We could not reach the server. Check your connection and try again.';
  }

  // Fall back to common Supabase Auth message patterns before giving up.
  if (/invalid login credentials/i.test(raw)) return AUTH_CODE_MESSAGES.invalid_credentials;
  if (/email not confirmed/i.test(raw)) return AUTH_CODE_MESSAGES.email_not_confirmed;
  if (/user already registered|already been registered/i.test(raw)) return AUTH_CODE_MESSAGES.user_already_exists;
  if (/password should be at least/i.test(raw)) return 'Password must be at least 8 characters.';
  if (/rate limit|too many/i.test(raw)) return AUTH_CODE_MESSAGES.over_request_rate_limit;
  if (/invalid.*email/i.test(raw)) return AUTH_CODE_MESSAGES.email_address_invalid;
  if (/expired/i.test(raw) && /link|token|otp/i.test(raw)) return AUTH_CODE_MESSAGES.otp_expired;

  return RPC_MESSAGES.unknown_error;
}
