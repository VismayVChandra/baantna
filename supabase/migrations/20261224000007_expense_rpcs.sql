-- 0007: shared expense RPCs (authoritative split engine in SQL)
-- Client sends raw inputs only; shares are recomputed here. All money is BIGINT paise.

-- ---------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------

-- Reverse any journal by negating each of its postings. Returns the new reversal journal id.
create or replace function public.reverse_journal(
  p_actor uuid,
  p_space_id uuid,
  p_orig_journal_id uuid,
  p_kind public.journal_kind,
  p_replaces uuid default null,
  p_memo text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_lines jsonb := '[]'::jsonb;
  v_orig_space uuid;
  v_currency char(3);
  r record;
begin
  select j.space_id into v_orig_space from public.journal_entries j where j.id = p_orig_journal_id;
  if not found then raise exception 'journal_not_found' using errcode = 'P0001'; end if;
  if v_orig_space is distinct from p_space_id then raise exception 'reversal_scope_mismatch' using errcode = 'P0001'; end if;
  select a.currency into v_currency
  from public.ledger_postings lp join public.ledger_accounts a on a.id = lp.account_id
  where lp.journal_id = p_orig_journal_id
  limit 1;
  if v_currency is null then raise exception 'journal_has_no_postings' using errcode = 'P0001'; end if;
  for r in
    select a.user_id, a.kind, a.space_id, a.ref_id, lp.amount_paise
    from public.ledger_postings lp
    join public.ledger_accounts a on a.id = lp.account_id
    where lp.journal_id = p_orig_journal_id
    order by lp.id
  loop
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'user_id', r.user_id::text, 'kind', r.kind::text,
      'space_id', coalesce(r.space_id::text, ''), 'ref_id', coalesce(r.ref_id::text, ''),
      'amount_paise', -r.amount_paise));
  end loop;
  return public.post_journal(p_actor, p_space_id, v_currency, p_kind, now(), p_orig_journal_id, p_replaces, null, p_memo, v_lines);
end $$;

create or replace function public.expense_journal_lines(p_space_id uuid, p_plan jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(x.l), '[]'::jsonb) from (
    select jsonb_build_object('user_id', e->>'user_id', 'kind', 'wallet',
             'amount_paise', -((e->>'amount_paise')::bigint)) as l
    from jsonb_array_elements(p_plan->'payers') e
    union all
    select jsonb_build_object('user_id', e->>'user_id', 'kind', 'receivable', 'space_id', p_space_id::text,
             'amount_paise', (e->>'amount_paise')::bigint)
    from jsonb_array_elements(p_plan->'payers') e
    union all
    select jsonb_build_object('user_id', e->>'user_id', 'kind', 'expense', 'ref_id', p_plan->>'category_id',
             'amount_paise', (e->>'share_paise')::bigint)
    from jsonb_array_elements(p_plan->'participants') e
    union all
    select jsonb_build_object('user_id', e->>'user_id', 'kind', 'payable', 'space_id', p_space_id::text,
             'amount_paise', -((e->>'share_paise')::bigint))
    from jsonb_array_elements(p_plan->'participants') e
  ) x;
$$;

