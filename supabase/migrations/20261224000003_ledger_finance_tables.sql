-- 0003: ledger, expenses, settlements, personal transactions, goals money, notifications, audit

-- ---------------------------------------------------------------------------
-- Ledger (append-only)
-- ---------------------------------------------------------------------------

create table ledger_accounts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete restrict,
  kind        account_kind not null,
  class       account_class not null,
  currency    char(3) not null default 'INR' check (currency ~ '^[A-Z]{3}$'),
  space_id    uuid references spaces(id) on delete restrict,   -- only for receivable / payable
  ref_id      uuid,                                             -- goal id, category id, etc.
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
  id                   uuid primary key default gen_random_uuid(),
  actor_id             uuid not null references profiles(id) on delete restrict,
  space_id             uuid references spaces(id) on delete restrict,
  kind                 journal_kind not null,
  occurred_at          timestamptz not null default now(),
  reverses_journal_id  uuid references journal_entries(id) on delete restrict,
  replaces_journal_id  uuid references journal_entries(id) on delete restrict,
  idempotency_key      text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  memo                 text check (memo is null or char_length(memo) <= 300),
  created_at           timestamptz not null default now(),
  check (reverses_journal_id is null or replaces_journal_id is null or reverses_journal_id <> replaces_journal_id)
);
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

-- ---------------------------------------------------------------------------
-- Shared expenses
-- ---------------------------------------------------------------------------

create table expenses (
  id                    uuid primary key default gen_random_uuid(),
  space_id              uuid not null references spaces(id) on delete restrict,
  title                 text not null check (char_length(trim(title)) between 1 and 120),
  description           text check (description is null or char_length(description) <= 1000),
  category              expense_category not null default 'general',
  amount_paise          bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  base_amount_paise     bigint not null check (base_amount_paise >= 0),
  currency              char(3) not null check (currency ~ '^[A-Z]{3}$'),
  occurred_at           timestamptz not null default now(),
  payment_method        payment_method not null default 'upi',
  split_method          split_method not null,
  status                expense_status not null default 'active',
  created_by            uuid not null references profiles(id),
  version               integer not null default 1 check (version >= 1),
  idempotency_key       text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  receipt_url           text,
  receipt_path          text,
  original_currency     char(3) check (original_currency ~ '^[A-Z]{3}$'),
  original_amount_paise bigint check (original_amount_paise is null or (original_amount_paise > 0 and original_amount_paise <= 100000000000)),
  fx_rate               numeric(18,8) check (fx_rate is null or fx_rate > 0),
  current_journal_id    uuid references journal_entries(id) on delete restrict,
  voided_at             timestamptz,
  voided_by             uuid references profiles(id),
  void_reason           text check (void_reason is null or char_length(void_reason) <= 300),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check ((status = 'voided') = (voided_at is not null)),
  check ((original_currency is null) = (original_amount_paise is null)),
  check (original_currency is null or fx_rate is not null),
  check (original_currency is null or original_currency <> currency),
  check ((receipt_url is null) = (receipt_path is null))
);
create unique index expenses_idem_uq on expenses(space_id, idempotency_key)
  where idempotency_key is not null;
create index expenses_space_feed_idx on expenses(space_id, occurred_at desc, created_at desc);
create index expenses_space_status_idx on expenses(space_id, status);
create index expenses_created_by_idx on expenses(created_by);
create index expenses_category_idx on expenses(space_id, category) where status = 'active';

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
  breakdown    jsonb not null default '{}'::jsonb,
  primary key (expense_id, user_id)
);
create index expense_participants_user_idx on expense_participants(user_id);

create table expense_items (
  id             uuid primary key default gen_random_uuid(),
  expense_id     uuid not null references expenses(id) on delete cascade,
  name           text not null check (char_length(trim(name)) between 1 and 120),
  quantity       numeric(10,3) not null default 1 check (quantity > 0),
  amount_paise   bigint not null check (amount_paise >= 0 and amount_paise <= 100000000000),
  position       integer not null default 0,
  split_method   split_method not null default 'equal',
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
  id                uuid primary key default gen_random_uuid(),
  expense_id        uuid not null references expenses(id) on delete cascade,
  kind              charge_kind not null,
  label             text check (label is null or char_length(label) <= 60),
  amount_paise      bigint not null check (amount_paise <> 0 and amount_paise <= 100000000000 and amount_paise >= -100000000000),
  allocation        charge_allocation not null default 'proportional',
  allocation_config jsonb not null default '{}'::jsonb,
  position          integer not null default 0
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
  resolution   text check (resolution is null or char_length(resolution) <= 500),
  created_at   timestamptz not null default now()
);
create index expense_flags_open_idx on expense_flags(expense_id) where status = 'open';

