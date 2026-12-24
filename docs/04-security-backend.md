# 04 — Security, Backend Architecture, Realtime, Notifications, Offline

Stack: **Supabase** (Auth, Postgres, Realtime, Storage) for the backend; React + Vite + TypeScript on
the frontend; deployable to Vercel or any static host. No custom server is required for MVP because
PostgreSQL `SECURITY DEFINER` functions provide transactional, validated, server-side financial logic.

## 1. Trust boundary

```
Browser (untrusted)                          Supabase (trusted)
┌─────────────────────────┐   HTTPS/JWT   ┌────────────────────────────────────────────┐
│ React app               │ ────────────► │ PostgREST                                  │
│  • anon key (public)    │               │  • RLS on every table / storage / realtime │
│  • user JWT             │               │  • SELECTs on views/tables (read-only)     │
│  • TS preview engine    │               │  • RPCs → SECURITY DEFINER functions       │
│    (never authority)    │               │       validate + compute + write in 1 tx   │
└─────────────────────────┘               │ Auth (JWT, email verify, reset)            │
                                          │ Storage buckets + policies                 │
                                          │ Realtime (postgres_changes obeying RLS)    │
                                          │ pg_cron / Edge Function: outbox, wishlist  │
                                          └────────────────────────────────────────────┘
```

Rules:

- `service_role` key exists only in server-side jobs (never in the Vite bundle, never in `VITE_*`).
- `anon` role has no table privileges at all; every authenticated call carries the user's JWT and
  `auth.uid()` is the only identity the database trusts. Actor IDs are never read from request bodies.
- Authenticated clients have `SELECT` (RLS-filtered) on readable tables and **no** `INSERT/UPDATE/DELETE`
  on any financial table. The only direct client writes allowed: `profiles` self-update (column-limited)
  and `notifications.read_at` (own rows). Everything else is an RPC.
- The browser may compute a preview with the TS engine for immediate feedback. On save, the server
  ignores any client-computed shares and recomputes from raw inputs.

## 2. RLS design

### 2.1 Helper functions (avoid recursive policies, keep policies fast)

```sql
create or replace function public.is_active_member(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = p_space and sm.user_id = auth.uid() and sm.status = 'active'
  );
$$;

-- Any membership row ever (active, left, removed): can read history, confirm settlements, view audit.
create or replace function public.has_space_history(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = p_space and sm.user_id = auth.uid()
  );
$$;

create or replace function public.has_space_role(p_space uuid, p_roles public.member_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = p_space and sm.user_id = auth.uid()
      and sm.status = 'active' and sm.role = any(p_roles)
  );
$$;

revoke all on function public.is_active_member(uuid) from public, anon;
grant execute on function public.is_active_member(uuid) to authenticated;
-- same for has_space_history, has_space_role
```

`SET search_path = ''` plus fully qualified names prevents search-path hijacking. These functions are
`STABLE` so Postgres can cache results per statement in policies. They only answer about
`auth.uid()`; they take no user identity argument, so they cannot be used to probe someone else.

### 2.2 Policy matrix (row-level security enabled + forced on all tables)

| Table | SELECT policy | Writes |
|---|---|---|
| `profiles` | `id = auth.uid()` (direct); co-member names/avatars via `space_member_profiles` view (below) | `UPDATE` own row; column privileges limit to `display_name, avatar_url, currency, timezone, theme, onboarded_at` |
| `notification_preferences` | `user_id = auth.uid()` | via RPC `set_notification_preferences` (or own-row direct) |
| `spaces` | `has_space_history(id)` | none |
| `trip_details` | `has_space_history(space_id)` | none |
| `space_members` | `has_space_history(space_id)` | none |
| `space_invitations` | owner/admin of space: `has_space_role(space_id, '{owner,admin}')` | none (code returned only by create/list RPC) |
| `expenses` | `has_space_history(space_id)` | none |
| `expense_payers`, `expense_participants`, `expense_items`, `expense_charges`, `expense_comments`, `expense_reactions`, `expense_flags` | `exists (select 1 from expenses e where e.id = expense_id and has_space_history(e.space_id))` | none (comments/flags/reactions via RPCs) |
| `expense_item_participants` | via join to `expense_items → expenses` | none |
| `settlements`, `settlement_confirmations` | `has_space_history(space_id)` | none |
| `personal_categories` | `user_id = auth.uid() or user_id is null` | none (RPC create/rename/archive custom) |
| `personal_transactions` | `user_id = auth.uid()` | none |
| `savings_goals`, `wishlist_items`, `spending_decisions`, `personal_challenges`, `challenge_checkins` | `user_id = auth.uid()` | none |
| `goal_contributions` | `user_id = auth.uid()` (join to own goals) | none |
| `ledger_accounts` | `user_id = auth.uid() or (kind in ('receivable','payable') and space_id is not null and has_space_history(space_id))` | none |
| `journal_entries` | `(space_id is null and actor_id = auth.uid()) or (space_id is not null and has_space_history(space_id))` | none |
| `ledger_postings` | see policy below | none |
| `notifications` | `user_id = auth.uid()` | `UPDATE` own `read_at` only (column privilege); insert via dispatcher only |
| `notification_outbox` | none | none |
| `transaction_audit_logs` | `(space_id is not null and has_space_history(space_id)) or (space_id is null and actor_id = auth.uid())` | none |

