-- ---------------------------------------------------------------------------
-- Goal milestone notifications (25 / 50 / 75%)
--
-- The original contribute_to_goal only enqueued goal.completed. Enqueue a
-- one-time goal.milestone notification whenever a contribution crosses one of
-- the progress checkpoints, keyed per goal + percent so withdrawals and
-- later re-contributions never duplicate the alert.
-- ---------------------------------------------------------------------------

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
  v_old_balance bigint;
  v_new_balance bigint;
  v_pct int;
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
  v_old_balance := v_new_balance - p_amount_paise;

  for v_pct in select unnest(array[25, 50, 75]) loop
    if v_old_balance * 100 < v_pct * v_goal.target_paise
       and v_new_balance * 100 >= v_pct * v_goal.target_paise then
      perform public.enqueue_notification('goal_milestone:' || p_goal_id::text || ':' || v_pct::text, v_uid, 'goal_milestones', 'goal.milestone',
        jsonb_build_object('title', v_pct || '% saved toward ' || v_goal.name,
          'body', 'You are ' || v_pct || '% of the way to your goal — keep going!',
          'data', jsonb_build_object('goal_id', p_goal_id, 'entity_id', p_goal_id, 'percent', v_pct),
          'entity_type', 'goal'));
    end if;
  end loop;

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
