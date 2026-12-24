-- 0010: row-level security, views, grants, realtime publication
-- RLS is ENABLED on every public table. We intentionally do not use FORCE ROW LEVEL SECURITY:
-- SECURITY DEFINER functions/views owned by the migration role must bypass RLS, and the
-- API roles (anon, authenticated) never own any table.

-- ---------------------------------------------------------------------------
-- Membership helpers used by policies (only ever answer about auth.uid())
-- ---------------------------------------------------------------------------

create or replace function public.is_active_member(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = p_space and sm.user_id = auth.uid() and sm.status = 'active'
  );
$$;

create or replace function public.has_space_history(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = p_space and sm.user_id = auth.uid()
  );
$$;

create or replace function public.has_space_role(p_space uuid, p_roles public.member_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.space_members sm
    where sm.space_id = p_space and sm.user_id = auth.uid()
      and sm.status = 'active' and sm.role = any(p_roles)
  );
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS on every table
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.spaces enable row level security;
alter table public.trip_details enable row level security;
alter table public.space_members enable row level security;
alter table public.space_invitations enable row level security;
alter table public.personal_categories enable row level security;
alter table public.savings_goals enable row level security;
alter table public.wishlist_items enable row level security;
alter table public.spending_decisions enable row level security;
alter table public.personal_challenges enable row level security;
alter table public.challenge_checkins enable row level security;
alter table public.ledger_accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.ledger_postings enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_payers enable row level security;
alter table public.expense_participants enable row level security;
alter table public.expense_items enable row level security;
alter table public.expense_item_participants enable row level security;
alter table public.expense_charges enable row level security;
alter table public.expense_comments enable row level security;
alter table public.expense_reactions enable row level security;
alter table public.expense_flags enable row level security;
alter table public.settlements enable row level security;
alter table public.settlement_confirmations enable row level security;
alter table public.personal_transactions enable row level security;
alter table public.goal_contributions enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_outbox enable row level security;
alter table public.transaction_audit_logs enable row level security;

-- ---------------------------------------------------------------------------
-- SELECT policies
-- ---------------------------------------------------------------------------

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy notification_preferences_select on public.notification_preferences for select to authenticated
  using (user_id = (select auth.uid()));

create policy spaces_select on public.spaces for select to authenticated
  using (public.has_space_history(id));
create policy trip_details_select on public.trip_details for select to authenticated
  using (public.has_space_history(space_id));
create policy space_members_select on public.space_members for select to authenticated
  using (public.has_space_history(space_id));
create policy space_invitations_select on public.space_invitations for select to authenticated
  using (public.has_space_role(space_id, array['owner','admin']::public.member_role[]));

create policy personal_categories_select on public.personal_categories for select to authenticated
  using (user_id = (select auth.uid()) or user_id is null);
create policy personal_transactions_select on public.personal_transactions for select to authenticated
  using (user_id = (select auth.uid()));
create policy savings_goals_select on public.savings_goals for select to authenticated
  using (user_id = (select auth.uid()));
create policy wishlist_items_select on public.wishlist_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy spending_decisions_select on public.spending_decisions for select to authenticated
  using (user_id = (select auth.uid()));
create policy personal_challenges_select on public.personal_challenges for select to authenticated
  using (user_id = (select auth.uid()));
create policy challenge_checkins_select on public.challenge_checkins for select to authenticated
  using (user_id = (select auth.uid()));
create policy goal_contributions_select on public.goal_contributions for select to authenticated
  using (user_id = (select auth.uid()));

create policy ledger_accounts_select on public.ledger_accounts for select to authenticated
  using (
    user_id = (select auth.uid())
    or (kind in ('receivable','payable') and space_id is not null and public.has_space_history(space_id))
  );
create policy journal_entries_select on public.journal_entries for select to authenticated
  using (
    (space_id is null and actor_id = (select auth.uid()))
    or (space_id is not null and public.has_space_history(space_id))
  );
create policy ledger_postings_select on public.ledger_postings for select to authenticated
  using (
    exists (
      select 1 from public.ledger_accounts a
      where a.id = ledger_postings.account_id
        and (
          a.user_id = (select auth.uid())
          or (a.kind in ('receivable','payable') and a.space_id is not null and public.has_space_history(a.space_id))
        )
    )
  );

