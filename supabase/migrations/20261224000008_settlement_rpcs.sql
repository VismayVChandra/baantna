-- 0008: settlement state machine (pending → confirmed/disputed → cancelled/reversed)
-- Pending/disputed settlements never touch the ledger. Only confirm/reverse post journals.

create or replace function public.record_settlement(
  p_space_id uuid,
  p_to_user uuid,
  p_amount_paise bigint,
  p_method public.settlement_method default 'upi',
  p_note text default null,
  p_reference text default null,
  p_idempotency_key text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_space public.spaces%rowtype;
  v_row public.settlements%rowtype;
  v_dup public.settlements%rowtype;
  v_existing public.settlements%rowtype;
  v_key text;
  v_method public.settlement_method;
  v_note text;
  v_ref text;
  v_from_net bigint;
  v_to_net bigint;
  v_pending_out bigint;
  v_pending_in bigint;
  v_available bigint;
  v_room bigint;
  v_payer_name text;
  v_payee_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_to_user is null then raise exception 'invalid_payee' using errcode = 'P0001'; end if;
  if p_method is null then raise exception 'invalid_method' using errcode = 'P0001'; end if;
  if p_amount_paise is null or p_amount_paise <= 0 then raise exception 'invalid_amount' using errcode = 'P0001', detail = 'Amount must be more than zero'; end if;
  if p_amount_paise > 100000000000 then raise exception 'amount_too_large' using errcode = 'P0001'; end if;
  if p_to_user = v_uid then raise exception 'cannot_settle_with_self' using errcode = 'P0001'; end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if char_length(coalesce(v_note, '')) > 300 then raise exception 'note_too_long' using errcode = 'P0001'; end if;
  v_ref := nullif(btrim(coalesce(p_reference, '')), '');
  if char_length(coalesce(v_ref, '')) > 120 then raise exception 'reference_too_long' using errcode = 'P0001'; end if;
  v_key := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  if v_key is not null and char_length(v_key) not between 8 and 100 then raise exception 'invalid_idempotency_key' using errcode = 'P0001'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_space_id::text, 0));
  select * into v_space from public.spaces where id = p_space_id;
  if not found then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = v_uid and status = 'active') then
    raise exception 'not_space_member' using errcode = '42501';
  end if;
  if not exists (select 1 from public.space_members where space_id = p_space_id and user_id = p_to_user and status = 'active') then
    raise exception 'payee_not_member' using errcode = 'P0001', detail = 'The person you are paying is not an active member of this space';
  end if;

  if v_key is not null then
    select * into v_existing from public.settlements s where s.space_id = p_space_id and s.idempotency_key = v_key;
    if v_existing.id is not null then
      return to_jsonb(v_existing) || jsonb_build_object('idempotent_replay', true);
    end if;
  end if;

  v_from_net := public.space_net(p_space_id, v_uid);
  v_to_net := public.space_net(p_space_id, p_to_user);
  select coalesce(sum(s.amount_paise), 0) into v_pending_out from public.settlements s
   where s.space_id = p_space_id and s.from_user_id = v_uid and s.status in ('pending', 'disputed');
  select coalesce(sum(s.amount_paise), 0) into v_pending_in from public.settlements s
   where s.space_id = p_space_id and s.to_user_id = p_to_user and s.status in ('pending', 'disputed');

  -- duplicate open claim guard
  select * into v_dup from public.settlements s
   where s.space_id = p_space_id and s.from_user_id = v_uid and s.to_user_id = p_to_user
     and s.amount_paise = p_amount_paise and s.status in ('pending', 'disputed')
   limit 1;
  if v_dup.id is not null then
    raise exception 'duplicate_pending_settlement' using errcode = 'P0001',
      detail = 'You already recorded this payment; it is awaiting confirmation', hint = v_dup.id::text;
  end if;

  v_available := -v_from_net - v_pending_out;
  v_room := v_to_net - v_pending_in;
  if v_available <= 0 then
    raise exception 'no_outstanding_debt' using errcode = 'P0001', detail = 'You do not owe anything in this space';
  end if;
  if v_room <= 0 then
    raise exception 'payee_not_owed' using errcode = 'P0001', detail = 'This person is not owed anything in this space';
  end if;
  if p_amount_paise > v_available then
    raise exception 'settlement_exceeds_balance' using errcode = 'P0001', detail = 'That is more than what you currently owe';
  end if;
  if p_amount_paise > v_room then
    raise exception 'settlement_exceeds_receivable' using errcode = 'P0001', detail = 'That is more than what they are currently owed';
  end if;

  v_method := p_method;
  insert into public.settlements (space_id, from_user_id, to_user_id, amount_paise, currency, method, status, note, reference, idempotency_key, created_by)
  values (p_space_id, v_uid, p_to_user, p_amount_paise, v_space.currency, v_method, 'pending', v_note, v_ref, v_key, v_uid)
  returning * into v_row;

  perform public.write_audit(v_uid, p_space_id, 'settlement', v_row.id, 'settlement.recorded', null, to_jsonb(v_row));

  select display_name into v_payer_name from public.profiles where id = v_uid;
  perform public.enqueue_notification('settlement_recorded:' || v_row.id::text, p_to_user, 'settlements', 'settlement.recorded',
    jsonb_build_object('title', coalesce(v_payer_name, 'Someone') || ' says they paid you',
      'body', 'Open the space to confirm or dispute this payment',
      'data', jsonb_build_object('space_id', p_space_id, 'settlement_id', v_row.id, 'entity_id', v_row.id),
      'entity_type', 'settlement'));
  perform public.dispatch_notifications();

  return to_jsonb(v_row) || jsonb_build_object('idempotent_replay', false);
