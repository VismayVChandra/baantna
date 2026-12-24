-- 0005: internal helpers (not granted to API roles unless noted)

create or replace function public.is_uuid(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p is not null and p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

-- Reads a JSON value that must be an integer (number or numeric string); null if absent.
create or replace function public.as_bigint(p jsonb, p_field text)
returns bigint language plpgsql immutable set search_path = '' as $$
declare v_text text;
begin
  if p is null or jsonb_typeof(p) = 'null' then return null; end if;
  if jsonb_typeof(p) = 'number' then v_text := p::text;
  elsif jsonb_typeof(p) = 'string' then v_text := p #>> '{}';
  else raise exception 'invalid_integer' using errcode = 'P0001', detail = p_field || ' must be an integer'; end if;
  if v_text !~ '^-?[0-9]{1,18}$' then
    raise exception 'invalid_integer' using errcode = 'P0001', detail = p_field || ' must be an integer';
  end if;
  return v_text::bigint;
end $$;

-- Non-empty array of distinct UUID strings -> uuid[] (raises on empty/invalid/duplicate).
create or replace function public.jsonb_uuid_array(p jsonb, p_field text)
returns uuid[] language plpgsql immutable set search_path = '' as $$
declare
  v_out uuid[] := '{}';
  v_el jsonb;
  v_txt text;
  v_u uuid;
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) = 0 then
    raise exception 'required' using errcode = 'P0001', detail = p_field || ' must be a non-empty list';
  end if;
  for v_el in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(v_el) <> 'string' then
      raise exception 'invalid' using errcode = 'P0001', detail = p_field || ' contains an invalid id';
    end if;
    v_txt := v_el #>> '{}';
    if not public.is_uuid(v_txt) then
      raise exception 'invalid' using errcode = 'P0001', detail = p_field || ' contains an invalid id';
    end if;
    v_u := v_txt::uuid;
    if v_u = any(v_out) then
      raise exception 'duplicate' using errcode = 'P0001', detail = p_field || ' lists someone twice';
    end if;
    v_out := array_append(v_out, v_u);
  end loop;
  return v_out;
end $$;

/*
 * allocate(total, weights): largest-remainder (Hamilton) allocation.
 * weights is a JSON object { "<user uuid>": integer weight }. Zero weights are ignored.
 * Tie-break: remainder DESC, user id ASC. Returns one row per positive-weight user; Σ share = total.
 * All arithmetic is NUMERIC/BIGINT — never floating point.
 */
create or replace function public.allocate(p_total bigint, p_weights jsonb)
returns table (user_id uuid, share bigint)
language plpgsql immutable set search_path = '' as $$
declare
  v_sum numeric := 0;
  v_bad integer;
begin
  if p_total is null or p_total < 0 then
    raise exception 'allocate_invalid_total' using errcode = 'P0001';
  end if;
  if p_weights is null or jsonb_typeof(p_weights) <> 'object' then
    raise exception 'allocate_invalid_weights' using errcode = 'P0001';
  end if;
  select count(*) into v_bad from (
    select key, value from jsonb_each_text(p_weights)
    where value !~ '^[0-9]{1,15}$'
  ) x;
  if v_bad > 0 then
    raise exception 'allocate_invalid_weights' using errcode = 'P0001', detail = 'weights must be non-negative integers';
  end if;
  select coalesce(sum(value::numeric), 0) into v_sum
  from jsonb_each_text(p_weights) where value::numeric > 0;
  if v_sum <= 0 then
    raise exception 'allocate_no_weight' using errcode = 'P0001', detail = 'at least one participant needs a positive weight';
  end if;

  return query
  with w as (
    select key::uuid as uid, value::numeric as w
    from jsonb_each_text(p_weights)
    where value::numeric > 0
  ), b as (
    select uid, floor(p_total::numeric * w / v_sum)::bigint as base,
           mod(p_total::numeric * w, v_sum) as rem
    from w
  ), ranked as (
    select uid, base,
           row_number() over (order by rem desc, uid asc) as rn,
           sum(base) over () as base_sum
    from b
  )
  select uid, base + case when rn <= (p_total - base_sum) then 1 else 0 end
  from ranked
  order by uid;
end $$;

