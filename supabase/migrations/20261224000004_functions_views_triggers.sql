-- 0004: trigger functions, invariants, ledger helpers, views, seed-independent functions

-- ---------------------------------------------------------------------------
-- Generic triggers
-- ---------------------------------------------------------------------------

create function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;

create function public.forbid_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are append-only and cannot be %', tg_table_name, lower(tg_op)
    using errcode = '42501';
end $$;

-- ---------------------------------------------------------------------------
-- Append-only enforcement
-- ---------------------------------------------------------------------------

create trigger ledger_postings_immutable before update or delete on public.ledger_postings
  for each row execute function public.forbid_mutation();
create trigger journal_entries_immutable before update or delete on public.journal_entries
  for each row execute function public.forbid_mutation();
create trigger audit_logs_immutable before update or delete on public.transaction_audit_logs
  for each row execute function public.forbid_mutation();

-- ---------------------------------------------------------------------------
-- Journal balance invariant (deferred to commit)
-- ---------------------------------------------------------------------------

create function public.assert_journal_balanced()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sum bigint;
begin
  select coalesce(sum(amount_paise), 0) into v_sum
  from public.ledger_postings where journal_id = new.journal_id;
  if v_sum <> 0 then
    raise exception 'journal_not_balanced: journal % sums to % paise', new.journal_id, v_sum
      using errcode = '23514';
  end if;
  return null;
end $$;

create constraint trigger ledger_postings_balanced
  after insert on public.ledger_postings
  deferrable initially deferred
  for each row execute function public.assert_journal_balanced();

-- ---------------------------------------------------------------------------
-- Expense invariants (deferred to commit)
-- ---------------------------------------------------------------------------

create function public.assert_expense_invariants(p_expense_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.expenses%rowtype;
  v_space_currency char(3);
  v_sum bigint;
  v_count integer;
begin
  select * into e from public.expenses where id = p_expense_id;
  if not found then return; end if;
  if e.status = 'voided' then return; end if;

  select sp.currency into v_space_currency from public.spaces sp where sp.id = e.space_id;
  if v_space_currency is null or e.currency <> v_space_currency then
    raise exception 'expense_currency_mismatch' using errcode = '23514';
  end if;

  select coalesce(sum(amount_paise), 0), count(*) into v_sum, v_count
  from public.expense_payers where expense_id = p_expense_id;
  if v_count = 0 or v_sum <> e.amount_paise then
    raise exception 'expense_payers_sum_mismatch: payers sum to %, expense is %', v_sum, e.amount_paise
      using errcode = '23514';
  end if;

  select coalesce(sum(share_paise), 0), count(*) into v_sum, v_count
  from public.expense_participants where expense_id = p_expense_id;
  if v_sum <> e.amount_paise then
    raise exception 'expense_shares_sum_mismatch: shares sum to %, expense is %', v_sum, e.amount_paise
      using errcode = '23514';
  end if;

  select coalesce(sum(amount_paise), 0) into v_sum
  from public.expense_charges where expense_id = p_expense_id;
  if e.base_amount_paise + v_sum <> e.amount_paise then
    raise exception 'expense_charges_sum_mismatch: base % + charges % <> total %',
      e.base_amount_paise, v_sum, e.amount_paise
      using errcode = '23514';
  end if;

  if e.split_method = 'itemized' then
    select coalesce(sum(amount_paise), 0), count(*) into v_sum, v_count
    from public.expense_items where expense_id = p_expense_id;
    if v_count = 0 or v_sum <> e.base_amount_paise then
      raise exception 'expense_items_sum_mismatch: items sum to %, base is %', v_sum, e.base_amount_paise
        using errcode = '23514';
    end if;
    select count(*) into v_count
    from public.expense_items i
    where i.expense_id = p_expense_id
      and not exists (select 1 from public.expense_item_participants ip where ip.item_id = i.id);
    if v_count > 0 then
      raise exception 'expense_item_without_participants' using errcode = '23514';
    end if;
  end if;

  select count(*) into v_count
  from (
    select user_id from public.expense_payers where expense_id = p_expense_id
    union
    select user_id from public.expense_participants where expense_id = p_expense_id
  ) u
  where not exists (
    select 1 from public.space_members sm
    where sm.space_id = e.space_id and sm.user_id = u.user_id
  );
  if v_count > 0 then
    raise exception 'expense_user_not_space_member' using errcode = '23514';
  end if;

  if e.original_currency is not null then
    if e.amount_paise <> round(e.original_amount_paise::numeric * e.fx_rate)::bigint then
      raise exception 'expense_fx_mismatch' using errcode = '23514';
    end if;
  end if;
end $$;

create function public.trg_expense_row_invariants()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.assert_expense_invariants(coalesce(new.id, old.id));
  return null;
end $$;

create function public.trg_expense_child_invariants()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform public.assert_expense_invariants(coalesce(new.expense_id, old.expense_id));
  return null;
end $$;

create function public.trg_expense_item_participant_invariants()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_item uuid := coalesce(new.item_id, old.item_id);
  v_expense uuid;
begin
  select expense_id into v_expense from public.expense_items where id = v_item;
  if v_expense is not null then
    perform public.assert_expense_invariants(v_expense);
  end if;
  return null;
end $$;

create constraint trigger expenses_invariants
  after insert or update or delete on public.expenses
  deferrable initially deferred
  for each row execute function public.trg_expense_row_invariants();

create constraint trigger expense_payers_invariants
  after insert or update or delete on public.expense_payers
  deferrable initially deferred
  for each row execute function public.trg_expense_child_invariants();

create constraint trigger expense_participants_invariants
  after insert or update or delete on public.expense_participants
  deferrable initially deferred
  for each row execute function public.trg_expense_child_invariants();

create constraint trigger expense_items_invariants
  after insert or update or delete on public.expense_items
  deferrable initially deferred
  for each row execute function public.trg_expense_child_invariants();

create constraint trigger expense_charges_invariants
  after insert or update or delete on public.expense_charges
  deferrable initially deferred
  for each row execute function public.trg_expense_child_invariants();

create constraint trigger expense_item_participants_invariants
  after insert or delete on public.expense_item_participants
  deferrable initially deferred
  for each row execute function public.trg_expense_item_participant_invariants();

-- ---------------------------------------------------------------------------
-- Space / trip guards
-- ---------------------------------------------------------------------------

create function public.trip_details_check()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.spaces where id = new.space_id and type = 'trip') then
    raise exception 'trip_details require a trip space' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger trip_details_type_check before insert or update on public.trip_details
  for each row execute function public.trip_details_check();