`ledger_postings` SELECT policy:

```sql
create policy ledger_postings_select on public.ledger_postings
for select to authenticated using (
  exists (
    select 1 from public.ledger_accounts a
    where a.id = ledger_postings.account_id
      and (
        a.user_id = (select auth.uid())
        or (a.kind in ('receivable','payable') and a.space_id is not null
            and public.has_space_history(a.space_id))
      )
  )
);
```

This means a member can read **their own** wallet/goal/expense/income postings, and only the
receivable/payable postings of other members in shared spaces they belong to. Another member's wallet
balance, personal expenses or goals are never visible, even though they share a journal with you.

`space_member_profiles` view (owned by the migration role, deliberately bypassing the self-only
`profiles` policy but exposing only non-sensitive columns and only within spaces you have history in):

```sql
create view public.space_member_profiles as
select sm.space_id, p.id as user_id, p.display_name, p.avatar_url
from public.space_members sm
join public.profiles p on p.id = sm.user_id
where public.has_space_history(sm.space_id);
revoke all on public.space_member_profiles from public, anon;
grant select on public.space_member_profiles to authenticated;
```

Views over ledger data (`account_balances`, `space_member_balances`, `goal_balances`,
`wallet_balances`, `personal_category_spend`) are created `WITH (security_invoker = true)` so the
caller's RLS on base tables applies. Never `security_definer` views over ledger tables.

### 2.3 Testing RLS

Automated tests (Phase 8, but written alongside each policy) impersonate users by setting
`request.jwt.claims` / `set role authenticated` and assert: user A cannot read space B, cannot read
another user's personal transactions/goals/accounts/wallet postings, cannot insert directly into any
financial table, cannot update another's expense, cannot confirm their own settlement, cannot call
RPCs for spaces they are not in.

## 3. RPC catalogue (SECURITY DEFINER functions)

Common implementation pattern for every financial RPC:

```sql
create or replace function public.confirm_settlement(p_settlement_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_s public.settlements%rowtype;
  ...
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select * into v_s from public.settlements where id = p_settlement_id for update;
  if not found then raise exception 'settlement_not_found' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_s.space_id::text, 0));
  -- authorisation, state checks, balance checks...
  -- insert journal + balanced postings via helper, update row, audit, outbox...
  return jsonb_build_object(...);
end;
$$;
revoke all on function public.confirm_settlement(uuid) from public, anon;
grant execute on function public.confirm_settlement(uuid) to authenticated;
```

Every RPC: `SET search_path = ''`, fully qualified objects, `auth.uid()` for actor, no dynamic SQL,
explicit state/role checks, advisory lock first for space/personal scope, raises named errors
(`use errcode = 'P0001'` with a machine-readable `message`, e.g. `insufficient_wallet`,
`settlement_exceeds_balance`, `version_conflict`, `space_archived`, `not_space_member`,
`duplicate_pending_settlement`). The client maps these to friendly copy.

Internal helpers (not granted to clients): `post_journal(actor, space, kind, occurred_at, reverses,
replaces, idempotency_key, memo, lines[])` validates balance and account/space membership, inserts
journal + postings; `ensure_account(user, kind, currency, space, ref)` inserts on conflict do nothing
and returns id; `allocate(total, weights, order_users)` implements the largest-remainder primitive;
`space_net(space, user)`; `wallet_balance(user, currency)`; `write_audit(...)`;
`enqueue_notifications(...)`.

