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
  invalid_cover_image_url: 'Cover image links must be secure https:// URLs under 500 characters.',
  cover_upload_failed: 'We could not upload that cover image. Please try again.',
  cover_too_large: 'Cover images must be 5 MB or smaller.',
  invalid_cover_file: 'Choose a JPG, PNG or WebP image.',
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

  expense_not_found: 'That expense could not be found.',
  expense_voided: 'This expense was voided and no longer counts in balances.',
  expense_already_voided: 'This expense has already been voided.',
  not_allowed: 'Only the person who added this expense or a space admin can change it.',
  invalid_title: 'Give this a title — keep it within the allowed length.',
  invalid_category: 'Pick a valid category for this expense.',
  invalid_payment_method: 'Pick how it was paid — UPI, cash, card, bank transfer or other.',
  invalid_occurred_at: 'That date and time does not look right.',
  invalid_base_amount: 'Enter an amount greater than zero.',
  invalid_split_method: 'Pick how this expense is split.',
  participants_required: 'Choose at least one person to share this expense with.',
  invalid_participant: 'One of the people on this expense is not valid.',
  invalid_split_config: 'The split did not look right. Please try again.',
  invalid_share: 'Enter a valid amount for each person.',
  custom_sum_mismatch: 'The exact amounts must add up to the expense amount.',
  invalid_weight: 'Use whole numbers that add up correctly for this split.',
  percentage_sum_mismatch: 'Percentages must add up to exactly 100%.',
  shares_sum_zero: 'Give at least one person a share above zero.',
  invalid_integer: 'One of the amounts was not a valid number.',
  invalid_charges: 'The charges on this expense did not look right.',
  invalid_charge: 'The charges on this expense did not look right.',
  invalid_charge_kind: 'One of the charges has an unknown kind.',
  charge_label_too_long: 'Keep charge labels to 60 characters or fewer.',
  invalid_charge_amount: 'A charge amount cannot be zero.',
  invalid_charge_allocation: 'Pick how the charge is shared.',
  invalid_allocation_config: 'How that charge is shared did not look right.',
  exact_charge_required: 'Enter how each person shares that charge.',
  unknown_charge_participant: 'A charge is assigned to someone not in the split.',
  invalid_exact_charge_sign: 'Charge amounts have the wrong sign — use negatives for discounts.',
  charge_allocation_sum_mismatch: 'The charge amounts assigned must add up to the charge total.',
  duplicate_payer: 'A payer is listed twice — combine their amounts.',
  payers_required: 'Choose who paid.',
  invalid_payer: 'One of the payers is not valid.',
  payer_not_member: 'A payer is not a member of this space.',
  invalid_payer_amount: 'Each payer amount must be more than zero.',
  payers_sum_mismatch: 'What was paid must add up to the expense total.',
  negative_share: 'A discount makes someone’s share negative. Reduce the discount or change how it is shared.',
  total_not_positive: 'The total must be more than zero.',
  shares_sum_mismatch: 'The split did not add up to the total. Please try again.',
  items_required: 'Add at least one item.',
  invalid_item: 'One of the items did not look right.',
  invalid_item_name: 'Give every item a name of 1 to 120 characters.',
  invalid_item_amount: 'Each item amount must be zero or more.',
  invalid_item_rule: 'How that item is shared did not look right.',
  item_rule_participants_mismatch: 'Item amounts must match the people sharing that item.',
  items_sum_mismatch: 'Item amounts must add up to the base amount.',
  invalid_comment: 'Write a comment of 1 to 500 characters.',
  reason_too_long: 'Keep the reason to 300 characters or fewer.',
  invalid_original_currency: 'Use a 3-letter currency code for the original currency.',
  invalid_original_amount: 'Enter a valid original amount.',
  original_currency_same_as_space: 'The original currency must differ from the space currency.',
  invalid_fx_rate: 'Enter a valid exchange rate.',
  fx_amount_mismatch: 'The converted amount does not match the base amount.',
  participant_mismatch: 'Every person in the split needs a value.',
  sum_mismatch: 'The amounts must add up to the total.',
  participant_not_member: 'Someone in this expense is not a member of this space.',
  invalid_idempotency_key: 'We could not save this safely. Please try again.',
  invalid_payload: 'Those details did not look right. Please try again.',
  invalid_space_id: 'That space could not be found.',
  required: 'Fill in the required details and try again.',
  invalid: 'One of the details was not valid. Please check and try again.',

  invalid_payee: 'Choose who you paid.',
  invalid_method: 'Pick how you paid — UPI, cash, card, bank transfer or other.',
  cannot_settle_with_self: 'You cannot record a payment to yourself.',
  note_too_long: 'Keep the note to 300 characters or fewer.',
  reference_too_long: 'Keep the reference to 120 characters or fewer.',
  payee_not_member: 'That person is not an active member of this space.',
  duplicate_pending_settlement: 'You already recorded this payment — it is awaiting confirmation.',
  no_outstanding_debt: 'You do not owe anything in this space right now.',
  payee_not_owed: 'That person is not owed anything in this space right now.',
  settlement_exceeds_balance: 'That is more than what you currently owe in this space.',
  settlement_exceeds_receivable: 'That is more than they are currently owed in this space.',
  settlement_not_found: 'That payment could not be found.',
  not_settlement_payee: 'Only the person who was paid can confirm, dispute or reverse this payment.',
  not_settlement_payer: 'Only the person who recorded this payment can cancel it.',
  invalid_settlement_state: 'This payment can no longer be changed.',
  comment_too_long: 'Keep the comment to 500 characters or fewer.',
  invalid_reason: 'Add a short reason to reverse this payment.',
  reversal_window_expired: 'A confirmed payment can only be reversed within 7 days.',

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

  invalid_type: 'Pick income, expense or refund.',
  invalid_tag: 'Pick a valid tag for this expense.',
  transaction_not_found: 'That transaction could not be found.',
  category_not_found: 'That category could not be found.',
  category_exists: 'You already have a category with that name.',
  invalid_color: 'Pick a valid colour for the category.',
  invalid_kind: 'Pick expense or income for the category.',
  invalid_name: 'Give the category a name of 1 to 40 characters.',
  refund_reference_required: 'Choose the expense being refunded.',
  invalid_refund_reference: 'That refund must point to one of your expenses.',
  refund_reference_immutable: 'A refund always points to the same original expense.',
  invalid_goal_name: 'Give the goal a name of 1 to 80 characters.',
  invalid_target: 'Enter a target amount greater than zero.',
  invalid_cover_url: 'Cover image links must be secure https:// URLs under 500 characters.',

  wishlist_item_not_found: 'That wishlist item could not be found.',
  invalid_price: 'Enter a valid estimated price, or leave it blank.',
  invalid_cooling_off: 'Choose a cooling-off period between 0 and 720 hours.',
  invalid_wishlist_state: 'This wishlist item has already been decided.',
  invalid_wishlist_action: 'That wishlist action is not available.',
  invalid_wishlist_item: 'That wishlist item is not valid.',
  invalid_action: 'Pick one of the four choices.',
  invalid_redirected_amount: 'The redirected amount must be more than zero and less than the full amount.',
  invalid_avoided_amount: 'The avoided amount cannot be more than what is left after redirecting.',
  goal_required: 'Choose a goal first to redirect money into.',
  challenge_not_found: 'That challenge could not be found.',
  challenge_not_active: 'This challenge is no longer active.',
  invalid_checkin_date: 'Check in on a date inside the challenge window, up to today.',
  invalid_value: 'Enter a value of zero or more for this check-in.',
  already_checked_in: 'You already checked in on that day.',
  invalid_challenge_dates: 'The challenge end date must be on or after the start date.',

  invalid_expense: 'That expense does not look valid.',
  invalid_expense_draft: 'Some expense details are incomplete or invalid.',
  offline_receipt_not_supported:
    'Receipts need a connection. Remove the receipt to save this expense offline, or try again when you are back online.',
  invalid_receipt_path: 'That receipt attachment did not look right. Please upload it again.',
  invalid_receipt_file: 'Choose a JPG, PNG or WebP receipt image.',
  receipt_too_large: 'Receipt images must be 5 MB or smaller.',
  receipt_upload_failed: 'We could not upload that receipt. Please try again.',
  invalid_reaction: 'That reaction is not available.',
  invalid_flag_reason: 'Give a reason of 1 to 500 characters.',
  flag_already_open: 'You already have an open flag on this expense.',
  flag_not_found: 'That flag could not be found.',
  flag_not_open: 'This flag has already been resolved or dismissed.',
  resolution_too_long: 'Keep the resolution note to 500 characters or fewer.',
  invalid_refund_amount: 'Enter a refund amount up to the expense total.',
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

/** The RPC error code token (text before any ": detail") for a thrown Supabase error. */
export function rpcErrorCode(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error.split(':')[0]?.trim() ?? '';
  const raw = typeof (error as DbErrorLike).message === 'string' ? (error as DbErrorLike).message! : '';
  return raw.split(':')[0]?.trim() ?? '';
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