create or replace function public.insert_expense_children(p_expense_id uuid, p_plan jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_item_id uuid;
  v_idx integer;
begin
  insert into public.expense_payers (expense_id, user_id, amount_paise)
  select p_expense_id, (e->>'user_id')::uuid, (e->>'amount_paise')::bigint
  from jsonb_array_elements(p_plan->'payers') e;

  insert into public.expense_participants (expense_id, user_id, share_paise, breakdown)
  select p_expense_id, (e->>'user_id')::uuid, (e->>'share_paise')::bigint,
         jsonb_build_object('base_paise', (e->>'base_share_paise')::bigint, 'charges', coalesce(e->'charges', '[]'::jsonb))
  from jsonb_array_elements(p_plan->'participants') e;

  for v_idx in 0 .. jsonb_array_length(p_plan->'items') - 1 loop
    v_item := p_plan->'items'->v_idx;
    v_item_id := gen_random_uuid();
    insert into public.expense_items (id, expense_id, name, amount_paise, position, split_method, split_config)
    values (v_item_id, p_expense_id, v_item->>'name', (v_item->>'amount_paise')::bigint, (v_item->>'position')::int,
            (v_item->>'split_method')::public.split_method, coalesce(v_item->'split_config', '{}'::jsonb));
    insert into public.expense_item_participants (item_id, user_id)
    select v_item_id, x::uuid from jsonb_array_elements_text(v_item->'participant_ids') x;
  end loop;

  insert into public.expense_charges (expense_id, kind, label, amount_paise, allocation, allocation_config, position)
  select p_expense_id, (c->>'kind')::public.charge_kind, nullif(c->>'label', ''), (c->>'amount_paise')::bigint,
         (c->>'allocation')::public.charge_allocation, coalesce(c->'allocation_config', '{}'::jsonb), (c->>'position')::int
  from jsonb_array_elements(p_plan->'charges') c;
end $$;

/*
 * build_expense_plan(space_id, payload) -> normalized, validated plan (jsonb).
 * Payload (server JSON contract, docs/03 §5.1):
 * {
 *   space_id, title, description?, category?, occurred_at?, payment_method?,
 *   base_amount_paise, split_method, split_config,
 *   items?: [{ name, amount_paise, participant_ids: [uuid], rule?: { method, amounts? | percentagesBp? | weights? } }],
 *   charges?: [{ kind, label?, amount_paise, allocation?, allocation_config? }],
 *   payers: [{ user_id, amount_paise }],
 *   original_currency?, original_amount_paise?, fx_rate?, idempotency_key?
 * }
 * split_config: equal {participants:[uuid]}; custom {shares:{uuid:paise}};
 *               percentage {percentages_bp:{uuid:bp}}; shares {weights:{uuid:int}}.
 */
create or replace function public.build_expense_plan(p_space_id uuid, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_space public.spaces%rowtype;
  v_allowed uuid[];
  v_title text; v_desc text; v_cat_text text; v_cat public.expense_category; v_cat_id uuid;
  v_method_text text; v_method public.split_method; v_config jsonb;
  v_base bigint; v_total bigint; v_charges_total bigint := 0;
  v_payment_text text; v_payment public.payment_method; v_occurred timestamptz;
  v_base_shares jsonb := '{}'::jsonb;
  v_charge_delta jsonb := '{}'::jsonb;
  v_charge_lines jsonb := '[]'::jsonb;
  v_ids uuid[] := '{}';
  v_final_shares jsonb := '{}'::jsonb;
  v_items jsonb := '[]'::jsonb;
  v_charges jsonb := '[]'::jsonb;
  v_payers jsonb := '[]'::jsonb;
  v_res jsonb; v_item jsonb; v_charge jsonb; v_rule jsonb; v_cfg jsonb;
  v_item_ids uuid[]; v_ids2 uuid[]; v_item_alloc jsonb; v_key text; v_val jsonb; v_amt bigint;
  v_idx integer; v_sum bigint; v_final_sum bigint := 0;
  v_u uuid; v_weights jsonb; v_weight_sum bigint;
  v_charges_raw jsonb; v_method2 text; v_alloc_method public.charge_allocation; v_kind public.charge_kind;
  v_alloc_cfg jsonb; v_payer_seen uuid[] := '{}';
  v_txt text; v_label text; v_weight bigint; v_amount bigint;
  v_orig_cur text; v_orig_amt bigint; v_fx numeric; v_idem text;
begin
  select * into v_space from public.spaces where id = p_space_id;
  if not found then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  select coalesce(array_agg(sm.user_id), '{}'::uuid[]) into v_allowed
  from public.space_members sm where sm.space_id = p_space_id;

  -- ---------- scalar fields ----------
  v_title := btrim(coalesce(p_payload->>'title', ''));
  if char_length(v_title) not between 1 and 120 then
    raise exception 'invalid_title' using errcode = 'P0001', detail = 'Title must be 1 to 120 characters';
  end if;
  v_desc := nullif(btrim(coalesce(p_payload->>'description', '')), '');
  if char_length(coalesce(v_desc, '')) > 1000 then raise exception 'description_too_long' using errcode = 'P0001'; end if;

  v_cat_text := coalesce(nullif(p_payload->>'category', ''), 'general');
  if not (v_cat_text = any(enum_range(null::public.expense_category)::text[])) then
    raise exception 'invalid_category' using errcode = 'P0001';
  end if;
  v_cat := v_cat_text::public.expense_category;
  select pc.id into v_cat_id from public.personal_categories pc
   where pc.user_id is null and pc.kind = 'expense' and pc.system_key = v_cat_text;
  if v_cat_id is null then
    select pc.id into v_cat_id from public.personal_categories pc
     where pc.user_id is null and pc.kind = 'expense' and pc.system_key = 'general';
  end if;

  v_payment_text := coalesce(nullif(p_payload->>'payment_method', ''), 'upi');
  if not (v_payment_text = any(enum_range(null::public.payment_method)::text[])) then
    raise exception 'invalid_payment_method' using errcode = 'P0001';
  end if;
  v_payment := v_payment_text::public.payment_method;

  begin
    v_occurred := coalesce(nullif(p_payload->>'occurred_at', '')::timestamptz, now());
  exception when others then
    raise exception 'invalid_occurred_at' using errcode = 'P0001';
  end;

  v_base := public.as_bigint(p_payload->'base_amount_paise', 'base_amount');
  if v_base is null or v_base < 0 then raise exception 'invalid_base_amount' using errcode = 'P0001'; end if;
  if v_base > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;

  v_method_text := coalesce(nullif(p_payload->>'split_method', ''), '');
  if not (v_method_text = any(enum_range(null::public.split_method)::text[])) then
    raise exception 'invalid_split_method' using errcode = 'P0001';
  end if;
  v_method := v_method_text::public.split_method;
  v_config := coalesce(p_payload->'split_config', '{}'::jsonb);

  v_idem := nullif(p_payload->>'idempotency_key', '');
  if v_idem is not null and char_length(v_idem) not between 8 and 100 then
    raise exception 'invalid_idempotency_key' using errcode = 'P0001';
  end if;

  -- ---------- base split ----------
  if v_method <> 'itemized' then
    v_res := public.compute_split_shares(v_base, v_method_text, v_config);
    v_base_shares := v_res->'shares';
    v_ids := array(select jsonb_array_elements_text(v_res->'participants')::uuid);
    if coalesce(array_length(v_ids, 1), 0) = 0 then
      raise exception 'participants_required' using errcode = 'P0001';
    end if;
  else
    if p_payload->'items' is null or jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
      raise exception 'items_required' using errcode = 'P0001', detail = 'Add at least one item';
    end if;
    v_sum := 0;
    for v_idx in 0 .. jsonb_array_length(p_payload->'items') - 1 loop
      v_item := p_payload->'items'->v_idx;
      if jsonb_typeof(v_item) <> 'object' then raise exception 'invalid_item' using errcode = 'P0001'; end if;
      if char_length(btrim(coalesce(v_item->>'name', ''))) not between 1 and 120 then
        raise exception 'invalid_item_name' using errcode = 'P0001';
      end if;
      v_amt := public.as_bigint(v_item->'amount_paise', 'item_amount');
      if v_amt is null or v_amt < 0 then raise exception 'invalid_item_amount' using errcode = 'P0001'; end if;
      if v_amt > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
      v_sum := v_sum + v_amt;
      v_item_ids := public.jsonb_uuid_array(v_item->'participant_ids', 'item_participants');

      v_rule := coalesce(v_item->'rule', '{"method":"equal"}'::jsonb);
      if jsonb_typeof(v_rule) <> 'object' then raise exception 'invalid_item_rule' using errcode = 'P0001'; end if;
      v_method2 := coalesce(nullif(v_rule->>'method', ''), 'equal');
      if v_method2 = 'equal' then
        v_cfg := jsonb_build_object('participants', to_jsonb(v_item_ids));
      elsif v_method2 = 'custom' then
        v_cfg := jsonb_build_object('shares', coalesce(v_rule->'amounts', v_rule->'shares'));
      elsif v_method2 = 'percentage' then
        v_cfg := jsonb_build_object('percentages_bp', coalesce(v_rule->'percentagesBp', v_rule->'percentages_bp'));
      elsif v_method2 = 'shares' then
        v_cfg := jsonb_build_object('weights', v_rule->'weights');
      else
        raise exception 'invalid_item_rule' using errcode = 'P0001';
      end if;
      if v_method2 <> 'equal' then
        select coalesce(array_agg(k::uuid), '{}'::uuid[]) into v_ids2
        from jsonb_object_keys(v_cfg->case when v_method2 = 'custom' then 'shares' when v_method2 = 'percentage' then 'percentages_bp' else 'weights' end) k;
        if (select array_agg(x order by x) from unnest(v_ids2) x) is distinct from (select array_agg(x order by x) from unnest(v_item_ids) x) then
          raise exception 'item_rule_participants_mismatch' using errcode = 'P0001';
        end if;
      end if;
      v_res := public.compute_split_shares(v_amt, v_method2, v_cfg);
      for v_key, v_val in select key, value from jsonb_each(v_res->'shares') loop
        v_base_shares := jsonb_set(v_base_shares, array[v_key],
          to_jsonb(coalesce((v_base_shares->>v_key)::bigint, 0) + (v_val #>> '{}')::bigint), true);
      end loop;
      v_ids := array(select distinct x from unnest(v_ids || v_item_ids) x order by x);
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'name', btrim(v_item->>'name'), 'amount_paise', v_amt, 'position', v_idx,
        'split_method', v_method2, 'split_config', coalesce(v_item->'rule', '{}'::jsonb),
        'participant_ids', to_jsonb(v_item_ids)));
    end loop;
    if v_sum <> v_base then
      raise exception 'items_sum_mismatch' using errcode = 'P0001', detail = 'Item amounts must add up to the base amount';
    end if;
    if coalesce(array_length(v_ids, 1), 0) = 0 then raise exception 'participants_required' using errcode = 'P0001'; end if;
  end if;

  foreach v_u in array v_ids loop
    if not (v_u = any(v_allowed)) then
      raise exception 'participant_not_member' using errcode = 'P0001', detail = 'A participant is not a member of this space';
    end if;
  end loop;

  -- ---------- charges ----------
  v_charges_raw := case when p_payload ? 'charges' and jsonb_typeof(p_payload->'charges') <> 'null'
                        then p_payload->'charges' else '[]'::jsonb end;
  if jsonb_typeof(v_charges_raw) <> 'array' then raise exception 'invalid_charges' using errcode = 'P0001'; end if;

  for v_idx in 0 .. jsonb_array_length(v_charges_raw) - 1 loop
    v_charge := v_charges_raw->v_idx;
    if jsonb_typeof(v_charge) <> 'object' then raise exception 'invalid_charge' using errcode = 'P0001'; end if;
    v_txt := coalesce(nullif(v_charge->>'kind', ''), '');
    if not (v_txt = any(enum_range(null::public.charge_kind)::text[])) then raise exception 'invalid_charge_kind' using errcode = 'P0001'; end if;
    v_kind := v_txt::public.charge_kind;
    v_label := nullif(btrim(coalesce(v_charge->>'label', '')), '');
    if char_length(coalesce(v_label, '')) > 60 then raise exception 'charge_label_too_long' using errcode = 'P0001'; end if;
    v_amt := public.as_bigint(v_charge->'amount_paise', 'charge_amount');
    if v_amt is null or v_amt = 0 then raise exception 'invalid_charge_amount' using errcode = 'P0001', detail = 'Charge amount must not be zero'; end if;
    if abs(v_amt) > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
    v_charges_total := v_charges_total + v_amt;

    v_txt := coalesce(nullif(v_charge->>'allocation', ''), 'proportional');
    if not (v_txt = any(enum_range(null::public.charge_allocation)::text[])) then raise exception 'invalid_charge_allocation' using errcode = 'P0001'; end if;
    v_alloc_method := v_txt::public.charge_allocation;
    v_alloc_cfg := coalesce(v_charge->'allocation_config', '{}'::jsonb);
    if jsonb_typeof(v_alloc_cfg) <> 'object' then raise exception 'invalid_allocation_config' using errcode = 'P0001'; end if;

    if v_alloc_method = 'exact' then
      if v_alloc_cfg = '{}'::jsonb then
        raise exception 'exact_charge_required' using errcode = 'P0001', detail = 'Enter how this charge is shared';
      end if;
      v_item_alloc := '{}'::jsonb; v_sum := 0;
      for v_key, v_val in select key, value from jsonb_each(v_alloc_cfg) loop
        if not public.is_uuid(v_key) or not (v_key::uuid = any(v_ids)) then
          raise exception 'unknown_charge_participant' using errcode = 'P0001', detail = 'A charge is assigned to someone not in the split';
        end if;
        if jsonb_typeof(v_val) not in ('number', 'string') then raise exception 'invalid_charge_amount' using errcode = 'P0001'; end if;
        v_weight := public.as_bigint(v_val, 'exact_amount');
        if (v_amt > 0 and v_weight < 0) or (v_amt < 0 and v_weight > 0) then
          raise exception 'invalid_exact_charge_sign' using errcode = 'P0001';
        end if;
        v_sum := v_sum + v_weight;
        if v_weight <> 0 then v_item_alloc := jsonb_set(v_item_alloc, array[v_key], to_jsonb(v_weight), true); end if;
      end loop;
      if v_sum <> v_amt then
        raise exception 'charge_allocation_sum_mismatch' using errcode = 'P0001', detail = 'Charge amounts must add up to the charge total';
      end if;
    else
      if v_alloc_method = 'equal' then
        select coalesce(jsonb_object_agg(u::text, 1), '{}'::jsonb) into v_weights from unnest(v_ids) u;
      else
        v_weights := '{}'::jsonb; v_weight_sum := 0;
        foreach v_u in array v_ids loop
          v_weight := coalesce((v_base_shares->>v_u::text)::bigint, 0);
          if v_weight > 0 then
            v_weights := jsonb_set(v_weights, array[v_u::text], to_jsonb(v_weight), true);
            v_weight_sum := v_weight_sum + v_weight;
          end if;
        end loop;
        if v_weight_sum = 0 then
          select coalesce(jsonb_object_agg(u::text, 1), '{}'::jsonb) into v_weights from unnest(v_ids) u;
        end if;
      end if;
      if v_amt > 0 then
        select coalesce(jsonb_object_agg(user_id::text, share), '{}'::jsonb) into v_item_alloc
        from public.allocate(v_amt, v_weights) where share > 0;
      else
        select coalesce(jsonb_object_agg(user_id::text, -share), '{}'::jsonb) into v_item_alloc
        from public.allocate(-v_amt, v_weights) where share > 0;
      end if;
    end if;

    for v_key, v_val in select key, value from jsonb_each(v_item_alloc) loop
      v_weight := (v_val #>> '{}')::bigint;
      v_charge_delta := jsonb_set(v_charge_delta, array[v_key],
        to_jsonb(coalesce((v_charge_delta->>v_key)::bigint, 0) + v_weight), true);
      v_charge_lines := v_charge_lines || jsonb_build_array(
        jsonb_build_object('user_id', v_key, 'index', v_idx, 'amount_paise', v_weight));
    end loop;

    v_charges := v_charges || jsonb_build_array(jsonb_build_object(
      'kind', v_kind::text, 'label', v_label, 'amount_paise', v_amt, 'allocation', v_alloc_method::text,
      'allocation_config', case when v_alloc_method = 'exact' then v_alloc_cfg else '{}'::jsonb end, 'position', v_idx));
  end loop;

  -- ---------- final shares ----------
  v_total := v_base + v_charges_total;
  if v_total <= 0 then
    raise exception 'total_not_positive' using errcode = 'P0001', detail = 'The total must be more than zero';
  end if;
  if v_total > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;

  foreach v_u in array v_ids loop
    v_weight := coalesce((v_base_shares->>v_u::text)::bigint, 0) + coalesce((v_charge_delta->>v_u::text)::bigint, 0);
    if v_weight < 0 then
      raise exception 'negative_share' using errcode = 'P0001',
        detail = 'A discount makes someone''s share negative. Reduce the discount or change how it is shared.';
    end if;
    if v_weight > 0 then
      v_final_shares := jsonb_set(v_final_shares, array[v_u::text], to_jsonb(v_weight), true);
      v_final_sum := v_final_sum + v_weight;
    end if;
  end loop;
  if v_final_sum <> v_total then
    raise exception 'shares_sum_mismatch' using errcode = 'P0001', detail = 'Shares do not add up to the total';
  end if;

  -- ---------- payers ----------
  if p_payload->'payers' is null or jsonb_typeof(p_payload->'payers') <> 'array' or jsonb_array_length(p_payload->'payers') = 0 then
    raise exception 'payers_required' using errcode = 'P0001', detail = 'Select who paid';
  end if;
  v_sum := 0;
  for v_idx in 0 .. jsonb_array_length(p_payload->'payers') - 1 loop
    v_val := p_payload->'payers'->v_idx;
    if jsonb_typeof(v_val) <> 'object' then raise exception 'invalid_payer' using errcode = 'P0001'; end if;
    v_txt := coalesce(v_val->>'user_id', '');
    if not public.is_uuid(v_txt) then raise exception 'invalid_payer' using errcode = 'P0001'; end if;
    v_u := v_txt::uuid;
    if v_u = any(v_payer_seen) then
      raise exception 'duplicate_payer' using errcode = 'P0001', detail = 'A payer is listed twice — combine their amounts';
    end if;
    v_payer_seen := array_append(v_payer_seen, v_u);
    if not (v_u = any(v_allowed)) then raise exception 'payer_not_member' using errcode = 'P0001'; end if;
    v_amount := public.as_bigint(v_val->'amount_paise', 'payer_amount');
    if v_amount is null or v_amount <= 0 then
      raise exception 'invalid_payer_amount' using errcode = 'P0001', detail = 'Each payer amount must be more than zero';
    end if;
    if v_amount > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
    v_sum := v_sum + v_amount;
    v_payers := v_payers || jsonb_build_array(jsonb_build_object('user_id', v_u::text, 'amount_paise', v_amount));
  end loop;
  if v_sum <> v_total then
    raise exception 'payers_sum_mismatch' using errcode = 'P0001', detail = 'What was paid must add up to the expense total';
  end if;

  -- ---------- FX snapshot (optional) ----------
  v_orig_cur := nullif(upper(btrim(coalesce(p_payload->>'original_currency', ''))), '');
  v_orig_amt := null;
  v_fx := null;
  if v_orig_cur is not null then
    if v_orig_cur !~ '^[A-Z]{3}$' then raise exception 'invalid_original_currency' using errcode = 'P0001'; end if;
    if v_orig_cur = v_space.currency::text then raise exception 'original_currency_same_as_space' using errcode = 'P0001'; end if;
    v_orig_amt := public.as_bigint(p_payload->'original_amount_paise', 'original_amount');
    if v_orig_amt is null or v_orig_amt <= 0 or v_orig_amt > 100000000000 then
      raise exception 'invalid_original_amount' using errcode = 'P0001';
    end if;
    v_txt := coalesce(p_payload->>'fx_rate', '');
    if v_txt !~ '^[0-9]{1,10}(\.[0-9]{1,8})?$' then raise exception 'invalid_fx_rate' using errcode = 'P0001'; end if;
    v_fx := round(v_txt::numeric, 8);
    if v_fx <= 0 then raise exception 'invalid_fx_rate' using errcode = 'P0001'; end if;
    if round(v_orig_amt::numeric * v_fx) <> v_base then
      raise exception 'fx_amount_mismatch' using errcode = 'P0001', detail = 'Converted amount does not match the base amount';
    end if;
  end if;

  return jsonb_build_object(
    'space_id', p_space_id::text, 'title', v_title, 'description', v_desc,
    'category', v_cat::text, 'category_id', coalesce(v_cat_id::text, ''),
    'payment_method', v_payment::text, 'occurred_at', to_jsonb(v_occurred),
    'base_amount_paise', v_base, 'total_paise', v_total,
    'split_method', v_method::text, 'currency', v_space.currency::text,
    'original_currency', v_orig_cur, 'original_amount_paise', v_orig_amt, 'fx_rate', v_fx,
    'idempotency_key', v_idem,
    'payers', v_payers,
    'participants', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', k, 'share_paise', (v_final_shares->>k)::bigint,
        'base_share_paise', coalesce((v_base_shares->>k)::bigint, 0),
        'charges', coalesce((
          select jsonb_agg(jsonb_build_object('index', (l->>'index')::int, 'amount_paise', (l->>'amount_paise')::bigint) order by (l->>'index')::int)
          from jsonb_array_elements(v_charge_lines) l where l->>'user_id' = k), '[]'::jsonb)
      ) order by k), '[]'::jsonb)
      from jsonb_object_keys(v_final_shares) k
    ),
    'items', v_items, 'charges', v_charges
  );