| RPC | Caller | Scope / lock | What it does |
|---|---|---|---|
| `update_profile(...)` (or direct column-limited update) | self | — | name, avatar, currency, timezone, theme |
| `set_notification_preferences(jsonb)` | self | — | upsert prefs |
| `create_space(...)` | any user | — | insert space, owner membership, optional trip_details; returns space |
| `update_space(...)` | owner/admin active | space lock | name, description, cover, trip details, budget, dates (not currency after ledger use; type fixed) |
| `archive_space(space_id)` / `unarchive_space` | owner | space lock | status flip, audit |
| `create_invitation(space_id, expires_in_days, max_uses?)` | owner/admin | — | new code+token, revoke old optional; cap 5 active |
| `revoke_invitation(id)` | owner/admin | — | set revoked_at |
| `join_space(p_code text)` / `join_space_by_token(p_token uuid)` | any authed | space lock | validate invitation (exists, not revoked, not expired, uses left, space active); insert active member; increment used_count; audit; notify admins. Returns space id. Idempotent if already active member (no-op returns space) |
| `leave_space(space_id)` | active non-owner member | space lock | require `space_net = 0`; status left, left_at, audit, notify |
| `remove_member(space_id, user_id)` | owner/admin | space lock | target non-owner, net = 0; can't remove self; audit |
| `set_member_role(space_id, user_id, role)` | owner | space lock | promote/demote admin (not owner) |
| `transfer_ownership(space_id, new_owner_id)` | owner | space lock | swap roles atomically |
| `create_expense(payload jsonb)` | active member | space lock | §5 of file 03; full validation + split + journal + child rows + audit + outbox; idempotent |
| `update_expense(expense_id, expected_version, payload jsonb)` | creator (active) / owner / admin | space lock | reversal + new journal + replace children + version + audit + outbox |
| `void_expense(expense_id, reason, expected_version)` | creator / owner / admin | space lock | reversal + status voided + audit + outbox |
| `restore_expense(expense_id, expected_version)` (P1) | creator / owner / admin | space lock | re-post + active |
| `refund_expense(...)` (P1) | creator / owner / admin | space lock | §7.4 |
| `add_expense_comment(expense_id, body)` | member with history (active? allow historical read-only: only active) | — | insert + audit/outbox |
| `toggle_expense_reaction(expense_id, emoji)` (P1) | active member | — | insert/delete own reaction |
| `flag_expense(expense_id, reason)` / `resolve_flag(flag_id, status, resolution)` (P1) | active member / owner-admin | — | insert flag / resolve |
| `record_settlement(space_id, to_user, amount, method, note?, reference?, idempotency_key)` | `from_user` = caller, active member | space lock | §6.3 validations, insert pending, audit, notify payee |
| `confirm_settlement(id)` | `to_user` only | space lock | re-validate, post journal, status confirmed, confirmation row, audit, notify payer |
| `dispute_settlement(id, comment?)` | `to_user` only | space lock | pending/disputed checks, status disputed, audit, notify payer |
| `cancel_settlement(id, comment?)` | `from_user` only | space lock | pending/disputed → cancelled, audit, notify payee |
| `reverse_settlement(id, reason)` | `to_user` who confirmed, ≤ 7 days | space lock | reversed journal, status reversed, audit, notify payer |
| `record_opening_balance(amount)` | self | personal lock | wallet +A / external −A, once? (allow later adjustments with audit) |
| `create_personal_transaction(payload)` | self | personal lock | income/expense/refund; category check; journal; audit; idempotent |
| `update_personal_transaction(id, expected_updated_at, payload)` | self | personal lock | reversal + new journal, update row, audit |
| `delete_personal_transaction(id)` | self | personal lock | reversal + `deleted_at`, audit |
| `create_personal_category(name, kind, icon, color)` / `archive_personal_category(id)` | self | — | custom categories |
| `create_goal(payload)` / `update_goal(id, payload)` / `archive_goal(id)` | self | — | metadata; no money movement |
| `contribute_to_goal(goal_id, amount, source, note?, idempotency_key)` | self | personal lock | wallet sufficiency check; wallet −A / goal +A; contribution row; completion check; audit; milestone notifications |
| `withdraw_from_goal(goal_id, amount, idempotency_key)` | self | personal lock | amount ≤ goal balance; reverse postings; negative contribution row; if goal was completed and falls below target → status active |
| `delete_goal(id)` | self | personal lock | only if goal balance = 0 and no contributions OR archived with zero balance; otherwise error `goal_has_balance` |
| `record_spending_decision(payload)` | self | personal lock | action spent/redirected_full/redirected_partial/skipped; for redirects post contribution journal atomically; reconcile wishlist item status if linked; audit |
| `create_wishlist_item(payload)` / `update_wishlist_item(id, payload)` | self | — | stamps cooling_off_until; state transitions validated (waiting→purchased allowed, etc.) |
| `decide_wishlist_item(id, action, note?)` | self | — | purchase / postpone (push cooling_off_until, postpone_count+1, status waiting) / remove |
| `process_due_wishlist()` | any authed (acts on caller only) + service job for all | — | flips due waiting→ready, inserts reminder outbox once (`ready_notified_at`) |
| `create_challenge(payload)` / `checkin_challenge(id, date, value, note?)` / `abandon_challenge(id)` | self | personal lock (paise-based) | challenge lifecycle; check-in date within range; unique per day |
| `mark_notifications_read(ids[])` / `mark_all_notifications_read()` | self | — | update own read_at (or direct UPDATE) |
| `get_or_create_expense_upload(space_id, mime, size?)` (optional) | active member | — | not required; upload via Storage SDK after client validation |
| `run_ledger_healthcheck()` (service/pg_cron only) | service_role | — | §9 of file 03 invariants |

