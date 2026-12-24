-- 0002: identity, shared spaces, personal finance & goals (non-ledger tables)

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

-- ---------------------------------------------------------------------------
-- Shared spaces
-- ---------------------------------------------------------------------------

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
  destination  text check (destination is null or char_length(destination) <= 120),
  start_date   date,
  end_date     date,
  budget_paise bigint check (budget_paise is null or (budget_paise > 0 and budget_paise <= 100000000000)),
  check (start_date is null or end_date is null or end_date >= start_date)
);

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
  code        text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  token       uuid not null unique default gen_random_uuid(),
  created_by  uuid not null references profiles(id),
  expires_at  timestamptz not null default (now() + interval '7 days'),
  max_uses    integer check (max_uses is null or (max_uses > 0 and max_uses <= 500)),
  used_count  integer not null default 0 check (used_count >= 0),
  revoked_at  timestamptz,
  created_at  timestamptz not null default now(),
  check (max_uses is null or used_count <= max_uses),
  check (expires_at > created_at)
);
create index space_invitations_space_idx on space_invitations(space_id) where revoked_at is null;

-- ---------------------------------------------------------------------------
-- Personal finance (business tables; ledger postings live in 0003)
-- ---------------------------------------------------------------------------

create table personal_categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references profiles(id) on delete cascade,  -- null = system default
  kind        tx_type not null check (kind in ('income','expense')),
  system_key  text check (system_key is null or system_key ~ '^[a-z_]{2,30}$'),
  name        text not null check (char_length(trim(name)) between 1 and 40),
  icon        text,
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order  integer not null default 100,
  is_archived boolean not null default false,
  created_at  timestamptz not null default now(),
  check ((user_id is null) = (system_key is not null) or (user_id is not null and system_key is null))
);
create unique index personal_categories_system_uq on personal_categories(kind, lower(name)) where user_id is null;
create unique index personal_categories_system_key_uq on personal_categories(kind, system_key) where user_id is null and system_key is not null;
create unique index personal_categories_user_uq on personal_categories(user_id, kind, lower(name)) where user_id is not null;

-- ---------------------------------------------------------------------------
-- Goals, wishlist, decisions, challenges
-- ---------------------------------------------------------------------------

create table savings_goals (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references profiles(id) on delete cascade,
  name             text not null check (char_length(trim(name)) between 1 and 80),
  target_paise     bigint not null check (target_paise > 0 and target_paise <= 100000000000),
  deadline         date,
  cover_image_url  text,
  description      text check (description is null or char_length(description) <= 500),
  status           goal_status not null default 'active',
  completed_at     timestamptz,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((status = 'completed') = (completed_at is not null)),
  check ((status = 'archived') = (archived_at is not null))
);
create index savings_goals_user_idx on savings_goals(user_id, status);

create table wishlist_items (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references profiles(id) on delete cascade,
  name                   text not null check (char_length(trim(name)) between 1 and 100),
  estimated_price_paise  bigint check (estimated_price_paise is null or (estimated_price_paise >= 0 and estimated_price_paise <= 100000000000)),
  image_url              text,
  priority               wishlist_priority not null default 'medium',
  description            text check (description is null or char_length(description) <= 500),
  purchase_deadline      date,
  cooling_off_hours      integer not null default 24 check (cooling_off_hours between 0 and 720),
  cooling_off_until      timestamptz,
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
  note              text check (note is null or char_length(note) <= 300),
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

create table personal_challenges (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references profiles(id) on delete cascade,
  template_key  text not null check (char_length(template_key) <= 40),
  title         text not null check (char_length(title) between 1 and 80),
  description   text check (description is null or char_length(description) <= 400),
  target_value  bigint not null check (target_value > 0),
  unit          challenge_unit not null,
  goal_id       uuid references savings_goals(id) on delete set null,
  start_date    date not null,
  end_date      date not null,
  status        challenge_status not null default 'active',
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  check (end_date >= start_date),
  check (unit <> 'paise' OR goal_id IS NOT NULL),
  check ((status = 'completed') = (completed_at is not null))
);
create index personal_challenges_user_idx on personal_challenges(user_id, status);

create table challenge_checkins (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references personal_challenges(id) on delete cascade,
  user_id       uuid not null references profiles(id) on delete cascade,
  checkin_date  date not null,
  value         bigint not null check (value >= 0),
  note          text check (note is null or char_length(note) <= 200),
  created_at    timestamptz not null default now(),
  unique (challenge_id, checkin_date)
);