-- ---------------------------------------------------------------------------
-- Settlements
-- ---------------------------------------------------------------------------

create table settlements (
  id                  uuid primary key default gen_random_uuid(),
  space_id            uuid not null references spaces(id) on delete restrict,
  from_user_id        uuid not null references profiles(id),
  to_user_id          uuid not null references profiles(id),
  amount_paise        bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  currency            char(3) not null check (currency ~ '^[A-Z]{3}$'),
  method              settlement_method not null default 'upi',
  status              settlement_status not null default 'pending',
  note                text check (note is null or char_length(note) <= 300),
  reference           text check (reference is null or char_length(reference) <= 120),
  idempotency_key     text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  created_by          uuid not null references profiles(id),
  journal_id          uuid references journal_entries(id) on delete restrict,
  reversal_journal_id uuid references journal_entries(id) on delete restrict,
  created_at          timestamptz not null default now(),
  confirmed_at        timestamptz,
  disputed_at         timestamptz,
  cancelled_at        timestamptz,
  reversed_at         timestamptz,
  reversed_by         uuid references profiles(id),
  reversal_reason     text check (reversal_reason is null or char_length(reversal_reason) <= 300),
  check (from_user_id <> to_user_id),
  check ((status in ('confirmed','reversed')) = (confirmed_at is not null and journal_id is not null)),
  check (status <> 'disputed' or disputed_at is not null),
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
  comment        text check (comment is null or char_length(comment) <= 500),
  created_at     timestamptz not null default now()
);
create index settlement_confirmations_settlement_idx on settlement_confirmations(settlement_id, created_at);

-- ---------------------------------------------------------------------------
-- Personal transactions & goal contributions
-- ---------------------------------------------------------------------------

create table personal_transactions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references profiles(id) on delete cascade,
  type            tx_type not null check (type in ('income','expense','refund')),
  amount_paise    bigint not null check (amount_paise > 0 and amount_paise <= 100000000000),
  category_id     uuid references personal_categories(id),
  title           text not null check (char_length(trim(title)) between 1 and 120),
  note            text check (note is null or char_length(note) <= 1000),
  tag             tx_tag,
  occurred_at     timestamptz not null default now(),
  refund_of       uuid references personal_transactions(id),
  idempotency_key text check (idempotency_key is null or char_length(idempotency_key) between 8 and 100),
  journal_id      uuid not null references journal_entries(id) on delete restrict,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  check ((type = 'refund') = (refund_of is not null)),
  check (type <> 'refund' or category_id is not null)
);
create unique index personal_tx_idem_uq on personal_transactions(user_id, idempotency_key)
  where idempotency_key is not null;
create index personal_tx_user_date_idx on personal_transactions(user_id, occurred_at desc);
create index personal_tx_user_cat_idx on personal_transactions(user_id, category_id, occurred_at desc);

create table goal_contributions (
  id                   uuid primary key default gen_random_uuid(),
  goal_id              uuid not null references savings_goals(id) on delete restrict,
  user_id              uuid not null references profiles(id) on delete cascade,
  amount_paise         bigint not null check (amount_paise <> 0 and abs(amount_paise) <= 100000000000),
  kind                 contribution_kind not null,
  spending_decision_id uuid references spending_decisions(id) on delete set null,
  occurred_at          timestamptz not null default now(),
  note                 text check (note is null or char_length(note) <= 300),
  journal_id           uuid not null references journal_entries(id) on delete restrict,
  created_at           timestamptz not null default now(),
  check ((kind = 'withdrawal') = (amount_paise < 0)),
  check (kind <> 'redirect' OR spending_decision_id IS NOT NULL)
);
create index goal_contributions_goal_idx on goal_contributions(goal_id, occurred_at desc);

-- ---------------------------------------------------------------------------
-- Notifications & audit
-- ---------------------------------------------------------------------------

create table notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references profiles(id) on delete cascade,
  category     text not null,
  type         text not null,
  title        text not null,
  body         text,
  data         jsonb not null default '{}'::jsonb,
  entity_type  text,
  entity_id    uuid,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index notifications_user_recent_idx on notifications(user_id, created_at desc);
create index notifications_user_unread_idx on notifications(user_id) where read_at is null;

create table notification_outbox (
  id            bigserial primary key,
  event_key     text not null unique,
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
  entity_type  text not null,
  entity_id    uuid not null,
  action       text not null,
  before       jsonb,
  after        jsonb,
  request_id   uuid,
  created_at   timestamptz not null default now()
);
create index audit_space_recent_idx on transaction_audit_logs(space_id, created_at desc) where space_id is not null;
create index audit_entity_idx on transaction_audit_logs(entity_type, entity_id, created_at desc);
create index audit_actor_idx on transaction_audit_logs(actor_id, created_at desc);