Notes on ambiguous flows:

- `join_space` when already a member with status `left`: reactivate the same row (status active,
  joined_at now, left_at null, preserve original row id? use update of the old row or insert new row;
  recommendation: update the old row's status back to active and clear left_at, keeping the single row
  per (space,user) so history is simpler; add `rejoined_count` if desired). Historical read access was
  already present. Must pass a valid invitation again (the space owner decides re-entry).
- `leave_space` with pending/confirmed settlements? Pending settlements remain confirmable because
  `has_space_history` lets the left member confirm/dispute; the zero-net rule means no confirmed
  balance; a pending claim doesn't count toward net, so leaving is allowed but the left member still
  sees the space read-only to resolve it. Confirmations by the left payee still post to the ledger
  (RPC allows `to_user` with membership history, not necessarily active). `record_settlement` requires
  active membership for the payer.
- After archiving, no financial RPCs are allowed (they check `spaces.status = 'active'`), except
  `unarchive_space` by the owner. Read-only analytics/exports continue to work.

## 4. Storage

| Bucket | Public? | Path convention | Size/MIME | Policies |
|---|---|---|---|---|
| `avatars` | public read | `<user_id>/<uuid>.<jpg\|png\|webp>` | ≤ 2 MB, images only | insert/update/delete only when `(storage.foldername(name))[1] = auth.uid()::text` |
| `space-covers` | public read | `<space_id>/<uuid>.<ext>` | ≤ 5 MB, images only | write only if `has_space_role(space_id, '{owner,admin}')` active |
| `receipts` | **private** | `<space_id>/<uuid>.<ext>` | ≤ 5 MB, jpeg/png/webp/heic/pdf | SELECT: `has_space_history(space_id)` AND (active member OR uploader via receipts metadata) — recommended: active member OR `has_space_role`; INSERT: active member and prefix matches own space; DELETE: uploader or owner/admin. Served via 60-second signed URLs only |
| `goal-covers` | private | `<user_id>/<uuid>.<ext>` | ≤ 3 MB images | all operations own prefix |
| `wishlist-images` | private | `<user_id>/<uuid>.<ext>` | ≤ 3 MB images | all operations own prefix |

Implementation notes:

- Storage RLS lives on `storage.objects` policies (`bucket_id = 'receipts' and (storage.foldername(name))[1] = space_id::text ...`).
  Cast prefix safely: helper `public.safe_uuid(text)` returning null on invalid cast so a malformed path
  cannot raise errors inside a policy; wrap in `has_space_history(public.safe_uuid(...))`.
- Client compresses images before upload (canvas/`browser-image-compression` optional, or manual
  resize to max 1600px, JPEG quality 0.8). Validate MIME and size on client for UX and server-side via
  bucket `allowed_mime_types` / `file_size_limit`.
