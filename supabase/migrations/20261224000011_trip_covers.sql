-- 0011: trip covers (storage bucket + policies) and cover fields on space RPCs

-- ---------------------------------------------------------------------------
-- Space cover storage access helper
-- Path convention: <space_id>/<uuid>.<ext>; only active owners/admins of that
-- space may write. Invalid paths return false instead of raising cast errors.
-- ---------------------------------------------------------------------------

create or replace function public.is_space_cover_writer(p_name text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[];
  v_space uuid;
begin
  if auth.uid() is null or p_name is null then return false; end if;
  v_parts := string_to_array(p_name, '/');
  if array_length(v_parts, 1) <> 2 or v_parts[2] = '' then return false; end if;
  if v_parts[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_space := v_parts[1]::uuid;
  return exists (
    select 1 from public.space_members sm
    where sm.space_id = v_space and sm.user_id = auth.uid()
      and sm.status = 'active' and sm.role in ('owner', 'admin')
  );
end $$;

grant execute on function public.is_space_cover_writer(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage bucket + object policies (only when the Supabase storage schema is
-- present, so local/PGlite test databases without storage still migrate).
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('space-covers', 'space-covers', true, 5242880,
            array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update
      set public = excluded.public,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

    drop policy if exists "space_covers_read" on storage.objects;
    create policy "space_covers_read" on storage.objects
      for select using (bucket_id = 'space-covers');

    drop policy if exists "space_covers_insert" on storage.objects;
    create policy "space_covers_insert" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'space-covers' and public.is_space_cover_writer(name));

    drop policy if exists "space_covers_update" on storage.objects;
    create policy "space_covers_update" on storage.objects
      for update to authenticated
      using (bucket_id = 'space-covers' and public.is_space_cover_writer(name))
      with check (bucket_id = 'space-covers' and public.is_space_cover_writer(name));

    drop policy if exists "space_covers_delete" on storage.objects;
    create policy "space_covers_delete" on storage.objects
      for delete to authenticated
      using (bucket_id = 'space-covers' and public.is_space_cover_writer(name));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- create_space / update_space now accept an optional cover image URL.
-- Old 5/6-argument overloads are dropped so default arguments stay unambiguous.
-- ---------------------------------------------------------------------------

drop function if exists public.create_space(text, public.space_type, text, jsonb, text);
drop function if exists public.update_space(uuid, text, text, boolean, text, jsonb);

create or replace function public.create_space(
  p_name text,
  p_type public.space_type default 'custom',
  p_description text default null,
  p_trip jsonb default null,
  p_currency text default null,
  p_cover_image_url text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space public.spaces%rowtype;
  v_name text;
  v_desc text;
  v_cur text;
  v_cover text;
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
  if p_cover_image_url is not null then
    v_cover := nullif(btrim(p_cover_image_url), '');
    if v_cover is not null and (char_length(v_cover) > 500 or v_cover !~ '^https://') then
      raise exception 'invalid_cover_image_url' using errcode = 'P0001';
    end if;
  end if;
  if p_type = 'trip' and p_trip is null then v_trip := '{}'::jsonb; end if;
  if p_type <> 'trip' and p_trip is not null then
    raise exception 'trip_details_require_trip_space' using errcode = 'P0001';
  end if;

  insert into public.spaces (name, type, description, currency, created_by, cover_image_url)
  values (v_name, p_type, v_desc, v_cur, v_uid, v_cover)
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
  p_trip jsonb default null,
  p_cover_image_url text default null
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
  v_cover text;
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

  if p_cover_image_url is not null then
    v_cover := nullif(btrim(p_cover_image_url), '');
    if v_cover is not null and (char_length(v_cover) > 500 or v_cover !~ '^https://') then
      raise exception 'invalid_cover_image_url' using errcode = 'P0001';
    end if;
  else
    v_cover := v_space.cover_image_url;
  end if;

  update public.spaces set name = coalesce(v_name, name), description = v_desc, currency = v_cur,
    cover_image_url = v_cover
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

grant execute on function public.create_space(text, public.space_type, text, jsonb, text, text) to authenticated;
grant execute on function public.update_space(uuid, text, text, boolean, text, jsonb, text) to authenticated;