create policy expenses_select on public.expenses for select to authenticated
  using (public.has_space_history(space_id));

-- Each child table is readable when the parent expense lives in a space you have history in.
do $$
declare t text;
begin
  foreach t in array array['expense_payers','expense_participants','expense_items','expense_charges',
                            'expense_comments','expense_reactions','expense_flags']
  loop
    execute format(
      'create policy %I on public.%I for select to authenticated using (
         exists (select 1 from public.expenses e where e.id = expense_id and public.has_space_history(e.space_id))
       )', t || '_select', t);
  end loop;
end $$;

create policy expense_item_participants_select on public.expense_item_participants for select to authenticated
  using (
    exists (
      select 1 from public.expense_items i join public.expenses e on e.id = i.expense_id
      where i.id = item_id and public.has_space_history(e.space_id)
    )
  );

create policy settlements_select on public.settlements for select to authenticated
  using (public.has_space_history(space_id));
create policy settlement_confirmations_select on public.settlement_confirmations for select to authenticated
  using (
    exists (select 1 from public.settlements s where s.id = settlement_id and public.has_space_history(s.space_id))
  );

create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy transaction_audit_logs_select on public.transaction_audit_logs for select to authenticated
  using (
    (space_id is not null and public.has_space_history(space_id))
    or (space_id is null and actor_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

-- Goal balances per goal (security_invoker => caller's RLS on postings applies)
create or replace view public.goal_balances with (security_invoker = true) as
select a.ref_id as goal_id, a.user_id, a.currency, sum(p.amount_paise)::bigint as balance_paise
from public.ledger_postings p
join public.ledger_accounts a on a.id = p.account_id
where a.kind = 'goal' and a.ref_id is not null
group by a.ref_id, a.user_id, a.currency;

-- Wallet balance per user & currency
create or replace view public.wallet_balances with (security_invoker = true) as
select a.user_id, a.currency, sum(p.amount_paise)::bigint as balance_paise
from public.ledger_postings p
join public.ledger_accounts a on a.id = p.account_id
where a.kind = 'wallet'
group by a.user_id, a.currency;

-- Personal consumption by category and month (refunds reduce the spend; shared-expense own shares included)
create or replace view public.personal_category_spend with (security_invoker = true) as
select a.user_id, a.ref_id as category_id, a.currency,
       date_trunc('month', j.occurred_at)::date as month,
       sum(p.amount_paise)::bigint as spent_paise
from public.ledger_postings p
join public.ledger_accounts a on a.id = p.account_id
join public.journal_entries j on j.id = p.journal_id
where a.kind = 'expense'
group by a.user_id, a.ref_id, a.currency, date_trunc('month', j.occurred_at)::date;

-- Space summary: active member count, total active spend, latest expense
create or replace view public.space_summaries with (security_invoker = true) as
select s.id as space_id,
       (select count(*)::integer from public.space_members sm
         where sm.space_id = s.id and sm.status = 'active') as active_member_count,
       (select coalesce(sum(e.amount_paise), 0)::bigint from public.expenses e
         where e.space_id = s.id and e.status = 'active') as total_spent_paise,
       (select count(*)::integer from public.expenses e
         where e.space_id = s.id and e.status = 'active') as expense_count,
       (select max(e.occurred_at) from public.expenses e
         where e.space_id = s.id and e.status = 'active') as last_expense_at
from public.spaces s;

-- Co-member names/avatars within spaces you belong to. Owner-privileged view on purpose:
-- exposes only non-sensitive columns and only rows for spaces where has_space_history() is true.
create or replace view public.space_member_profiles as
select sm.space_id, p.id as user_id, p.display_name, p.avatar_url, sm.role, sm.status
from public.space_members sm
join public.profiles p on p.id = sm.user_id
where public.has_space_history(sm.space_id);

-- ---------------------------------------------------------------------------
-- Privileges: deny by default, then grant the minimum
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- RLS helpers callable from policies
grant execute on function public.is_active_member(uuid) to authenticated;
grant execute on function public.has_space_history(uuid) to authenticated;
grant execute on function public.has_space_role(uuid, public.member_role[]) to authenticated;

-- Read access (RLS still filters rows)
grant select on public.profiles, public.notification_preferences, public.spaces, public.trip_details,
  public.space_members, public.space_invitations, public.personal_categories, public.savings_goals,
  public.wishlist_items, public.spending_decisions, public.personal_challenges, public.challenge_checkins,
  public.ledger_accounts, public.journal_entries, public.ledger_postings, public.expenses,
  public.expense_payers, public.expense_participants, public.expense_items, public.expense_item_participants,
  public.expense_charges, public.expense_comments, public.expense_reactions, public.expense_flags,
  public.settlements, public.settlement_confirmations, public.personal_transactions,
  public.goal_contributions, public.notifications, public.transaction_audit_logs
  to authenticated;

-- The only direct client writes allowed
grant update (display_name, avatar_url, currency, timezone, theme, onboarded_at) on public.profiles to authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Views
grant select on public.account_balances, public.space_member_balances, public.goal_balances,
  public.wallet_balances, public.personal_category_spend, public.space_summaries, public.space_member_profiles
  to authenticated;

-- RPCs
grant execute on function public.update_profile(text, text, text, text, text, boolean) to authenticated;
grant execute on function public.set_notification_preferences(jsonb) to authenticated;
grant execute on function public.create_space(text, public.space_type, text, jsonb, text) to authenticated;
grant execute on function public.update_space(uuid, text, text, boolean, text, jsonb) to authenticated;
grant execute on function public.archive_space(uuid) to authenticated;
grant execute on function public.unarchive_space(uuid) to authenticated;
grant execute on function public.create_invitation(uuid, integer, integer, boolean) to authenticated;
grant execute on function public.revoke_invitation(uuid) to authenticated;
grant execute on function public.join_space(text) to authenticated;
grant execute on function public.join_space_by_token(uuid) to authenticated;
grant execute on function public.leave_space(uuid) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.member_role) to authenticated;
grant execute on function public.transfer_ownership(uuid, uuid) to authenticated;
grant execute on function public.create_expense(jsonb) to authenticated;
grant execute on function public.update_expense(uuid, integer, jsonb) to authenticated;
grant execute on function public.void_expense(uuid, text, integer) to authenticated;
grant execute on function public.add_expense_comment(uuid, text) to authenticated;
grant execute on function public.record_settlement(uuid, uuid, bigint, public.settlement_method, text, text, text) to authenticated;
grant execute on function public.confirm_settlement(uuid) to authenticated;
grant execute on function public.dispute_settlement(uuid, text) to authenticated;
grant execute on function public.cancel_settlement(uuid, text) to authenticated;
grant execute on function public.reverse_settlement(uuid, text) to authenticated;
grant execute on function public.record_opening_balance(bigint) to authenticated;
grant execute on function public.create_personal_transaction(jsonb) to authenticated;
grant execute on function public.update_personal_transaction(uuid, timestamptz, jsonb) to authenticated;
grant execute on function public.delete_personal_transaction(uuid) to authenticated;
grant execute on function public.create_personal_category(text, public.tx_type, text, text) to authenticated;
grant execute on function public.archive_personal_category(uuid) to authenticated;
grant execute on function public.create_goal(jsonb) to authenticated;
grant execute on function public.update_goal(uuid, jsonb) to authenticated;
grant execute on function public.archive_goal(uuid) to authenticated;
grant execute on function public.delete_goal(uuid) to authenticated;
grant execute on function public.contribute_to_goal(uuid, bigint, text, text) to authenticated;
grant execute on function public.withdraw_from_goal(uuid, bigint, text) to authenticated;
grant execute on function public.create_wishlist_item(jsonb) to authenticated;
grant execute on function public.update_wishlist_item(uuid, jsonb) to authenticated;
grant execute on function public.decide_wishlist_item(uuid, text, text) to authenticated;
grant execute on function public.process_due_wishlist() to authenticated;
grant execute on function public.record_spending_decision(jsonb) to authenticated;
grant execute on function public.create_challenge(jsonb) to authenticated;
grant execute on function public.checkin_challenge(uuid, date, bigint, text) to authenticated;
grant execute on function public.abandon_challenge(uuid) to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
grant execute on function public.dispatch_notifications() to authenticated;

-- Realtime publication (when available; Supabase creates supabase_realtime)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.expenses, public.expense_payers, public.expense_participants,
      public.settlements, public.settlement_confirmations, public.expense_comments, public.space_members,
      public.notifications, public.goal_contributions, public.personal_transactions;
  end if;
end $$;