- Uploading a receipt: create the expense first (or generate the path) and save `receipt_path`; a daily
  job can delete orphan objects older than 24h with no referencing expense. Never trust a client-sent
  URL; store the storage path and generate signed URLs on read.
- SVG uploads disallowed (XSS vector). Filenames are always random UUIDs, never user-controlled.

## 5. Realtime

- Enable the `supabase_realtime` publication for: `expenses`, `expense_payers`, `expense_participants`,
  `settlements`, `settlement_confirmations`, `expense_comments`, `space_members`, `notifications`.
  Do **not** publish `ledger_postings` (high volume, sensitive, no UI need) — balances are refetched
  via the RPC/view whenever a financial table event invalidates the query.
- Realtime `postgres_changes` respects RLS for the subscriber's JWT. Channels: one per open space
  (`space:<id>` with filter `space_id=eq.<id>`) for expense/settlement/member events, plus one
  personal channel (`user:<id>` filtering `user_id=eq.<id>`) for notifications.
- Client behaviour: on any INSERT/UPDATE event, debounce (e.g. 250 ms) and call
  `queryClient.invalidateQueries` for the affected keys (`['space', id, 'feed']`,
  `['space', id, 'balances']`, etc.). Never apply deltas from the payload to balances. On reconnect or
  tab focus, invalidate active queries to close any gap during disconnection.
- Scale: Supabase Realtime handles thousands of concurrent subscribers; per-space fan-out is small.
  Later, if needed, switch to private broadcast channels triggered from the database (not needed for v1).

## 6. Notifications pipeline

1. **Inside the RPC transaction:** call `enqueue_notification(event_key, recipient, category, type, payload)`
   for each recipient. It inserts into `notification_outbox` with `ON CONFLICT (event_key) DO NOTHING`.
   This is a plain insert in the same transaction (atomic with the financial write; cannot drift).
   A failure here aborts the financial write, which is acceptable and desirable (it is a local insert,
   not an external call).
2. **Dispatcher** (database `pg_cron` job every 10–30 s, or Supabase Scheduled Edge Function if cron
   is unavailable on the plan): picks unprocessed outbox rows ordered by id, checks
   `notification_preferences` (default true if row absent), inserts into `notifications`, marks
   `processed_at`. On error: increments `attempts`, stores `last_error`, retries next run; gives up
   after 5 attempts and logs. Financial transactions never wait for or depend on the dispatcher.
3. **Clients** read `notifications` (paginated, unread count) and subscribe to their realtime channel;
   mark read directly on their own rows (`UPDATE notifications SET read_at = now() WHERE id = ...`).
4. **Wishlist reminders:** `process_due_wishlist()` is callable by any user for their own items (lazy,
   on app open) and also runs in the cron job for all users. It flips due items `waiting→ready` and
   calls `enqueue_notification('wishlist_ready:<item_id>', ...)`; guarded by `ready_notified_at`.
5. **Event catalogue (initial):**

| Event key example | Category | Recipients |
|---|---|---|
| `expense_created:<id>:<user>` | space_expenses | active members except recorder (or all participants; participants especially) |
| `expense_participant_added:<id>:<v>:<user>` | space_expenses | user added as participant in an edit |
| `expense_edited:<id>:<v>:<user>` / `expense_voided:...` | expense_changes | participants (and payers) affected |
| `expense_flagged:<id>:<flag>` | expense_changes | expense creator + space admins |
| `settlement_recorded:<id>` | settlements | payee (`to_user`) |
| `settlement_confirmed:<id>` / `settlement_disputed:<id>` / `settlement_cancelled:<id>` / `settlement_reversed:<id>` | settlements | counterparty |
| `invitation_received:<id>` (only when invited directly by link/code share? In-app invites: owner shares link externally. Optional "nudge" notification when a member is added by code) / `member_joined:<space>:<user>` | invitations | admins |
| `trip_updated:<space>:<v>` | trip_updates | active members except actor |
| `goal_milestone:<goal>:<pct>` / `goal_completed:<goal>` | goal_milestones | self |
| `wishlist_ready:<item>` | wishlist_reminders | self |
| `challenge_progress:<id>:<v>` / `challenge_completed:<id>` | challenges | self |
| `expense_comment:<expense>:<comment>:<user>` (P1) | comments_mentions | expense participants except author |