end $$;

-- Internal: load a settlement under the space lock and authorise the actor.
create or replace function public.lock_settlement(p_settlement_id uuid, p_for_update boolean default true)
returns public.settlements
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.settlements%rowtype;
begin
  select * into v_row from public.settlements s where s.id = p_settlement_id;
  if v_row.id is null then raise exception 'settlement_not_found' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_row.space_id::text, 0));
  if p_for_update then
    select * into v_row from public.settlements s where s.id = p_settlement_id for update;
  end if;
  return v_row;
end $$;

create or replace function public.confirm_settlement(p_settlement_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_s public.settlements%rowtype;
  v_space public.spaces%rowtype;
  v_journal_id uuid;
  v_lines jsonb;
  v_from_net bigint;
  v_to_net bigint;
  v_before jsonb;
  v_payee_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_s := public.lock_settlement(p_settlement_id, true);
  if v_s.to_user_id <> v_uid then
    raise exception 'not_settlement_payee' using errcode = '42501', detail = 'Only the person who was paid can confirm this settlement';
  end if;
  if v_s.status = 'confirmed' then
    return to_jsonb(v_s) || jsonb_build_object('idempotent_replay', true);
  end if;
  if v_s.status not in ('pending', 'disputed') then
    raise exception 'invalid_settlement_state' using errcode = 'P0001', detail = 'This settlement can no longer be confirmed';
  end if;
  select * into v_space from public.spaces where id = v_s.space_id;
  if v_space.status <> 'active' then raise exception 'space_archived' using errcode = 'P0001'; end if;

  v_from_net := public.space_net(v_s.space_id, v_s.from_user_id);
  v_to_net := public.space_net(v_s.space_id, v_uid);
  if v_s.amount_paise > -v_from_net then
    raise exception 'settlement_exceeds_balance' using errcode = 'P0001', detail = 'The payer no longer owes that much — dispute or cancel this instead';
  end if;
  if v_s.amount_paise > v_to_net then
    raise exception 'settlement_exceeds_receivable' using errcode = 'P0001', detail = 'You are no longer owed that much — dispute this instead';
  end if;

  v_lines := jsonb_build_array(
    jsonb_build_object('user_id', v_s.from_user_id::text, 'kind', 'payable', 'space_id', v_s.space_id::text, 'amount_paise', v_s.amount_paise),
    jsonb_build_object('user_id', v_s.from_user_id::text, 'kind', 'wallet', 'amount_paise', -v_s.amount_paise),
    jsonb_build_object('user_id', v_s.to_user_id::text, 'kind', 'receivable', 'space_id', v_s.space_id::text, 'amount_paise', -v_s.amount_paise),
    jsonb_build_object('user_id', v_s.to_user_id::text, 'kind', 'wallet', 'amount_paise', v_s.amount_paise)
  );
  v_journal_id := public.post_journal(v_uid, v_s.space_id, v_space.currency, 'settlement'::public.journal_kind,
    now(), null, null, 'settlement:' || v_s.id::text, 'Settlement confirmed', v_lines);

  v_before := to_jsonb(v_s);
  update public.settlements set status = 'confirmed', confirmed_at = now(), journal_id = v_journal_id
  where id = v_s.id returning * into v_s;
  insert into public.settlement_confirmations (settlement_id, user_id, action) values (v_s.id, v_uid, 'confirmed');

  perform public.write_audit(v_uid, v_s.space_id, 'settlement', v_s.id, 'settlement.confirmed', v_before, to_jsonb(v_s));
  select display_name into v_payee_name from public.profiles where id = v_uid;
  perform public.enqueue_notification('settlement_confirmed:' || v_s.id::text, v_s.from_user_id, 'settlements', 'settlement.confirmed',
    jsonb_build_object('title', coalesce(v_payee_name, 'They') || ' confirmed your payment',
      'body', 'Your balances have been updated',
      'data', jsonb_build_object('space_id', v_s.space_id, 'settlement_id', v_s.id, 'entity_id', v_s.id),
      'entity_type', 'settlement'));
  perform public.dispatch_notifications();

  return to_jsonb(v_s) || jsonb_build_object('idempotent_replay', false);
end $$;

create or replace function public.dispute_settlement(p_settlement_id uuid, p_comment text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_s public.settlements%rowtype;
  v_comment text;
  v_before jsonb;
  v_payee_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_comment := nullif(btrim(coalesce(p_comment, '')), '');
  if char_length(coalesce(v_comment, '')) > 500 then raise exception 'comment_too_long' using errcode = 'P0001'; end if;
  v_s := public.lock_settlement(p_settlement_id, true);
  if v_s.to_user_id <> v_uid then
    raise exception 'not_settlement_payee' using errcode = '42501', detail = 'Only the person who was paid can dispute this settlement';
  end if;
  if v_s.status <> 'pending' then
    raise exception 'invalid_settlement_state' using errcode = 'P0001', detail = 'Only a pending settlement can be disputed';
  end if;
  v_before := to_jsonb(v_s);
  update public.settlements set status = 'disputed', disputed_at = now() where id = v_s.id returning * into v_s;
  insert into public.settlement_confirmations (settlement_id, user_id, action, comment) values (v_s.id, v_uid, 'disputed', v_comment);
  perform public.write_audit(v_uid, v_s.space_id, 'settlement', v_s.id, 'settlement.disputed', v_before, to_jsonb(v_s) || jsonb_build_object('comment', v_comment));
  select display_name into v_payee_name from public.profiles where id = v_uid;
  perform public.enqueue_notification('settlement_disputed:' || v_s.id::text, v_s.from_user_id, 'settlements', 'settlement.disputed',
    jsonb_build_object('title', coalesce(v_payee_name, 'They') || ' disputed your payment',
      'body', coalesce(v_comment, 'Open the space to sort it out'),
      'data', jsonb_build_object('space_id', v_s.space_id, 'settlement_id', v_s.id, 'entity_id', v_s.id),
      'entity_type', 'settlement'));
  perform public.dispatch_notifications();
  return to_jsonb(v_s);
end $$;

create or replace function public.cancel_settlement(p_settlement_id uuid, p_comment text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_s public.settlements%rowtype;
  v_comment text;
  v_before jsonb;
  v_payer_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_comment := nullif(btrim(coalesce(p_comment, '')), '');
  if char_length(coalesce(v_comment, '')) > 500 then raise exception 'comment_too_long' using errcode = 'P0001'; end if;
  v_s := public.lock_settlement(p_settlement_id, true);
  if v_s.from_user_id <> v_uid then
    raise exception 'not_settlement_payer' using errcode = '42501', detail = 'Only the person who recorded the payment can cancel it';
  end if;
  if v_s.status not in ('pending', 'disputed') then
    raise exception 'invalid_settlement_state' using errcode = 'P0001', detail = 'This settlement can no longer be cancelled';
  end if;
  v_before := to_jsonb(v_s);
  update public.settlements set status = 'cancelled', cancelled_at = now() where id = v_s.id returning * into v_s;
  insert into public.settlement_confirmations (settlement_id, user_id, action, comment) values (v_s.id, v_uid, 'cancelled', v_comment);
  perform public.write_audit(v_uid, v_s.space_id, 'settlement', v_s.id, 'settlement.cancelled', v_before, to_jsonb(v_s) || jsonb_build_object('comment', v_comment));
  select display_name into v_payer_name from public.profiles where id = v_uid;
  perform public.enqueue_notification('settlement_cancelled:' || v_s.id::text, v_s.to_user_id, 'settlements', 'settlement.cancelled',
    jsonb_build_object('title', coalesce(v_payer_name, 'They') || ' cancelled a payment record',
      'body', 'No money moved — your balances are unchanged',
      'data', jsonb_build_object('space_id', v_s.space_id, 'settlement_id', v_s.id, 'entity_id', v_s.id),
      'entity_type', 'settlement'));
  perform public.dispatch_notifications();
  return to_jsonb(v_s);
end $$;

create or replace function public.reverse_settlement(p_settlement_id uuid, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_s public.settlements%rowtype;
  v_reason text;
  v_reversal_id uuid;
  v_before jsonb;
  v_payee_name text;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  v_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_reason) not between 1 and 300 then raise exception 'invalid_reason' using errcode = 'P0001', detail = 'A short reason is required'; end if;
  v_s := public.lock_settlement(p_settlement_id, true);
  if v_s.to_user_id <> v_uid then
    raise exception 'not_settlement_payee' using errcode = '42501', detail = 'Only the person who confirmed the payment can reverse it';
  end if;
  if v_s.status <> 'confirmed' then
    raise exception 'invalid_settlement_state' using errcode = 'P0001', detail = 'Only a confirmed settlement can be reversed';
  end if;
  if v_s.confirmed_at < now() - interval '7 days' then
    raise exception 'reversal_window_expired' using errcode = 'P0001', detail = 'A settlement can only be reversed within 7 days of confirmation';
  end if;
  v_before := to_jsonb(v_s);
  v_reversal_id := public.reverse_journal(v_uid, v_s.space_id, v_s.journal_id, 'settlement'::public.journal_kind,
    null, 'Settlement reversed: ' || v_reason);
  update public.settlements set status = 'reversed', reversed_at = now(), reversed_by = v_uid,
    reversal_reason = v_reason, reversal_journal_id = v_reversal_id
  where id = v_s.id returning * into v_s;
  insert into public.settlement_confirmations (settlement_id, user_id, action, comment) values (v_s.id, v_uid, 'reversed', v_reason);

  perform public.write_audit(v_uid, v_s.space_id, 'settlement', v_s.id, 'settlement.reversed', v_before,
    to_jsonb(v_s) || jsonb_build_object('reversal_journal_id', v_reversal_id::text));
  select display_name into v_payee_name from public.profiles where id = v_uid;
  perform public.enqueue_notification('settlement_reversed:' || v_s.id::text, v_s.from_user_id, 'settlements', 'settlement.reversed',
    jsonb_build_object('title', coalesce(v_payee_name, 'They') || ' reversed a confirmed payment',
      'body', coalesce(v_reason, 'The balance has been restored'),
      'data', jsonb_build_object('space_id', v_s.space_id, 'settlement_id', v_s.id, 'entity_id', v_s.id),
      'entity_type', 'settlement'));
  perform public.dispatch_notifications();
  return to_jsonb(v_s);
end $$;