end $$;

-- ---------------------------------------------------------------------------
-- create_expense
-- ---------------------------------------------------------------------------

create or replace function public.create_expense(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_space public.spaces%rowtype;
  v_key text;
  v_dup record;
  v_plan jsonb;
  v_expense_id uuid := gen_random_uuid();
  v_journal_id uuid;
  v_lines jsonb;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload' using errcode = 'P0001';
  end if;
  if not public.is_uuid(p_payload->>'space_id') then
    raise exception 'invalid_space_id' using errcode = 'P0001';
  end if;
  v_space_id := (p_payload->>'space_id')::uuid;

  perform pg_advisory_xact_lock(hashtextextended(v_space_id::text, 0));
  select * into v_space from public.spaces where id = v_space_id;
  if not found then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = v_space_id and user_id = v_uid and status = 'active') then
    raise exception 'not_space_member' using errcode = '42501';
  end if;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;

  v_key := nullif(p_payload->>'idempotency_key', '');
  if v_key is not null then
    if char_length(v_key) not between 8 and 100 then raise exception 'invalid_idempotency_key' using errcode = 'P0001'; end if;
    select e.id, e.version into v_dup from public.expenses e
     where e.space_id = v_space_id and e.idempotency_key = v_key;
    if v_dup.id is not null then
      return jsonb_build_object('id', v_dup.id, 'version', v_dup.version, 'idempotent_replay', true);
    end if;
  end if;

  v_plan := public.build_expense_plan(v_space_id, p_payload);
  v_lines := public.expense_journal_lines(v_space_id, v_plan);

  v_journal_id := public.post_journal(v_uid, v_space_id, v_space.currency, 'shared_expense'::public.journal_kind,
    (v_plan->>'occurred_at')::timestamptz, null, null,
    'expense:' || coalesce(v_key, v_expense_id::text), v_plan->>'title', v_lines);

  insert into public.expenses (id, space_id, title, description, category, amount_paise, base_amount_paise, currency,
    occurred_at, payment_method, split_method, status, created_by, version, idempotency_key,
    original_currency, original_amount_paise, fx_rate, current_journal_id)
  values (v_expense_id, v_space_id, v_plan->>'title', v_plan->>'description', (v_plan->>'category')::public.expense_category,
    (v_plan->>'total_paise')::bigint, (v_plan->>'base_amount_paise')::bigint, v_space.currency,
    (v_plan->>'occurred_at')::timestamptz, (v_plan->>'payment_method')::public.payment_method,
    (v_plan->>'split_method')::public.split_method, 'active', v_uid, 1, v_key,
    nullif(v_plan->>'original_currency', ''), (v_plan->>'original_amount_paise')::bigint,
    (v_plan->>'fx_rate')::numeric, v_journal_id);

  perform public.insert_expense_children(v_expense_id, v_plan);

  perform public.write_audit(v_uid, v_space_id, 'expense', v_expense_id, 'expense.created', null,
    v_plan || jsonb_build_object('expense_id', v_expense_id::text, 'journal_id', v_journal_id::text, 'version', 1));

  for r in
    select distinct u from (
      select (e->>'user_id')::uuid as u from jsonb_array_elements(v_plan->'payers') e
      union
      select (e->>'user_id')::uuid as u from jsonb_array_elements(v_plan->'participants') e
    ) x where u <> v_uid
  loop
    perform public.enqueue_notification('expense_created:' || v_expense_id::text || ':' || r.u::text, r.u,
      'space_expenses', 'expense.created',
      jsonb_build_object('title', 'New expense: ' || (v_plan->>'title'),
        'body', 'Tap to see how it was split',
        'data', jsonb_build_object('space_id', v_space_id, 'expense_id', v_expense_id, 'entity_id', v_expense_id),
        'entity_type', 'expense'));
  end loop;
  perform public.dispatch_notifications();

  return jsonb_build_object('id', v_expense_id, 'version', 1, 'journal_id', v_journal_id,
    'total_paise', (v_plan->>'total_paise')::bigint, 'idempotent_replay', false);