create function public.spaces_guard_updates()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.type <> old.type then
    raise exception 'space_type_immutable' using errcode = '23514';
  end if;
  if new.currency <> old.currency
     and exists (select 1 from public.journal_entries j where j.space_id = old.id) then
    raise exception 'space_currency_locked: currency cannot change after financial activity'
      using errcode = '23514';
  end if;
  return new;
end $$;

create trigger spaces_guard before update on public.spaces
  for each row execute function public.spaces_guard_updates();

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger spaces_updated_at before update on public.spaces
  for each row execute function public.set_updated_at();
create trigger expenses_updated_at before update on public.expenses
  for each row execute function public.set_updated_at();
create trigger personal_transactions_updated_at before update on public.personal_transactions
  for each row execute function public.set_updated_at();
create trigger savings_goals_updated_at before update on public.savings_goals
  for each row execute function public.set_updated_at();
create trigger wishlist_items_updated_at before update on public.wishlist_items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Views (never security definer; RLS of the querying user applies)
-- ---------------------------------------------------------------------------

create view public.account_balances with (security_invoker = true) as
select account_id, sum(amount_paise)::bigint as balance_paise
from public.ledger_postings
group by account_id;

create view public.space_member_balances with (security_invoker = true) as
select a.space_id, a.user_id, sum(p.amount_paise)::bigint as net_paise
from public.ledger_postings p
join public.ledger_accounts a on a.id = p.account_id
where a.kind in ('receivable', 'payable') and a.space_id is not null
group by a.space_id, a.user_id;

-- ---------------------------------------------------------------------------
-- Internal ledger helpers (NOT granted to API roles)
-- ---------------------------------------------------------------------------