Push notifications later reuse the outbox by adding a web-push channel in the dispatcher; no schema
change needed beyond a subscriptions table.

## 7. Offline / interrupted connectivity

- **PWA:** Vite PWA plugin caches the app shell; TanStack Query persists a read cache (IndexedDB) so
  the last view is visible offline with a clear "Offline — showing last updated data" banner. Cached
  balances are never used to make decisions offline.
- **Write queue (P1, but design now):** only `create_expense` and `create_personal_transaction` may
  be queued offline. Each queued item carries its client-generated `idempotency_key` and raw inputs.
  On reconnect the queue flushes sequentially; the server returns the existing entity if a retry
  duplicates. The feed shows an optimistic "Sending…" card that is replaced by the server row; on
  validation error it becomes "Not saved" with the server reason and an edit/retry option.
- **Never queued offline:** settlement record/confirm/dispute/cancel, expense edits/voids, goal
  contributions (need current wallet check), anything requiring a balance decision.
- **Interrupted request:** the client retries the same idempotency key; if the first attempt actually
  committed, the retry returns that same expense/settlement.
- **Concurrent edits:** `expected_version` mismatch surfaces a "This expense was changed by someone
  else — reload to see the latest" dialog with a diff-friendly refresh; never silently overwrite.

## 8. Threat model and controls

| Threat | Control |
|---|---|
| Forged actor (`created_by`, `from_user`, etc. from request body) | RPCs derive actor from `auth.uid()`; body never contains actor id (except explicit `to_user` etc. which are validated) |
| Client sends its own share numbers / negative amount / huge amount | Server ignores client shares; integer checks, positivity, caps; deferred DB assertions |
| IDOR: access space/expense not a member of | RLS on every SELECT; RPC membership checks; historical-member distinction |
| Confirm own settlement / confirm on behalf of payee | `to_user = auth.uid()` check in RPC; no admin override |
| Double submit / replay | Idempotency unique indexes; row status checks under `FOR UPDATE`; advisory lock |
| Race: two confirms / edit vs confirm | Space advisory lock serialises; re-validate balances inside the lock |
| Invitation brute force | 8-char code from 32-char alphabet (~10^12), token is UUIDv4; join attempt rate limit (e.g. 10/min/user via a small attempt log table + RPC), active invitation caps, expiry/revocation, audit of joins |
| Receipt leakage | Private bucket + storage RLS + short-lived signed URLs; random object names; no public bucket for receipts |
| XSS via comments/names/notes | React escapes by default; never `dangerouslySetInnerHTML`; server length limits; URL fields validated as upload paths not arbitrary URLs where possible |
| CSV formula injection in exports | Prefix cells starting with `= + - @` (and tab/CR) with `'`; quote properly |
| SQL injection | Parameterised PostgREST/RPC calls; no dynamic SQL in functions; `search_path=''` |
| Privilege escalation | `service_role` never client-side; definer functions revoke from `public`/`anon`; RLS policies only call functions that act on `auth.uid()` |
| Stale/archived space writes | Every financial RPC checks `spaces.status = 'active'` under lock |
| Profile enumeration | Direct `profiles` SELECT is self-only; co-members visible only via `space_member_profiles` scoped to shared spaces |
| Malicious file upload | MIME whitelist + size limit + no SVG/HTML; random names; served from storage domain |
| Abandoned/removed user still editing | RPC checks active membership (or explicit history rights for read/confirm-as-payee); auth ban disables everything |
| Notification spam / broken dispatcher | Outbox idempotent keys, retry caps, not on financial critical path |

## 9. Configuration and deployment notes

- `.env.local` / Vercel env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` only. Server secrets in
  Supabase secrets for Edge Functions, never in the repo.
- Supabase Auth: email/password with email confirmation on; password reset via Supabase's email link
  pointing to `/auth/reset-password`; "Confirm email" templates branded; JWT expiry default; enable
  leaked-password protection (HIBP) if available.
- Local dev: Supabase CLI (`supabase start`) with local Postgres; migrations in `supabase/migrations`;
  tests run against a reset local DB (pgTAP or Vitest calling the local REST/RPC API with test users).
- CI: typecheck, lint, unit tests (finance-core), SQL tests (pgTAP on reset DB), RLS tests, build.
  Deploy migrations + frontend on merge to main.
- Backups: Supabase daily backups; ledger tables are append-only which makes recovery predictable.
