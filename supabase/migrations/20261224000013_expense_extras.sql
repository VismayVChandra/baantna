-- 0013: expense extras — private receipt storage, reactions, flags, duplicate check,
-- edit history (audit) and refund shortcut.

-- ---------------------------------------------------------------------------
-- Receipt storage helper
-- Path convention: <space_id>/<uuid>.<ext>; members with history may read,
-- active members may write (attachment itself is gated by set_expense_receipt).
-- ---------------------------------------------------------------------------

create or replace function public.is_expense_receipt_space(p_name text, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_space uuid;
begin
  if auth.uid() is null or p_name is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  if array_length(v_parts, 1) <> 2 then return false; end if;
  if v_parts[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  if v_parts[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$' then
    return false;
  end if;
  v_space := v_parts[1]::uuid;
  if p_write then
    return exists (
      select 1 from public.space_members sm
      where sm.space_id = v_space and sm.user_id = auth.uid() and sm.status = 'active'
    );
  end if;
  return exists (
    select 1 from public.space_members sm
    where sm.space_id = v_space and sm.user_id = auth.uid()
  );
end $$;

revoke all on function public.is_expense_receipt_space(text, boolean) from public, anon, authenticated;
grant execute on function public.is_expense_receipt_space(text, boolean) to authenticated;

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('expense-receipts', 'expense-receipts', false, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    drop policy if exists "expense_receipts_read" on storage.objects;
    create policy "expense_receipts_read" on storage.objects
      for select to authenticated
      using (bucket_id = 'expense-receipts' and public.is_expense_receipt_space(name, false));

    drop policy if exists "expense_receipts_insert" on storage.objects;
    create policy "expense_receipts_insert" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'expense-receipts' and public.is_expense_receipt_space(name, true));

    drop policy if exists "expense_receipts_update" on storage.objects;
    create policy "expense_receipts_update" on storage.objects
      for update to authenticated
      using (bucket_id = 'expense-receipts' and public.is_expense_receipt_space(name, true))
      with check (bucket_id = 'expense-receipts' and public.is_expense_receipt_space(name, true));

    drop policy if exists "expense_receipts_delete" on storage.objects;
    create policy "expense_receipts_delete" on storage.objects
      for delete to authenticated
      using (bucket_id = 'expense-receipts' and public.is_expense_receipt_space(name, true));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Attach / clear a receipt
-- ---------------------------------------------------------------------------

create or replace function public.set_expense_receipt(
  p_expense_id uuid,
  p_receipt_path text,
  p_expected_version integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_space public.spaces%rowtype;
  v_exp public.expenses%rowtype;
  v_path text;
  v_version integer;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.space_id into v_space_id from public.expenses e where e.id = p_expense_id;
  if v_space_id is null then raise exception 'expense_not_found' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_space_id::text, 0));
  select * into v_exp from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense_not_found' using errcode = 'P0001'; end if;
  select * into v_space from public.spaces where id = v_space_id;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if not exists (
    select 1 from public.space_members sm
    where sm.space_id = v_space_id and sm.user_id = v_uid and sm.status = 'active'
      and (sm.role in ('owner', 'admin') or v_exp.created_by = v_uid)
  ) then
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only the creator or a space admin can change this receipt';
  end if;
  if v_exp.status <> 'active' then raise exception 'expense_voided' using errcode = 'P0001'; end if;
  if p_expected_version is null or p_expected_version <> v_exp.version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  v_path := nullif(btrim(coalesce(p_receipt_path, '')), '');
  if v_path is not null then
    if char_length(v_path) > 300
       or v_path !~* ('^' || v_space_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$') then
      raise exception 'invalid_receipt_path' using errcode = 'P0001';
    end if;
  end if;

  if v_path = v_exp.receipt_path then
    return jsonb_build_object('id', p_expense_id, 'version', v_exp.version,
      'receipt_path', v_exp.receipt_path, 'receipt_url', v_exp.receipt_url);
  end if;

  v_version := v_exp.version + 1;
  update public.expenses
    set receipt_path = v_path, receipt_url = v_path, version = v_version, updated_at = now()
    where id = p_expense_id;

  perform public.write_audit(v_uid, v_space_id, 'expense', p_expense_id,
    'expense.receipt_updated',
    jsonb_build_object('receipt_path', v_exp.receipt_path, 'version', v_exp.version),
    jsonb_build_object('receipt_path', v_path, 'version', v_version));

  return jsonb_build_object('id', p_expense_id, 'version', v_version,
    'receipt_path', v_path, 'receipt_url', v_path);
end $$;

revoke all on function public.set_expense_receipt(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.set_expense_receipt(uuid, text, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Reactions
-- ---------------------------------------------------------------------------

create or replace function public.toggle_expense_reaction(p_expense_id uuid, p_emoji text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_status public.space_status;
  v_deleted integer;
  v_active boolean;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.space_id, s.status into v_space_id, v_status
    from public.expenses e join public.spaces s on s.id = e.space_id
    where e.id = p_expense_id;
  if v_space_id is null then raise exception 'expense_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = v_space_id and user_id = v_uid and status = 'active') then
    raise exception 'not_space_member' using errcode = '42501';
  end if;
  if v_status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if p_emoji is null or p_emoji not in ('👍','❤️','😂','😮','🙏','🎉','😅') then
    raise exception 'invalid_reaction' using errcode = 'P0001';
  end if;

  delete from public.expense_reactions
    where expense_id = p_expense_id and user_id = v_uid and emoji = p_emoji;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    insert into public.expense_reactions (expense_id, user_id, emoji)
      values (p_expense_id, v_uid, p_emoji);
    v_active := true;
  else
    v_active := false;
  end if;

  return jsonb_build_object('expense_id', p_expense_id::text, 'user_id', v_uid::text,
    'emoji', p_emoji, 'active', v_active);
end $$;

revoke all on function public.toggle_expense_reaction(uuid, text) from public, anon, authenticated;
grant execute on function public.toggle_expense_reaction(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Flags
-- ---------------------------------------------------------------------------

create or replace function public.create_expense_flag(p_expense_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_scope public.spaces%rowtype;
  v_exp public.expenses%rowtype;
  v_reason text;
  v_row public.expense_flags%rowtype;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.space_id into v_space_id from public.expenses e where e.id = p_expense_id;
  if v_space_id is null then raise exception 'expense_not_found' using errcode = 'P0001'; end if;
  select * into v_scope from public.spaces where id = v_space_id;
  if v_scope.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = v_space_id and user_id = v_uid and status = 'active') then
    raise exception 'not_space_member' using errcode = '42501';
  end if;
  select * into v_exp from public.expenses where id = p_expense_id;
  if v_exp.status = 'voided' then raise exception 'expense_voided' using errcode = 'P0001'; end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_reason) not between 1 and 500 then
    raise exception 'invalid_flag_reason' using errcode = 'P0001', detail = 'Give a reason of 1 to 500 characters';
  end if;
  if exists (
    select 1 from public.expense_flags
    where expense_id = p_expense_id and flagged_by = v_uid and status = 'open'
  ) then
    raise exception 'flag_already_open' using errcode = 'P0001';
  end if;

  insert into public.expense_flags (expense_id, flagged_by, reason)
    values (p_expense_id, v_uid, v_reason) returning * into v_row;

  perform public.write_audit(v_uid, v_space_id, 'expense', p_expense_id, 'expense.flagged', null,
    to_jsonb(v_row) || jsonb_build_object('flag_id', v_row.id::text, 'space_id', v_space_id::text));

  for r in
    select sm.user_id from public.space_members sm
    where sm.space_id = v_space_id and sm.status = 'active' and sm.role in ('owner', 'admin')
      and sm.user_id <> v_uid
  loop
    perform public.enqueue_notification('expense_flagged:' || v_row.id::text || ':' || r.user_id::text,
      r.user_id, 'expense_changes', 'expense.flagged',
      jsonb_build_object('title', 'Expense flagged: ' || v_exp.title, 'body', left(v_reason, 140),
        'data', jsonb_build_object('space_id', v_space_id, 'expense_id', p_expense_id,
          'flag_id', v_row.id, 'entity_id', p_expense_id),
        'entity_type', 'expense'));
  end loop;
  perform public.dispatch_notifications();

  return to_jsonb(v_row);
end $$;

revoke all on function public.create_expense_flag(uuid, text) from public, anon, authenticated;
grant execute on function public.create_expense_flag(uuid, text) to authenticated;

create or replace function public.resolve_expense_flag(
  p_flag_id uuid,
  p_resolution text,
  p_dismiss boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.expense_flags%rowtype;
  v_space_id uuid;
  v_space public.spaces%rowtype;
  v_exp_title text;
  v_resolution text;
  v_status text;
  v_new public.expense_flags%rowtype;
  v_action text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_row from public.expense_flags where id = p_flag_id for update;
  if not found then raise exception 'flag_not_found' using errcode = 'P0001'; end if;
  select e.space_id, e.title into v_space_id, v_exp_title
    from public.expenses e where e.id = v_row.expense_id;
  select * into v_space from public.spaces where id = v_space_id;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if not exists (
    select 1 from public.space_members sm
    where sm.space_id = v_space_id and sm.user_id = v_uid and sm.status = 'active'
      and sm.role in ('owner', 'admin')
  ) then
    raise exception 'not_space_admin' using errcode = '42501';
  end if;
  if v_row.status <> 'open' then raise exception 'flag_not_open' using errcode = 'P0001'; end if;

  v_resolution := nullif(btrim(coalesce(p_resolution, '')), '');
  if char_length(coalesce(v_resolution, '')) > 500 then
    raise exception 'resolution_too_long' using errcode = 'P0001';
  end if;
  v_status := case when coalesce(p_dismiss, false) then 'dismissed' else 'resolved' end;

  update public.expense_flags
    set status = v_status, resolved_by = v_uid, resolved_at = now(), resolution = v_resolution
    where id = p_flag_id returning * into v_new;

  v_action := case when v_status = 'dismissed' then 'expense.flag_dismissed' else 'expense.flag_resolved' end;
  perform public.write_audit(v_uid, v_space_id, 'expense', v_row.expense_id, v_action,
    to_jsonb(v_row), to_jsonb(v_new));

  if v_row.flagged_by <> v_uid then
    perform public.enqueue_notification('expense_flag_resolved:' || v_new.id::text,
      v_row.flagged_by, 'expense_changes', 'expense.flag_resolved',
      jsonb_build_object(
        'title', case when v_status = 'dismissed' then 'Flag dismissed: ' else 'Flag resolved: ' end || v_exp_title,
        'body', coalesce(v_resolution, 'A space admin reviewed your flag'),
        'data', jsonb_build_object('space_id', v_space_id, 'expense_id', v_row.expense_id,
          'flag_id', v_new.id, 'entity_id', v_row.expense_id),
        'entity_type', 'expense'));
    perform public.dispatch_notifications();
  end if;

  return to_jsonb(v_new);
end $$;

revoke all on function public.resolve_expense_flag(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.resolve_expense_flag(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Duplicate soft-warning check: same active expense (title + amount + payers)
-- created in the last 24 hours.
-- ---------------------------------------------------------------------------

create or replace function public.find_duplicate_expense(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_plan jsonb;
  v_dup record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or not public.is_uuid(p_payload->>'space_id') then
    raise exception 'invalid_payload' using errcode = 'P0001';
  end if;
  v_space_id := (p_payload->>'space_id')::uuid;
  if not public.is_active_member(v_space_id) then
    raise exception 'not_space_member' using errcode = '42501';
  end if;
  v_plan := public.build_expense_plan(v_space_id, p_payload);

  select e.id, e.title, e.created_at into v_dup
  from public.expenses e
  where e.space_id = v_space_id
    and e.status = 'active'
    and e.created_at > now() - interval '24 hours'
    and lower(btrim(e.title)) = lower(btrim(v_plan->>'title'))
    and e.amount_paise = (v_plan->>'total_paise')::bigint
    and (
      select jsonb_agg(jsonb_build_object('user_id', ep.user_id::text, 'amount_paise', ep.amount_paise::text) order by ep.user_id)
      from public.expense_payers ep where ep.expense_id = e.id
    ) = (
      select jsonb_agg(jsonb_build_object('user_id', p->>'user_id', 'amount_paise', (p->>'amount_paise')::bigint::text) order by (p->>'user_id')::uuid)
      from jsonb_array_elements(v_plan->'payers') p
    )
  order by e.created_at desc
  limit 1;

  if v_dup.id is null then
    return jsonb_build_object('duplicate', false);
  end if;
  return jsonb_build_object('duplicate', true, 'expense_id', v_dup.id::text,
    'title', v_dup.title, 'created_at', v_dup.created_at);
end $$;

revoke all on function public.find_duplicate_expense(jsonb) from public, anon, authenticated;
grant execute on function public.find_duplicate_expense(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Refund shortcut: partial refund reduces the expense pro-rata; a full refund
-- voids it. Both reverse the old journal and post the reduced split.
-- ---------------------------------------------------------------------------

create or replace function public.refund_expense(
  p_expense_id uuid,
  p_amount_paise bigint,
  p_expected_version integer,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_space public.spaces%rowtype;
  v_exp public.expenses%rowtype;
  v_before jsonb;
  v_note text;
  v_total bigint;
  v_new_total bigint;
  v_version integer;
  v_reversal_id uuid;
  v_journal_id uuid;
  v_payers_before jsonb;
  v_participants_before jsonb;
  v_users uuid[];
  v_payer_weights jsonb;
  v_participant_weights jsonb;
  v_new_payers jsonb := '[]'::jsonb;
  v_new_participants jsonb := '[]'::jsonb;
  v_charge_pos integer;
  v_alloc_cfg jsonb := '{}'::jsonb;
  v_plan jsonb;
  v_lines jsonb;
  v_cat_id uuid;
  -- FX handling
  v_orig_amt bigint;
  v_clear_fx boolean := false;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.space_id into v_space_id from public.expenses e where e.id = p_expense_id;
  if v_space_id is null then raise exception 'expense_not_found' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_space_id::text, 0));
  select * into v_exp from public.expenses where id = p_expense_id for update;
  if not found then raise exception 'expense_not_found' using errcode = 'P0001'; end if;
  select * into v_space from public.spaces where id = v_space_id;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if not exists (
    select 1 from public.space_members sm
    where sm.space_id = v_space_id and sm.user_id = v_uid and sm.status = 'active'
      and (sm.role in ('owner', 'admin') or v_exp.created_by = v_uid)
  ) then
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only the creator or a space admin can refund this expense';
  end if;
  if v_exp.status <> 'active' then raise exception 'expense_voided' using errcode = 'P0001'; end if;
  if p_expected_version is null or p_expected_version <> v_exp.version then
    raise exception 'version_conflict' using errcode = 'P0001';
  end if;

  v_total := v_exp.amount_paise;
  if p_amount_paise is null or p_amount_paise <= 0 or p_amount_paise > v_total then
    raise exception 'invalid_refund_amount' using errcode = 'P0001', detail = 'Enter a refund up to the expense total';
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if char_length(coalesce(v_note, '')) > 300 then
    raise exception 'note_too_long' using errcode = 'P0001';
  end if;
  v_version := v_exp.version + 1;

  select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'amount_paise', p.amount_paise)), '[]'::jsonb)
    into v_payers_before from public.expense_payers p where p.expense_id = p_expense_id;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', p.user_id, 'share_paise', p.share_paise)), '[]'::jsonb)
    into v_participants_before from public.expense_participants p where p.expense_id = p_expense_id;
  v_before := to_jsonb(v_exp) || jsonb_build_object('payers', v_payers_before, 'participants', v_participants_before);

  select coalesce(array_agg(distinct u), '{}'::uuid[]) into v_users from (
    select user_id as u from public.expense_participants where expense_id = p_expense_id
    union
    select user_id as u from public.expense_payers where expense_id = p_expense_id
  ) x;

  -- ---------- full refund = void ----------
  if p_amount_paise = v_total then
    v_reversal_id := public.reverse_journal(v_uid, v_space_id, v_exp.current_journal_id,
      'shared_expense'::public.journal_kind, null, 'Refund reversal: ' || v_exp.title);
    update public.expenses
      set status = 'voided', voided_at = now(), voided_by = v_uid,
          void_reason = left(coalesce('Refunded in full' || coalesce(' — ' || v_note, ''), 'Refunded in full'), 300),
          version = v_version, updated_at = now()
      where id = p_expense_id;

    perform public.write_audit(v_uid, v_space_id, 'expense', p_expense_id, 'expense.refunded', v_before,
      to_jsonb(v_exp) || jsonb_build_object('status', 'voided', 'version', v_version,
        'refund_paise', p_amount_paise, 'total_paise', 0,
        'reversal_journal_id', v_reversal_id::text, 'note', v_note));

    for r in select unnest(v_users) as u loop
      if r.u <> v_uid then
        perform public.enqueue_notification('expense_refunded:' || p_expense_id::text || ':' || v_version::text || ':' || r.u::text,
          r.u, 'expense_changes', 'expense.refunded',
          jsonb_build_object('title', 'Expense refunded in full: ' || v_exp.title,
            'body', 'This expense no longer counts in balances',
            'data', jsonb_build_object('space_id', v_space_id, 'expense_id', p_expense_id, 'entity_id', p_expense_id),
            'entity_type', 'expense'));
      end if;
    end loop;
    perform public.dispatch_notifications();

    return jsonb_build_object('id', p_expense_id, 'status', 'voided', 'version', v_version,
      'refund_paise', p_amount_paise, 'total_paise', 0,
      'reversal_journal_id', v_reversal_id);
  end if;

  -- ---------- partial refund ----------
  v_new_total := v_total - p_amount_paise;

  -- Reduce payers pro-rata (largest remainder) to the new total.
  select jsonb_object_agg(user_id::text, amount_paise) into v_payer_weights
    from public.expense_payers where expense_id = p_expense_id;
  select coalesce(jsonb_agg(jsonb_build_object('user_id', user_id::text, 'amount_paise', share) order by user_id), '[]'::jsonb)
    into v_new_payers
    from public.allocate(v_new_total, v_payer_weights) where share > 0;

  -- Reduce participants pro-rata; record each reduction as an exact negative charge.
  select jsonb_object_agg(user_id::text, share_paise) into v_participant_weights
    from public.expense_participants where expense_id = p_expense_id;
  select coalesce(max(position) + 1, 0) into v_charge_pos
    from public.expense_charges where expense_id = p_expense_id;

  for r in
    select ep.user_id, ep.share_paise as old_share, ep.breakdown,
           alloc.share as new_share
    from public.expense_participants ep
    join public.allocate(v_new_total, v_participant_weights) alloc on alloc.user_id = ep.user_id
    where ep.expense_id = p_expense_id
    order by ep.user_id
  loop
    if r.old_share > r.new_share then
      v_alloc_cfg := jsonb_set(v_alloc_cfg, array[r.user_id::text],
        to_jsonb(-(r.old_share - r.new_share)), true);
    end if;
    if r.new_share <= 0 then
      delete from public.expense_participants
        where expense_id = p_expense_id and user_id = r.user_id;
    else
      if r.old_share > r.new_share then
        update public.expense_participants
          set share_paise = r.new_share,
              breakdown = jsonb_set(coalesce(r.breakdown, '{}'::jsonb), array['charges'],
                coalesce(r.breakdown->'charges', '[]'::jsonb) || jsonb_build_array(
                  jsonb_build_object('index', v_charge_pos, 'amount_paise', -(r.old_share - r.new_share))), true)
          where expense_id = p_expense_id and user_id = r.user_id;
      else
        update public.expense_participants
          set share_paise = r.new_share
          where expense_id = p_expense_id and user_id = r.user_id;
      end if;
      v_new_participants := v_new_participants || jsonb_build_array(
        jsonb_build_object('user_id', r.user_id::text, 'share_paise', r.new_share));
    end if;
  end loop;

  insert into public.expense_charges (expense_id, kind, label, amount_paise, allocation, allocation_config, position)
    values (p_expense_id, 'discount'::public.charge_kind, 'Refund', -p_amount_paise,
      'exact'::public.charge_allocation, v_alloc_cfg, v_charge_pos);

  delete from public.expense_payers where expense_id = p_expense_id;
  insert into public.expense_payers (expense_id, user_id, amount_paise)
    select p_expense_id, (e->>'user_id')::uuid, (e->>'amount_paise')::bigint
    from jsonb_array_elements(v_new_payers) e;

  -- Journal: reverse old, post reduced split.
  v_reversal_id := public.reverse_journal(v_uid, v_space_id, v_exp.current_journal_id,
    'shared_expense'::public.journal_kind, null, 'Refund reversal: ' || v_exp.title);

  select pc.id into v_cat_id from public.personal_categories pc
   where pc.user_id is null and pc.kind = 'expense' and pc.system_key = v_exp.category::text;
  if v_cat_id is null then
    select pc.id into v_cat_id from public.personal_categories pc
     where pc.user_id is null and pc.kind = 'expense' and pc.system_key = 'general';
  end if;
  v_plan := jsonb_build_object('category_id', coalesce(v_cat_id::text, ''),
    'payers', v_new_payers, 'participants', v_new_participants);
  v_lines := public.expense_journal_lines(v_space_id, v_plan);
  v_journal_id := public.post_journal(v_uid, v_space_id, v_space.currency, 'shared_expense'::public.journal_kind,
    now(), null, v_exp.current_journal_id, null, 'Refund: ' || v_exp.title, v_lines);

  -- Keep FX snapshot consistent (or clear it when it cannot round exactly).
  if v_exp.original_currency is not null then
    v_orig_amt := round(v_exp.original_amount_paise::numeric * v_new_total::numeric / v_total::numeric);
    if v_orig_amt <= 0 or round(v_orig_amt * v_exp.fx_rate) <> v_new_total then
      v_clear_fx := true;
    end if;
  end if;

  update public.expenses set
    amount_paise = v_new_total,
    version = v_version,
    current_journal_id = v_journal_id,
    original_currency = case when v_clear_fx then null else original_currency end,
    original_amount_paise = case when v_clear_fx then null else v_orig_amt end,
    fx_rate = case when v_clear_fx then null else fx_rate end,
    updated_at = now()
  where id = p_expense_id;

  perform public.write_audit(v_uid, v_space_id, 'expense', p_expense_id, 'expense.refunded', v_before,
    jsonb_build_object('id', p_expense_id::text, 'version', v_version, 'refund_paise', p_amount_paise,
      'amount_paise', v_new_total, 'payers', v_new_payers, 'participants', v_new_participants,
      'journal_id', v_journal_id::text, 'reversal_journal_id', v_reversal_id::text, 'note', v_note));

  for r in select unnest(v_users) as u loop
    if r.u <> v_uid then
      perform public.enqueue_notification('expense_refunded:' || p_expense_id::text || ':' || v_version::text || ':' || r.u::text,
        r.u, 'expense_changes', 'expense.refunded',
        jsonb_build_object('title', 'Refund recorded: ' || v_exp.title,
          'body', 'A refund reduced this expense and updated everyone''s share',
          'data', jsonb_build_object('space_id', v_space_id, 'expense_id', p_expense_id, 'entity_id', p_expense_id),
          'entity_type', 'expense'));
    end if;
  end loop;
  perform public.dispatch_notifications();

  return jsonb_build_object('id', p_expense_id, 'status', 'active', 'version', v_version,
    'refund_paise', p_amount_paise, 'total_paise', v_new_total,
    'journal_id', v_journal_id, 'reversal_journal_id', v_reversal_id);
end $$;

revoke all on function public.refund_expense(uuid, bigint, integer, text) from public, anon, authenticated;
grant execute on function public.refund_expense(uuid, bigint, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime publication additions (when available)
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['expense_reactions', 'expense_flags', 'expense_items',
                              'expense_item_participants', 'expense_charges'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
