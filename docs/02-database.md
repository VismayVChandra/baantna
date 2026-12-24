# 02 — Database Architecture (PostgreSQL / Supabase)

This is the design schema (DDL). It is the artifact for review; it will become versioned migration
files during implementation. Target: PostgreSQL 15+ (Supabase). All money is `BIGINT` in minor units
(paise for INR) — never `float`, `real`, or `double precision`, never Postgres `money`.

## 1. Conventions

- IDs are `UUID` (`gen_random_uuid()`). Sequential `BIGSERIAL` only for append-only high-volume ledgers
  (`ledger_postings`, `transaction_audit_logs`, `notification_outbox`).
- Timestamps are `timestamptz` (UTC). Calendar-only facts (trip dates, challenge days, deadlines) are `date`.
- Money columns end in `_paise` and are `BIGINT`; percentage basis points end in `_bp` (1% = 100 bp,
  100% = 10000 bp).
- `updated_at` maintained by one generic trigger `set_updated_at()`.
- User-facing text is length-checked. Enums are Postgres enums for closed sets (categories, methods,
  statuses) — they give DB-level validation at the cost of a migration to extend; acceptable for a
  closed financial vocabulary.
- Every financial table is **written only through RPCs**. Clients get `SELECT` under RLS and no write
  policy. `service_role` is never exposed to the browser and is used only by trusted server tasks.

## 2. Entity map

```
auth.users 1──1 profiles
profiles 1──* space_members *──1 spaces 1──0..1 trip_details
spaces 1──* space_invitations
spaces 1──* expenses 1──* expense_payers        (profiles)
                   ├──* expense_participants      (profiles)
                   ├──* expense_items 1──* expense_item_participants
                   ├──* expense_charges
                   ├──* expense_comments / expense_reactions / expense_flags
spaces 1──* settlements 1──* settlement_confirmations

profiles 1──* personal_transactions *──1 personal_categories
profiles 1──* savings_goals 1──* goal_contributions
profiles 1──* wishlist_items
profiles 1──* spending_decisions *──0..1 savings_goals / wishlist_items
profiles 1──* personal_challenges 1──* challenge_checkins

profiles 1──* ledger_accounts *──0..1 spaces (for receivable/payable accounts)
journal_entries 1──* ledger_postings *──1 ledger_accounts
journal_entries *──0..1 spaces (shared financial events) / *──1 profiles (actor)
journal_entries 1──0..1 journal_entries (reverses_journal_id)

profiles 1──* notifications
profiles 1──* transaction_audit_logs (actor)   spaces 1──* transaction_audit_logs
```

## 3. Enums

```sql
create extension if not exists pgcrypto;

create type space_type           as enum ('friends','trip','outing','hostel','project','custom');
create type space_status         as enum ('active','archived');
create type member_role          as enum ('owner','admin','member');
create type member_status        as enum ('active','left','removed');
create type expense_status       as enum ('active','voided');
create type expense_category     as enum ('food','groceries','transport','accommodation','activities',
                                           'shopping','utilities','entertainment','health','education',
                                           'rent','bills','gifts','general','other');
create type payment_method       as enum ('upi','cash','card','bank_transfer','other');
create type split_method         as enum ('equal','custom','percentage','shares','itemized');
create type charge_kind          as enum ('fee','tax','tip','service','discount','other');
create type charge_allocation    as enum ('equal','proportional','exact');
create type settlement_method    as enum ('upi','cash','card','bank_transfer','other');
create type settlement_status    as enum ('pending','confirmed','disputed','cancelled','reversed');
create type tx_type              as enum ('income','expense','refund');
create type tx_tag               as enum ('necessary','planned','unplanned','impulse');
create type goal_status          as enum ('active','completed','archived');
create type contribution_kind    as enum ('manual','redirect','challenge','withdrawal','adjustment');
create type wishlist_status      as enum ('waiting','ready','purchased','postponed','removed');
create type wishlist_priority    as enum ('low','medium','high');
create type decision_action      as enum ('spent','redirected_full','redirected_partial','skipped');
create type challenge_status     as enum ('active','completed','abandoned','expired');
create type challenge_unit       as enum ('paise','days','count');
create type account_class        as enum ('asset','liability','income','expense','equity');
create type account_kind         as enum ('wallet','goal','receivable','payable','income','expense','external');
create type journal_kind         as enum ('opening_balance','personal_income','personal_expense',
                                           'personal_refund','goal_contribution','goal_withdrawal',
                                           'shared_expense','settlement');
```

## 4. Identity and preferences

```sql
create table profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  display_name     text not null check (char_length(trim(display_name)) between 1 and 80),
  avatar_url       text,
  currency         char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  timezone         text not null default 'Asia/Kolkata',
  theme            text not null default 'system' check (theme in ('light','dark','system')),
  onboarded_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table notification_preferences (
  user_id   uuid not null references profiles(id) on delete cascade,
  category  text not null check (category in ('invitations','space_expenses','expense_changes','settlements',
                                              'trip_updates','goal_milestones','wishlist_reminders',
                                              'challenges','comments_mentions')),
  in_app    boolean not null default true,
  primary key (user_id, category)
);
```