create function public.ensure_account(
  p_user uuid,
  p_kind public.account_kind,
  p_currency char(3),
  p_space uuid default null,
  p_ref uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_class public.account_class;
  v_id uuid;
begin
  v_class := case
    when p_kind in ('wallet','goal','receivable') then 'asset'::public.account_class
    when p_kind = 'payable' then 'liability'::public.account_class
    when p_kind = 'income' then 'income'::public.account_class
    when p_kind = 'expense' then 'expense'::public.account_class
    else 'equity'::public.account_class
  end;
  insert into public.ledger_accounts (user_id, kind, class, currency, space_id, ref_id)
  values (p_user, p_kind, v_class, p_currency, p_space, p_ref)
  on conflict (user_id, kind, currency, space_id, ref_id) do nothing;
  select id into v_id
  from public.ledger_accounts
  where user_id = p_user and kind = p_kind and currency = p_currency
    and space_id is not distinct from p_space
    and ref_id is not distinct from p_ref;
  return v_id;
end $$;

/*
 * post_journal: the ONLY way journal entries and postings are ever created.
 * p_lines: jsonb array of {user_id, kind, space_id?, ref_id?, amount_paise}
 * (amount_paise as json number or string, coerced to bigint).
 * Validates:
 *  - every posting account belongs to the right scope (space vs personal)
 *  - space currency is respected and line users have membership history
 *  - the journal sums to zero
 *  - a reversal journal exactly negates the referenced journal (per account)
 */
create function public.post_journal(
  p_actor uuid,
  p_space_id uuid,
  p_currency char(3),
  p_kind public.journal_kind,
  p_occurred_at timestamptz,
  p_reverses uuid,
  p_replaces uuid,
  p_idem text,
  p_memo text,
  p_lines jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_journal uuid;
  v_line jsonb;
  v_user uuid;
  v_kind public.account_kind;
  v_space uuid;
  v_ref uuid;
  v_amount bigint;
  v_account uuid;
  v_total bigint := 0;
  v_effective_currency char(3);
  v_orig_space uuid;
  v_orig_kind public.journal_kind;
  v_bad bigint;
begin
  if p_actor is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'journal_has_no_postings' using errcode = '22023';
  end if;

  if p_space_id is not null then
    select currency into v_effective_currency from public.spaces where id = p_space_id;
    if v_effective_currency is null then
      raise exception 'space_not_found' using errcode = 'P0002';
    end if;
    if v_effective_currency <> p_currency then
      raise exception 'currency_mismatch' using errcode = '22023';
    end if;
  else
    v_effective_currency := p_currency;
  end if;

  if p_reverses is not null then
    select space_id, kind into v_orig_space, v_orig_kind from public.journal_entries where id = p_reverses;
    if not found then
      raise exception 'reversed_journal_not_found' using errcode = 'P0002';
    end if;
    if v_orig_space is distinct from p_space_id then
      raise exception 'reversal_scope_mismatch' using errcode = '22023';
    end if;
  end if;

  insert into public.journal_entries
    (actor_id, space_id, kind, occurred_at, reverses_journal_id, replaces_journal_id, idempotency_key, memo)
  values
    (p_actor, p_space_id, p_kind, coalesce(p_occurred_at, now()), p_reverses, p_replaces, p_idem, p_memo)
  returning id into v_journal;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_user := (v_line->>'user_id')::uuid;
    v_kind := (v_line->>'kind')::public.account_kind;
    v_space := nullif(v_line->>'space_id', '')::uuid;
    v_ref := nullif(v_line->>'ref_id', '')::uuid;
    v_amount := (v_line->>'amount_paise')::bigint;

    if v_user is null or v_amount is null or v_amount = 0 then
      raise exception 'invalid_posting_line' using errcode = '22023';
    end if;
    if abs(v_amount) > 100000000000000 then
      raise exception 'posting_amount_too_large' using errcode = '22023';
    end if;

    if p_space_id is not null then
      -- shared journal: only wallet / receivable / payable / expense lines of space members
      if v_kind not in ('wallet','receivable','payable','expense') then
        raise exception 'invalid_shared_posting_kind: %', v_kind using errcode = '22023';
      end if;
      if not exists (
        select 1 from public.space_members sm
        where sm.space_id = p_space_id and sm.user_id = v_user
      ) then
        raise exception 'posting_user_not_space_member' using errcode = '42501';
      end if;
      if v_kind in ('receivable','payable') then
        if v_space is distinct from p_space_id then
          raise exception 'receivable_payable_space_mismatch' using errcode = '22023';
        end if;
        v_ref := p_space_id;
      else
        if v_space is not null then
          raise exception 'wallet_expense_space_must_be_null' using errcode = '22023';
        end if;
      end if;
    else
      -- personal journal: only own accounts, only personal account kinds
      if v_user <> p_actor then
        raise exception 'personal_journal_cross_user' using errcode = '42501';
      end if;
      if v_kind not in ('wallet','goal','income','expense','external') then
        raise exception 'invalid_personal_posting_kind: %', v_kind using errcode = '22023';
      end if;
      if v_space is not null then
        raise exception 'personal_posting_space_must_be_null' using errcode = '22023';
      end if;
    end if;

    v_account := public.ensure_account(v_user, v_kind, v_effective_currency, v_space, v_ref);
    insert into public.ledger_postings (journal_id, account_id, amount_paise)
    values (v_journal, v_account, v_amount);
    v_total := v_total + v_amount;
  end loop;

  if v_total <> 0 then
    raise exception 'journal_not_balanced: postings sum to % paise', v_total using errcode = '23514';
  end if;

  if p_reverses is not null then
    select count(*) into v_bad from (
      select account_id
      from public.ledger_postings
      where journal_id in (p_reverses, v_journal)
      group by account_id
      having sum(amount_paise) <> 0
    ) x;
    if v_bad > 0 then
      raise exception 'reversal_must_exactly_negate_original' using errcode = '23514';
    end if;
  end if;

  return v_journal;
end $$;

create function public.space_net(p_space uuid, p_user uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount_paise), 0)::bigint
  from public.ledger_postings p
  join public.ledger_accounts a on a.id = p.account_id
  where a.space_id = p_space and a.user_id = p_user
    and a.kind in ('receivable', 'payable');
$$;

create function public.wallet_balance(p_user uuid, p_currency char(3) default 'INR')
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount_paise), 0)::bigint
  from public.ledger_postings p
  join public.ledger_accounts a on a.id = p.account_id
  where a.user_id = p_user and a.kind = 'wallet' and a.currency = p_currency;
