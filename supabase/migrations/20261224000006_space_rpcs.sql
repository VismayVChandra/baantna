-- 0006: profile, preferences and shared-space RPCs

-- ---------------------------------------------------------------------------
-- Profile
-- ---------------------------------------------------------------------------

create or replace function public.update_profile(
  p_display_name text default null,
  p_avatar_url text default null,
  p_currency text default null,
  p_timezone text default null,
  p_theme text default null,
  p_onboarded boolean default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_row public.profiles%rowtype;
  v_before jsonb;
  v_name text;
  v_cur text;
  v_tz text;
  v_theme text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_row from public.profiles where id = v_uid for update;
  if not found then raise exception 'profile_not_found' using errcode = 'P0001'; end if;
  v_before := to_jsonb(v_row);

  if p_display_name is not null then
    v_name := btrim(p_display_name);
    if char_length(v_name) not between 1 and 80 then
      raise exception 'invalid_display_name' using errcode = 'P0001', detail = 'Name must be 1 to 80 characters';
    end if;
  end if;
  if p_currency is not null then
    v_cur := upper(btrim(p_currency));
    if v_cur !~ '^[A-Z]{3}$' then
      raise exception 'invalid_currency' using errcode = 'P0001', detail = 'Use a 3-letter currency code like INR';
    end if;
  end if;
  if p_timezone is not null then
    v_tz := btrim(p_timezone);
    if char_length(v_tz) not between 1 and 64 then
      raise exception 'invalid_timezone' using errcode = 'P0001';
    end if;
  end if;
  if p_theme is not null then
    v_theme := lower(btrim(p_theme));
    if v_theme not in ('light', 'dark', 'system') then
      raise exception 'invalid_theme' using errcode = 'P0001';
    end if;
  end if;
  if p_avatar_url is not null and (char_length(p_avatar_url) > 500 or p_avatar_url !~ '^https://') then
    raise exception 'invalid_avatar_url' using errcode = 'P0001';
  end if;

  update public.profiles set
    display_name = coalesce(v_name, display_name),
    avatar_url = coalesce(nullif(p_avatar_url, ''), avatar_url),
    currency = coalesce(v_cur, currency),
    timezone = coalesce(v_tz, timezone),
    theme = coalesce(v_theme, theme),
    onboarded_at = case when p_onboarded is true then coalesce(onboarded_at, now()) else onboarded_at end
  where id = v_uid
  returning * into v_row;

  perform public.write_audit(v_uid, null, 'profile', v_uid, 'profile.updated', v_before, to_jsonb(v_row));
  perform public.dispatch_notifications();
  return to_jsonb(v_row);
end $$;

create or replace function public.set_notification_preferences(p_prefs jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_categories text[] := array['invitations','space_expenses','expense_changes','settlements','trip_updates',
                              'goal_milestones','wishlist_reminders','challenges','comments_mentions'];
  v_elem record;
  v_out jsonb;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then
    raise exception 'invalid_preferences' using errcode = 'P0001';
  end if;
  for v_elem in select key, value from jsonb_each(p_prefs) loop
    if not (v_elem.key = any(v_categories)) then
      raise exception 'unknown_notification_category' using errcode = 'P0001', detail = v_elem.key;
    end if;
    if jsonb_typeof(v_elem.value) <> 'boolean' then
      raise exception 'invalid_preferences' using errcode = 'P0001', detail = 'Preferences must be true or false';
    end if;
    insert into public.notification_preferences (user_id, category, in_app)
    values (v_uid, v_elem.key, (v_elem.value #>> '{}')::boolean)
    on conflict (user_id, category) do update set in_app = excluded.in_app;
  end loop;
  select coalesce(jsonb_object_agg(category, in_app), '{}'::jsonb) into v_out
  from public.notification_preferences where user_id = v_uid;
  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- Internal: trip details parsing
-- ---------------------------------------------------------------------------

create or replace function public.parse_date_text(p_text text, p_field text)
returns date language plpgsql immutable set search_path = '' as $$
begin
  if p_text is null or btrim(p_text) = '' then return null; end if;
  return btrim(p_text)::date;
exception when others then
  raise exception 'invalid_date' using errcode = 'P0001', detail = p_field || ' must be a date like 2026-12-31';
end $$;

create or replace function public.apply_trip_details(p_space_id uuid, p_trip jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.trip_details%rowtype;
  v_dest text;
  v_start date;
  v_end date;
  v_budget bigint;
begin
  if p_trip is null or jsonb_typeof(p_trip) <> 'object' then
    raise exception 'invalid_trip_details' using errcode = 'P0001';
  end if;
  insert into public.trip_details (space_id) values (p_space_id) on conflict (space_id) do nothing;
  select * into v_row from public.trip_details where space_id = p_space_id for update;

  if p_trip ? 'destination' then
    v_dest := nullif(btrim(coalesce(p_trip->>'destination', '')), '');
    if char_length(coalesce(v_dest, '')) > 120 then
      raise exception 'invalid_destination' using errcode = 'P0001';
    end if;
  else
    v_dest := v_row.destination;
  end if;
  v_start := case when p_trip ? 'start_date' then public.parse_date_text(p_trip->>'start_date', 'start_date') else v_row.start_date end;
  v_end := case when p_trip ? 'end_date' then public.parse_date_text(p_trip->>'end_date', 'end_date') else v_row.end_date end;
  if p_trip ? 'budget_paise' then
    v_budget := public.as_bigint(p_trip->'budget_paise', 'budget_paise');
    if v_budget is not null and (v_budget <= 0 or v_budget > 100000000000) then
      raise exception 'invalid_budget' using errcode = 'P0001';
    end if;
  else
    v_budget := v_row.budget_paise;
  end if;
  if v_start is not null and v_end is not null and v_end < v_start then
    raise exception 'invalid_trip_dates' using errcode = 'P0001', detail = 'End date cannot be before start date';
  end if;

  update public.trip_details set destination = v_dest, start_date = v_start, end_date = v_end, budget_paise = v_budget
  where space_id = p_space_id returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- ---------------------------------------------------------------------------
-- Spaces
-- ---------------------------------------------------------------------------

create or replace function public.create_space(
  p_name text,
  p_type public.space_type default 'custom',
  p_description text default null,
  p_trip jsonb default null,
  p_currency text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space public.spaces%rowtype;
  v_name text;
  v_desc text;
  v_cur text;
  v_trip jsonb := null;
  v_member_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_name := btrim(coalesce(p_name, ''));
  if char_length(v_name) not between 1 and 80 then
    raise exception 'invalid_space_name' using errcode = 'P0001', detail = 'Space name must be 1 to 80 characters';
  end if;
  v_desc := nullif(btrim(coalesce(p_description, '')), '');
  if char_length(coalesce(v_desc, '')) > 500 then
    raise exception 'description_too_long' using errcode = 'P0001';
  end if;
  v_cur := upper(btrim(coalesce(nullif(p_currency, ''), (select currency from public.profiles where id = v_uid), 'INR')));
  if v_cur !~ '^[A-Z]{3}$' then
    raise exception 'invalid_currency' using errcode = 'P0001';
  end if;
  if p_type = 'trip' and p_trip is null then v_trip := '{}'::jsonb; end if;
  if p_type <> 'trip' and p_trip is not null then
    raise exception 'trip_details_require_trip_space' using errcode = 'P0001';
  end if;

  insert into public.spaces (name, type, description, currency, created_by)
  values (v_name, p_type, v_desc, v_cur, v_uid)
  returning * into v_space;
  insert into public.space_members (space_id, user_id, role, status, invited_by)
  values (v_space.id, v_uid, 'owner', 'active', v_uid)
  returning id into v_member_id;
  if p_type = 'trip' then
    v_trip := public.apply_trip_details(v_space.id, coalesce(p_trip, '{}'::jsonb));
  end if;
  perform public.write_audit(v_uid, v_space.id, 'space', v_space.id, 'space.created', null,
    to_jsonb(v_space) || jsonb_build_object('trip_details', v_trip, 'owner_member_id', v_member_id));
  return to_jsonb(v_space) || jsonb_build_object('trip_details', v_trip);
end $$;

create or replace function public.update_space(
  p_space_id uuid,
  p_name text default null,
  p_description text default null,
  p_clear_description boolean default false,
  p_currency text default null,
  p_trip jsonb default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space public.spaces%rowtype;
  v_before jsonb;
  v_trip jsonb := null;
  v_name text;
  v_desc text;
  v_cur text;
  v_has_ledger boolean;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  select * into v_space from public.spaces where id = p_space_id for update;
  if not found then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' and role in ('owner','admin')) then
    raise exception 'not_space_admin' using errcode = '42501';
  end if;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  v_before := to_jsonb(v_space);

  if p_name is not null then
    v_name := btrim(p_name);
    if char_length(v_name) not between 1 and 80 then raise exception 'invalid_space_name' using errcode = 'P0001'; end if;
  end if;
  if p_clear_description then v_desc := null;
  elsif p_description is not null then v_desc := nullif(btrim(p_description), '');
  else v_desc := v_space.description; end if;
  if char_length(coalesce(v_desc, '')) > 500 then raise exception 'description_too_long' using errcode = 'P0001'; end if;

  if p_currency is not null then
    v_cur := upper(btrim(p_currency));
    if v_cur !~ '^[A-Z]{3}$' then raise exception 'invalid_currency' using errcode = 'P0001'; end if;
    if v_cur <> v_space.currency::text then
      select exists (select 1 from public.journal_entries where space_id = p_space_id) into v_has_ledger;
      if v_has_ledger then raise exception 'space_currency_locked' using errcode = 'P0001', detail = 'Currency cannot change after financial activity'; end if;
    end if;
  else
    v_cur := v_space.currency::text;
  end if;

  update public.spaces set name = coalesce(v_name, name), description = v_desc, currency = v_cur
  where id = p_space_id returning * into v_space;

  if p_trip is not null then
    if v_space.type <> 'trip' then raise exception 'trip_details_require_trip_space' using errcode = 'P0001'; end if;
    v_trip := public.apply_trip_details(p_space_id, p_trip);
  else
    if v_space.type = 'trip' then select to_jsonb(td) into v_trip from public.trip_details td where td.space_id = p_space_id; end if;
  end if;

  perform public.write_audit(v_uid, p_space_id, 'space', p_space_id, 'space.updated', v_before,
    to_jsonb(v_space) || jsonb_build_object('trip_details', v_trip));

  for r in select sm.user_id from public.space_members sm where sm.space_id = p_space_id and sm.status = 'active' and sm.user_id <> v_uid loop
    perform public.enqueue_notification('space_updated:' || p_space_id::text || ':' || v_space.updated_at::text || ':' || r.user_id::text,
      r.user_id, 'trip_updates', 'space.updated',
      jsonb_build_object('title', v_space.name || ' was updated', 'body', 'Open the space to see the latest details',
        'data', jsonb_build_object('space_id', p_space_id, 'entity_id', p_space_id), 'entity_type', 'space'));
  end loop;
  perform public.dispatch_notifications();
  return to_jsonb(v_space) || jsonb_build_object('trip_details', v_trip);
end $$;

create or replace function public.set_space_archived(p_space_id uuid, p_archived boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space public.spaces%rowtype;
  v_before jsonb;
  v_cat text := 'space_expenses';
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  select * into v_space from public.spaces where id = p_space_id for update;
  if not found then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' and role = 'owner') then
    raise exception 'not_space_owner' using errcode = '42501';
  end if;
  v_before := to_jsonb(v_space);
  if p_archived then
    if v_space.status = 'archived' then return to_jsonb(v_space); end if;
    update public.spaces set status = 'archived', archived_at = now() where id = p_space_id returning * into v_space;
  else
    if v_space.status = 'active' then return to_jsonb(v_space); end if;
    update public.spaces set status = 'active', archived_at = null where id = p_space_id returning * into v_space;
  end if;
  perform public.write_audit(v_uid, p_space_id, 'space', p_space_id,
    case when p_archived then 'space.archived' else 'space.unarchived' end, v_before, to_jsonb(v_space));
  if v_space.type = 'trip' then v_cat := 'trip_updates'; end if;
  for r in select sm.user_id from public.space_members sm where sm.space_id = p_space_id and sm.status = 'active' and sm.user_id <> v_uid loop
    perform public.enqueue_notification('space_archived:' || p_space_id::text || ':' || p_archived::text || ':' || v_space.updated_at::text || ':' || r.user_id::text,
      r.user_id, v_cat, case when p_archived then 'space.archived' else 'space.unarchived' end,
      jsonb_build_object('title', v_space.name || case when p_archived then ' was archived' else ' was restored' end,
        'body', 'Financial changes are ' || case when p_archived then 'paused' else 'open again' end || ' for this space',
        'data', jsonb_build_object('space_id', p_space_id, 'entity_id', p_space_id), 'entity_type', 'space'));
  end loop;
  perform public.dispatch_notifications();
  return to_jsonb(v_space);
end $$;

create or replace function public.archive_space(p_space_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.set_space_archived(p_space_id, true);
$$;

create or replace function public.unarchive_space(p_space_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.set_space_archived(p_space_id, false);
$$;

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------

create or replace function public.generate_invite_code()
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_hex text := md5(random()::text || clock_timestamp()::text || gen_random_uuid()::text);
  v_code text := '';
  v_val integer;
  i integer;
begin
  for i in 0..7 loop
    v_val := ('x' || substr(v_hex, i * 2 + 1, 2))::bit(8)::integer;
    v_code := v_code || substr(v_alphabet, (v_val % 32) + 1, 1);
  end loop;
  return v_code;
end $$;

create or replace function public.create_invitation(
  p_space_id uuid,
  p_expires_in_days integer default 7,
  p_max_uses integer default null,
  p_revoke_existing boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space public.spaces%rowtype;
  v_inv public.space_invitations%rowtype;
  v_code text;
  v_active integer;
  v_try integer := 0;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_expires_in_days is null or p_expires_in_days < 1 or p_expires_in_days > 30 then
    raise exception 'invalid_expiry' using errcode = 'P0001', detail = 'Expiry must be between 1 and 30 days';
  end if;
  if p_max_uses is not null and (p_max_uses < 1 or p_max_uses > 500) then
    raise exception 'invalid_max_uses' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  select * into v_space from public.spaces where id = p_space_id for update;
  if not found then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' and role in ('owner','admin')) then
    raise exception 'not_space_admin' using errcode = '42501';
  end if;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;

  if p_revoke_existing then
    update public.space_invitations set revoked_at = now()
    where space_id = p_space_id and revoked_at is null and expires_at > now();
  else
    select count(*) into v_active from public.space_invitations
    where space_id = p_space_id and revoked_at is null and expires_at > now();
    if v_active >= 5 then raise exception 'too_many_active_invitations' using errcode = 'P0001'; end if;
  end if;

  loop
    v_try := v_try + 1;
    v_code := public.generate_invite_code();
    exit when not exists (select 1 from public.space_invitations where code = v_code);
    if v_try > 10 then raise exception 'could_not_generate_code' using errcode = 'P0001'; end if;
  end loop;

  insert into public.space_invitations (space_id, code, created_by, expires_at, max_uses)
  values (p_space_id, v_code, v_uid, now() + make_interval(days => p_expires_in_days), p_max_uses)
  returning * into v_inv;
  perform public.write_audit(v_uid, p_space_id, 'space_invitation', v_inv.id, 'invitation.created', null, to_jsonb(v_inv));
  return to_jsonb(v_inv);
end $$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.space_invitations%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into v_inv from public.space_invitations where id = p_invitation_id;
  if not found then raise exception 'invitation_not_found' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_inv.space_id::text, 0));
  select * into v_inv from public.space_invitations where id = p_invitation_id for update;
  if not exists (select 1 from public.space_members where space_id = v_inv.space_id and user_id = v_uid and status = 'active' and role in ('owner','admin')) then
    raise exception 'not_space_admin' using errcode = '42501';
  end if;
  update public.space_invitations set revoked_at = coalesce(revoked_at, now()) where id = p_invitation_id returning * into v_inv;
  perform public.write_audit(v_uid, v_inv.space_id, 'space_invitation', v_inv.id, 'invitation.revoked', null, to_jsonb(v_inv));
  return to_jsonb(v_inv);
end $$;

create or replace function public.join_space_internal(p_code text, p_token uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.space_invitations%rowtype;
  v_space public.spaces%rowtype;
  v_existing public.space_members%rowtype;
  v_member_id uuid;
  v_joiner text;
  v_code text;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_code is not null then
    v_code := upper(btrim(p_code));
    select * into v_inv from public.space_invitations where code = v_code;
  else
    select * into v_inv from public.space_invitations where token = p_token;
  end if;
  if v_inv.id is null then raise exception 'invitation_not_found' using errcode = 'P0001', detail = 'This invite link is not valid'; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_inv.space_id::text, 0));
  select * into v_inv from public.space_invitations where id = v_inv.id for update;
  select * into v_space from public.spaces where id = v_inv.space_id;
  if v_inv.revoked_at is not null then raise exception 'invitation_revoked' using errcode = 'P0001', detail = 'This invite was revoked'; end if;
  if v_inv.expires_at <= now() then raise exception 'invitation_expired' using errcode = 'P0001', detail = 'This invite has expired'; end if;

  select * into v_existing from public.space_members where space_id = v_inv.space_id and user_id = v_uid;
  if v_existing.id is not null and v_existing.status = 'active' then
    return jsonb_build_object('space_id', v_inv.space_id, 'already_member', true);
  end if;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if v_inv.max_uses is not null and v_inv.used_count >= v_inv.max_uses then
    raise exception 'invitation_exhausted' using errcode = 'P0001', detail = 'This invite has reached its limit';
  end if;

  if v_existing.id is not null then
    update public.space_members set status = 'active', role = 'member', joined_at = now(), left_at = null, invited_by = v_inv.created_by
    where id = v_existing.id;
    v_member_id := v_existing.id;
  else
    insert into public.space_members (space_id, user_id, role, status, invited_by)
    values (v_inv.space_id, v_uid, 'member', 'active', v_inv.created_by)
    returning id into v_member_id;
  end if;
  update public.space_invitations set used_count = used_count + 1 where id = v_inv.id;

  select display_name into v_joiner from public.profiles where id = v_uid;
  perform public.write_audit(v_uid, v_inv.space_id, 'space_member', v_member_id, 'member.joined', null,
    jsonb_build_object('user_id', v_uid, 'invitation_id', v_inv.id));

  for r in
    select sm.user_id from public.space_members sm
    where sm.space_id = v_inv.space_id and sm.status = 'active' and sm.role in ('owner','admin') and sm.user_id <> v_uid
  loop
    perform public.enqueue_notification('member_joined:' || v_inv.id::text || ':' || v_uid::text, r.user_id,
      'invitations', 'member.joined',
      jsonb_build_object('title', coalesce(v_joiner, 'Someone') || ' joined ' || v_space.name,
        'body', 'Say hi and start splitting expenses together',
        'data', jsonb_build_object('space_id', v_inv.space_id, 'entity_id', v_space.id), 'entity_type', 'space'));
  end loop;
  perform public.dispatch_notifications();
  return jsonb_build_object('space_id', v_inv.space_id, 'already_member', false, 'member_id', v_member_id);
end $$;

create or replace function public.join_space(p_code text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.join_space_internal(p_code, null);
$$;

create or replace function public.join_space_by_token(p_token uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.join_space_internal(null, p_token);
$$;

-- ---------------------------------------------------------------------------
-- Membership management
-- ---------------------------------------------------------------------------

create or replace function public.leave_space(p_space_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_mem public.space_members%rowtype;
  v_net bigint;
  v_name text;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  select * into v_mem from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' for update;
  if not found then raise exception 'not_space_member' using errcode = '42501'; end if;
  if v_mem.role = 'owner' then
    raise exception 'owner_cannot_leave' using errcode = 'P0001', detail = 'Make someone else the owner before leaving';
  end if;
  v_net := public.space_net(p_space_id, v_uid);
  if v_net <> 0 then
    raise exception 'nonzero_balance' using errcode = 'P0001', detail = 'Settle your balance in this space before leaving';
  end if;
  update public.space_members set status = 'left', left_at = now() where id = v_mem.id;
  perform public.write_audit(v_uid, p_space_id, 'space_member', v_mem.id, 'member.left', to_jsonb(v_mem), null);
  select display_name into v_name from public.profiles where id = v_uid;
  for r in
    select sm.user_id from public.space_members sm
    where sm.space_id = p_space_id and sm.status = 'active' and sm.role in ('owner','admin') and sm.user_id <> v_uid
  loop
    perform public.enqueue_notification('member_left:' || p_space_id::text || ':' || v_uid::text || ':' || extract(epoch from clock_timestamp())::text,
      r.user_id, 'invitations', 'member.left',
      jsonb_build_object('title', coalesce(v_name, 'A member') || ' left the space', 'body', 'Their past expenses stay in the history',
        'data', jsonb_build_object('space_id', p_space_id, 'entity_id', p_space_id), 'entity_type', 'space'));
  end loop;
  perform public.dispatch_notifications();
  return jsonb_build_object('space_id', p_space_id, 'status', 'left');
end $$;

create or replace function public.remove_member(p_space_id uuid, p_user_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_target public.space_members%rowtype;
  v_net bigint;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' and role in ('owner','admin')) then
    raise exception 'not_space_admin' using errcode = '42501';
  end if;
  select * into v_target from public.space_members where space_id = p_space_id and user_id = p_user_id and status = 'active' for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0001'; end if;
  if p_user_id = v_uid then raise exception 'cannot_remove_self' using errcode = 'P0001'; end if;
  if v_target.role = 'owner' then raise exception 'cannot_remove_owner' using errcode = 'P0001'; end if;
  v_net := public.space_net(p_space_id, p_user_id);
  if v_net <> 0 then raise exception 'nonzero_balance' using errcode = 'P0001', detail = 'This member still has an unsettled balance'; end if;
  update public.space_members set status = 'removed', left_at = now() where id = v_target.id;
  perform public.write_audit(v_uid, p_space_id, 'space_member', v_target.id, 'member.removed', to_jsonb(v_target), null);
  perform public.enqueue_notification('member_removed:' || p_space_id::text || ':' || p_user_id::text || ':' || extract(epoch from clock_timestamp())::text,
    p_user_id, 'invitations', 'member.removed',
    jsonb_build_object('title', 'You were removed from a space', 'body', 'Your past expenses remain visible to you',
      'data', jsonb_build_object('space_id', p_space_id, 'entity_id', p_space_id), 'entity_type', 'space'));
  perform public.dispatch_notifications();
  return jsonb_build_object('space_id', p_space_id, 'user_id', p_user_id, 'status', 'removed');
end $$;

create or replace function public.set_member_role(p_space_id uuid, p_user_id uuid, p_role public.member_role)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_target public.space_members%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_role not in ('admin','member') then
    raise exception 'invalid_role' using errcode = 'P0001', detail = 'Use transfer_ownership to change the owner';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' and role = 'owner') then
    raise exception 'not_space_owner' using errcode = '42501';
  end if;
  select * into v_target from public.space_members where space_id = p_space_id and user_id = p_user_id and status = 'active' for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0001'; end if;
  if v_target.role = 'owner' then raise exception 'cannot_change_owner_role' using errcode = 'P0001'; end if;
  update public.space_members set role = p_role where id = v_target.id;
  perform public.write_audit(v_uid, p_space_id, 'space_member', v_target.id, 'member.role_changed', to_jsonb(v_target),
    jsonb_build_object('role', p_role));
  perform public.enqueue_notification('member_role:' || p_space_id::text || ':' || p_user_id::text || ':' || p_role::text || ':' || extract(epoch from clock_timestamp())::text,
    p_user_id, 'invitations', 'member.role_changed',
    jsonb_build_object('title', 'Your role changed', 'body', 'You are now ' || case when p_role = 'admin' then 'an admin' else 'a member' end || ' of a space',
      'data', jsonb_build_object('space_id', p_space_id, 'entity_id', p_space_id), 'entity_type', 'space'));
  perform public.dispatch_notifications();
  return jsonb_build_object('space_id', p_space_id, 'user_id', p_user_id, 'role', p_role);
end $$;

create or replace function public.transfer_ownership(p_space_id uuid, p_new_owner_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_owner public.space_members%rowtype;
  v_target public.space_members%rowtype;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_new_owner_id = v_uid then raise exception 'already_owner' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  select * into v_owner from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active' and role = 'owner' for update;
  if not found then raise exception 'not_space_owner' using errcode = '42501'; end if;
  select * into v_target from public.space_members where space_id = p_space_id and user_id = p_new_owner_id and status = 'active' for update;
  if not found then raise exception 'member_not_found' using errcode = 'P0001'; end if;
  update public.space_members set role = 'admin' where id = v_owner.id;
  update public.space_members set role = 'owner' where id = v_target.id;
  perform public.write_audit(v_uid, p_space_id, 'space_member', v_target.id, 'space.ownership_transferred',
    jsonb_build_object('owner', v_uid), jsonb_build_object('owner', p_new_owner_id));
  perform public.enqueue_notification('owner_transferred:' || p_space_id::text || ':' || extract(epoch from clock_timestamp())::text,
    p_new_owner_id, 'invitations', 'space.ownership_transferred',
    jsonb_build_object('title', 'You are now the owner', 'body', 'You can manage members, invitations and archiving',
      'data', jsonb_build_object('space_id', p_space_id, 'entity_id', p_space_id), 'entity_type', 'space'));
  perform public.dispatch_notifications();
  return jsonb_build_object('space_id', p_space_id, 'owner_id', p_new_owner_id);
end $$;
