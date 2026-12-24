-- 0009: personal finance, goals, wishlist, spending decisions, challenges, notifications RPCs

-- ---------------------------------------------------------------------------
-- Opening balance
-- ---------------------------------------------------------------------------

create or replace function public.record_opening_balance(p_amount_paise bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_currency char(3);
  v_journal uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'invalid_amount' using errcode = 'P0001', detail = 'Amount must be more than zero'; end if;
  if p_amount_paise > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select currency into v_currency from public.profiles where id = v_uid;
  if v_currency is null then raise exception 'profile_not_found' using errcode = 'P0001'; end if;
  v_journal := public.post_journal(v_uid, null, v_currency, 'opening_balance'::public.journal_kind, now(), null, null, null, 'Opening balance',
    jsonb_build_array(
      jsonb_build_object('user_id', v_uid::text, 'kind', 'wallet', 'amount_paise', p_amount_paise),
      jsonb_build_object('user_id', v_uid::text, 'kind', 'external', 'amount_paise', -p_amount_paise)));
  perform public.write_audit(v_uid, null, 'ledger_journal', v_journal, 'opening_balance.recorded', null,
    jsonb_build_object('journal_id', v_journal::text, 'amount_paise', p_amount_paise));
  perform public.dispatch_notifications();
  return jsonb_build_object('journal_id', v_journal, 'wallet_balance_paise', public.wallet_balance(v_uid, v_currency));
end $$;

-- ---------------------------------------------------------------------------
-- Personal transactions
-- ---------------------------------------------------------------------------

create or replace function public.prepare_personal_tx(p_user uuid, p_payload jsonb, p_existing public.personal_transactions)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_has_existing boolean := p_existing.id is not null;
  v_type_text text; v_type public.tx_type; v_expected text;
  v_amount bigint; v_title text; v_note text; v_tag_text text; v_tag public.tx_tag; v_occ timestamptz;
  v_cat_txt text; v_cat_id uuid; v_cat public.personal_categories%rowtype;
  v_ref_of uuid; v_ref public.personal_transactions%rowtype;
begin
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  v_type_text := coalesce(nullif(p_payload->>'type', ''), case when v_has_existing then p_existing.type::text else '' end);
  if not (v_type_text = any(enum_range(null::public.tx_type)::text[])) then raise exception 'invalid_type' using errcode = 'P0001'; end if;
  v_type := v_type_text::public.tx_type;
  v_expected := case when v_type = 'income' then 'income' else 'expense' end;

  v_amount := coalesce(public.as_bigint(p_payload->'amount_paise', 'amount'), case when v_has_existing then p_existing.amount_paise end);
  if v_amount is null or v_amount <= 0 then raise exception 'invalid_amount' using errcode = 'P0001', detail = 'Amount must be more than zero'; end if;
  if v_amount > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;

  v_title := btrim(coalesce(p_payload->>'title', case when v_has_existing then p_existing.title end, ''));
  if char_length(v_title) not between 1 and 120 then raise exception 'invalid_title' using errcode = 'P0001'; end if;
  if p_payload ? 'note' then v_note := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  elsif v_has_existing then v_note := p_existing.note; end if;
  if char_length(coalesce(v_note, '')) > 1000 then raise exception 'note_too_long' using errcode = 'P0001'; end if;

  if p_payload ? 'tag' then
    v_tag_text := nullif(p_payload->>'tag', '');
    if v_tag_text is not null then
      if not (v_tag_text = any(enum_range(null::public.tx_tag)::text[])) then raise exception 'invalid_tag' using errcode = 'P0001'; end if;
      v_tag := v_tag_text::public.tx_tag;
    end if;
  elsif v_has_existing then v_tag := p_existing.tag; end if;

  if p_payload ? 'occurred_at' and nullif(p_payload->>'occurred_at', '') is not null then
    begin
      v_occ := (p_payload->>'occurred_at')::timestamptz;
    exception when others then raise exception 'invalid_occurred_at' using errcode = 'P0001'; end;
  elsif v_has_existing then v_occ := p_existing.occurred_at;
  else v_occ := now(); end if;

  if v_has_existing then v_cat_id := p_existing.category_id; end if;
  if p_payload ? 'category_id' and nullif(p_payload->>'category_id', '') is not null then
    v_cat_txt := p_payload->>'category_id';
    if not public.is_uuid(v_cat_txt) then raise exception 'invalid_category' using errcode = 'P0001'; end if;
    v_cat_id := v_cat_txt::uuid;
  end if;
  if v_cat_id is not null then
    select * into v_cat from public.personal_categories where id = v_cat_id;
    if not found or (v_cat.user_id is not null and v_cat.user_id <> p_user) or v_cat.kind::text <> v_expected then
      raise exception 'invalid_category' using errcode = 'P0001', detail = 'Choose a category that matches this type';
    end if;
    if v_cat.is_archived and not (v_has_existing and p_existing.category_id = v_cat_id) then
      raise exception 'invalid_category' using errcode = 'P0001', detail = 'That category is archived';
    end if;
  end if;

  if v_type = 'refund' then
    v_ref_of := case when v_has_existing and p_existing.type = 'refund' then p_existing.refund_of else null end;
    if p_payload ? 'refund_of' and nullif(p_payload->>'refund_of', '') is not null then
      v_cat_txt := p_payload->>'refund_of';
      if not public.is_uuid(v_cat_txt) then raise exception 'invalid_refund_reference' using errcode = 'P0001'; end if;
      if v_ref_of is not null and v_ref_of <> v_cat_txt::uuid then
        raise exception 'refund_reference_immutable' using errcode = 'P0001', detail = 'A refund always points to the same original expense';
      end if;
      v_ref_of := v_cat_txt::uuid;
    end if;
    if v_ref_of is null then raise exception 'refund_reference_required' using errcode = 'P0001', detail = 'Choose the expense being refunded'; end if;
    select * into v_ref from public.personal_transactions where id = v_ref_of and user_id = p_user;
    if v_ref.id is null or v_ref.type <> 'expense' then raise exception 'invalid_refund_reference' using errcode = 'P0001'; end if;
    if v_cat_id is null then v_cat_id := v_ref.category_id; end if;
    select * into v_cat from public.personal_categories where id = v_cat_id;
    if v_cat.id is null or v_cat.kind::text <> 'expense' or (v_cat.user_id is not null and v_cat.user_id <> p_user) then
      raise exception 'invalid_category' using errcode = 'P0001';
    end if;
  else
    v_ref_of := null;
    if v_cat_id is null then
      select id into v_cat_id from public.personal_categories
      where user_id is null and kind::text = v_expected
        and system_key = case when v_type = 'income' then 'other_income' else 'general' end;
    end if;
    if v_cat_id is null then raise exception 'invalid_category' using errcode = 'P0001'; end if;
  end if;

  return jsonb_build_object('type', v_type::text, 'amount_paise', v_amount, 'category_id', v_cat_id::text,
    'title', v_title, 'note', v_note, 'tag', v_tag::text, 'occurred_at', to_jsonb(v_occ),
    'refund_of', v_ref_of::text,
    'idempotency_key', nullif(btrim(coalesce(p_payload->>'idempotency_key', '')), ''));
end $$;

create or replace function public.personal_tx_lines(p_user uuid, p_norm jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case p_norm->>'type'
    when 'income' then jsonb_build_array(
      jsonb_build_object('user_id', p_user::text, 'kind', 'wallet', 'amount_paise', (p_norm->>'amount_paise')::bigint),
      jsonb_build_object('user_id', p_user::text, 'kind', 'income', 'ref_id', p_norm->>'category_id', 'amount_paise', -((p_norm->>'amount_paise')::bigint)))
    when 'expense' then jsonb_build_array(
      jsonb_build_object('user_id', p_user::text, 'kind', 'wallet', 'amount_paise', -((p_norm->>'amount_paise')::bigint)),
      jsonb_build_object('user_id', p_user::text, 'kind', 'expense', 'ref_id', p_norm->>'category_id', 'amount_paise', (p_norm->>'amount_paise')::bigint))
    else jsonb_build_array(
      jsonb_build_object('user_id', p_user::text, 'kind', 'wallet', 'amount_paise', (p_norm->>'amount_paise')::bigint),
      jsonb_build_object('user_id', p_user::text, 'kind', 'expense', 'ref_id', p_norm->>'category_id', 'amount_paise', -((p_norm->>'amount_paise')::bigint)))
  end;
$$;

create or replace function public.create_personal_transaction(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_currency char(3);
  v_norm jsonb;
  v_key text;
  v_existing public.personal_transactions%rowtype;
  v_journal uuid;
  v_id uuid := gen_random_uuid();
  v_kind public.journal_kind;
  v_row public.personal_transactions%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  v_key := nullif(btrim(coalesce(p_payload->>'idempotency_key', '')), '');
  if v_key is not null and char_length(v_key) not between 8 and 100 then raise exception 'invalid_idempotency_key' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  if v_key is not null then
    select * into v_existing from public.personal_transactions where user_id = v_uid and idempotency_key = v_key;
    if v_existing.id is not null then
      return jsonb_build_object('id', v_existing.id, 'journal_id', v_existing.journal_id, 'idempotent_replay', true);
    end if;
  end if;
  select currency into v_currency from public.profiles where id = v_uid;
  v_norm := public.prepare_personal_tx(v_uid, p_payload, null);
  v_kind := case v_norm->>'type' when 'income' then 'personal_income' when 'expense' then 'personal_expense' else 'personal_refund' end;
  v_journal := public.post_journal(v_uid, null, v_currency, v_kind, (v_norm->>'occurred_at')::timestamptz,
    null, null, 'tx:' || coalesce(v_key, v_id::text), v_norm->>'title', public.personal_tx_lines(v_uid, v_norm));

  insert into public.personal_transactions (id, user_id, type, amount_paise, category_id, title, note, tag, occurred_at,
    refund_of, idempotency_key, journal_id)
  values (v_id, v_uid, (v_norm->>'type')::public.tx_type, (v_norm->>'amount_paise')::bigint, (v_norm->>'category_id')::uuid,
    v_norm->>'title', v_norm->>'note', nullif(v_norm->>'tag', '')::public.tx_tag, (v_norm->>'occurred_at')::timestamptz,
    nullif(v_norm->>'refund_of', '')::uuid, v_key, v_journal)
  returning * into v_row;
  perform public.write_audit(v_uid, null, 'personal_transaction', v_id, 'transaction.created', null,
    v_norm || jsonb_build_object('id', v_id::text, 'journal_id', v_journal::text));
  perform public.dispatch_notifications();
  return jsonb_build_object('id', v_id, 'journal_id', v_journal, 'idempotent_replay', false);
end $$;

create or replace function public.update_personal_transaction(p_id uuid, p_expected_updated_at timestamptz, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.personal_transactions%rowtype;
  v_currency char(3);
  v_norm jsonb;
  v_kind public.journal_kind;
  v_reversal uuid;
  v_journal uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_row from public.personal_transactions where id = p_id and user_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'transaction_not_found' using errcode = 'P0001'; end if;
  if p_expected_updated_at is null or date_trunc('milliseconds', v_row.updated_at) <> date_trunc('milliseconds', p_expected_updated_at) then
    raise exception 'version_conflict' using errcode = 'P0001', detail = 'This transaction was changed elsewhere — reload and try again';
  end if;
  select currency into v_currency from public.profiles where id = v_uid;
  v_norm := public.prepare_personal_tx(v_uid, p_payload, v_row);
  v_kind := case v_norm->>'type' when 'income' then 'personal_income' when 'expense' then 'personal_expense' else 'personal_refund' end;
  v_reversal := public.reverse_journal(v_uid, null, v_row.journal_id, v_kind, null, 'Reversal of edit: ' || v_row.title);
  v_journal := public.post_journal(v_uid, null, v_currency, v_kind, (v_norm->>'occurred_at')::timestamptz,
    null, v_row.journal_id, null, v_norm->>'title', public.personal_tx_lines(v_uid, v_norm));

  update public.personal_transactions set
    type = (v_norm->>'type')::public.tx_type, amount_paise = (v_norm->>'amount_paise')::bigint,
    category_id = (v_norm->>'category_id')::uuid, title = v_norm->>'title', note = v_norm->>'note',
    tag = nullif(v_norm->>'tag', '')::public.tx_tag, occurred_at = (v_norm->>'occurred_at')::timestamptz,
    refund_of = nullif(v_norm->>'refund_of', '')::uuid, journal_id = v_journal, updated_at = now()
  where id = p_id returning * into v_row;

  perform public.write_audit(v_uid, null, 'personal_transaction', p_id, 'transaction.updated', to_jsonb(v_row),
    v_norm || jsonb_build_object('id', p_id::text, 'journal_id', v_journal::text, 'reversal_journal_id', v_reversal::text));
  return jsonb_build_object('id', p_id, 'journal_id', v_journal, 'reversal_journal_id', v_reversal, 'updated_at', to_jsonb(v_row.updated_at));
end $$;

create or replace function public.delete_personal_transaction(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.personal_transactions%rowtype;
  v_kind public.journal_kind;
  v_reversal uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_row from public.personal_transactions where id = p_id and user_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'transaction_not_found' using errcode = 'P0001'; end if;
  v_kind := case v_row.type::text when 'income' then 'personal_income' when 'expense' then 'personal_expense' else 'personal_refund' end;
  v_reversal := public.reverse_journal(v_uid, null, v_row.journal_id, v_kind, null, 'Deletion reversal: ' || v_row.title);
  update public.personal_transactions set deleted_at = now(), updated_at = now() where id = p_id;
  perform public.write_audit(v_uid, null, 'personal_transaction', p_id, 'transaction.deleted', to_jsonb(v_row),
    jsonb_build_object('id', p_id::text, 'reversal_journal_id', v_reversal::text));
  return jsonb_build_object('id', p_id, 'reversal_journal_id', v_reversal);
end $$;

create or replace function public.create_personal_category(p_name text, p_kind public.tx_type, p_icon text default null, p_color text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_row public.personal_categories%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if char_length(v_name) not between 1 and 40 then raise exception 'invalid_name' using errcode = 'P0001'; end if;
  if p_kind is null then raise exception 'invalid_kind' using errcode = 'P0001'; end if;
  if p_color is not null and p_color !~ '^#[0-9a-fA-F]{6}$' then raise exception 'invalid_color' using errcode = 'P0001'; end if;
  begin
    insert into public.personal_categories (user_id, kind, name, icon, color)
    values (v_uid, p_kind, v_name, nullif(left(btrim(coalesce(p_icon, '')), 40), ''), p_color)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'category_exists' using errcode = 'P0001', detail = 'You already have a category with that name';
  end;
  return to_jsonb(v_row);
end $$;

create or replace function public.archive_personal_category(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.personal_categories%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.personal_categories set is_archived = true where id = p_id and user_id = v_uid returning * into v_row;
  if not found then raise exception 'category_not_found' using errcode = 'P0001'; end if;
  return to_jsonb(v_row);
end $$;

-- ---------------------------------------------------------------------------
-- Savings goals
-- ---------------------------------------------------------------------------

create or replace function public.record_goal_contribution_journal(p_uid uuid, p_goal_id uuid, p_amount bigint, p_reverses uuid, p_idem text, p_memo text)
returns uuid language sql security definer set search_path = '' as $$
  select public.post_journal(p_uid, null,
    (select currency from public.profiles where id = p_uid),
    case when p_amount > 0 then 'goal_contribution'::public.journal_kind else 'goal_withdrawal'::public.journal_kind end,
    now(), p_reverses, null, p_idem, p_memo,
    case when p_amount > 0 then
      jsonb_build_array(
        jsonb_build_object('user_id', p_uid::text, 'kind', 'wallet', 'amount_paise', -p_amount),
        jsonb_build_object('user_id', p_uid::text, 'kind', 'goal', 'ref_id', p_goal_id::text, 'amount_paise', p_amount))
    else
      jsonb_build_array(
        jsonb_build_object('user_id', p_uid::text, 'kind', 'wallet', 'amount_paise', -p_amount),
        jsonb_build_object('user_id', p_uid::text, 'kind', 'goal', 'ref_id', p_goal_id::text, 'amount_paise', p_amount))
    end);
$$;

create or replace function public.create_goal(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text; v_target bigint; v_desc text; v_deadline date; v_cover text;
  v_row public.savings_goals%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  v_name := btrim(coalesce(p_payload->>'name', ''));
  if char_length(v_name) not between 1 and 80 then raise exception 'invalid_goal_name' using errcode = 'P0001'; end if;
  v_target := public.as_bigint(p_payload->'target_paise', 'target');
  if v_target is null or v_target <= 0 or v_target > 100000000000 then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  v_desc := nullif(btrim(coalesce(p_payload->>'description', '')), '');
  if char_length(coalesce(v_desc, '')) > 500 then raise exception 'description_too_long' using errcode = 'P0001'; end if;
  v_deadline := public.parse_date_text(p_payload->>'deadline', 'deadline');
  v_cover := nullif(btrim(coalesce(p_payload->>'cover_image_url', '')), '');
  if v_cover is not null and (char_length(v_cover) > 500 or v_cover !~ '^https://') then raise exception 'invalid_cover_url' using errcode = 'P0001'; end if;
  insert into public.savings_goals (user_id, name, target_paise, deadline, description, cover_image_url)
  values (v_uid, v_name, v_target, v_deadline, v_desc, v_cover) returning * into v_row;
  perform public.write_audit(v_uid, null, 'savings_goal', v_row.id, 'goal.created', null, to_jsonb(v_row));
  return to_jsonb(v_row);
end $$;

create or replace function public.update_goal(p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.savings_goals%rowtype;
  v_before jsonb;
  v_name text; v_target bigint; v_desc text; v_deadline date; v_balance bigint;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_row from public.savings_goals where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'goal_not_found' using errcode = 'P0001'; end if;
  if v_row.status = 'archived' then raise exception 'goal_archived' using errcode = 'P0001'; end if;
  v_before := to_jsonb(v_row);
  v_name := case when p_payload ? 'name' then btrim(coalesce(p_payload->>'name', '')) else v_row.name end;
  if char_length(v_name) not between 1 and 80 then raise exception 'invalid_goal_name' using errcode = 'P0001'; end if;
  v_target := case when p_payload ? 'target_paise' then public.as_bigint(p_payload->'target_paise', 'target') else v_row.target_paise end;
  if v_target is null or v_target <= 0 or v_target > 100000000000 then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  v_balance := public.goal_balance(p_id);
  if v_target < v_balance then raise exception 'target_below_saved' using errcode = 'P0001', detail = 'Target cannot be less than what is already saved'; end if;
  v_desc := case when p_payload ? 'description' then nullif(btrim(coalesce(p_payload->>'description', '')), '') else v_row.description end;
  if char_length(coalesce(v_desc, '')) > 500 then raise exception 'description_too_long' using errcode = 'P0001'; end if;
  v_deadline := case when p_payload ? 'deadline' then public.parse_date_text(p_payload->>'deadline', 'deadline') else v_row.deadline end;

  update public.savings_goals set name = v_name, target_paise = v_target, description = v_desc, deadline = v_deadline,
    status = case when v_balance >= v_target then 'completed'::public.goal_status when status = 'completed' then 'active'::public.goal_status else status end,
    completed_at = case when v_balance >= v_target then coalesce(completed_at, now()) when status = 'completed' then null else completed_at end
  where id = p_id returning * into v_row;
  perform public.write_audit(v_uid, null, 'savings_goal', p_id, 'goal.updated', v_before, to_jsonb(v_row));
  return to_jsonb(v_row);
end $$;

create or replace function public.archive_goal(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.savings_goals%rowtype;
  v_before jsonb;
  v_balance bigint;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_row from public.savings_goals where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'goal_not_found' using errcode = 'P0001'; end if;
  v_before := to_jsonb(v_row);
  v_balance := public.goal_balance(p_id);
  if v_row.status = 'archived' then return to_jsonb(v_row); end if;
  if v_balance <> 0 then
    raise exception 'goal_has_balance' using errcode = 'P0001', detail = 'Withdraw the saved money before archiving this goal';
  end if;
  update public.savings_goals set status = 'archived', archived_at = now(), completed_at = null where id = p_id returning * into v_row;
  perform public.write_audit(v_uid, null, 'savings_goal', p_id, 'goal.archived', v_before, to_jsonb(v_row));
  return to_jsonb(v_row);
end $$;

create or replace function public.delete_goal(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.savings_goals%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_row from public.savings_goals where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'goal_not_found' using errcode = 'P0001'; end if;
  if public.goal_balance(p_id) <> 0 then
    raise exception 'goal_has_balance' using errcode = 'P0001', detail = 'Withdraw the saved money before deleting this goal';
  end if;
  if exists (select 1 from public.goal_contributions where goal_id = p_id) then
    raise exception 'goal_has_history' using errcode = 'P0001', detail = 'This goal has contribution history — archive it instead';
  end if;
  delete from public.savings_goals where id = p_id;
  perform public.write_audit(v_uid, null, 'savings_goal', p_id, 'goal.deleted', to_jsonb(v_row), null);
  return jsonb_build_object('id', p_id, 'deleted', true);
end $$;

create or replace function public.contribute_to_goal(p_goal_id uuid, p_amount_paise bigint, p_note text default null, p_idempotency_key text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_goal public.savings_goals%rowtype;
  v_currency char(3);
  v_wallet bigint;
  v_key text;
  v_idem text;
  v_existing_journal uuid;
  v_existing public.goal_contributions%rowtype;
  v_journal uuid;
  v_contrib_id uuid := gen_random_uuid();
  v_new_balance bigint;
  v_note text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'invalid_amount' using errcode = 'P0001', detail = 'Amount must be more than zero'; end if;
  if p_amount_paise > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if char_length(coalesce(v_note, '')) > 300 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  v_key := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_key is not null and char_length(v_key) not between 8 and 100 then raise exception 'invalid_idempotency_key' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_goal from public.savings_goals where id = p_goal_id and user_id = v_uid;
  if not found then raise exception 'goal_not_found' using errcode = 'P0001'; end if;
  if v_goal.status = 'archived' then raise exception 'goal_archived' using errcode = 'P0001'; end if;

  if v_key is not null then
    v_idem := 'goal_contrib:' || v_key;
    select id into v_existing_journal from public.journal_entries where actor_id = v_uid and space_id is null and idempotency_key = v_idem;
    if v_existing_journal is not null then
      select * into v_existing from public.goal_contributions where journal_id = v_existing_journal;
      return jsonb_build_object('contribution_id', v_existing.id, 'journal_id', v_existing_journal, 'goal_id', p_goal_id,
        'balance_paise', public.goal_balance(p_goal_id), 'idempotent_replay', true);
    end if;
  end if;

  select currency into v_currency from public.profiles where id = v_uid;
  v_wallet := public.wallet_balance(v_uid, v_currency);
  if v_wallet < p_amount_paise then
    raise exception 'insufficient_wallet' using errcode = 'P0001', detail = 'Not enough available balance to move that much to this goal';
  end if;

  v_journal := public.record_goal_contribution_journal(v_uid, p_goal_id, p_amount_paise, null,
    case when v_key is not null then 'goal_contrib:' || v_key else null end, 'Saved to ' || v_goal.name);
  insert into public.goal_contributions (id, goal_id, user_id, amount_paise, kind, note, journal_id)
  values (v_contrib_id, p_goal_id, v_uid, p_amount_paise, 'manual', v_note, v_journal);

  v_new_balance := public.goal_balance(p_goal_id);
  if v_new_balance >= v_goal.target_paise and v_goal.status = 'active' then
    update public.savings_goals set status = 'completed', completed_at = now() where id = p_goal_id;
    perform public.enqueue_notification('goal_completed:' || p_goal_id::text || ':' || v_journal::text, v_uid, 'goal_milestones', 'goal.completed',
      jsonb_build_object('title', 'Goal reached: ' || v_goal.name, 'body', 'You saved the full target — nice work!',
        'data', jsonb_build_object('goal_id', p_goal_id, 'entity_id', p_goal_id), 'entity_type', 'goal'));
  end if;

  perform public.write_audit(v_uid, null, 'goal_contribution', v_contrib_id, 'goal.contribution', null,
    jsonb_build_object('id', v_contrib_id::text, 'goal_id', p_goal_id::text, 'amount_paise', p_amount_paise, 'journal_id', v_journal::text));
  perform public.dispatch_notifications();
  return jsonb_build_object('contribution_id', v_contrib_id, 'journal_id', v_journal, 'goal_id', p_goal_id,
    'balance_paise', v_new_balance, 'target_paise', v_goal.target_paise, 'status', (select status from public.savings_goals where id = p_goal_id),
    'idempotent_replay', false);
end $$;

create or replace function public.withdraw_from_goal(p_goal_id uuid, p_amount_paise bigint, p_idempotency_key text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_goal public.savings_goals%rowtype;
  v_wallet bigint;
  v_key text;
  v_idem text;
  v_existing_journal uuid;
  v_existing public.goal_contributions%rowtype;
  v_journal uuid;
  v_contrib_id uuid := gen_random_uuid();
  v_new_balance bigint;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  if p_amount_paise > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
  v_key := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_key is not null and char_length(v_key) not between 8 and 100 then raise exception 'invalid_idempotency_key' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select * into v_goal from public.savings_goals where id = p_goal_id and user_id = v_uid;
  if not found then raise exception 'goal_not_found' using errcode = 'P0001'; end if;
  if v_key is not null then
    v_idem := 'goal_withdraw:' || v_key;
    select id into v_existing_journal from public.journal_entries where actor_id = v_uid and space_id is null and idempotency_key = v_idem;
    if v_existing_journal is not null then
      select * into v_existing from public.goal_contributions where journal_id = v_existing_journal;
      return jsonb_build_object('contribution_id', v_existing.id, 'journal_id', v_existing_journal, 'goal_id', p_goal_id,
        'balance_paise', public.goal_balance(p_goal_id), 'idempotent_replay', true);
    end if;
  end if;
  v_wallet := public.goal_balance(p_goal_id);
  if p_amount_paise > v_wallet then
    raise exception 'insufficient_goal_balance' using errcode = 'P0001', detail = 'You cannot withdraw more than this goal has saved';
  end if;
  v_journal := public.record_goal_contribution_journal(v_uid, p_goal_id, -p_amount_paise, null,
    case when v_key is not null then 'goal_withdraw:' || v_key else null end, 'Withdrawn from ' || v_goal.name);
  insert into public.goal_contributions (goal_id, user_id, amount_paise, kind, journal_id)
  values (p_goal_id, v_uid, -p_amount_paise, 'withdrawal', v_journal)
  returning id into v_contrib_id;
  v_new_balance := public.goal_balance(p_goal_id);
  if v_goal.status = 'completed' and v_new_balance < v_goal.target_paise then
    update public.savings_goals set status = 'active', completed_at = null where id = p_goal_id;
  end if;
  perform public.write_audit(v_uid, null, 'goal_contribution', v_contrib_id, 'goal.withdrawal', null,
    jsonb_build_object('id', v_contrib_id::text, 'goal_id', p_goal_id::text, 'amount_paise', -p_amount_paise, 'journal_id', v_journal::text));
  return jsonb_build_object('contribution_id', v_contrib_id, 'journal_id', v_journal, 'goal_id', p_goal_id,
    'balance_paise', v_new_balance, 'status', (select status from public.savings_goals where id = p_goal_id), 'idempotent_replay', false);
end $$;

-- ---------------------------------------------------------------------------
-- Wishlist
-- ---------------------------------------------------------------------------

create or replace function public.create_wishlist_item(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text; v_price bigint; v_desc text; v_prio public.wishlist_priority; v_hours integer; v_deadline date;
  v_row public.wishlist_items%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  v_name := btrim(coalesce(p_payload->>'name', ''));
  if char_length(v_name) not between 1 and 100 then raise exception 'invalid_item_name' using errcode = 'P0001'; end if;
  v_price := public.as_bigint(p_payload->'estimated_price_paise', 'estimated_price');
  if v_price is not null and (v_price < 0 or v_price > 100000000000) then raise exception 'invalid_price' using errcode = 'P0001'; end if;
  v_desc := nullif(btrim(coalesce(p_payload->>'description', '')), '');
  if char_length(coalesce(v_desc, '')) > 500 then raise exception 'description_too_long' using errcode = 'P0001'; end if;
  v_prio := coalesce(nullif(p_payload->>'priority', ''), 'medium')::public.wishlist_priority;
  v_hours := coalesce(public.as_bigint(p_payload->'cooling_off_hours', 'cooling_off_hours')::integer, 24);
  if v_hours < 0 or v_hours > 720 then raise exception 'invalid_cooling_off' using errcode = 'P0001'; end if;
  v_deadline := public.parse_date_text(p_payload->>'purchase_deadline', 'purchase_deadline');
  insert into public.wishlist_items (user_id, name, estimated_price_paise, description, priority, purchase_deadline, cooling_off_hours, cooling_off_until)
  values (v_uid, v_name, v_price, v_desc, v_prio, v_deadline, v_hours,
    case when v_hours = 0 then null else now() + make_interval(hours => v_hours) end)
  returning * into v_row;
  perform public.write_audit(v_uid, null, 'wishlist_item', v_row.id, 'wishlist.created', null, to_jsonb(v_row));
  return to_jsonb(v_row);
end $$;

create or replace function public.update_wishlist_item(p_id uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.wishlist_items%rowtype;
  v_name text; v_price bigint; v_desc text; v_prio public.wishlist_priority; v_hours integer; v_deadline date;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  select * into v_row from public.wishlist_items where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'wishlist_item_not_found' using errcode = 'P0001'; end if;
  if v_row.status in ('purchased', 'removed') then raise exception 'invalid_wishlist_state' using errcode = 'P0001'; end if;
  v_name := case when p_payload ? 'name' then btrim(coalesce(p_payload->>'name', '')) else v_row.name end;
  if char_length(v_name) not between 1 and 100 then raise exception 'invalid_item_name' using errcode = 'P0001'; end if;
  v_price := case when p_payload ? 'estimated_price_paise' then public.as_bigint(p_payload->'estimated_price_paise', 'estimated_price') else v_row.estimated_price_paise end;
  if v_price is not null and (v_price < 0 or v_price > 100000000000) then raise exception 'invalid_price' using errcode = 'P0001'; end if;
  v_desc := case when p_payload ? 'description' then nullif(btrim(coalesce(p_payload->>'description', '')), '') else v_row.description end;
  v_prio := case when p_payload ? 'priority' then coalesce(nullif(p_payload->>'priority', ''), 'medium')::public.wishlist_priority else v_row.priority end;
  v_hours := case when p_payload ? 'cooling_off_hours' then coalesce(public.as_bigint(p_payload->'cooling_off_hours', 'cooling_off_hours')::integer, 24) else v_row.cooling_off_hours end;
  if v_hours < 0 or v_hours > 720 then raise exception 'invalid_cooling_off' using errcode = 'P0001'; end if;
  v_deadline := case when p_payload ? 'purchase_deadline' then public.parse_date_text(p_payload->>'purchase_deadline', 'purchase_deadline') else v_row.purchase_deadline end;
  update public.wishlist_items set name = v_name, estimated_price_paise = v_price, description = v_desc, priority = v_prio,
    purchase_deadline = v_deadline, cooling_off_hours = v_hours,
    cooling_off_until = case
      when p_payload ? 'cooling_off_hours' and v_row.status = 'waiting' then
        case when v_hours = 0 then null else now() + make_interval(hours => v_hours) end
      else v_row.cooling_off_until end
  where id = p_id returning * into v_row;
  return to_jsonb(v_row);
end $$;

create or replace function public.decide_wishlist_item(p_id uuid, p_action text, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.wishlist_items%rowtype;
  v_before jsonb;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if char_length(coalesce(v_note, '')) > 300 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  select * into v_row from public.wishlist_items where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'wishlist_item_not_found' using errcode = 'P0001'; end if;
  if v_row.status in ('purchased', 'removed') then raise exception 'invalid_wishlist_state' using errcode = 'P0001'; end if;
  v_before := to_jsonb(v_row);
  if p_action = 'purchased' then
    update public.wishlist_items set status = 'purchased', purchased_at = now() where id = p_id returning * into v_row;
  elsif p_action = 'postponed' then
    update public.wishlist_items set status = 'waiting', ready_notified_at = null, postpone_count = postpone_count + 1,
      cooling_off_until = case when cooling_off_hours = 0 then now() else now() + make_interval(hours => cooling_off_hours) end
    where id = p_id returning * into v_row;
  elsif p_action = 'removed' then
    update public.wishlist_items set status = 'removed', removed_at = now() where id = p_id returning * into v_row;
  else
    raise exception 'invalid_wishlist_action' using errcode = 'P0001';
  end if;
  perform public.write_audit(v_uid, null, 'wishlist_item', p_id, 'wishlist.' || p_action, v_before,
    to_jsonb(v_row) || jsonb_build_object('note', v_note));
  return to_jsonb(v_row);
end $$;

create or replace function public.process_due_wishlist()
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_count integer := 0;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  for r in
    update public.wishlist_items w set status = 'ready', ready_notified_at = now()
    where w.user_id = v_uid and w.status = 'waiting' and w.cooling_off_until is not null and w.cooling_off_until <= now()
      and w.ready_notified_at is null
    returning w.id, w.name
  loop
    v_count := v_count + 1;
    perform public.enqueue_notification('wishlist_ready:' || r.id::text, v_uid, 'wishlist_reminders', 'wishlist.ready',
      jsonb_build_object('title', 'Still want ' || r.name || '?', 'body', 'Its cooling-off period is over — decide now, postpone, or redirect the money to a goal',
        'data', jsonb_build_object('wishlist_item_id', r.id, 'entity_id', r.id), 'entity_type', 'wishlist_item'));
  end loop;
  if v_count > 0 then perform public.dispatch_notifications(); end if;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Spending decisions
-- ---------------------------------------------------------------------------

create or replace function public.record_spending_decision(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_amount bigint; v_action text; v_redirected bigint; v_avoided bigint; v_note text;
  v_wishlist_id uuid; v_goal_id uuid; v_wish public.wishlist_items%rowtype; v_goal public.savings_goals%rowtype;
  v_currency char(3); v_wallet bigint; v_decision_id uuid := gen_random_uuid();
  v_journal uuid; v_contrib_id uuid; v_new_balance bigint; v_row public.spending_decisions%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  v_amount := public.as_bigint(p_payload->'amount_paise', 'amount');
  if v_amount is null or v_amount <= 0 or v_amount > 100000000000 then raise exception 'invalid_amount' using errcode = 'P0001'; end if;
  v_action := coalesce(nullif(p_payload->>'action', ''), '');
  if v_action not in ('spent', 'redirected_full', 'redirected_partial', 'skipped') then raise exception 'invalid_action' using errcode = 'P0001'; end if;
  v_note := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  if char_length(coalesce(v_note, '')) > 300 then raise exception 'note_too_long' using errcode = 'P0001'; end if;

  if p_payload ? 'wishlist_item_id' and nullif(p_payload->>'wishlist_item_id', '') is not null then
    if not public.is_uuid(p_payload->>'wishlist_item_id') then raise exception 'invalid_wishlist_item' using errcode = 'P0001'; end if;
    select * into v_wish from public.wishlist_items where id = (p_payload->>'wishlist_item_id')::uuid and user_id = v_uid;
    if not found then raise exception 'wishlist_item_not_found' using errcode = 'P0001'; end if;
    v_wishlist_id := v_wish.id;
  end if;
  if p_payload ? 'goal_id' and nullif(p_payload->>'goal_id', '') is not null then
    if not public.is_uuid(p_payload->>'goal_id') then raise exception 'invalid_goal' using errcode = 'P0001'; end if;
    select * into v_goal from public.savings_goals where id = (p_payload->>'goal_id')::uuid and user_id = v_uid;
    if not found then raise exception 'goal_not_found' using errcode = 'P0001'; end if;
    v_goal_id := v_goal.id;
  end if;
  v_redirected := case v_action when 'redirected_full' then v_amount
                                when 'redirected_partial' then public.as_bigint(p_payload->'redirected_paise', 'redirected_paise')
                                else 0 end;
  if v_action = 'redirected_partial' and (v_redirected is null or v_redirected <= 0 or v_redirected >= v_amount) then
    raise exception 'invalid_redirected_amount' using errcode = 'P0001', detail = 'Part of the amount must be more than zero and less than the full amount';
  end if;
  v_avoided := coalesce(public.as_bigint(p_payload->'avoided_paise', 'avoided_paise'), 0);
  if v_avoided < 0 or v_avoided > v_amount - v_redirected then raise exception 'invalid_avoided_amount' using errcode = 'P0001'; end if;
  if v_redirected > 0 then
    if v_goal_id is null then raise exception 'goal_required' using errcode = 'P0001', detail = 'Choose a goal to redirect this money into'; end if;
    if v_goal.status = 'archived' then raise exception 'goal_archived' using errcode = 'P0001'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('personal:' || v_uid::text, 0));
  select currency into v_currency from public.profiles where id = v_uid;
  if v_redirected > 0 then
    v_wallet := public.wallet_balance(v_uid, v_currency);
    if v_wallet < v_redirected then
      raise exception 'insufficient_wallet' using errcode = 'P0001', detail = 'Not enough available balance to redirect that much to a goal';
    end if;
  end if;
  -- state can change while waiting for the lock: re-validate the goal
  if v_goal_id is not null then
    select * into v_goal from public.savings_goals where id = v_goal_id for update;
    if v_goal.status = 'archived' or (v_redirected > 0 and v_goal.status = 'archived') then raise exception 'goal_archived' using errcode = 'P0001'; end if;
  end if;

  if v_redirected > 0 then
    v_journal := public.record_goal_contribution_journal(v_uid, v_goal_id, v_redirected, null, null, 'Redirected from spending decision');
  end if;
  insert into public.spending_decisions (id, user_id, amount_paise, wishlist_item_id, goal_id, action, redirected_paise, avoided_paise, note)
  values (v_decision_id, v_uid, v_amount, v_wishlist_id, v_goal_id, v_action::public.decision_action, v_redirected, v_avoided, v_note)
  returning * into v_row;

  if v_redirected > 0 then
    v_contrib_id := gen_random_uuid();
    insert into public.goal_contributions (id, goal_id, user_id, amount_paise, kind, spending_decision_id, note, journal_id)
    values (v_contrib_id, v_goal_id, v_uid, v_redirected, 'redirect', v_decision_id, v_note, v_journal);
    v_new_balance := public.goal_balance(v_goal_id);
    if v_new_balance >= v_goal.target_paise and v_goal.status = 'active' then
      update public.savings_goals set status = 'completed', completed_at = now() where id = v_goal_id;
      perform public.enqueue_notification('goal_completed:' || v_goal_id::text || ':' || v_journal::text, v_uid, 'goal_milestones', 'goal.completed',
        jsonb_build_object('title', 'Goal reached: ' || v_goal.name, 'body', 'You saved the full target — nice work!',
          'data', jsonb_build_object('goal_id', v_goal_id, 'entity_id', v_goal_id), 'entity_type', 'goal'));
    end if;
  end if;

  if v_wishlist_id is not null then
    if v_action = 'spent' then
      update public.wishlist_items set status = 'purchased', purchased_at = now() where id = v_wishlist_id;
    elsif v_action in ('redirected_full', 'redirected_partial') then
      update public.wishlist_items set status = 'removed', removed_at = now() where id = v_wishlist_id;
    else
      update public.wishlist_items set status = 'postponed' where id = v_wishlist_id;
    end if;
  end if;

  perform public.write_audit(v_uid, null, 'spending_decision', v_decision_id, 'spending_decision.recorded', null,
    to_jsonb(v_row) || jsonb_build_object('journal_id', v_journal::text, 'goal_contribution_id', v_contrib_id::text));
  perform public.dispatch_notifications();
  return to_jsonb(v_row) || jsonb_build_object('journal_id', v_journal, 'goal_contribution_id', v_contrib_id);
end $$;

-- ---------------------------------------------------------------------------
-- Personal challenges
-- ---------------------------------------------------------------------------

create or replace function public.create_challenge(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_title text; v_desc text; v_unit public.challenge_unit; v_target bigint; v_goal_id uuid;
  v_start date; v_end date; v_key text; v_row public.personal_challenges%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
  v_title := btrim(coalesce(p_payload->>'title', ''));
  if char_length(v_title) not between 1 and 80 then raise exception 'invalid_title' using errcode = 'P0001'; end if;
  v_desc := nullif(btrim(coalesce(p_payload->>'description', '')), '');
  if char_length(coalesce(v_desc, '')) > 400 then raise exception 'description_too_long' using errcode = 'P0001'; end if;
  v_key := coalesce(nullif(btrim(coalesce(p_payload->>'template_key', '')), ''), 'custom');
  if char_length(v_key) > 40 then raise exception 'invalid_template_key' using errcode = 'P0001'; end if;
  v_unit := coalesce(nullif(p_payload->>'unit', ''), 'days')::public.challenge_unit;
  v_target := public.as_bigint(p_payload->'target_value', 'target_value');
  if v_target is null or v_target <= 0 or v_target > 100000000000 then raise exception 'invalid_target' using errcode = 'P0001'; end if;
  if p_payload ? 'goal_id' and nullif(p_payload->>'goal_id', '') is not null then
    if not public.is_uuid(p_payload->>'goal_id') then raise exception 'invalid_goal' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.savings_goals where id = (p_payload->>'goal_id')::uuid and user_id = v_uid) then
      raise exception 'goal_not_found' using errcode = 'P0001';
    end if;
    v_goal_id := (p_payload->>'goal_id')::uuid;
  end if;
  if v_unit = 'paise' and v_goal_id is null then raise exception 'goal_required' using errcode = 'P0001', detail = 'Money challenges need a savings goal'; end if;
  v_start := coalesce(public.parse_date_text(p_payload->>'start_date', 'start_date'), current_date);
  v_end := coalesce(public.parse_date_text(p_payload->>'end_date', 'end_date'), v_start + 30);
  if v_end < v_start then raise exception 'invalid_challenge_dates' using errcode = 'P0001'; end if;
  insert into public.personal_challenges (user_id, template_key, title, description, target_value, unit, goal_id, start_date, end_date)
  values (v_uid, v_key, v_title, v_desc, v_target, v_unit, v_goal_id, v_start, v_end) returning * into v_row;
  perform public.write_audit(v_uid, null, 'personal_challenge', v_row.id, 'challenge.created', null, to_jsonb(v_row));
  return to_jsonb(v_row);
end $$;

create or replace function public.checkin_challenge(p_challenge_id uuid, p_date date default null, p_value bigint default 1, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ch public.personal_challenges%rowtype;
  v_date date := coalesce(p_date, current_date);
  v_value bigint := coalesce(p_value, 1);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_row public.challenge_checkins%rowtype;
  v_progress bigint;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if char_length(coalesce(v_note, '')) > 200 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  select * into v_ch from public.personal_challenges where id = p_challenge_id and user_id = v_uid for update;
  if not found then raise exception 'challenge_not_found' using errcode = 'P0001'; end if;
  if v_ch.status <> 'active' then raise exception 'challenge_not_active' using errcode = 'P0001'; end if;
  if v_date < v_ch.start_date or v_date > least(v_ch.end_date, current_date) then raise exception 'invalid_checkin_date' using errcode = 'P0001'; end if;
  if v_value < 0 then raise exception 'invalid_value' using errcode = 'P0001'; end if;
  begin
    insert into public.challenge_checkins (challenge_id, user_id, checkin_date, value, note)
    values (p_challenge_id, v_uid, v_date, v_value, v_note) returning * into v_row;
  exception when unique_violation then
    raise exception 'already_checked_in' using errcode = 'P0001', detail = 'You already checked in on that day';
  end;
  select coalesce(sum(c.value), 0) into v_progress from public.challenge_checkins c where c.challenge_id = p_challenge_id;
  if v_progress >= v_ch.target_value then
    update public.personal_challenges set status = 'completed', completed_at = now() where id = p_challenge_id;
    perform public.enqueue_notification('challenge_completed:' || p_challenge_id::text, v_uid, 'challenges', 'challenge.completed',
      jsonb_build_object('title', 'Challenge complete: ' || v_ch.title, 'body', 'You hit your target — great consistency!',
        'data', jsonb_build_object('challenge_id', p_challenge_id, 'entity_id', p_challenge_id), 'entity_type', 'challenge'));
    perform public.dispatch_notifications();
  end if;
  return to_jsonb(v_row) || jsonb_build_object('progress_value', v_progress, 'target_value', v_ch.target_value,
    'challenge_status', (select status from public.personal_challenges where id = p_challenge_id));
end $$;

create or replace function public.abandon_challenge(p_challenge_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_ch public.personal_challenges%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_ch from public.personal_challenges where id = p_challenge_id and user_id = v_uid for update;
  if not found then raise exception 'challenge_not_found' using errcode = 'P0001'; end if;
  if v_ch.status <> 'active' then raise exception 'challenge_not_active' using errcode = 'P0001'; end if;
  update public.personal_challenges set status = 'abandoned' where id = p_challenge_id returning * into v_ch;
  perform public.write_audit(v_uid, null, 'personal_challenge', p_challenge_id, 'challenge.abandoned', null, to_jsonb(v_ch));
  return to_jsonb(v_ch);
end $$;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

create or replace function public.mark_notifications_read(p_ids uuid[])
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.notifications set read_at = now()
  where user_id = v_uid and read_at is null and p_ids is not null and id = any(p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.mark_all_notifications_read()
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.notifications set read_at = now() where user_id = v_uid and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