$$;

create function public.goal_balance(p_goal uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount_paise), 0)::bigint
  from public.ledger_postings p
  join public.ledger_accounts a on a.id = p.account_id
  where a.kind = 'goal' and a.ref_id = p_goal;
$$;

create function public.write_audit(
  p_actor uuid,
  p_space uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_before jsonb,
  p_after jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.transaction_audit_logs (actor_id, space_id, entity_type, entity_id, action, before, after)
  values (p_actor, p_space, p_entity_type, p_entity_id, p_action, p_before, p_after);
$$;

create function public.enqueue_notification(
  p_event_key text,
  p_recipient uuid,
  p_category text,
  p_type text,
  p_payload jsonb default '{}'::jsonb
) returns void language sql security definer set search_path = '' as $$
  insert into public.notification_outbox (event_key, recipient_id, category, type, payload)
  values (p_event_key, p_recipient, p_category, p_type, p_payload)
  on conflict (event_key) do nothing;
$$;

-- ---------------------------------------------------------------------------
-- Default personal categories (system rows: user_id = null)
-- ---------------------------------------------------------------------------

insert into public.personal_categories (user_id, kind, system_key, name, icon, color, sort_order) values
  (null, 'expense', 'food',          'Food & Dining',        'utensils',    '#E4572E', 10),
  (null, 'expense', 'groceries',     'Groceries',            'shopping-basket', '#4C956C', 20),
  (null, 'expense', 'transport',     'Transport',            'bus',         '#2A6F97', 30),
  (null, 'expense', 'accommodation', 'Stay & Accommodation', 'bed',         '#7B4B94', 40),
  (null, 'expense', 'activities',    'Activities',           'ticket',      '#F2B441', 50),
  (null, 'expense', 'shopping',      'Shopping',             'shopping-bag','#C43D5B', 60),
  (null, 'expense', 'entertainment', 'Entertainment',        'film',        '#5E60CE', 70),
  (null, 'expense', 'education',     'Education',            'book-open',   '#0F8B8D', 80),
  (null, 'expense', 'rent',          'Rent / Hostel',        'home',        '#8D6E63', 90),
  (null, 'expense', 'bills',         'Bills & Recharge',     'zap',         '#B7791F', 100),
  (null, 'expense', 'health',        'Health',               'heart-pulse', '#D64550', 110),
  (null, 'expense', 'gifts',         'Gifts & Donations',    'gift',        '#D81B60', 120),
  (null, 'expense', 'utilities',     'Utilities',            'droplets',    '#3A86FF', 130),
  (null, 'expense', 'general',       'General',              'receipt',     '#6B7280', 140),
  (null, 'expense', 'other',         'Other',                'more-horizontal', '#6B7280', 150),
  (null, 'income',  'allowance',     'Allowance',            'piggy-bank',  '#1E8E5A', 10),
  (null, 'income',  'stipend',       'Stipend / Salary',     'briefcase',   '#1E8E5A', 20),
  (null, 'income',  'freelance',     'Freelance',            'laptop',      '#0F8B8D', 30),
  (null, 'income',  'gifts_income',  'Gifts Received',       'gift',        '#D81B60', 40),
  (null, 'income',  'other_income',  'Other Income',         'coins',       '#6B7280', 50);

-- ---------------------------------------------------------------------------
-- Revoke internal helper execution from API roles (grants for RPCs are in 0006)
-- ---------------------------------------------------------------------------

revoke all on function public.post_journal(uuid, uuid, char, public.journal_kind, timestamptz, uuid, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.ensure_account(uuid, public.account_kind, char, uuid, uuid) from public, anon, authenticated;
revoke all on function public.space_net(uuid, uuid) from public, anon, authenticated;
revoke all on function public.wallet_balance(uuid, char) from public, anon, authenticated;
revoke all on function public.goal_balance(uuid) from public, anon, authenticated;
revoke all on function public.write_audit(uuid, uuid, text, uuid, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.enqueue_notification(text, uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.assert_expense_invariants(uuid) from public, anon, authenticated;
revoke all on function public.trg_expense_row_invariants() from public, anon, authenticated;
revoke all on function public.trg_expense_child_invariants() from public, anon, authenticated;
revoke all on function public.trg_expense_item_participant_invariants() from public, anon, authenticated;
revoke all on function public.assert_journal_balanced() from public, anon, authenticated;