- A trigger on `auth.users` (`after insert`) creates the `profiles` row from `raw_user_meta_data.display_name`
  (fallback: email local part) and default preference rows. No user-supplied role/privileged columns.
- `profiles.currency` is the *display/primary* currency. The ledger wallet is created per currency on
  first use; MVP uses only the primary currency.

## 5. Shared Spaces, membership, invitations, trip details

```sql
create table spaces (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(trim(name)) between 1 and 80),
  type             space_type not null default 'custom',
  description      text check (char_length(description) <= 500),
  cover_image_url  text,
  currency         char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  status           space_status not null default 'active',
  created_by       uuid not null references profiles(id),
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((status = 'archived') = (archived_at is not null))
);

create table trip_details (
  space_id     uuid primary key references spaces(id) on delete cascade,
  destination  text check (char_length(destination) <= 120),
  start_date   date,
  end_date     date,
  budget_paise bigint check (budget_paise is null or budget_paise > 0),
  check (start_date is null or end_date is null or end_date >= start_date)
);
-- Trigger: trip_details may only exist when spaces.type = 'trip'.
-- Trigger: spaces.type cannot change from 'trip' (or to 'trip') after creation.

create table space_members (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references spaces(id) on delete cascade,
  user_id     uuid not null references profiles(id) on delete restrict,
  role        member_role not null default 'member',
  status      member_status not null default 'active',
  invited_by  uuid references profiles(id),
  joined_at   timestamptz not null default now(),
  left_at     timestamptz,
  check ((status = 'active') = (left_at is null))
);
create unique index space_members_one_active_uq on space_members(space_id, user_id) where status = 'active';
create unique index space_members_one_owner_uq   on space_members(space_id) where role = 'owner' and status = 'active';
create index space_members_user_active_idx       on space_members(user_id) where status = 'active';
create index space_members_space_idx             on space_members(space_id);

create table space_invitations (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references spaces(id) on delete cascade,
  code        text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),  -- Crockford-ish, no 0/O/1/I
  token       uuid not null unique default gen_random_uuid(),
  created_by  uuid not null references profiles(id),
  expires_at  timestamptz not null default (now() + interval '7 days'),
  max_uses    integer check (max_uses is null or max_uses > 0),
  used_count  integer not null default 0 check (used_count >= 0),
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  check (max_uses is null or used_count <= max_uses),
  check (expires_at > created_at)
);
create index space_invitations_space_idx on space_invitations(space_id) where revoked_at is null;
```

Design notes:

- **History is in `space_members` rows**, not in auth or the UI. Leaving sets `status='left', left_at=now()`.
  A member who left keeps `SELECT` visibility of that space (so they can see history and confirm pending
  settlements) but `is_space_member()` returns false for *new* writes. RLS distinguishes
  `has_space_history(space_id)` (any row, any status) from `is_active_member(space_id)`.
- **Zero-balance leave rule** is enforced in `leave_space` / `remove_member` RPCs (needs the ledger view).
- **Invitation codes** are generated server-side from a CSPRNG, unique, expiring, revocable, optional
  use cap. The token is the link secret; lookups by either go through `join_space` RPC.
- **`trip_details` is 1:1 with trip spaces**, so trips need no separate membership or ledger.

## 6. Expenses (shared financial records)

```sql
create table expenses (
  id                  uuid primary key default gen_random_uuid(),
  space_id            uuid not null references spaces(id) on delete restrict,
  title               text not null check (char_length(trim(title)) between 1 and 120),
  description         text check (char_length(description) <= 1000),
  category            expense_category not null default 'general',
  amount_paise        bigint not null check (amount_paise > 0 and amount_paise <= 100000000000), -- ≤ ₹100 crore
  base_amount_paise   bigint not null check (base_amount_paise >= 0),  -- before charges, = amount if no charges
  currency            char(3) not null check (currency ~ '^[A-Z]{3}$'),
  occurred_at         timestamptz not null default now(),
  payment_method      payment_method not null default 'upi',
  split_method        split_method not null,
  status              expense_status not null default 'active',
  created_by          uuid not null references profiles(id),
  version             integer not null default 1 check (version >= 1),
  idempotency_key     text check (char_length(idempotency_key) between 8 and 100),
  receipt_url         text,
  receipt_path        text,
  -- foreign-currency snapshot (optional; amounts above are always in spaces.currency)
  original_currency   char(3) check (original_currency ~ '^[A-Z]{3}$'),
  original_amount_paise bigint check (original_amount_paise is null or original_amount_paise > 0),
  fx_rate             numeric(18,8) check (fx_rate is null or fx_rate > 0),
  current_journal_id  uuid,                -- FK added after journal_entries
  voided_at           timestamptz,
  voided_by           uuid references profiles(id),
  void_reason         text check (char_length(void_reason) <= 300),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check ((status = 'voided') = (voided_at is not null)),
  check ((original_currency is null) = (original_amount_paise is null)),
  check (original_currency is null or fx_rate is not null),
  check (original_currency is null or original_currency <> currency),
  check ((receipt_url is null) = (receipt_path is null))
);
-- Enforced by trigger/RPC (cross-table or computed checks Postgres cannot express in CHECK):
--   currency = spaces.currency for the expense's space
--   when original_currency is not null: amount_paise = round_half_up(original_amount_paise * fx_rate)
--   receipt_path starts with '<space_id>/'
create unique index expenses_idem_uq on expenses(space_id, idempotency_key)
  where idempotency_key is not null;
create index expenses_space_feed_idx on expenses(space_id, occurred_at desc, created_at desc);
create index expenses_space_status_idx on expenses(space_id, status);
create index expenses_created_by_idx on expenses(created_by);
create index expenses_category_idx on expenses(space_id, category) where status = 'active';
```