end $$;

-- ---------------------------------------------------------------------------
-- update_expense
-- ---------------------------------------------------------------------------

create or replace function public.update_expense(p_expense_id uuid, p_expected_version integer, p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_space public.spaces%rowtype;
  v_exp public.expenses%rowtype;
  v_before jsonb;
  v_plan jsonb;
  v_lines jsonb;
  v_reversal_id uuid;
  v_journal_id uuid;
  v_old_users uuid[];
  v_new_version integer;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_payload' using errcode = 'P0001'; end if;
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
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only the creator or a space admin can change this expense';
  end if;
  if v_exp.status <> 'active' then raise exception 'expense_voided' using errcode = 'P0001'; end if;
  if p_expected_version is null or p_expected_version <> v_exp.version then
    raise exception 'version_conflict' using errcode = 'P0001', detail = 'This expense was changed by someone else — reload to see the latest';
  end if;

  v_plan := public.build_expense_plan(v_space_id, p_payload);
  v_before := to_jsonb(v_exp) || jsonb_build_object(
    'payers', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'amount_paise', p.amount_paise)) from public.expense_payers p where p.expense_id = p_expense_id), '[]'::jsonb),
    'participants', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'share_paise', p.share_paise)) from public.expense_participants p where p.expense_id = p_expense_id), '[]'::jsonb));

  select coalesce(array_agg(distinct u), '{}'::uuid[]) into v_old_users from (
    select user_id as u from public.expense_participants where expense_id = p_expense_id
    union
    select user_id as u from public.expense_payers where expense_id = p_expense_id
  ) x;

  v_reversal_id := public.reverse_journal(v_uid, v_space_id, v_exp.current_journal_id, 'shared_expense'::public.journal_kind,
    null, 'Reversal of edit: ' || v_exp.title);
  v_lines := public.expense_journal_lines(v_space_id, v_plan);
  v_journal_id := public.post_journal(v_uid, v_space_id, v_space.currency, 'shared_expense'::public.journal_kind,
    (v_plan->>'occurred_at')::timestamptz, null, v_exp.current_journal_id, null, v_plan->>'title', v_lines);

  delete from public.expense_payers where expense_id = p_expense_id;
  delete from public.expense_participants where expense_id = p_expense_id;
  delete from public.expense_charges where expense_id = p_expense_id;
  delete from public.expense_items where expense_id = p_expense_id;
  perform public.insert_expense_children(p_expense_id, v_plan);

  v_new_version := v_exp.version + 1;
  update public.expenses set
    title = v_plan->>'title', description = v_plan->>'description', category = (v_plan->>'category')::public.expense_category,
    amount_paise = (v_plan->>'total_paise')::bigint, base_amount_paise = (v_plan->>'base_amount_paise')::bigint,
    occurred_at = (v_plan->>'occurred_at')::timestamptz, payment_method = (v_plan->>'payment_method')::public.payment_method,
    split_method = (v_plan->>'split_method')::public.split_method, version = v_new_version,
    original_currency = nullif(v_plan->>'original_currency', ''), original_amount_paise = (v_plan->>'original_amount_paise')::bigint,
    fx_rate = (v_plan->>'fx_rate')::numeric, current_journal_id = v_journal_id
  where id = p_expense_id;

  perform public.write_audit(v_uid, v_space_id, 'expense', p_expense_id, 'expense.updated', v_before,
    v_plan || jsonb_build_object('expense_id', p_expense_id::text, 'journal_id', v_journal_id::text,
      'reversal_journal_id', v_reversal_id::text, 'version', v_new_version));

  for r in
    select distinct u from (
      select unnest(v_old_users) as u
      union
      select (e->>'user_id')::uuid as u from jsonb_array_elements(v_plan->'payers') e
      union
      select (e->>'user_id')::uuid as u from jsonb_array_elements(v_plan->'participants') e
    ) x where u is not null and u <> v_uid
  loop
    perform public.enqueue_notification('expense_updated:' || p_expense_id::text || ':' || v_new_version::text || ':' || r.u::text,
      r.u, 'expense_changes', 'expense.updated',
      jsonb_build_object('title', 'Expense updated: ' || (v_plan->>'title'),
        'body', 'The split may have changed — tap to review',
        'data', jsonb_build_object('space_id', v_space_id, 'expense_id', p_expense_id, 'entity_id', p_expense_id),
        'entity_type', 'expense'));
  end loop;
  perform public.dispatch_notifications();

  return jsonb_build_object('id', p_expense_id, 'version', v_new_version, 'journal_id', v_journal_id,
    'reversal_journal_id', v_reversal_id, 'total_paise', (v_plan->>'total_paise')::bigint);