/*
 * compute_split_shares(total, method, config) -> jsonb { shares: {uid: paise>0}, participants: [uid, ...] }
 * config shapes (server JSON contract):
 *   equal:      { "participants": [uuid, ...] }
 *   custom:     { "shares": { uuid: paise } }
 *   percentage: { "percentages_bp": { uuid: integer bp } }
 *   shares:     { "weights": { uuid: integer } }
 * For custom/percentage/shares the config keys ARE the participants (zero-weight keys dropped
 * from participants for custom/percentage/shares). For equal all listed participants are kept,
 * even if their base share is 0 (so a later charge can still be allocated across them).
 */
create or replace function public.compute_split_shares(p_total bigint, p_method text, p_config jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_cfg jsonb := coalesce(p_config, '{}'::jsonb);
  v_obj jsonb;
  v_ids uuid[];
  v_keep uuid[] := '{}';
  v_weights jsonb;
  v_sum numeric;
  v_elem record;
  v_val bigint;
  v_bad integer;
  v_shares jsonb := '{}'::jsonb;
  v_rows jsonb := '[]'::jsonb;
begin
  if p_total is null or p_total < 0 then
    raise exception 'invalid_base_amount' using errcode = 'P0001';
  end if;
  if jsonb_typeof(v_cfg) <> 'object' then
    raise exception 'invalid_split_config' using errcode = 'P0001';
  end if;

  if p_method = 'equal' then
    v_ids := public.jsonb_uuid_array(v_cfg->'participants', 'participants');
    select coalesce(jsonb_object_agg(u::text, 1), '{}'::jsonb) into v_weights from unnest(v_ids) u;
    v_keep := v_ids;

  elsif p_method = 'custom' then
    v_obj := v_cfg->'shares';
    if v_obj is null or jsonb_typeof(v_obj) <> 'object' or v_obj = '{}'::jsonb then
      raise exception 'required' using errcode = 'P0001', detail = 'split_config.shares must list participants';
    end if;
    v_sum := 0;
    for v_elem in select key, value from jsonb_each(v_obj) loop
      if not public.is_uuid(v_elem.key) then
        raise exception 'invalid_participant' using errcode = 'P0001';
      end if;
      if jsonb_typeof(v_elem.value) = 'number' then
        v_val := public.as_bigint(v_elem.value, 'share');
      elsif jsonb_typeof(v_elem.value) = 'string' then
        v_val := public.as_bigint(v_elem.value, 'share');
      else
        raise exception 'invalid_share' using errcode = 'P0001';
      end if;
      if v_val is null or v_val < 0 then
        raise exception 'invalid_share' using errcode = 'P0001', detail = 'Custom amounts must be zero or more';
      end if;
      v_sum := v_sum + v_val;
      if v_val > 0 then
        v_shares := jsonb_set(v_shares, array[v_elem.key], to_jsonb(v_val), true);
        v_keep := array_append(v_keep, v_elem.key::uuid);
      end if;
    end loop;
    if v_sum <> p_total then
      raise exception 'custom_sum_mismatch' using errcode = 'P0001', detail = 'Custom amounts must add up to the base amount';
    end if;
    v_weights := v_shares;

  elsif p_method = 'percentage' then
    v_obj := v_cfg->'percentages_bp';
    if v_obj is null or jsonb_typeof(v_obj) <> 'object' or v_obj = '{}'::jsonb then
      raise exception 'required' using errcode = 'P0001', detail = 'split_config.percentages_bp must list participants';
    end if;
    v_sum := 0;
    v_weights := '{}'::jsonb;
    for v_elem in select key, value from jsonb_each(v_obj) loop
      if not public.is_uuid(v_elem.key) then
        raise exception 'invalid_participant' using errcode = 'P0001';
      end if;
      if jsonb_typeof(v_elem.value) <> 'number' then
        raise exception 'invalid_weight' using errcode = 'P0001', detail = 'Percentages must be whole basis points';
      end if;
      v_val := public.as_bigint(v_elem.value, 'percentage');
      if v_val is null or v_val < 0 or v_val > 10000 then
        raise exception 'invalid_weight' using errcode = 'P0001', detail = 'Each percentage must be between 0 and 100%';
      end if;
      v_sum := v_sum + v_val;
      if v_val > 0 then
        v_weights := jsonb_set(v_weights, array[v_elem.key], to_jsonb(v_val), true);
        v_keep := array_append(v_keep, v_elem.key::uuid);
      end if;
    end loop;
    if v_sum <> 10000 then
      raise exception 'percentage_sum_mismatch' using errcode = 'P0001', detail = 'Percentages must add up to exactly 100%';
    end if;

  elsif p_method = 'shares' then
    v_obj := v_cfg->'weights';
    if v_obj is null or jsonb_typeof(v_obj) <> 'object' or v_obj = '{}'::jsonb then
      raise exception 'required' using errcode = 'P0001', detail = 'split_config.weights must list participants';
    end if;
    v_sum := 0;
    v_weights := '{}'::jsonb;
    for v_elem in select key, value from jsonb_each(v_obj) loop
      if not public.is_uuid(v_elem.key) then
        raise exception 'invalid_participant' using errcode = 'P0001';
      end if;
      if jsonb_typeof(v_elem.value) <> 'number' then
        raise exception 'invalid_weight' using errcode = 'P0001', detail = 'Shares must be whole numbers';
      end if;
      v_val := public.as_bigint(v_elem.value, 'weight');
      if v_val is null or v_val < 0 or v_val > 1000000000 then
        raise exception 'invalid_weight' using errcode = 'P0001', detail = 'Shares must be whole numbers zero or more';
      end if;
      v_sum := v_sum + v_val;
      if v_val > 0 then
        v_weights := jsonb_set(v_weights, array[v_elem.key], to_jsonb(v_val), true);
        v_keep := array_append(v_keep, v_elem.key::uuid);
      end if;
    end loop;
    if v_sum <= 0 then
      raise exception 'shares_sum_zero' using errcode = 'P0001', detail = 'Add at least one share to someone';
    end if;
  else
    raise exception 'invalid_split_method' using errcode = 'P0001';
  end if;

  select count(*) into v_bad from (
    select distinct x::text from unnest(v_keep) x
  ) q;
  if v_bad = 0 then
    raise exception 'participants_required' using errcode = 'P0001', detail = 'Choose at least one participant';
  end if;

  if p_total > 0 then
    select coalesce(jsonb_object_agg(user_id::text, share), '{}'::jsonb) into v_rows
    from public.allocate(p_total, v_weights)
    where share > 0;
  end if;

  return jsonb_build_object('shares', coalesce(v_rows, '{}'::jsonb), 'participants', to_jsonb(v_keep));
end $$;

-- ---------------------------------------------------------------------------
-- Notification outbox dispatcher
-- ---------------------------------------------------------------------------

create or replace function public.dispatch_notifications()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_enabled boolean;
  v_count integer := 0;
  v_entity uuid;
begin
  for r in
    select * from public.notification_outbox
    where processed_at is null
    order by id
    limit 200
    for update skip locked
  loop
    begin
      select coalesce((select np.in_app from public.notification_preferences np
                       where np.user_id = r.recipient_id and np.category = r.category), true)
        into v_enabled;
      if v_enabled then
        v_entity := null;
        if (r.payload #>> '{data,entity_id}') is not null
           and public.is_uuid(r.payload #>> '{data,entity_id}') then
          v_entity := (r.payload #>> '{data,entity_id}')::uuid;
        end if;
        insert into public.notifications (user_id, category, type, title, body, data, entity_type, entity_id)
        values (r.recipient_id, r.category, r.type,
                coalesce(r.payload->>'title', r.type),
                r.payload->>'body',
                coalesce(r.payload->'data', '{}'::jsonb),
                r.payload->>'entity_type',
                v_entity);
        v_count := v_count + 1;
      end if;
      update public.notification_outbox
        set processed_at = now(), attempts = attempts + 1
        where id = r.id;
    exception when others then
      update public.notification_outbox
        set attempts = attempts + 1, last_error = sqlerrm
        where id = r.id;
    end;
  end loop;
  return v_count;
end $$;

-- ---------------------------------------------------------------------------
-- Auth trigger: create profile + default notification prefs for new auth users
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
begin
  v_name := btrim(coalesce(new.raw_user_meta_data->>'display_name', ''));
  if v_name = '' then
    v_name := btrim(coalesce(split_part(coalesce(new.email, ''), '@', 1), ''));
  end if;
  if v_name = '' then v_name := 'Friend'; end if;
  v_name := left(v_name, 80);
  insert into public.profiles (id, display_name)
  values (new.id, v_name)
  on conflict (id) do nothing;
  insert into public.notification_preferences (user_id, category, in_app)
  select new.id, c, true
  from unnest(array['invitations','space_expenses','expense_changes','settlements','trip_updates',
                    'goal_milestones','wishlist_reminders','challenges','comments_mentions']) c
  on conflict (user_id, category) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