Note: the placeholder `check (array_length(...))` is removed in implementation; real constraints are:
`receipt_url` and `receipt_path` both null or both non-null (checked in RPC, path non-guessable), and
`currency = (select currency from spaces where id = space_id)` (trigger or RPC, because cross-table
CHECK is not allowed in Postgres).

```sql
create table expense_payers (
  expense_id    uuid not null references expenses(id) on delete cascade,
  user_id       uuid not null references profiles(id),
  amount_paise  bigint not null check (amount_paise > 0),
  primary key (expense_id, user_id)
);

create table expense_participants (
  expense_id   uuid not null references expenses(id) on delete cascade,
  user_id      uuid not null references profiles(id),
  share_paise  bigint not null check (share_paise >= 0),
  breakdown    jsonb not null default '{}'::jsonb,  -- per-source allocation detail (items, charges, rounding)
  primary key (expense_id, user_id)
);
create index expense_participants_user_idx on expense_participants(user_id);

create table expense_items (
  id             uuid primary key default gen_random_uuid(),
  expense_id     uuid not null references expenses(id) on delete cascade,
  name           text not null check (char_length(trim(name)) between 1 and 120),
  quantity       numeric(10,3) not null default 1 check (quantity > 0),
  amount_paise   bigint not null check (amount_paise >= 0),
  position       integer not null default 0,
  split_method   split_method not null default 'equal',  -- per-item rule: equal/custom/percentage/shares
  split_config   jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);
create index expense_items_expense_idx on expense_items(expense_id, position);

create table expense_item_participants (
  item_id  uuid not null references expense_items(id) on delete cascade,
  user_id  uuid not null references profiles(id),
  primary key (item_id, user_id)
);

create table expense_charges (
  id               uuid primary key default gen_random_uuid(),
  expense_id       uuid not null references expenses(id) on delete cascade,
  kind             charge_kind not null,
  label            text check (char_length(label) <= 60),
  amount_paise     bigint not null check (amount_paise <> 0),   -- negative for discount
  allocation       charge_allocation not null default 'proportional',
  allocation_config jsonb not null default '{}'::jsonb,          -- for exact: {"user_id": paise}
  position         integer not null default 0
);
create index expense_charges_expense_idx on expense_charges(expense_id, position);

create table expense_comments (
  id          uuid primary key default gen_random_uuid(),
  expense_id  uuid not null references expenses(id) on delete cascade,
  user_id     uuid not null references profiles(id),
  body        text not null check (char_length(trim(body)) between 1 and 500),
  created_at  timestamptz not null default now(),
  edited_at   timestamptz
);
create index expense_comments_expense_idx on expense_comments(expense_id, created_at);

create table expense_reactions (
  expense_id  uuid not null references expenses(id) on delete cascade,
  user_id     uuid not null references profiles(id),
  emoji       text not null check (emoji in ('👍','❤️','😂','😮','🙏','🎉','😅')),
  created_at  timestamptz not null default now(),
  primary key (expense_id, user_id, emoji)
);

create table expense_flags (
  id           uuid primary key default gen_random_uuid(),
  expense_id   uuid not null references expenses(id) on delete cascade,
  flagged_by   uuid not null references profiles(id),
  reason       text not null check (char_length(trim(reason)) between 1 and 500),
  status       text not null default 'open' check (status in ('open','resolved','dismissed')),
  resolved_by  uuid references profiles(id),
  resolved_at  timestamptz,
  resolution   text check (char_length(resolution) <= 500),
  created_at   timestamptz not null default now()
);
create index expense_flags_open_idx on expense_flags(expense_id) where status = 'open';
```

**Invariants enforced by deferred constraint triggers** (so multi-row validation works inside the RPC
transaction, and also catches any accidental direct SQL):

- `assert_expense_payers_sum()`: `SUM(expense_payers.amount_paise) = expenses.amount_paise` for active expenses.
- `assert_expense_shares_sum()`: `SUM(expense_participants.share_paise) = expenses.amount_paise`.
- `assert_expense_items_and_charges()`: `base_amount_paise + SUM(expense_charges.amount_paise) = amount_paise`;
  for itemized expenses `SUM(expense_items.amount_paise) = base_amount_paise`; every item has ≥1 participant;
  every charge with `allocation='exact'` sums to its amount.