end $$;

-- ---------------------------------------------------------------------------
-- void_expense
-- ---------------------------------------------------------------------------

create or replace function public.void_expense(p_expense_id uuid, p_reason text, p_expected_version integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_space public.spaces%rowtype;
  v_exp public.expenses%rowtype;
  v_reason text;
  v_reversal_id uuid;
  v_new_version integer;
  v_users uuid[];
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
    raise exception 'not_allowed' using errcode = '42501', detail = 'Only the creator or a space admin can void this expense';
  end if;
  if v_exp.status <> 'active' then raise exception 'expense_already_voided' using errcode = 'P0001'; end if;
  if p_expected_version is null or p_expected_version <> v_exp.version then
    raise exception 'version_conflict' using errcode = 'P0001', detail = 'This expense was changed by someone else — reload to see the latest';
  end if;
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if char_length(coalesce(v_reason, '')) > 300 then raise exception 'reason_too_long' using errcode = 'P0001'; end if;

  v_reversal_id := public.reverse_journal(v_uid, v_space_id, v_exp.current_journal_id, 'shared_expense'::public.journal_kind,
    null, 'Void reversal: ' || v_exp.title);
  v_new_version := v_exp.version + 1;
  update public.expenses set status = 'voided', voided_at = now(), voided_by = v_uid, void_reason = v_reason, version = v_new_version
  where id = p_expense_id;

  perform public.write_audit(v_uid, v_space_id, 'expense', p_expense_id, 'expense.voided', to_jsonb(v_exp),
    to_jsonb(v_exp) || jsonb_build_object('status', 'voided', 'version', v_new_version,
      'reversal_journal_id', v_reversal_id::text, 'void_reason', v_reason));

  select coalesce(array_agg(distinct u), '{}'::uuid[]) into v_users from (
    select user_id as u from public.expense_participants where expense_id = p_expense_id
    union
    select user_id as u from public.expense_payers where expense_id = p_expense_id
  ) x;
  for r in select unnest(v_users) as u loop
    if r.u <> v_uid then
      perform public.enqueue_notification('expense_voided:' || p_expense_id::text || ':' || v_new_version::text || ':' || r.u::text,
        r.u, 'expense_changes', 'expense.voided',
        jsonb_build_object('title', 'Expense voided: ' || v_exp.title,
          'body', 'This expense no longer counts in balances',
          'data', jsonb_build_object('space_id', v_space_id, 'expense_id', p_expense_id, 'entity_id', p_expense_id),
          'entity_type', 'expense'));
    end if;
  end loop;
  perform public.dispatch_notifications();

  return jsonb_build_object('id', p_expense_id, 'status', 'voided', 'version', v_new_version,
    'reversal_journal_id', v_reversal_id);
end $$;

-- ---------------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------------

create or replace function public.add_expense_comment(p_expense_id uuid, p_body text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space_id uuid;
  v_body text;
  v_id uuid;
  v_row public.expense_comments%rowtype;
  r record;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select e.space_id into v_space_id from public.expenses e where e.id = p_expense_id;
  if v_space_id is null then raise exception 'expense_not_found' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = v_space_id and user_id = v_uid and status = 'active') then
    raise exception 'not_space_member' using errcode = '42501';
  end if;
  v_body := btrim(coalesce(p_body, ''));
  if char_length(v_body) not between 1 and 500 then raise exception 'invalid_comment' using errcode = 'P0001'; end if;
  insert into public.expense_comments (expense_id, user_id, body) values (p_expense_id, v_uid, v_body) returning * into v_row;
  v_id := v_row.id;
  perform public.write_audit(v_uid, v_space_id, 'expense_comment', v_id, 'comment.created', null, to_jsonb(v_row));
  for r in
    select distinct u from (
      select user_id as u from public.expense_participants where expense_id = p_expense_id
      union
      select user_id as u from public.expense_payers where expense_id = p_expense_id
    ) x where u <> v_uid
  loop
    perform public.enqueue_notification('expense_comment:' || p_expense_id::text || ':' || v_id::text || ':' || r.u::text, r.u,
      'comments_mentions', 'expense.comment',
      jsonb_build_object('title', 'New comment on an expense', 'body', left(v_body, 140),
        'data', jsonb_build_object('space_id', v_space_id, 'expense_id', p_expense_id, 'entity_id', p_expense_id),
        'entity_type', 'expense'));
  end loop;
  perform public.dispatch_notifications();
  return to_jsonb(v_row);
end $$;