- Participants/payers must be unique per expense (PKs cover it) and must have been members of the space
  at some point (RPC check, or trigger checking `space_members` for the expense's space).

These triggers are `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` and call `SECURITY DEFINER`
assertion functions. They raise `check_violation` with a readable message.

## 7. Settlements

```sql
create table settlements (
  id               uuid primary key default gen_random_uuid(),
  space_id         uuid not null references spaces(id) on delete restrict,
  from_user_id     uuid not null references profiles(id),
  to_user_id       uuid not null references profiles(id),
  amount_paise     bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  currency         char(3) not null check (currency ~ '^[A-Z]{3}$'),
  method           settlement_method not null default 'upi',
  status           settlement_status not null default 'pending',
  note             text check (char_length(note) <= 300),
  reference        text check (char_length(reference) <= 120),  -- UPI ref / last 4 digits etc.
  idempotency_key  text check (char_length(idempotency_key) between 8 and 100),
  created_by       uuid not null references profiles(id),
  journal_id       uuid,          -- posted on confirmation; FK to journal_entries
  reversal_journal_id uuid,       -- posted on reversal of a mistaken confirmed settlement; FK to journal_entries
  created_at       timestamptz not null default now(),
  confirmed_at     timestamptz,
  disputed_at      timestamptz,
  cancelled_at     timestamptz,
  reversed_at      timestamptz,
  reversed_by      uuid references profiles(id),
  reversal_reason  text check (char_length(reversal_reason) <= 300),
  check (from_user_id <> to_user_id),
  check ((status in ('confirmed','reversed')) = (confirmed_at is not null and journal_id is not null)),
  check ((status = 'disputed') = (disputed_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check ((status = 'reversed') = (reversed_at is not null and reversal_journal_id is not null and reversed_by is not null))
);
create unique index settlements_idem_uq on settlements(space_id, idempotency_key)
  where idempotency_key is not null;
create index settlements_space_idx on settlements(space_id, created_at desc);
create index settlements_parties_idx on settlements(space_id, from_user_id, to_user_id);

create table settlement_confirmations (
  id             uuid primary key default gen_random_uuid(),
  settlement_id  uuid not null references settlements(id) on delete cascade,
  user_id        uuid not null references profiles(id),
  action         text not null check (action in ('confirmed','disputed','cancelled','reversed')),
  comment        text check (char_length(comment) <= 500),
  created_at     timestamptz not null default now()
);
create index settlement_confirmations_settlement_idx on settlement_confirmations(settlement_id, created_at);
```

Notes:

- Rows are **never deleted**; status transitions are `pending → confirmed | disputed | cancelled`,
  `disputed → confirmed | cancelled` (creditor may confirm later; payer may cancel), and
  `confirmed → reversed` (only the confirming payee, with a mandatory reason, within e.g. 7 days, if
  they confirmed by mistake). Every transition appends a `settlement_confirmations` row and an audit
  log row. Reversal posts a reversing journal and never edits the original postings.
- `currency` must equal `spaces.currency` (RPC validation + trigger).
- `confirm_settlement` is executed by `to_user_id` (the payee), inside the same transaction as posting
  the settlement journal. `dispute_settlement` also by `to_user_id`; `cancel_settlement` by
  `from_user_id`. Nobody can confirm their own recorded payment.
- A settlement is **not** an expense: confirmation creates a `journal_entries` row of kind `settlement`
  with postings that only move wallet ↔ receivable/payable. No income or expense account is touched.

## 8. Personal finance

```sql
create table personal_categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references profiles(id) on delete cascade,  -- null = system default
  kind        tx_type not null check (kind in ('income','expense')),
  system_key  text check (system_key is null or system_key ~ '^[a-z_]{2,30}$'),  -- canonical key for defaults; null for custom
  name        text not null check (char_length(trim(name)) between 1 and 40),
  icon        text,
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order  integer not null default 100,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index personal_categories_system_uq on personal_categories(kind, lower(name)) where user_id is null;
create unique index personal_categories_system_key_uq on personal_categories(kind, system_key) where user_id is null and system_key is not null;
create unique index personal_categories_user_uq   on personal_categories(user_id, kind, lower(name)) where user_id is not null;
```

System defaults are seeded with `user_id = null` (expense: Food & Dining, Groceries, Transport,
Shopping, Entertainment, Education, Rent/Hostel, Bills & Recharge, Health, Travel, Gifts & Donations,
Subscriptions, Other; income: Allowance, Stipend/Salary, Freelance, Gifts, Other Income).
Defaults carry `system_key` values aligned with the `expense_category` enum (`food`, `groceries`,
`transport`, `accommodation`, `activities`, `shopping`, `utilities`, `entertainment`, `health`,
`education`, `rent`, `bills`, `gifts`, `general`, `other`); income keys are `allowance`, `stipend`,
`freelance`, `gifts_income`, `other_income`. Shared-space expenses post their consumption to the
*user's* ledger expense account for the matching system default category (resolved by `system_key`),
so My Money analytics combine personal and shared consumption by category without name matching.
Custom user categories only apply to personal transactions and get their own expense account.

```sql
create table personal_transactions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references profiles(id) on delete cascade,
  type            tx_type not null check (type in ('income','expense','refund')),
  amount_paise    bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  category_id     uuid references personal_categories(id),
  title           text not null check (char_length(trim(title)) between 1 and 120),
  note            text check (char_length(note) <= 1000),
  tag             tx_tag,                       -- optional: necessary / planned / unplanned / impulse
  occurred_at     timestamptz not null default now(),
  refund_of       uuid references personal_transactions(id),  -- required when type='refund'
  idempotency_key text check (char_length(idempotency_key) between 8 and 100),
  journal_id      uuid not null,                -- FK ledger: the journal that recorded this transaction
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,                  -- soft delete; delete = reversal journal + stamp
  check ((type = 'refund') = (refund_of is not null)),
  check (type <> 'refund' or category_id is not null)
);
create unique index personal_tx_idem_uq on personal_transactions(user_id, idempotency_key)
  where idempotency_key is not null;
create index personal_tx_user_date_idx on personal_transactions(user_id, occurred_at desc);
create index personal_tx_user_cat_idx  on personal_transactions(user_id, category_id, occurred_at desc);
```

Notes:

- Category deletion is soft (`is_archived`); a transaction's category must belong to the user or be a
  system default and match transaction kind (income category for income; expense category for
  expense/refund) — validated in RPC. Transactions never hard-delete: "delete" creates a reversal
  journal and stamps `deleted_at`; editing creates a reversal of the old journal + a new journal and
  updates the row (audit log keeps before/after).
- `journal_id` is the *current* journal. History lives in journal entries; the row represents the
  current state.
- **Income, expense and refund map directly to ledger journals.** Wallet balance is never stored here.

## 9. Goals, wishlist, decisions, challenges

```sql
create table savings_goals (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references profiles(id) on delete cascade,
  name             text not null check (char_length(trim(name)) between 1 and 80),
  target_paise     bigint not null check (target_paise > 0 and target_paise <= 100000000000),
  deadline         date,
  cover_image_url  text,
  description      text check (char_length(description) <= 500),
  status           goal_status not null default 'active',
  completed_at     timestamptz,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((status = 'completed') = (completed_at is not null))
);

create table wishlist_items (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references profiles(id) on delete cascade,
  name                   text not null check (char_length(trim(name)) between 1 and 100),
  estimated_price_paise  bigint check (estimated_price_paise is null or estimated_price_paise >= 0),
  image_url              text,
  priority               wishlist_priority not null default 'medium',
  description            text check (char_length(description) <= 500),
  purchase_deadline      date,
  cooling_off_hours      integer not null default 24 check (cooling_off_hours between 0 and 720),
  cooling_off_until      timestamptz,   -- created_at + hours; null when cooling_off_hours = 0
  status                 wishlist_status not null default 'waiting',
  postpone_count         integer not null default 0 check (postpone_count >= 0),
  ready_notified_at      timestamptz,
  purchased_at           timestamptz,
  removed_at             timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check ((cooling_off_hours = 0) = (cooling_off_until is null)),
  check ((status = 'purchased') = (purchased_at is not null)),
  check ((status = 'removed') = (removed_at is not null))
);
create index wishlist_user_status_idx on wishlist_items(user_id, status);
create index wishlist_due_idx on wishlist_items(cooling_off_until) where status = 'waiting';

create table spending_decisions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references profiles(id) on delete cascade,
  amount_paise      bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  wishlist_item_id  uuid references wishlist_items(id) on delete set null,
  goal_id           uuid references savings_goals(id) on delete set null,
  action            decision_action not null,
  redirected_paise  bigint not null default 0 check (redirected_paise >= 0),
  avoided_paise     bigint not null default 0 check (avoided_paise >= 0),
  note              text check (char_length(note) <= 300),
  created_at        timestamptz not null default now(),
  check (redirected_paise <= amount_paise),
  check (action <> 'spent' OR redirected_paise = 0),
  check (action <> 'redirected_full' OR redirected_paise = amount_paise),
  check (action <> 'redirected_partial' OR (redirected_paise > 0 and redirected_paise < amount_paise)),
  check (action <> 'skipped' OR redirected_paise = 0),
  check (redirected_paise = 0 OR goal_id IS NOT NULL),
  check (avoided_paise <= amount_paise - redirected_paise)
);
create index spending_decisions_user_idx on spending_decisions(user_id, created_at desc);

create table goal_contributions (
  id                   uuid primary key default gen_random_uuid(),
  goal_id              uuid not null references savings_goals(id) on delete restrict,
  user_id              uuid not null references profiles(id) on delete cascade,
  amount_paise         bigint not null check (amount_paise <> 0),  -- positive = in, negative = withdrawal
  kind                 contribution_kind not null,
  spending_decision_id uuid references spending_decisions(id) on delete set null,
  occurred_at          timestamptz not null default now(),
  note                 text check (char_length(note) <= 300),
  journal_id           uuid not null,
  created_at           timestamptz not null default now(),
  check ((kind = 'withdrawal') = (amount_paise < 0)),
  check (kind <> 'withdrawal' OR amount_paise < 0),
  check (kind = 'withdrawal' OR amount_paise > 0),
  check (kind <> 'redirect' OR spending_decision_id IS NOT NULL)
);
create index goal_contributions_goal_idx on goal_contributions(goal_id, occurred_at desc);
```

Notes:

- **Goal saved amount is derived**: balance of the ledger account `(user, kind='goal', ref_id=goal_id)`.
  `goal_contributions` is the user-facing history (one row per journal affecting a goal).
- Wishlist cooling-off `until` is stamped on insert when hours > 0. A scheduled function flips
  `waiting → ready` when due and inserts an idempotent reminder notification (guarded by
  `ready_notified_at`). A lazy RPC (`process_due_wishlist()`, called on app open) does the same so the
  product works without cron and with cron.
- `spending_decisions.avoided_paise` is **informational only** ("you kept ₹X aside by not buying").
  It never creates ledger entries. Only `goal_contributions` from redirects/challenges/manual move
  money, and the decision postings must match: `action='redirected_*'` ⇒ a `goal_contribution` with
  `kind='redirect'`, `amount_paise = redirected_paise`, linked to the decision.
- `kind='withdrawal'` carries a negative `amount_paise`; the ledger posts wallet +X, goal −X.
  Goal contributions never touch expense accounts.

```sql
create table personal_challenges (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(id) on delete cascade,
  template_key  text not null check (char_length(template_key) <= 40),  -- e.g. 'save_weekly','no_spend_days','daily_goal'
  title         text not null check (char_length(title) between 1 and 80),
  description   text check (char_length(description) <= 400),
  target_value  bigint not null check (target_value > 0),
  unit          challenge_unit not null,
  goal_id       uuid references savings_goals(id) on delete set null,
  start_date    date not null,
  end_date      date not null,
  status        challenge_status not null default 'active',
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  check (end_date >= start_date),
  check (unit <> 'paise' OR goal_id IS NOT NULL)
);
create index personal_challenges_user_idx on personal_challenges(user_id, status);

create table challenge_checkins (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references personal_challenges(id) on delete cascade,
  user_id       uuid not null references profiles(id) on delete cascade,
  checkin_date  date not null,
  value         bigint not null check (value >= 0),
  note          text check (char_length(note) <= 200),
  created_at    timestamptz not null default now(),
  unique (challenge_id, checkin_date)
);
```

Challenge progress is computed in a view/function from check-ins (for days/count) or from ledger goal
contributions/decisions within the challenge window (for paise). No ranking, no sharing between users.

## 10. Ledger (the heart of the system)

Full rationale and posting recipes are in `03-financial-engine.md`. Schema:

```sql
create table ledger_accounts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete restrict,
  kind        account_kind not null,
  class       account_class not null,
  currency    char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  space_id    uuid references spaces(id) on delete restrict,   -- only for receivable / payable
  ref_id      uuid,                                             -- goal_id for goal accounts, category_id for income/expense accounts
  created_at  timestamptz not null default now(),
  constraint ledger_accounts_kind_class_ck check (
    (kind in ('wallet','goal','receivable') and class = 'asset') or
    (kind = 'payable' and class = 'liability') or
    (kind = 'income'  and class = 'income') or
    (kind = 'expense' and class = 'expense') or
    (kind = 'external' and class = 'equity')
  ),
  constraint ledger_accounts_space_ck check (
    (kind in ('receivable','payable')) = (space_id is not null)
  )
);
create unique index ledger_accounts_identity_uq
  on ledger_accounts (user_id, kind, currency, space_id, ref_id) nulls not distinct;
create index ledger_accounts_user_idx  on ledger_accounts(user_id);
create index ledger_accounts_space_idx on ledger_accounts(space_id) where space_id is not null;

create table journal_entries (
  id                    uuid primary key default gen_random_uuid(),
  actor_id              uuid not null references profiles(id) on delete restrict,
  space_id              uuid references spaces(id) on delete restrict,  -- set for every shared financial event
  kind                  journal_kind not null,
  occurred_at           timestamptz not null default now(),
  reverses_journal_id   uuid references journal_entries(id) on delete restrict,
  replaces_journal_id   uuid references journal_entries(id) on delete restrict,
  idempotency_key       text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  memo                  text check (char_length(memo) <= 300),
  created_at            timestamptz not null default now(),
  check (reverses_journal_id is null or replaces_journal_id is null or reverses_journal_id <> replaces_journal_id)
);
-- Trigger-enforced: a reversal journal must reference a journal in the same space_id (or both personal,
-- same actor), and a reversal's postings must be the exact negation of the reversed journal's postings.
create index journal_entries_space_idx on journal_entries(space_id, occurred_at desc) where space_id is not null;
create index journal_entries_actor_idx on journal_entries(actor_id, occurred_at desc) where space_id is null;
create index journal_entries_reverses_idx on journal_entries(reverses_journal_id) where reverses_journal_id is not null;
create unique index journal_entries_space_idem_uq on journal_entries(space_id, idempotency_key)
  where space_id is not null and idempotency_key is not null;
create unique index journal_entries_personal_idem_uq on journal_entries(actor_id, idempotency_key)
  where space_id is null and idempotency_key is not null;

create table ledger_postings (
  id            bigserial primary key,
  journal_id    uuid not null references journal_entries(id) on delete restrict,
  account_id    uuid not null references ledger_accounts(id) on delete restrict,
  amount_paise  bigint not null check (amount_paise <> 0 and abs(amount_paise) <= 100000000000000),
  created_at    timestamptz not null default now()
);
create index ledger_postings_journal_idx on ledger_postings(journal_id);
create index ledger_postings_account_idx on ledger_postings(account_id) include (amount_paise, journal_id);
```

Then add the deferred FKs:

```sql
alter table expenses add constraint expenses_current_journal_fk
  foreign key (current_journal_id) references journal_entries(id);
alter table settlements add constraint settlements_journal_fk
  foreign key (journal_id) references journal_entries(id);
alter table settlements add constraint settlements_reversal_journal_fk
  foreign key (reversal_journal_id) references journal_entries(id);
alter table personal_transactions add constraint personal_tx_journal_fk
  foreign key (journal_id) references journal_entries(id);
alter table goal_contributions add constraint goal_contrib_journal_fk
  foreign key (journal_id) references journal_entries(id);
```

### Ledger integrity rules (database-level, role-independent)

1. **Immutable postings.** `BEFORE UPDATE OR DELETE ON ledger_postings` raises an exception. The same
   applies to `journal_entries` (a trigger forbids UPDATE/DELETE except nothing; all corrections are
   new journals). Mistakes are fixed with reversing journals, never by editing history.
2. **Every journal balances to zero.** A `CONSTRAINT TRIGGER AFTER INSERT ON ledger_postings
   DEFERRABLE INITIALLY DEFERRED` calls `assert_journal_balanced()`: for each affected journal,
   `SUM(amount_paise) = 0`. The RPC also checks before commit for a better error message.
3. **Account currency matches journal/space.** Posting function validates `ledger_accounts.currency =
   spaces.currency` for shared journals and `= journal currency` for personal journals.
4. **No cross-user theft by construction.** Postings for shared journals may only touch accounts
   belonging to members (current or historical) of that space, or the space's receivable/payable
   accounts. Enforced in the posting helper (`post_journal`) used by every RPC.
5. **Sign convention (debit-positive):**
   - Assets (`wallet`, `goal`, `receivable`): positive = increase.
   - Liabilities (`payable`): negative = you owe more; a debit (+) reduces what you owe.
   - Income: negative balance = income earned; displayed as `-SUM`.
   - Expense: positive = expense incurred; refunds are negative postings to expense accounts.
   - Equity (`external`): balancing account for opening balances.

### Derived views (no stored balances anywhere)

```sql
create view account_balances with (security_invoker = true) as
select account_id, SUM(amount_paise)::bigint as balance_paise
from ledger_postings
group by account_id;

-- Positive net_paise = should receive. Negative = owes. Sum over a space is always 0.
create view space_member_balances with (security_invoker = true) as
select a.space_id, a.user_id, SUM(p.amount_paise)::bigint as net_paise
from ledger_postings p
join ledger_accounts a on a.id = p.account_id
where a.kind in ('receivable','payable') and a.space_id is not null
group by a.space_id, a.user_id;
```

Other views (same pattern, `security_invoker`): `goal_balances` (goal account balances),
`wallet_balances`, `personal_category_spend` (monthly personal expense by category from expense
postings + personal transactions), `space_summaries` (total spent, member count). Security comes from
RLS on the underlying tables (see file 04). Views are never `security_definer`.

**Why no materialised "balances" table:** every read is `SUM` over indexed postings for at most a few
hundred rows per user/space; correctness beats micro-optimisation. For very large spaces later, add
incremental snapshots with checksum reconciliation — not before.

## 11. Notifications, outbox, audit

```sql
create table notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references profiles(id) on delete cascade,
  category     text not null,
  type         text not null,             -- e.g. 'expense.created', 'settlement.pending', 'goal.milestone'
  title        text not null,
  body         text,
  data         jsonb not null default '{}'::jsonb,   -- {space_id, expense_id, settlement_id, ...} for deep links
  entity_type  text,
  entity_id    uuid,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index notifications_user_recent_idx on notifications(user_id, created_at desc);
create index notifications_user_unread_idx on notifications(user_id) where read_at is null;

create table notification_outbox (
  id            bigserial primary key,
  event_key     text not null unique,     -- idempotency for materialisation e.g. 'settle_confirm:<id>'
  recipient_id  uuid not null references profiles(id) on delete cascade,
  category      text not null,
  type          text not null,
  payload       jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  processed_at  timestamptz,
  attempts      integer not null default 0,
  last_error    text
);
create index notification_outbox_pending_idx on notification_outbox(created_at) where processed_at is null;

create table transaction_audit_logs (
  id           bigserial primary key,
  actor_id     uuid references profiles(id) on delete set null,
  space_id     uuid references spaces(id) on delete set null,
  entity_type  text not null,     -- 'expense','settlement','space_member','space','goal','wishlist_item','transaction','journal'
  entity_id    uuid not null,
  action       text not null,     -- 'created','edited','voided','restored','settlement.recorded','settlement.confirmed',...
  before       jsonb,
  after        jsonb,
  request_id   uuid,
  created_at   timestamptz not null default now()
);
create index audit_space_recent_idx on transaction_audit_logs(space_id, created_at desc) where space_id is not null;
create index audit_entity_idx on transaction_audit_logs(entity_type, entity_id, created_at desc);
create index audit_actor_idx on transaction_audit_logs(actor_id, created_at desc);
```

- RPCs write `notification_outbox` rows in the same transaction (cheap insert, cannot fail the
  financial work in practice, and if it does the transaction rolls back cleanly). A dispatcher
  (Postgres `pg_cron` job every few seconds / an Edge Function) materialises rows into `notifications`
  only if `notification_preferences` allows the category, and marks them processed. Failures retry
  with `attempts`/`last_error`. `Realtime` is enabled on `notifications` so the badge updates live.
- Audit logs are append-only (trigger blocks UPDATE/DELETE). They store before/after snapshots for
  non-ledger entities; for ledger changes the journals themselves are the immutable record, and the
  audit row references the journal ids.

## 12. Index and performance summary

| Access pattern | Index |
|---|---|
| Space feed (newest first) | `expenses(space_id, occurred_at desc, created_at desc)` |
| Active expenses in a space | `expenses(space_id, status)` |
| Expense children | PK/FK indexes on `expense_id` for payers, participants, items, charges, comments |
| My transactions by date | `personal_transactions(user_id, occurred_at desc)` |
| My spend by category | `personal_transactions(user_id, category_id, occurred_at desc)` |
| Ledger balance per account | `ledger_postings(account_id) include (amount_paise, journal_id)` |
| Journal lines | `ledger_postings(journal_id)` |
| Notifications | `notifications(user_id, created_at desc)` + partial unread |
| Outbox worker | partial index `where processed_at is null` |
| Audit lookups | `(space_id, created_at desc)`, `(entity_type, entity_id, …)` |
| Due wishlist | partial index on `cooling_off_until where status='waiting'` |
| Active membership checks | unique partial `(space_id, user_id) where status='active'` + `(user_id)` partial |

All queries run through RLS predicates; helper functions `is_active_member(uuid)`,
`has_space_history(uuid)`, `is_space_admin(uuid)`, `is_space_owner(uuid)` are `STABLE SECURITY DEFINER`
with `SET search_path = ''` and indexed lookups, so policies stay fast and non-recursive.

## 13. RLS overview (full matrix and policies in file 04)

Principle: **SELECT where you are entitled; no client INSERT/UPDATE/DELETE on any financial or
identity-authoritative table.** The only tables clients may write directly are their own profile's
safe columns (or via RPC) and `expense_reactions`/`expense_comments`? — recommendation: everything
goes through RPCs for uniform validation, except `profiles` self-update and `notifications` mark-read,
which are simple enough for direct RLS-controlled updates.

| Table | SELECT | Client writes |
|---|---|---|
| `profiles` | own row + basic public columns of members you share a space with (via a `public_profiles` view) | UPDATE own row only (display_name, avatar_url, currency, timezone, theme) |
| `notification_preferences` | own | own via RPC or direct |
| `spaces`, `trip_details` | active or historical members | none (RPC only) |
| `space_members` | members/historical members of that space | none |
| `space_invitations` | space admins (not the code to others; code returned by RPC on creation) | none |
| `expenses` + all children | space members/historical members | none |
| `settlements`, `settlement_confirmations` | space members/historical members | none |
| `personal_categories` | own + system defaults (`user_id is null`) | none (RPC) |
| `personal_transactions` | own only | none |
| `savings_goals`, `goal_contributions`, `wishlist_items`, `spending_decisions`, `personal_challenges`, `challenge_checkins` | own only | none (RPC) |
| `ledger_accounts` | own accounts, plus receivable/payable accounts for spaces where you have membership history | none |
| `journal_entries` | own personal journals, plus shared journals of spaces where you have history | none |
| `ledger_postings` | own accounts' postings, plus receivable/payable postings of spaces where you have history (see file 04 for the exact predicate) | none |
| `notifications` | own | UPDATE `read_at` own only |
| `notification_outbox`, `transaction_audit_logs` | audit: space members for their space; own actor rows; outbox none (service only) | none |

## 14. Migration and seed strategy

- Migrations are numbered SQL files applied with Supabase CLI (`supabase db reset`, `db push`).
- Seed data = system default personal categories only. **No mock users, groups or expenses in
  production.** Demo data for local development lives in `supabase/seed.sql` guarded by environment.
- Every migration that changes financial semantics must include tests against the finance engine fixtures
  (see file 06).
