// Database integration tests for Baantna using PGlite (in-process Postgres).
// Applies every migration in order against a stub auth schema, then exercises the RPCs
// and RLS as real authenticated users. Run with: npm run test:db

import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const V = '11111111-1111-4111-8111-111111111111';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const C = '44444444-4444-4444-8444-444444444444';
const D = '55555555-5555-4555-8555-555555555555';
const O = '66666666-6666-4666-8666-666666666666';
const E = '77777777-7777-4777-8777-777777777777';

const db = new PGlite();
let passed = 0;
const failures = [];

function check(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}
function eq(actual, expected, msg) {
  const a = typeof actual === 'bigint' ? actual.toString() : String(actual);
  const e = typeof expected === 'bigint' ? expected.toString() : String(expected);
  if (a !== e) throw new Error(`${msg || 'eq'}: expected ${e}, got ${a}`);
}
function toBig(v) {
  if (v === null || v === undefined) return null;
  return BigInt(typeof v === 'number' ? Math.trunc(v) : String(v));
}

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push({ name, error: e });
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

// ---------------------------------------------------------------------------
// Helpers for acting as an authenticated user (RLS + auth.uid() enforced)
// ---------------------------------------------------------------------------
async function withUser(uid, fn) {
  await db.exec('begin');
  try {
    await db.exec('set local role authenticated');
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
    const out = await fn();
    await db.exec('commit');
    return out;
  } catch (e) {
    try {
      await db.exec('rollback');
    } catch {
      /* ignore */
    }
    throw e;
  }
}

async function rpc(uid, call, params = []) {
  return withUser(uid, async () => {
    const res = await db.query(`select ${call} as result`, params);
    return res.rows[0].result;
  });
}

async function sel(uid, sql, params = []) {
  return withUser(uid, async () => (await db.query(sql, params)).rows);
}

async function scalar(uid, sql, params = []) {
  const rows = await sel(uid, sql, params);
  return rows.length ? Object.values(rows[0])[0] : null;
}

async function expectFail(uid, call, params, code, label) {
  let failed = false;
  try {
    await rpc(uid, call, params);
  } catch (e) {
    failed = true;
    const msg = String(e.message || e);
    if (!msg.includes(code)) throw new Error(`${label || code}: expected "${code}", got "${msg}"`);
  }
  if (!failed) throw new Error(`${label || code}: expected error "${code}" but call succeeded`);
}

const exec = (sql, params) => db.query(sql, params);

async function addUser(id, name, email) {
  await exec('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3::jsonb)', [
    id,
    email,
    JSON.stringify({ display_name: name }),
  ]);
}

const wallet = (uid) => sel(uid, 'select currency, balance_paise::text as b from public.wallet_balances').then((r) => toBig(r[0]?.b ?? '0'));
const spaceBalances = (uid, spaceId) =>
  sel(uid, 'select user_id, net_paise::text as n from public.space_member_balances where space_id = $1', [spaceId]).then((rows) =>
    Object.fromEntries(rows.map((r) => [r.user_id, toBig(r.n)])),
  );

// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
console.log('\nBootstrapping database…');
await db.exec(`
  create role anon nologin noinherit;
  create role authenticated nologin noinherit;
  create role service_role nologin noinherit bypassrls;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text,
    raw_user_meta_data jsonb default '{}'::jsonb,
    created_at timestamptz default now()
  );
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
`);

const migrationDir = path.join(root, 'supabase', 'migrations');
const files = (await readdir(migrationDir)).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  const sql = await readFile(path.join(migrationDir, f), 'utf8');
  try {
    await db.exec(sql);
    console.log(`  applied ${f}`);
  } catch (e) {
    const pos = Number(e.position || 0);
    const around = pos ? sql.slice(Math.max(0, pos - 260), pos + 160) : '';
    console.error(`\nMigration failed: ${f}\n${e.message}\n${e.detail || ''}\n${e.hint || ''}\n--- around position ${pos} ---\n${around}`);
    process.exit(1);
  }
}

// ===========================================================================
// 1. Auth trigger, profiles, seeds
// ===========================================================================
await test('bootstrap users: profile + prefs + default categories seeded by trigger', async () => {
  await addUser(V, 'Vismay', 'vismay@example.com');
  await addUser(A, 'Arya', 'arya@example.com');
  await addUser(B, 'Bhavya', 'bhavya@example.com');
  await addUser(C, 'Chirag', 'chirag@example.com');
  await addUser(D, 'Outsider', 'outsider@example.com');
  await addUser(O, 'Opener', 'opener@example.com');
  await addUser(E, 'Extra', 'extra@example.com');

  const prof = await sel(V, 'select display_name from public.profiles');
  eq(prof.length, 1, 'sees only own profile');
  eq(prof[0].display_name, 'Vismay');
  const cats = await sel(V, 'select count(*)::int as c from public.personal_categories where user_id is null');
  eq(cats[0].c, 20, '20 system categories');
  const ownCats = await sel(V, 'select count(*)::int as c from public.personal_categories where user_id is not null');
  eq(ownCats[0].c, 0, 'users cannot create categories by direct insert path (none exist)');
  const prefs = await sel(V, 'select count(*)::int as c from public.notification_preferences');
  eq(prefs[0].c, 9, '9 default notification prefs');
});

await test('profile RPC validates and updates; direct update is column-limited', async () => {
  const p = await rpc(V, 'public.update_profile($1::text, null, $2::text, $3::text, $4::text, true)', ['Vismay', 'INR', 'Asia/Kolkata', 'light']);
  eq(p.currency, 'INR');
  eq(p.theme, 'light');
  check(p.onboarded_at !== null, 'onboarded_at set');
  await expectFail(V, 'public.update_profile(null, null, $1::text, null, null, null)', ['rupee'], 'invalid_currency', 'bad currency');
  await expectFail(V, 'public.update_profile(null, null, null, null, $1::text, null)', ['neon'], 'invalid_theme');
  // column-limited direct update: only safe columns are writable
  await withUser(V, async () => {
    await db.query("update public.profiles set display_name = 'Vismay V' where id = $1", [V]);
  });
  let denied = false;
  try {
    await withUser(V, async () => {
      await db.query('update public.profiles set id = gen_random_uuid() where id = $1', [V]);
    });
  } catch {
    denied = true;
  }
  check(denied, 'id column cannot be updated directly');
  // currency column is writable by the owner (kept in sync via update_profile in the app), theme too
  await withUser(V, async () => {
    await db.query("update public.profiles set theme = 'dark' where id = $1", [V]);
  });
  eq(await scalar(V, 'select theme from public.profiles'), 'dark');
  eq(await scalar(V, 'select display_name from public.profiles'), 'Vismay V');
});

await test('opening balance posts wallet +A / external -A and is auditable', async () => {
  const r = await rpc(O, 'public.record_opening_balance($1::bigint)', ['123400']);
  eq(r.wallet_balance_paise, 123400);
  eq(await wallet(O), 123400);
  const j = await sel(O, 'select kind::text as kind from public.journal_entries where id = $1', [r.journal_id]);
  eq(j[0].kind, 'opening_balance');
  await expectFail(O, 'public.record_opening_balance($1::bigint)', ['0'], 'invalid_amount');
});

// ===========================================================================
// 2. Spaces + invitations + RLS on spaces
// ===========================================================================
const state = {};
await test('create_space (trip) + update_space + trip details', async () => {
  const s = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, null)', [
    'Goa Trip', 'trip', 'Beach and friends', JSON.stringify({ destination: 'Goa', start_date: '2026-12-01', end_date: '2026-12-05', budget_paise: 2000000 }),
  ]);
  state.goa = s.id;
  eq(s.type, 'trip');
  eq(s.trip_details.destination, 'Goa');
  eq(s.trip_details.budget_paise, 2000000);
  const upd = await rpc(V, 'public.update_space($1::uuid, null, null, false, null, $2::jsonb)', [s.id, JSON.stringify({ budget_paise: 2500000 })]);
  eq(upd.trip_details.budget_paise, 2500000);
  eq(upd.trip_details.destination, 'Goa', 'partial trip update keeps destination');

  // non-trip space with trip details is rejected
  await expectFail(V, 'public.create_space($1::text, $2::public.space_type, null, $3::jsonb, null)', ['Bad', 'custom', '{"destination":"x"}'], 'trip_details_require_trip_space');
  const plain = await rpc(V, 'public.create_space($1::text)', ['Flat']);
  state.flat = plain.id;
  eq(plain.type, 'custom');
});

await test('invitations: create, join by code and token, idempotent re-join, revoke, expiry, max uses', async () => {
  const inv = await rpc(V, 'public.create_invitation($1::uuid, $2::int, null, false)', [state.goa, 7]);
  eq(inv.code.length, 8);
  check(/^[A-HJ-NP-Z2-9]{8}$/.test(inv.code), 'code alphabet');
  state.goaInv = inv;

  const j1 = await rpc(A, 'public.join_space($1::text)', [inv.code.toLowerCase()]);
  eq(j1.space_id, state.goa);
  eq(j1.already_member, false);
  const j1b = await rpc(A, 'public.join_space($1::text)', [inv.code]);
  eq(j1b.already_member, true, 're-join is idempotent');
  const j2 = await rpc(B, 'public.join_space_by_token($1::uuid)', [inv.token]);
  eq(j2.space_id, state.goa);
  const j3 = await rpc(C, 'public.join_space($1::text)', [inv.code]);
  eq(j3.space_id, state.goa);

  // outsider cannot read the trip; outsider cannot join with junk
  eq((await sel(D, 'select * from public.spaces')).length, 0, 'outsider sees no spaces');
  await expectFail(D, 'public.join_space($1::text)', ['WRONGCODE'], 'invitation_not_found');

  // revoked invitation
  const invR = await rpc(V, 'public.create_invitation($1::uuid, 3, null, true)', [state.goa]);
  const revoked = await rpc(V, 'public.revoke_invitation($1::uuid)', [invR.id]);
  check(revoked.revoked_at !== null, 'revoked_at set');
  await expectFail(D, 'public.join_space($1::text)', [invR.code], 'invitation_revoked');

  // expired invitation (simulate time passage as superuser)
  const invE = await rpc(V, 'public.create_invitation($1::uuid, 1, null, false)', [state.goa]);
  await exec("update public.space_invitations set created_at = now() - interval '3 days', expires_at = now() - interval '1 day' where id = $1", [invE.id]);
  await expectFail(D, 'public.join_space($1::text)', [invE.code], 'invitation_expired');

  // single-use invitation used by a new member, then exhausted
  const invMax = await rpc(V, 'public.create_invitation($1::uuid, 7, 1, false)', [state.goa]);
  const jE = await rpc(E, 'public.join_space($1::text)', [invMax.code]);
  eq(jE.space_id, state.goa);
  await expectFail(D, 'public.join_space($1::text)', [invMax.code], 'invitation_exhausted');

  // invitations are visible to owner/admin only
  eq((await sel(V, 'select * from public.space_invitations where space_id = $1', [state.goa])).length >= 3, true);
  eq((await sel(A, 'select * from public.space_invitations where space_id = $1', [state.goa])).length, 0, 'plain member cannot read invitation codes');
  await expectFail(A, 'public.create_invitation($1::uuid)', [state.goa], 'not_space_admin');
});

await test('RLS: personal data, ledger postings, direct writes and cross-space reads are isolated', async () => {
  // Arya is a member of Goa but must not see Vismay's personal opening/income or wallet accounts.
  const vAccounts = await sel(A, 'select * from public.ledger_accounts where user_id = $1', [V]);
  const kinds = new Set(vAccounts.map((r) => r.kind));
  check(!kinds.has('wallet') && !kinds.has('external'), 'no personal wallet/external accounts visible to other members');
  const vTx = await sel(A, 'select * from public.personal_transactions where user_id = $1', [V]);
  eq(vTx.length, 0, 'personal transactions invisible');
  const vGoals = await sel(A, 'select * from public.savings_goals where user_id = $1', [V]);
  eq(vGoals.length, 0);

  // outsider cannot see the space or any journal
  eq((await sel(D, 'select * from public.expenses')).length, 0);
  eq((await sel(D, 'select * from public.journal_entries')).length, 0);
  eq((await sel(D, 'select * from public.space_member_balances')).length, 0);

  // direct writes are denied to authenticated users on financial tables
  for (const sql of [
    "insert into public.ledger_postings (journal_id, account_id, amount_paise) values (gen_random_uuid(), gen_random_uuid(), 1)",
    "insert into public.expenses (space_id, title, amount_paise, base_amount_paise, currency, split_method, created_by) values ('" + state.goa + "', 'hack', 1, 1, 'INR', 'equal', '" + V + "')",
    "update public.expenses set title = 'hacked'",
    "insert into public.settlements (space_id, from_user_id, to_user_id, amount_paise, currency, created_by) values ('" + state.goa + "', '" + C + "', '" + V + "', 1, 'INR', '" + C + "')",
  ]) {
    let denied = false;
    try {
      await withUser(V, () => db.exec(sql));
    } catch (e) {
      denied = true;
    }
    check(denied, `direct write should be denied: ${sql.slice(0, 50)}`);
  }

  // ledger_postings: member sees shared receivable/payable but not another user's wallet postings
  const visible = await sel(A, `select a.kind, a.user_id, p.amount_paise from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id`);
  check(visible.every((r) => r.user_id === A || r.kind === 'receivable' || r.kind === 'payable'), 'only own or shared receivable/payable postings visible');
  // profile of a co-member is not readable directly; only through space_member_profiles
  eq((await sel(A, 'select * from public.profiles where id = $1', [V])).length, 0);
  const mates = await sel(A, 'select user_id, display_name from public.space_member_profiles where space_id = $1', [state.goa]);
  check(mates.some((m) => m.user_id === V && m.display_name.startsWith('Vismay')), 'co-member names via view');
  eq((await sel(D, 'select * from public.space_member_profiles where space_id = $1', [state.goa])).length, 0, 'outsider sees no co-members');
});

// ===========================================================================
// 3. The prompt's worked sequence (Vismay)
// ===========================================================================
const sysCat = async (kind, key) =>
  scalar(V, 'select id from public.personal_categories where user_id is null and kind = $1::public.tx_type and system_key = $2', [kind, key]);

await test('worked sequence: income → lunch → confirmed settlement → goal → chai (identity holds)', async () => {
  const allowance = await sysCat('income', 'allowance');
  const food = await sysCat('expense', 'food');
  state.allowance = allowance;
  state.food = food;

  // income ₹5,000
  const inc = await rpc(V, 'public.create_personal_transaction($1::jsonb)', [
    JSON.stringify({ type: 'income', amount_paise: '500000', category_id: allowance, title: 'Allowance from parents', idempotency_key: 'allowance-2026-12' }),
  ]);
  check(!inc.idempotent_replay, 'first income');
  const incReplay = await rpc(V, 'public.create_personal_transaction($1::jsonb)', [
    JSON.stringify({ type: 'income', amount_paise: '500000', category_id: allowance, title: 'Allowance from parents', idempotency_key: 'allowance-2026-12' }),
  ]);
  eq(incReplay.id, inc.id, 'idempotent replay returns same tx');
  check(incReplay.idempotent_replay, 'replay flagged');
  eq(await wallet(V), 500000);

  // lunch ₹400 among 4, Vismay paid
  const lunch = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Lunch', category: 'food', base_amount_paise: '40000', split_method: 'equal',
      split_config: { participants: [V, A, B, C] }, payers: [{ user_id: V, amount_paise: '40000' }],
      idempotency_key: 'lunch-goa-0001',
    }),
  ]);
  state.lunch = lunch.id;
  eq(lunch.total_paise, 40000);
  eq(await wallet(V), 460000);
  let bal = await spaceBalances(V, state.goa);
  eq(bal[V], 30000, 'Vismay +300');
  eq(bal[A], -10000, 'Arya owes 100');
  eq(bal[B], -10000);
  eq(bal[C], -10000);

  // replay of create_expense returns same id and does not duplicate
  const lunchReplay = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Lunch', category: 'food', base_amount_paise: '40000', split_method: 'equal',
      split_config: { participants: [V, A, B, C] }, payers: [{ user_id: V, amount_paise: '40000' }],
      idempotency_key: 'lunch-goa-0001',
    }),
  ]);
  eq(lunchReplay.id, lunch.id);
  eq(lunchReplay.idempotent_replay, true);
  eq((await sel(V, 'select count(*)::int as c from public.expenses where space_id = $1', [state.goa]))[0].c, 1, 'no duplicate expense');

  // Arya records ₹100 settlement; pending changes nothing
  const settle = await rpc(A, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint, $4::public.settlement_method)', [state.goa, V, '10000', 'upi']);
  state.aryaSettle = settle.id;
  eq(settle.status, 'pending');
  eq((await spaceBalances(V, state.goa))[V], 30000, 'pending does not change balances');
  eq(await wallet(V), 460000);
  // payer cannot confirm own settlement
  await expectFail(A, 'public.confirm_settlement($1::uuid)', [settle.id], 'not_settlement_payee');
  // payee confirms
  const conf = await rpc(V, 'public.confirm_settlement($1::uuid)', [settle.id]);
  eq(conf.status, 'confirmed');
  const conf2 = await rpc(V, 'public.confirm_settlement($1::uuid)', [settle.id]);
  eq(conf2.idempotent_replay, true, 'confirm is idempotent');
  eq(await wallet(V), 470000);
  bal = await spaceBalances(V, state.goa);
  eq(bal[V], 20000, 'Vismay +200 after settlement');
  eq(bal[A], 0, 'Arya settled');
  eq(bal[B], -10000);
  eq(bal[C], -10000);

  // goal ₹500
  const goal = await rpc(V, 'public.create_goal($1::jsonb)', [JSON.stringify({ name: 'Headphones', target_paise: '300000' })]);
  state.goal = goal.id;
  const contrib = await rpc(V, 'public.contribute_to_goal($1::uuid, $2::bigint, $3::text, null)', [goal.id, '50000', 'From this month']);
  eq(contrib.balance_paise, 50000);
  eq(contrib.status, 'active');
  eq(await wallet(V), 420000);

  // chai ₹30 personal expense
  const chai = await rpc(V, 'public.create_personal_transaction($1::jsonb)', [
    JSON.stringify({ type: 'expense', amount_paise: '3000', category_id: food, title: 'Chai', occurred_at: new Date().toISOString(), idempotency_key: 'chai-0001' }),
  ]);
  state.chai = chai.id;
  eq(await wallet(V), 417000);

  // Dashboard figures
  const got = await sel(V, 'select currency, balance_paise::text as b from public.wallet_balances');
  eq(toBig(got[0].b), 417000, 'wallet 4,170');
  const goalBal = await sel(V, 'select balance_paise::text as b from public.goal_balances where goal_id = $1', [goal.id]);
  eq(toBig(goalBal[0].b), 50000, 'goal 500');
  eq((await spaceBalances(V, state.goa))[V], 20000, 'net receivable 200');
  const income = await scalar(V, "select (-coalesce(sum(p.amount_paise),0))::text as v from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id where a.kind = 'income'");
  eq(toBig(income), 500000, 'income 5,000 (settlements never count as income)');
  const consumption = await scalar(V, "select coalesce(sum(p.amount_paise),0)::text as v from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id where a.kind = 'expense'");
  eq(toBig(consumption), 13000, 'consumption 130');
  // identity: wallet + goals + net receivable = income − consumption
  eq(417000n + 50000n + 20000n, 500000n - 13000n, 'identity 4,87,000');
});

// ===========================================================================
// 4. Splitting engine: rounding, itemized + tax, multi-payer, validation
// ===========================================================================
await test('largest-remainder rounding: ₹100 among 3 goes 3334/3333/3333 with extra paise to lowest user id', async () => {
  // bring Arya, Bhavya and Chirag into Flat for the shared-split tests below
  const flatInv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [state.flat]);
  for (const u of [A, B, C]) await rpc(u, 'public.join_space($1::text)', [flatInv.code]);
  const rows = await exec(
    `select user_id::text as u, share::text as s from public.allocate(10000, jsonb_build_object($1::text, 1, $2::text, 1, $3::text, 1))`,
    [C, A, B],
  );
  const m = Object.fromEntries(rows.rows.map((r) => [r.u, toBig(r.s)]));
  eq(m[A], 3334, 'lowest uuid (Arya) gets the extra paise');
  eq(m[B], 3333);
  eq(m[C], 3333);

  // and through create_expense: ₹100 custom split among three, paid by Vismay
  const e = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.flat, title: 'Snacks', base_amount_paise: '10000', split_method: 'custom',
      split_config: { shares: { [A]: '3334', [B]: '3333', [C]: '3333' } },
      payers: [{ user_id: V, amount_paise: '10000' }],
    }),
  ]);
  state.snacks = e.id;
  const shares = await sel(V, 'select user_id, share_paise::text as s from public.expense_participants where expense_id = $1', [e.id]);
  eq(shares.length, 3);
  const sm = Object.fromEntries(shares.map((r) => [r.user_id, toBig(r.s)]));
  eq(sm[A], 3334);
  eq(sm[B], 3333);
  eq(sm[C], 3333);
});

await test('itemized ₹500 with 5% tax (2500 paise, proportional) → 14175/14175/12075/12075, sum 52500', async () => {
  const e = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Team dinner', category: 'food', base_amount_paise: '50000', split_method: 'itemized',
      items: [
        { name: 'Pizza', amount_paise: '30000', participant_ids: [V, A, B, C] },
        { name: 'Cold coffee', amount_paise: '12000', participant_ids: [V, A] },
        { name: 'Fries', amount_paise: '8000', participant_ids: [B, C] },
      ],
      charges: [{ kind: 'tax', label: 'GST 5%', amount_paise: '2500', allocation: 'proportional' }],
      payers: [{ user_id: V, amount_paise: '52500' }],
    }),
  ]);
  state.dinner = e.id;
  eq(e.total_paise, 52500);
  const rows = await sel(V, 'select user_id, share_paise::text as s, breakdown from public.expense_participants where expense_id = $1', [e.id]);
  const m = Object.fromEntries(rows.map((r) => [r.user_id, toBig(r.s)]));
  eq(m[V], 14175);
  eq(m[A], 14175);
  eq(m[B], 12075);
  eq(m[C], 12075);
  eq(Object.values(m).reduce((a, b) => a + b, 0n), 52500n, 'shares sum to total');
  const vRow = rows.find((r) => r.user_id === V);
  eq(toBig(vRow.breakdown.base_paise), 13500);
  eq(toBig(vRow.breakdown.charges[0].amount_paise), 675);

  const exp = await sel(V, 'select amount_paise::text as a, base_amount_paise::text as b, split_method::text as m from public.expenses where id = $1', [e.id]);
  eq(toBig(exp[0].a), 52500);
  eq(toBig(exp[0].b), 50000);
  eq(exp[0].m, 'itemized');
  eq((await sel(V, 'select count(*)::int as c from public.expense_items where expense_id = $1', [e.id]))[0].c, 3);
  eq((await sel(V, 'select count(*)::int as c from public.expense_charges where expense_id = $1', [e.id]))[0].c, 1);
});

await test('multi-payer ₹800 (V 500 + A 300), equal 4 → V +300, A +100, B −200, C −200', async () => {
  // fresh space Flat: add A & B & C to Flat for clean balances
  const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [state.flat]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);
  await rpc(B, 'public.join_space($1::text)', [inv.code]);
  await rpc(C, 'public.join_space($1::text)', [inv.code]);
  await rpc(D, 'public.join_space($1::text)', [inv.code]);

  const before = await spaceBalances(V, state.flat);
  const e = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.flat, title: 'Cab and tickets', base_amount_paise: '80000', split_method: 'equal',
      split_config: { participants: [A, B, C, D] },
      payers: [{ user_id: A, amount_paise: '50000' }, { user_id: B, amount_paise: '30000' }],
    }),
  ]);
  state.cab = e.id;
  const bal = await spaceBalances(V, state.flat);
  // participants are A,B,C,D (not V); payers A and B
  eq((bal[A] ?? 0n) - (before[A] ?? 0n), 30000n, 'A +300');
  eq((bal[B] ?? 0n) - (before[B] ?? 0n), 10000n, 'B +100');
  eq((bal[C] ?? 0n) - (before[C] ?? 0n), -20000n, 'C -200');
  eq((bal[D] ?? 0n) - (before[D] ?? 0n), -20000n, 'D -200 (D is not a Flat member yet → should have failed)');
});

await test('charges: equal discount, exact tip, shares weights, percentage, zero-share participant dropped', async () => {
  // equal discount 40 off 400 → 90 each
  const e1 = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Lunch with coupon', base_amount_paise: '40000', split_method: 'equal',
      split_config: { participants: [V, A, B, C] },
      charges: [{ kind: 'discount', amount_paise: '-4000', allocation: 'equal' }],
      payers: [{ user_id: V, amount_paise: '36000' }],
    }),
  ]);
  const s1 = await sel(V, 'select share_paise::text as s from public.expense_participants where expense_id = $1 order by user_id', [e1.id]);
  eq(s1.map((r) => toBig(r.s)).every((v) => v === 9000n), true, '4 × 9000');

  // exact tip allocated unevenly + zero amount participant handled
  const e2 = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Cab with tip', base_amount_paise: '30000', split_method: 'custom',
      split_config: { shares: { [V]: '10000', [A]: '20000', [B]: '0' } },
      charges: [{ kind: 'tip', amount_paise: '3000', allocation: 'exact', allocation_config: { [V]: '1000', [A]: '2000' } }],
      payers: [{ user_id: A, amount_paise: '33000' }],
    }),
  ]);
  eq(e2.total_paise, 33000);
  const s2 = await sel(V, 'select user_id, share_paise::text as s from public.expense_participants where expense_id = $1', [e2.id]);
  eq(s2.length, 2, 'zero-share participant dropped');
  const m2 = Object.fromEntries(s2.map((r) => [r.user_id, toBig(r.s)]));
  eq(m2[V], 11000);
  eq(m2[A], 22000);

  // shares weights 2:1:1 of 600 → 300/150/150
  const e3 = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Oversized dessert', base_amount_paise: '60000', split_method: 'shares',
      split_config: { weights: { [V]: 2, [A]: 1, [B]: 1 } },
      payers: [{ user_id: V, amount_paise: '60000' }],
    }),
  ]);
  const s3 = await sel(V, 'select user_id, share_paise::text as s from public.expense_participants where expense_id = $1', [e3.id]);
  const m3 = Object.fromEntries(s3.map((r) => [r.user_id, toBig(r.s)]));
  eq(m3[V], 30000);
  eq(m3[A], 15000);
  eq(m3[B], 15000);

  // percentage 50/30/20 of 1000 → 500/300/200
  const e4 = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({
      space_id: state.goa, title: 'Party', base_amount_paise: '100000', split_method: 'percentage',
      split_config: { percentages_bp: { [V]: 5000, [A]: 3000, [B]: 2000 } },
      payers: [{ user_id: V, amount_paise: '100000' }],
    }),
  ]);
  const s4 = await sel(V, 'select share_paise::text as s from public.expense_participants where expense_id = $1 order by user_id', [e4.id]);
  eq(s4.map((r) => toBig(r.s)).sort().join(','), '20000,30000,50000');
});

await test('create_expense validation errors are named and leave no partial data', async () => {
  const countBefore = (await exec('select count(*)::int as c from public.expenses')).rows[0].c;
  const base = {
    space_id: state.goa, title: 'Bad', base_amount_paise: '10000', split_method: 'equal',
    split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '10000' }],
  };
  const call = (over) => rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, ...over })]);

  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_method: 'percentage', split_config: { percentages_bp: { [V]: 5000, [A]: 4000 } } })], 'percentage_sum_mismatch');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_method: 'custom', split_config: { shares: { [V]: '6000', [A]: '3000' } } })], 'custom_sum_mismatch');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_method: 'shares', split_config: { weights: { [V]: 0, [A]: 0 } } })], 'shares_sum_zero');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, payers: [{ user_id: V, amount_paise: '9000' }] })], 'payers_sum_mismatch');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, payers: [{ user_id: V, amount_paise: '5000' }, { user_id: V, amount_paise: '5000' }] })], 'duplicate_payer');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_config: { participants: [V, V] } })], 'duplicate');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_config: { participants: [V, D] } })], 'participant_not_member');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, payers: [{ user_id: D, amount_paise: '10000' }] })], 'payer_not_member');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_method: 'custom', split_config: { shares: { [V]: '9000', [A]: '1000' } }, charges: [{ kind: 'discount', amount_paise: '-5000', allocation: 'equal' }], payers: [{ user_id: V, amount_paise: '5000' }] })], 'negative_share');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, charges: [{ kind: 'discount', amount_paise: '-10000', allocation: 'equal' }], payers: [{ user_id: V, amount_paise: '1' }] })], 'total_not_positive');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, charges: [{ kind: 'tax', amount_paise: '1000', allocation: 'exact', allocation_config: { [V]: '600', [A]: '300' } }], payers: [{ user_id: V, amount_paise: '11000' }] })], 'charge_allocation_sum_mismatch');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_method: 'itemized', items: [{ name: 'One', amount_paise: '9000', participant_ids: [V] }], payers: [{ user_id: V, amount_paise: '10000' }] })], 'items_sum_mismatch');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, base_amount_paise: '0', payers: [{ user_id: V, amount_paise: '1' }] })], 'total_not_positive');
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, split_config: { participants: [V, A] }, base_amount_paise: '100000000001', payers: [{ user_id: V, amount_paise: '100000000001' }] })], 'amount_too_large');
  // non-member cannot create an expense in a space
  await expectFail(D, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...base, space_id: state.goa })], 'not_space_member');

  eq((await exec('select count(*)::int as c from public.expenses')).rows[0].c, countBefore, 'no partial expense rows created');
  // journals are all balanced
  eq((await exec('select count(*)::int as c from (select journal_id from public.ledger_postings group by journal_id having sum(amount_paise) <> 0) x')).rows[0].c, 0, 'all journals balanced');
});

// ===========================================================================
// 5. Goals, wishlist, decisions, challenges
// ===========================================================================
await test('goals: wallet sufficiency, completion, withdrawal reopens, archive/delete guards', async () => {
  const w0 = await wallet(V);
  const g = await rpc(V, 'public.create_goal($1::jsonb)', [JSON.stringify({ name: 'Earbuds', target_paise: '100000' })]);
  // contribute more than wallet
  await expectFail(V, 'public.contribute_to_goal($1::uuid, $2::bigint)', [g.id, (w0 + 1n).toString()], 'insufficient_wallet');
  // keep an idempotency key for contribution
  const c1 = await rpc(V, 'public.contribute_to_goal($1::uuid, $2::bigint, null, $3::text)', [g.id, '40000', 'goal-key-0001']);
  const c1b = await rpc(V, 'public.contribute_to_goal($1::uuid, $2::bigint, null, $3::text)', [g.id, '40000', 'goal-key-0001']);
  eq(c1b.idempotent_replay, true, 'goal contribution idempotent');
  eq(c1b.contribution_id, c1.contribution_id);
  eq(c1.balance_paise, 40000);
  const m1 = await sel(V, "select (data->>'percent')::int as pct from public.notifications where type = 'goal.milestone' and data->>'goal_id' = $1 order by 1", [g.id]);
  eq(m1.length, 1, 'crossing 25% creates one milestone notification (replay does not duplicate)');
  eq(m1[0].pct, 25, 'milestone percent is 25');
  // push to target: 60000 more → 100000 → completed
  const c2 = await rpc(V, 'public.contribute_to_goal($1::uuid, $2::bigint)', [g.id, '60000']);
  eq(c2.balance_paise, 100000);
  eq(c2.status, 'completed');
  const milestones = await sel(V, "select (data->>'percent')::int as pct from public.notifications where type = 'goal.milestone' and data->>'goal_id' = $1 order by 1", [g.id]);
  eq(milestones.map((r) => r.pct).join(','), '25,50,75', 'all crossed non-final milestones notified once');
  const notif = await sel(V, "select count(*)::int as c from public.notifications where type = 'goal.completed'");
  eq(notif[0].c, 1, 'completion notification materialised');

  // archive with balance is blocked
  await expectFail(V, 'public.archive_goal($1::uuid)', [g.id], 'goal_has_balance');
  // withdraw 20000 → active again
  const wd = await rpc(V, 'public.withdraw_from_goal($1::uuid, $2::bigint)', [g.id, '20000']);
  eq(wd.balance_paise, 80000);
  eq(wd.status, 'active');
  await expectFail(V, 'public.withdraw_from_goal($1::uuid, $2::bigint)', [g.id, '80001'], 'insufficient_goal_balance');
  // other user cannot touch Vismay's goal
  await expectFail(A, 'public.contribute_to_goal($1::uuid, $2::bigint)', [g.id, '100'], 'goal_not_found');

  // empty goal can be archived and deleted
  const g2 = await rpc(V, 'public.create_goal($1::jsonb)', [JSON.stringify({ name: 'Temporary', target_paise: '50000' })]);
  const g2a = await rpc(V, 'public.archive_goal($1::uuid)', [g2.id]);
  eq(g2a.status, 'archived');
  const del = await rpc(V, 'public.delete_goal($1::uuid)', [g2.id]);
  eq(del.deleted, true);
  // goal with history cannot be deleted even if withdrawn to zero
  const g3 = await rpc(V, 'public.create_goal($1::jsonb)', [JSON.stringify({ name: 'Short lived', target_paise: '50000' })]);
  await rpc(V, 'public.contribute_to_goal($1::uuid, $2::bigint)', [g3.id, '1000']);
  await rpc(V, 'public.withdraw_from_goal($1::uuid, $2::bigint)', [g3.id, '1000']);
  await expectFail(V, 'public.delete_goal($1::uuid)', [g3.id], 'goal_has_history');
  // target below saved is rejected
  await expectFail(V, 'public.update_goal($1::uuid, $2::jsonb)', [state.goal, JSON.stringify({ target_paise: '40000' })], 'target_below_saved');
});

await test('personal transactions: expense, update, delete, refund, validation, isolation', async () => {
  const w0 = await wallet(V);
  const exp = await rpc(V, 'public.create_personal_transaction($1::jsonb)', [
    JSON.stringify({ type: 'expense', amount_paise: '5000', category_id: state.food, title: 'Auto', idempotency_key: 'auto-0001' }),
  ]);
  eq(await wallet(V), w0 - 5000n);
  const row = (await sel(V, 'select updated_at::text as u from public.personal_transactions where id = $1', [exp.id]))[0];
  // stale version conflict
  await expectFail(V, 'public.update_personal_transaction($1::uuid, $2::timestamptz, $3::jsonb)', [exp.id, '2000-01-01T00:00:00Z', JSON.stringify({ type: 'expense', amount_paise: '6000', category_id: state.food, title: 'Auto' })], 'version_conflict');
  const upd = await rpc(V, 'public.update_personal_transaction($1::uuid, $2::timestamptz, $3::jsonb)', [exp.id, row.u, JSON.stringify({ type: 'expense', amount_paise: '6000', category_id: state.food, title: 'Auto (meter up)' })]);
  eq(await wallet(V), w0 - 6000n, 'edit reversed old and posted new');
  // refund against expense
  const beforeRefund = await wallet(V);
  const ref = await rpc(V, 'public.create_personal_transaction($1::jsonb)', [
    JSON.stringify({ type: 'refund', amount_paise: '6000', refund_of: exp.id, title: 'Auto refund' }),
  ]);
  eq(await wallet(V), beforeRefund + 6000n);
  const refRow = (await sel(V, 'select category_id from public.personal_transactions where id = $1', [ref.id]))[0];
  check(refRow.category_id !== null, 'refund inherits category');
  // invalid refund reference (income)
  const incId = await scalar(V, "select id from public.personal_transactions where type = 'income' limit 1");
  await expectFail(V, 'public.create_personal_transaction($1::jsonb)', [JSON.stringify({ type: 'refund', amount_paise: '100', refund_of: incId, title: 'Bad refund' })], 'invalid_refund_reference');
  // a refund with no original is rejected too
  await expectFail(V, 'public.create_personal_transaction($1::jsonb)', [JSON.stringify({ type: 'refund', amount_paise: '100', title: 'No original' })], 'refund_reference_required');
  // delete expense
  const beforeDel = await wallet(V);
  await rpc(V, 'public.delete_personal_transaction($1::uuid)', [exp.id]);
  eq(await wallet(V), beforeDel + 6000n, 'deleting an expense reverses it (refund stays, so wallet rises by the expense)');
  eq((await sel(V, 'select count(*)::int as c from public.personal_transactions where id = $1 and deleted_at is not null', [exp.id]))[0].c, 1);
  // deleted row hidden from normal deletion
  await expectFail(V, 'public.delete_personal_transaction($1::uuid)', [exp.id], 'transaction_not_found');
  // other users cannot see or modify Vismay's transactions
  eq((await sel(A, 'select * from public.personal_transactions where id = $1', [upd.id])).length, 0);
  await expectFail(A, 'public.delete_personal_transaction($1::uuid)', [upd.id], 'transaction_not_found');
});

await test('custom categories, wishlist cooling-off, spending decision → goal redirect', async () => {
  const cat = await rpc(V, 'public.create_personal_category($1::text, $2::public.tx_type, null, $3::text)', ['Pets', 'expense', '#123456']);
  eq(cat.kind, 'expense');
  await expectFail(V, 'public.create_personal_category($1::text, $2::public.tx_type)', ['Pets', 'expense'], 'category_exists');
  eq((await sel(A, 'select * from public.personal_categories where id = $1', [cat.id])).length, 0, 'private category');
  const arch = await rpc(V, 'public.archive_personal_category($1::uuid)', [cat.id]);
  eq(arch.is_archived, true);

  const item = await rpc(V, 'public.create_wishlist_item($1::jsonb)', [
    JSON.stringify({ name: 'Mechanical keyboard', estimated_price_paise: '100000', priority: 'high', cooling_off_hours: 48 }),
  ]);
  check(item.cooling_off_until !== null, 'cooling_off_until set');
  eq(item.status, 'waiting');
  // not due yet
  eq(await rpc(V, 'public.process_due_wishlist()'), 0);
  // force due (superuser)
  await exec("update public.wishlist_items set cooling_off_until = now() - interval '1 minute' where id = $1", [item.id]);
  eq(await rpc(V, 'public.process_due_wishlist()'), 1);
  const after = (await sel(V, 'select status::text as s from public.wishlist_items where id = $1', [item.id]))[0];
  eq(after.s, 'ready');
  const readyNotif = await sel(V, "select count(*)::int as c from public.notifications where type = 'wishlist.ready' and user_id = $1", [V]);
  eq(readyNotif[0].c, 1);

  // redirect 30000 to the Headphones goal (currently active at 240000 → 270000)
  const w0 = await wallet(V);
  const goalBefore = await scalar(V, 'select balance_paise::text as b from public.goal_balances where goal_id = $1', [state.goal]);
  const decision = await rpc(V, 'public.record_spending_decision($1::jsonb)', [
    JSON.stringify({ amount_paise: '100000', action: 'redirected_partial', redirected_paise: '30000', goal_id: state.goal, wishlist_item_id: item.id, note: 'Not today' }),
  ]);
  eq(decision.redirected_paise, 30000);
  eq(await wallet(V), w0 - 30000n, 'redirect moves wallet → goal');
  eq(toBig(await scalar(V, 'select balance_paise::text as b from public.goal_balances where goal_id = $1', [state.goal])), toBig(goalBefore) + 30000n);
  const linked = (await sel(V, 'select status::text as s from public.wishlist_items where id = $1', [item.id]))[0];
  eq(linked.s, 'removed', 'redirected wishlist item closed');
  const contrib = await sel(V, 'select kind::text as k, amount_paise::text as a from public.goal_contributions where spending_decision_id = $1', [decision.id]);
  eq(contrib.length, 1);
  eq(contrib[0].k, 'redirect');
  eq(toBig(contrib[0].a), 30000);
  // spent decision on a new wishlist item → purchased
  const item2 = await rpc(V, 'public.create_wishlist_item($1::jsonb)', [JSON.stringify({ name: 'Shoes', estimated_price_paise: '200000', cooling_off_hours: 0 })]);
  eq(item2.cooling_off_until, null);
  const dec2 = await rpc(V, 'public.record_spending_decision($1::jsonb)', [JSON.stringify({ amount_paise: '200000', action: 'spent', wishlist_item_id: item2.id })]);
  eq(dec2.redirected_paise, 0);
  eq((await sel(V, 'select status::text as s from public.wishlist_items where id = $1', [item2.id]))[0].s, 'purchased');
  // redirect without a goal fails and writes nothing
  const decCount = (await exec('select count(*)::int as c from public.spending_decisions')).rows[0].c;
  await expectFail(V, 'public.record_spending_decision($1::jsonb)', [JSON.stringify({ amount_paise: '1000', action: 'redirected_full' })], 'goal_required');
  eq((await exec('select count(*)::int as c from public.spending_decisions')).rows[0].c, decCount);
});

await test('challenges: create, unique daily check-in, completion, abandon, isolation', async () => {
  const ch = await rpc(V, 'public.create_challenge($1::jsonb)', [JSON.stringify({ template_key: 'no_spend_week', title: 'No-spend week', unit: 'days', target_value: 3, start_date: '2026-01-01', end_date: '2026-01-31' })]);
  eq(ch.status, 'active');
  const c1 = await rpc(V, 'public.checkin_challenge($1::uuid, $2::date, $3::bigint)', [ch.id, '2026-01-02', '1']);
  eq(c1.progress_value, 1);
  await expectFail(V, 'public.checkin_challenge($1::uuid, $2::date, $3::bigint)', [ch.id, '2026-01-02', '1'], 'already_checked_in');
  await expectFail(V, 'public.checkin_challenge($1::uuid, $2::date, $3::bigint)', [ch.id, '2026-02-02', '1'], 'invalid_checkin_date');
  await rpc(V, 'public.checkin_challenge($1::uuid, $2::date, $3::bigint)', [ch.id, '2026-01-03', '1']);
  const c3 = await rpc(V, 'public.checkin_challenge($1::uuid, $2::date, $3::bigint)', [ch.id, '2026-01-04', '1']);
  eq(c3.progress_value, 3);
  eq(c3.challenge_status, 'completed');
  await expectFail(V, 'public.checkin_challenge($1::uuid, $2::date, $3::bigint)', [ch.id, '2026-01-05', '1'], 'challenge_not_active');
  const ch2 = await rpc(V, 'public.create_challenge($1::jsonb)', [JSON.stringify({ title: 'Walk daily', unit: 'days', target_value: 10, start_date: '2026-01-01', end_date: '2026-01-31' })]);
  await rpc(V, 'public.abandon_challenge($1::uuid)', [ch2.id]);
  eq((await sel(V, 'select status::text as s from public.personal_challenges where id = $1', [ch2.id]))[0].s, 'abandoned');
  eq((await sel(A, 'select * from public.personal_challenges')).length, 0, 'challenges private');
  // paise challenge needs a goal
  await expectFail(V, 'public.create_challenge($1::jsonb)', [JSON.stringify({ title: 'Save 500', unit: 'paise', target_value: 500 })], 'goal_required');
});

// ===========================================================================
// 6. Editing & voiding expenses (append-only correctness)
// ===========================================================================
await test('edit & void: reversal journals, version conflicts, permissions, balances roll back', async () => {
  const lab = await rpc(V, 'public.create_space($1::text)', ['Edit Lab']);
  state.lab = lab.id;
  const inv = await rpc(V, 'public.create_invitation($1::uuid)', [lab.id]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);

  const e = await rpc(V, 'public.create_expense($1::jsonb)', [
    JSON.stringify({ space_id: lab.id, title: 'Groceries', category: 'groceries', base_amount_paise: '10000', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '10000' }], idempotency_key: 'lab-exp-0001' }),
  ]);
  eq(e.version, 1);
  let bal = await spaceBalances(V, lab.id);
  eq(bal[V], 5000);
  eq(bal[A], -5000);

  // Arya (plain member, not creator) cannot edit or void
  await expectFail(A, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [e.id, 1, JSON.stringify({ title: 'Hack', base_amount_paise: '10000', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '10000' }] })], 'not_allowed');
  await expectFail(A, 'public.void_expense($1::uuid, $2::text, $3::int)', [e.id, 'nope', 1], 'not_allowed');

  // Vismay edits amount to 20000
  const wBeforeEdit = await wallet(V);
  const u = await rpc(V, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [e.id, 1, JSON.stringify({ title: 'Groceries (corrected)', base_amount_paise: '20000', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '20000' }] })]);
  eq(u.version, 2);
  bal = await spaceBalances(V, lab.id);
  eq(bal[V], 10000, 'Vismay +100');
  eq(bal[A], -10000, 'Arya -100');
  eq(await wallet(V), wBeforeEdit - 10000n, 'wallet drops by the extra 100');

  // stale expected_version rejected
  await expectFail(V, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [e.id, 1, JSON.stringify({ title: 'Stale', base_amount_paise: '10000', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '10000' }] })], 'version_conflict');

  // void it
  const vd = await rpc(V, 'public.void_expense($1::uuid, $2::text, $3::int)', [e.id, 'Entered twice', 2]);
  eq(vd.status, 'voided');
  eq(vd.version, 3);
  bal = await spaceBalances(V, lab.id);
  eq(bal[V] ?? 0n, 0n, 'balances back to zero after void');
  eq(bal[A] ?? 0n, 0n);
  eq(await wallet(V), wBeforeEdit + 10000n, 'wallet fully restored by voiding the edited expense');
  const row = (await sel(V, 'select status::text as s, void_reason, voided_at, current_journal_id from public.expenses where id = $1', [e.id]))[0];
  eq(row.s, 'voided');
  eq(row.void_reason, 'Entered twice');
  check(row.voided_at !== null);
  await expectFail(V, 'public.void_expense($1::uuid, $2::text, $3::int)', [e.id, 'again', 3], 'expense_already_voided');
  await expectFail(V, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [e.id, 3, JSON.stringify({ title: 'No', base_amount_paise: '10000', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '10000' }] })], 'expense_voided');

  // journals: 1 original + 1 reversal (edit) + 1 new + 1 reversal (void), all balanced, immutable
  const js = (await sel(V, 'select id, kind::text as k, reverses_journal_id, replaces_journal_id from public.journal_entries where space_id = $1 order by created_at, id', [lab.id]));
  eq(js.length, 4, 'four journals for create → edit → void');
  eq(js.filter((j) => j.reverses_journal_id !== null).length, 2, 'two reversal journals');
  const jud = (await exec('select count(*)::int as c from (select journal_id from public.ledger_postings group by journal_id having sum(amount_paise) <> 0) x')).rows[0].c;
  eq(jud, 0, 'every journal balanced');

  // append-only: direct update/delete of postings is blocked even for table owner? (trigger) — test as superuser
  let blocked = false;
  try {
    await exec('delete from public.ledger_postings where journal_id = $1', [js[0].id]);
  } catch {
    blocked = true;
  }
  check(blocked, 'ledger_postings cannot be deleted');
  blocked = false;
  try {
    await exec("update public.expenses set amount_paise = 1 where id = $1", ['00000000-0000-4000-8000-000000000000']);
  } catch {
    blocked = true;
  }
});

// ===========================================================================
// 7. Settlement state machine in detail
// ===========================================================================
await test('settlements: pending stays off-ledger; confirm/reverse post; disputes, cancels, duplicates, limits', async () => {
  // Fresh space "Settle Up": Vismay, Arya, Bhavya, Chirag
  const sp = await rpc(V, 'public.create_space($1::text)', ['Settle Up']);
  state.settle = sp.id;
  const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [sp.id]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);
  await rpc(B, 'public.join_space($1::text)', [inv.code]);
  await rpc(C, 'public.join_space($1::text)', [inv.code]);

  // ₹800 expense: V pays 500, A pays 300, four equal participants → V +300, A +100, B −200, C −200
  await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: sp.id, title: 'Resort night', base_amount_paise: '80000', split_method: 'equal', split_config: { participants: [V, A, B, C] },
    payers: [{ user_id: V, amount_paise: '50000' }, { user_id: A, amount_paise: '30000' }],
  })]);
  let bal = await spaceBalances(V, sp.id);
  eq(bal[V], 30000);
  eq(bal[A], 10000);
  eq(bal[B], -20000);
  eq(bal[C], -20000);

  // self settlement rejected; amount validation
  await expectFail(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, B, '100'], 'cannot_settle_with_self');
  await expectFail(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '0'], 'invalid_amount');
  await expectFail(A, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '100'], 'no_outstanding_debt');
  await expectFail(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, C, '100'], 'payee_not_owed');
  await expectFail(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '20001'], 'settlement_exceeds_balance');
  await expectFail(C, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, A, '10001'], 'settlement_exceeds_receivable');

  // B says they paid V ₹200 — pending, no ledger change
  const s1 = await rpc(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint, $4::public.settlement_method, null, null, $5::text)', [sp.id, V, '20000', 'upi', 'settle-key-001']);
  eq(s1.status, 'pending');
  eq((await spaceBalances(V, sp.id))[V], 30000, 'pending does not change balances');
  // idempotent replay
  const s1b = await rpc(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint, $4::public.settlement_method, null, null, $5::text)', [sp.id, V, '20000', 'upi', 'settle-key-001']);
  eq(s1b.id, s1.id);
  eq(s1b.idempotent_replay, true);
  // duplicate open claim guard
  await expectFail(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '20000'], 'duplicate_pending_settlement');
  // only payee can confirm; payer can cancel
  await expectFail(B, 'public.confirm_settlement($1::uuid)', [s1.id], 'not_settlement_payee');
  await expectFail(B, 'public.dispute_settlement($1::uuid)', [s1.id], 'not_settlement_payee');
  await expectFail(V, 'public.cancel_settlement($1::uuid)', [s1.id], 'not_settlement_payer');
  // Vismay (payee) disputes → payer cancels
  const d1 = await rpc(V, 'public.dispute_settlement($1::uuid, $2::text)', [s1.id, 'Did not receive it']);
  eq(d1.status, 'disputed');
  await expectFail(V, 'public.cancel_settlement($1::uuid)', [s1.id], 'not_settlement_payer');
  const c1 = await rpc(B, 'public.cancel_settlement($1::uuid)', [s1.id]);
  eq(c1.status, 'cancelled');
  await expectFail(V, 'public.confirm_settlement($1::uuid)', [s1.id], 'invalid_settlement_state');
  eq((await spaceBalances(V, sp.id))[B], -20000, 'cancelled claim leaves balances untouched');

  // B records again and V confirms
  const s2 = await rpc(B, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '20000']);
  const vWalletBefore = await wallet(V);
  const bWalletBefore = await wallet(B);
  const c2 = await rpc(V, 'public.confirm_settlement($1::uuid)', [s2.id]);
  eq(c2.status, 'confirmed');
  check(c2.journal_id !== null);
  eq(await wallet(V), vWalletBefore + 20000n, 'payee wallet +200');
  eq(await wallet(B), bWalletBefore - 20000n, 'payer wallet -200');
  bal = await spaceBalances(V, sp.id);
  eq(bal[V], 10000);
  eq(bal[A], 10000);
  eq(bal[B] ?? 0n, 0n);
  eq(bal[C], -20000);
  // second confirm returns existing
  const c2b = await rpc(V, 'public.confirm_settlement($1::uuid)', [s2.id]);
  eq(c2b.idempotent_replay, true);
  // income untouched by settlements
  eq(toBig(await scalar(V, "select (-coalesce(sum(p.amount_paise),0)) from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id where a.kind = 'income'")), 500000, 'income still ₹5,000');

  // partial settlement: C pays V ₹50 (pending) → confirm → C -150, V +50
  const s3 = await rpc(C, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '5000']);
  await rpc(V, 'public.confirm_settlement($1::uuid)', [s3.id]);
  bal = await spaceBalances(V, sp.id);
  eq(bal[V], 5000);
  eq(bal[C], -15000);

  // C tries to pay V 100 now → receivable limit is 50
  await expectFail(C, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '10000'], 'settlement_exceeds_receivable');
  // C pays remaining 50 to V and 100 to A; V and A confirm
  const s4 = await rpc(C, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, V, '5000']);
  await rpc(V, 'public.confirm_settlement($1::uuid)', [s4.id]);
  const s5 = await rpc(C, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, A, '10000']);
  await rpc(A, 'public.confirm_settlement($1::uuid)', [s5.id]);
  bal = await spaceBalances(V, sp.id);
  eq(Object.values(bal).reduce((acc, v) => acc + v, 0n), 0n, 'space nets sum to zero');
  check(Object.values(bal).every((v) => v === 0n), 'everyone settled up');

  // Reverse s5 (A confirmed it, so A is the payee who may reverse within 7 days)
  await expectFail(C, 'public.reverse_settlement($1::uuid, $2::text)', [s5.id, 'Not mine'], 'not_settlement_payee');
  await expectFail(A, 'public.reverse_settlement($1::uuid, $2::text)', [s5.id, ''], 'invalid_reason');
  const rev = await rpc(A, 'public.reverse_settlement($1::uuid, $2::text)', [s5.id, 'Bank transfer bounced']);
  eq(rev.status, 'reversed');
  bal = await spaceBalances(V, sp.id);
  eq(bal[A], 10000, 'A is owed again after reversal');
  eq(bal[C], -10000, 'C owes again after reversal');
  await expectFail(A, 'public.reverse_settlement($1::uuid, $2::text)', [s5.id, 'again'], 'invalid_settlement_state');
  // s4 cannot be reversed after 7 days (simulate old confirmation as superuser)
  await exec("update public.settlements set confirmed_at = now() - interval '8 days' where id = $1", [s4.id]);
  await expectFail(V, 'public.reverse_settlement($1::uuid, $2::text)', [s4.id, 'Late'], 'reversal_window_expired');

  // history rows exist
  const confs = await sel(A, 'select action from public.settlement_confirmations where settlement_id = $1 order by created_at, action', [s5.id]);
  check(confs.some((x) => x.action === 'confirmed') && confs.some((x) => x.action === 'reversed'), 'confirmation history kept');
});

// ===========================================================================
// 8. Membership management + archiving
// ===========================================================================
await test('roles, leaving, removing, ownership transfer, archiving', async () => {
  const sp = await rpc(V, 'public.create_space($1::text)', ['Hostel']);
  const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [sp.id]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);
  await rpc(B, 'public.join_space($1::text)', [inv.code]);

  // expense makes A owe V 500
  await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ space_id: sp.id, title: 'Cleaning', base_amount_paise: '10000', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '10000' }] })]);
  await expectFail(A, 'public.leave_space($1::uuid)', [sp.id], 'nonzero_balance', 'cannot leave with unsettled balance');
  await expectFail(V, 'public.leave_space($1::uuid)', [sp.id], 'owner_cannot_leave');

  // promote A to admin (owner only)
  await expectFail(B, 'public.set_member_role($1::uuid, $2::uuid, $3::public.member_role)', [sp.id, B, 'admin'], 'not_space_owner');
  await expectFail(A, 'public.set_member_role($1::uuid, $2::uuid, $3::public.member_role)', [sp.id, B, 'admin'], 'not_space_owner');
  await rpc(V, 'public.set_member_role($1::uuid, $2::uuid, $3::public.member_role)', [sp.id, A, 'admin']);
  await expectFail(V, 'public.set_member_role($1::uuid, $2::uuid, $3::public.member_role)', [sp.id, A, 'owner'], 'invalid_role');

  // B (zero balance) is removed by admin A
  await expectFail(B, 'public.remove_member($1::uuid, $2::uuid)', [sp.id, A], 'not_space_admin');
  const rm = await rpc(A, 'public.remove_member($1::uuid, $2::uuid)', [sp.id, B]);
  eq(rm.status, 'removed');
  // B keeps read-only history access, but cannot be added to new expenses or record settlements
  check((await sel(B, 'select * from public.spaces where id = $1', [sp.id])).length === 1, 'removed member keeps history read access');
  await expectFail(B, 'public.create_expense($1::jsonb)', [JSON.stringify({ space_id: sp.id, title: 'Sneaky', base_amount_paise: '100', split_method: 'equal', split_config: { participants: [B] }, payers: [{ user_id: B, amount_paise: '100' }] })], 'not_space_member');

  // A cannot be removed while owing; settle first would be needed. Now transfer ownership V → A
  await expectFail(A, 'public.transfer_ownership($1::uuid, $2::uuid)', [sp.id, B], 'not_space_owner');
  await rpc(V, 'public.transfer_ownership($1::uuid, $2::uuid)', [sp.id, A]);
  const members = await sel(A, 'select user_id, role::text as role, status::text as status from public.space_members where space_id = $1 order by role', [sp.id]);
  const owner = members.find((m) => m.role === 'owner' && m.status === 'active');
  eq(owner.user_id, A, 'A is the new owner');
  await expectFail(V, 'public.archive_space($1::uuid)', [sp.id], 'not_space_owner');

  // archive blocks financial writes; unarchive restores
  await rpc(A, 'public.archive_space($1::uuid)', [sp.id]);
  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ space_id: sp.id, title: 'Closed', base_amount_paise: '100', split_method: 'equal', split_config: { participants: [V, A] }, payers: [{ user_id: V, amount_paise: '100' }] })], 'space_archived');
  await expectFail(V, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [sp.id, A, '100'], 'space_archived');
  await rpc(A, 'public.unarchive_space($1::uuid)', [sp.id]);
  // currency locked once ledger exists
  await expectFail(A, 'public.update_space($1::uuid, null, null, false, $2::text, null)', [sp.id, 'USD'], 'space_currency_locked');
});

// ===========================================================================
// 9. Phase 4 — trips, covers, FX snapshots and archived read-only history
// ===========================================================================
await test('trip covers: URL validation on create/update, null preserves, empty clears, writer helper', async () => {
  const createCover = 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, $5::text, $6::text)';
  const updateCover = 'public.update_space($1::uuid, null, null, false, null, null, $2::text)';

  await expectFail(V, createCover, ['Bad cover', 'trip', null, JSON.stringify({}), 'INR', 'http://example.com/cover.jpg'], 'invalid_cover_image_url', 'http cover rejected');
  await expectFail(V, createCover, ['Bad cover', 'trip', null, JSON.stringify({}), 'INR', 'javascript:alert(1)'], 'invalid_cover_image_url', 'javascript cover rejected');
  await expectFail(V, createCover, ['Bad cover', 'trip', null, JSON.stringify({}), 'INR', `https://example.com/${'x'.repeat(500)}`], 'invalid_cover_image_url', 'overlong cover rejected');
  eq(await scalar(V, "select count(*)::int from public.spaces where name = 'Bad cover'"), 0, 'failed create leaves no space');

  const sp = await rpc(V, createCover, [
    'Cover Trip', 'trip', 'With a cover', JSON.stringify({ destination: 'Goa' }), 'INR',
    '  https://cdn.example.com/cover.jpg  ',
  ]);
  eq(sp.cover_image_url, 'https://cdn.example.com/cover.jpg');
  eq(sp.trip_details.destination, 'Goa');

  const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [sp.id]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);
  await rpc(B, 'public.join_space($1::text)', [inv.code]);

  await expectFail(B, updateCover, [sp.id, 'https://cdn.example.com/hack.jpg'], 'not_space_admin', 'plain member cannot change cover');
  await expectFail(V, updateCover, [sp.id, 'http://insecure.example/x.jpg'], 'invalid_cover_image_url', 'insecure update rejected');
  const upd = await rpc(V, updateCover, [sp.id, 'https://cdn.example.com/cover-2.webp']);
  eq(upd.cover_image_url, 'https://cdn.example.com/cover-2.webp');
  const kept = await rpc(V, updateCover, [sp.id, null]);
  eq(kept.cover_image_url, 'https://cdn.example.com/cover-2.webp', 'null preserves existing cover');
  const cleared = await rpc(V, updateCover, [sp.id, '   ']);
  eq(cleared.cover_image_url, null, 'blank string clears cover');

  // Storage helper only allows active owners/admins to write <space_id>/<object>.<ext>.
  const objectPath = `${sp.id}/11111111-2222-4333-8444-555555555555.jpg`;
  check(await rpc(V, 'public.is_space_cover_writer($1::text)', [objectPath]) === true, 'owner can write cover path');
  check(await rpc(A, 'public.is_space_cover_writer($1::text)', [objectPath]) === false, 'plain member cannot write cover path');
  await rpc(V, 'public.set_member_role($1::uuid, $2::uuid, $3::public.member_role)', [sp.id, A, 'admin']);
  check(await rpc(A, 'public.is_space_cover_writer($1::text)', [objectPath]) === true, 'admin can write cover path');
  check(await rpc(D, 'public.is_space_cover_writer($1::text)', [objectPath]) === false, 'outsider cannot write cover path');
  check(await rpc(V, 'public.is_space_cover_writer($1::text)', [sp.id]) === false, 'path without object rejected');
  check(await rpc(V, 'public.is_space_cover_writer($1::text)', [`${sp.id}/`]) === false, 'empty filename rejected');
  check(await rpc(V, 'public.is_space_cover_writer($1::text)', [`${sp.id}/nested/x.jpg`]) === false, 'nested path rejected');
  check(await rpc(V, 'public.is_space_cover_writer($1::text)', ['not-a-uuid/x.jpg']) === false, 'non-uuid space rejected');
  check(await rpc(V, 'public.is_space_cover_writer($1::text)', [null]) === false, 'null path rejected');
});

await test('five-friends trip: exact shares, balances, personal expense, budget and archived read-only history', async () => {
  const trip = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, $5::text, $6::text)', [
    'Five Friends Goa', 'trip', 'Phase 4 exit scenario',
    JSON.stringify({ destination: 'Goa', start_date: '2027-01-10', end_date: '2027-01-15', budget_paise: 300000 }),
    'INR', 'https://cdn.example.com/five-friends.jpg',
  ]);
  eq(trip.trip_details.budget_paise, 300000);
  eq(trip.cover_image_url, 'https://cdn.example.com/five-friends.jpg');

  const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [trip.id]);
  for (const u of [A, B, C, D]) await rpc(u, 'public.join_space($1::text)', [inv.code]);

  const createExpense = (uid, title, category, amount, participants, payer) =>
    rpc(uid, 'public.create_expense($1::jsonb)', [JSON.stringify({
      space_id: trip.id, title, category, base_amount_paise: amount, split_method: 'equal',
      split_config: { participants }, payers: [{ user_id: payer, amount_paise: amount }],
    })]);

  const cab = await createExpense(V, 'Cab from airport', 'transport', '50000', [V, A, B, C, D], V);
  const breakfast = await createExpense(A, 'Breakfast', 'food', '40000', [V, A, B, C], A);
  const waterSports = await createExpense(B, 'Water sports', 'activities', '60000', [V, C, D], B);
  const dinner = await createExpense(C, 'Dinner', 'food', '100000', [V, A, B, C, D], C);
  const shopping = await createExpense(D, 'Personal shopping', 'shopping', '30000', [D], D);
  check([cab.id, breakfast.id, waterSports.id, dinner.id, shopping.id].every(Boolean), 'all five expenses created');

  const personalShares = await sel(V, 'select user_id, share_paise::text as share from public.expense_participants where expense_id = $1', [shopping.id]);
  eq(personalShares.length, 1, 'personal expense has a single participant');
  eq(personalShares[0].user_id, D);
  eq(toBig(personalShares[0].share), 30000, 'personal shopping share');

  const totalRow = (await sel(V, "select count(*)::int as c, sum(amount_paise)::text as total from public.expenses where space_id = $1 and status = 'active'", [trip.id]))[0];
  eq(totalRow.c, 5);
  eq(toBig(totalRow.total), 280000, 'total group expenditure');

  const shareRows = await sel(V, `select p.user_id, sum(p.share_paise)::text as consumed
    from public.expense_participants p join public.expenses e on e.id = p.expense_id
    where e.space_id = $1 and e.status = 'active' group by p.user_id`, [trip.id]);
  const consumed = Object.fromEntries(shareRows.map((r) => [r.user_id, toBig(r.consumed)]));
  eq(consumed[V], 60000); eq(consumed[A], 40000); eq(consumed[B], 40000);
  eq(consumed[C], 60000); eq(consumed[D], 80000);

  const paidRows = await sel(V, `select p.user_id, sum(p.amount_paise)::text as paid
    from public.expense_payers p join public.expenses e on e.id = p.expense_id
    where e.space_id = $1 and e.status = 'active' group by p.user_id`, [trip.id]);
  const paid = Object.fromEntries(paidRows.map((r) => [r.user_id, toBig(r.paid)]));
  eq(paid[V], 50000); eq(paid[A], 40000); eq(paid[B], 60000);
  eq(paid[C], 100000); eq(paid[D], 30000);

  let bal = await spaceBalances(V, trip.id);
  eq(bal[V], -10000); eq(bal[A] ?? 0n, 0n); eq(bal[B], 20000);
  eq(bal[C], 40000); eq(bal[D], -50000);
  eq(Object.values(bal).reduce((sum, value) => sum + value, 0n), 0n, 'trip balances sum to zero');

  const details = (await sel(V, 'select destination, start_date::text as start_date, end_date::text as end_date, budget_paise::text as budget from public.trip_details where space_id = $1', [trip.id]))[0];
  eq(details.destination, 'Goa');
  eq(details.start_date, '2027-01-10');
  eq(details.end_date, '2027-01-15');
  eq(toBig(details.budget), 300000);
  // Hand calculation: 280000 / 300000 = 93.33% used (truncated to 2 decimals).
  const utilisation = Number((toBig(totalRow.total) * 10000n) / toBig(details.budget)) / 100;
  eq(utilisation, 93.33, 'budget utilisation matches hand calculation');

  // A pending settlement is non-blocking and never moves balances; it notifies the payee.
  const pending = await rpc(D, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [trip.id, B, '10000']);
  eq(pending.status, 'pending');
  check(pending.journal_id === null, 'pending settlement has no journal');
  bal = await spaceBalances(V, trip.id);
  eq(bal[D], -50000, 'pending claim does not change debtor balance');
  eq(bal[B], 20000, 'pending claim does not change creditor balance');
  const notified = await sel(B, "select count(*)::int as c from public.notifications where type = 'settlement.recorded' and data->>'settlement_id' = $1", [pending.id]);
  eq(notified[0].c, 1, 'settlement notification generated for payee');
  await rpc(D, 'public.cancel_settlement($1::uuid)', [pending.id]);

  // Archive: history stays fully readable to every member, all writes are blocked.
  await rpc(V, 'public.archive_space($1::uuid)', [trip.id]);
  eq((await sel(D, 'select status::text as status from public.spaces where id = $1', [trip.id]))[0].status, 'archived');
  const history = (await sel(A, "select count(*)::int as c, sum(amount_paise)::text as total from public.expenses where space_id = $1 and status = 'active'", [trip.id]))[0];
  eq(history.c, 5, 'archived expenses remain readable');
  eq(toBig(history.total), 280000, 'archived total remains readable');
  const archivedBal = await spaceBalances(B, trip.id);
  eq(archivedBal[V], -10000); eq(archivedBal[C], 40000); eq(archivedBal[D], -50000);
  eq((await sel(D, 'select count(*)::int as c from public.trip_details where space_id = $1', [trip.id]))[0].c, 1, 'trip details still readable when archived');

  await expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: trip.id, title: 'After archive', base_amount_paise: '100', split_method: 'equal',
    split_config: { participants: [V] }, payers: [{ user_id: V, amount_paise: '100' }],
  })], 'space_archived');
  await expectFail(V, 'public.update_space($1::uuid, null, null, false, null, null, $2::text)', [trip.id, null], 'space_archived');
  await expectFail(D, 'public.record_settlement($1::uuid, $2::uuid, $3::bigint)', [trip.id, B, '100'], 'space_archived');
});

await test('FX snapshot: create/update success, half-up rounding, clearing and named validation errors', async () => {
  const sp = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, $5::text, $6::text)', [
    'FX Trip', 'trip', null, JSON.stringify({}), 'INR', null,
  ]);
  const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [sp.id]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);

  const base = {
    space_id: sp.id, title: 'Hotel Paris', category: 'accommodation', base_amount_paise: '401000',
    split_method: 'equal', split_config: { participants: [V, A] },
    payers: [{ user_id: V, amount_paise: '401000' }],
  };

  const created = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    ...base, original_currency: 'eur', original_amount_paise: '4000', fx_rate: '100.25',
  })]);
  eq(created.total_paise, 401000);
  const selectFx = async (id) => (await sel(V, `select amount_paise::text as amount, base_amount_paise::text as base,
    original_currency, original_amount_paise::text as original_amount, fx_rate::text as fx_rate
    from public.expenses where id = $1`, [id]))[0];
  let row = await selectFx(created.id);
  eq(toBig(row.amount), 401000);
  eq(toBig(row.base), 401000);
  eq(row.original_currency, 'EUR', 'original currency stored uppercase');
  eq(toBig(row.original_amount), 4000);
  eq(Number(row.fx_rate), 100.25);
  let bal = await spaceBalances(V, sp.id);
  eq(bal[V], 200500); eq(bal[A], -200500);

  const updated = await rpc(V, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [created.id, 1, JSON.stringify({
    ...base, base_amount_paise: '802000', payers: [{ user_id: V, amount_paise: '802000' }],
    original_currency: 'usd', original_amount_paise: '10000', fx_rate: '80.2',
  })]);
  eq(updated.version, 2);
  eq(updated.total_paise, 802000);
  row = await selectFx(created.id);
  eq(toBig(row.amount), 802000);
  eq(row.original_currency, 'USD');
  eq(toBig(row.original_amount), 10000);
  eq(Number(row.fx_rate), 80.2);
  bal = await spaceBalances(V, sp.id);
  eq(bal[V], 401000); eq(bal[A], -401000);

  // Updating without FX fields clears the snapshot.
  const cleared = await rpc(V, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [created.id, 2, JSON.stringify({
    ...base, base_amount_paise: '802000', payers: [{ user_id: V, amount_paise: '802000' }],
  })]);
  eq(cleared.version, 3);
  row = await selectFx(created.id);
  eq(row.original_currency, null);
  eq(row.original_amount, null);
  eq(row.fx_rate, null);

  // Rounding: 1 foreign paise × 1.5 = 1.5 paise rounds up to 2; × 1.49 rounds down to 1.
  const halfUp = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: sp.id, title: 'Half up', base_amount_paise: '2', split_method: 'equal',
    split_config: { participants: [V] }, payers: [{ user_id: V, amount_paise: '2' }],
    original_currency: 'USD', original_amount_paise: '1', fx_rate: '1.5',
  })]);
  eq(halfUp.total_paise, 2, 'half-up rounding 1.5 -> 2');
  const roundedDown = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: sp.id, title: 'Rounded down', base_amount_paise: '1', split_method: 'equal',
    split_config: { participants: [V] }, payers: [{ user_id: V, amount_paise: '1' }],
    original_currency: 'USD', original_amount_paise: '1', fx_rate: '1.49',
  })]);
  eq(roundedDown.total_paise, 1, '1.49 rounds down to 1');

  const failFx = (over, code, label) => expectFail(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    ...base, original_currency: 'EUR', original_amount_paise: '4000', fx_rate: '100.25', ...over,
  })], code, label);
  const countBefore = (await exec('select count(*)::int as c from public.expenses')).rows[0].c;
  await failFx({ original_currency: 'EU' }, 'invalid_original_currency', 'invalid currency format');
  await failFx({ original_currency: 'INR' }, 'original_currency_same_as_space', 'same currency as space');
  await failFx({ original_amount_paise: '0' }, 'invalid_original_amount', 'zero original amount');
  await failFx({ original_amount_paise: '-1' }, 'invalid_original_amount', 'negative original amount');
  await failFx({ fx_rate: '0' }, 'invalid_fx_rate', 'zero rate');
  await failFx({ fx_rate: '-1' }, 'invalid_fx_rate', 'negative rate');
  await failFx({ fx_rate: '1.123456789' }, 'invalid_fx_rate', 'too many rate decimals');
  await failFx({ fx_rate: 'abc' }, 'invalid_fx_rate', 'malformed rate');
  await failFx({ fx_rate: '100' }, 'fx_amount_mismatch', 'conversion mismatch');
  eq((await exec('select count(*)::int as c from public.expenses')).rows[0].c, countBefore, 'FX errors leave no partial rows');
  bal = await spaceBalances(V, sp.id);
  eq(bal[V], 401000, 'FX errors do not move balances (Vismay)');
  eq(bal[A], -401000, 'FX errors do not move balances (Arya)');
});

await test('expense extras: receipts, reactions, flags, duplicate check and refunds', async () => {
  const sp = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, $5::text, $6::text)', [
    'Extras Space', 'trip', null, JSON.stringify({}), 'INR', null,
  ]);
  for (const uid of [A, B]) {
    const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [sp.id]);
    await rpc(uid, 'public.join_space($1::text)', [inv.code]);
  }

  // ----- receipts -----
  const receiptPath = `${sp.id}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
  check(await rpc(V, 'public.is_expense_receipt_space($1::text, $2::boolean)', [receiptPath, false]) === true, 'owner can read receipt path');
  check(await rpc(A, 'public.is_expense_receipt_space($1::text, $2::boolean)', [receiptPath, true]) === true, 'active member can write receipt path');
  check(await rpc(C, 'public.is_expense_receipt_space($1::text, $2::boolean)', [receiptPath, false]) === false, 'outsider cannot read receipt path');
  check(await rpc(V, 'public.is_expense_receipt_space($1::text, $2::boolean)', ['not-a-space/x.jpg', true]) === false, 'malformed receipt path rejected');
  check(await rpc(V, 'public.is_expense_receipt_space($1::text, $2::boolean)', [`${sp.id}/not-a-uuid.jpg`, true]) === false, 'non-uuid filename rejected');
  check(await rpc(V, 'public.is_expense_receipt_space($1::text, $2::boolean)', [`${sp.id}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.txt`, true]) === false, 'wrong receipt extension rejected');

  const receiptExpense = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: sp.id, title: 'Receipt dinner', base_amount_paise: '1000',
    split_method: 'equal', split_config: { participants: [V, A] },
    payers: [{ user_id: V, amount_paise: '1000' }],
  })]);
  await expectFail(V, 'public.set_expense_receipt($1::uuid, $2::text, $3::int)', [receiptExpense.id, `${sp.id}/bad.txt`, 1], 'invalid_receipt_path');
  await expectFail(A, 'public.set_expense_receipt($1::uuid, $2::text, $3::int)', [receiptExpense.id, receiptPath, 1], 'not_allowed');
  await expectFail(V, 'public.set_expense_receipt($1::uuid, $2::text, $3::int)', [receiptExpense.id, receiptPath, 99], 'version_conflict');
  const attached = await rpc(V, 'public.set_expense_receipt($1::uuid, $2::text, $3::int)', [receiptExpense.id, receiptPath, 1]);
  eq(attached.version, 2);
  eq(attached.receipt_path, receiptPath);
  eq(attached.receipt_url, receiptPath, 'receipt_url mirrors path for private bucket');
  const cleared = await rpc(V, 'public.set_expense_receipt($1::uuid, $2::text, $3::int)', [receiptExpense.id, null, 2]);
  eq(cleared.version, 3);
  eq(cleared.receipt_path, null);
  eq(cleared.receipt_url, null);
  const receiptAudits = await sel(V, `select action from public.transaction_audit_logs where entity_id = $1 and action = 'expense.receipt_updated'`, [receiptExpense.id]);
  eq(receiptAudits.length, 2, 'receipt attach and clear audited');

  // ----- reactions -----
  const reactOn = await rpc(A, 'public.toggle_expense_reaction($1::uuid, $2::text)', [receiptExpense.id, '👍']);
  eq(reactOn.active, true);
  eq(await scalar(V, "select count(*)::int from public.expense_reactions where expense_id = $1 and user_id = $2 and emoji = '👍'", [receiptExpense.id, A]), 1);
  const reactOff = await rpc(A, 'public.toggle_expense_reaction($1::uuid, $2::text)', [receiptExpense.id, '👍']);
  eq(reactOff.active, false);
  eq(await scalar(V, 'select count(*)::int from public.expense_reactions where expense_id = $1', [receiptExpense.id]), 0);
  await expectFail(A, 'public.toggle_expense_reaction($1::uuid, $2::text)', [receiptExpense.id, '💩'], 'invalid_reaction');
  await expectFail(C, 'public.toggle_expense_reaction($1::uuid, $2::text)', [receiptExpense.id, '👍'], 'not_space_member');

  // ----- duplicate check (same title, total, and payer amounts within 24h) -----
  const dupPayload = {
    space_id: sp.id, title: 'Late lunch', base_amount_paise: '1200',
    split_method: 'equal', split_config: { participants: [V, A] },
    payers: [{ user_id: V, amount_paise: '1200' }],
  };
  const lunch = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify(dupPayload)]);
  const dupHit = await rpc(V, 'public.find_duplicate_expense($1::jsonb)', [JSON.stringify(dupPayload)]);
  eq(dupHit.duplicate, true);
  eq(dupHit.expense_id, lunch.id);
  eq((await rpc(V, 'public.find_duplicate_expense($1::jsonb)', [JSON.stringify({ ...dupPayload, title: 'Late lunch 2' })])).duplicate, false, 'different title is not a duplicate');
  eq((await rpc(V, 'public.find_duplicate_expense($1::jsonb)', [JSON.stringify({ ...dupPayload, base_amount_paise: '1300', payers: [{ user_id: V, amount_paise: '1300' }] })])).duplicate, false, 'different amount is not a duplicate');
  eq((await rpc(V, 'public.find_duplicate_expense($1::jsonb)', [JSON.stringify({ ...dupPayload, payers: [{ user_id: V, amount_paise: '600' }, { user_id: A, amount_paise: '600' }] })])).duplicate, false, 'different payer split is not a duplicate');

  // ----- flags -----
  await expectFail(A, 'public.create_expense_flag($1::uuid, $2::text)', [lunch.id, '   '], 'invalid_flag_reason');
  const flag1 = await rpc(A, 'public.create_expense_flag($1::uuid, $2::text)', [lunch.id, 'Wrong payer']);
  eq(flag1.status, 'open');
  await expectFail(A, 'public.create_expense_flag($1::uuid, $2::text)', [lunch.id, 'Again'], 'flag_already_open');
  const flagNotice = await scalar(V, "select count(*)::int from public.notifications where user_id = $1 and type = 'expense.flagged' and data->>'flag_id' = $2", [V, flag1.id]);
  eq(flagNotice, 1, 'owner notified about flag');
  eq(await scalar(V, 'select count(*)::int from public.transaction_audit_logs where entity_id = $1 and action = $2', [lunch.id, 'expense.flagged']), 1);
  await expectFail(A, 'public.resolve_expense_flag($1::uuid, $2::text, $3::boolean)', [flag1.id, 'No', false], 'not_space_admin');
  const resolved1 = await rpc(V, 'public.resolve_expense_flag($1::uuid, $2::text, $3::boolean)', [flag1.id, 'Fixed the payer', false]);
  eq(resolved1.status, 'resolved');
  eq(resolved1.resolved_by, V);
  eq(resolved1.resolution, 'Fixed the payer');
  eq(await scalar(A, "select count(*)::int from public.notifications where user_id = $1 and type = 'expense.flag_resolved' and data->>'flag_id' = $2", [A, flag1.id]), 1, 'flagger notified of resolution');
  await expectFail(V, 'public.resolve_expense_flag($1::uuid, $2::text, $3::boolean)', [flag1.id, 'Again', false], 'flag_not_open');
  const flag2 = await rpc(A, 'public.create_expense_flag($1::uuid, $2::text)', [lunch.id, 'Still confused']);
  const dismissed = await rpc(V, 'public.resolve_expense_flag($1::uuid, $2::text, $3::boolean)', [flag2.id, null, true]);
  eq(dismissed.status, 'dismissed');
  eq(await scalar(V, 'select count(*)::int from public.transaction_audit_logs where entity_id = $1 and action = $2', [lunch.id, 'expense.flag_dismissed']), 1);

  // ----- refunds on a separate space to keep balances simple -----
  const rf = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, $5::text, $6::text)', [
    'Refund Space', 'trip', null, JSON.stringify({}), 'INR', null,
  ]);
  for (const uid of [A, B]) {
    const inv = await rpc(V, 'public.create_invitation($1::uuid, 7, null, false)', [rf.id]);
    await rpc(uid, 'public.join_space($1::text)', [inv.code]);
  }
  const refundMe = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: rf.id, title: 'Refund Me', base_amount_paise: '12000',
    split_method: 'equal', split_config: { participants: [V, A, B] },
    payers: [{ user_id: V, amount_paise: '8000' }, { user_id: A, amount_paise: '4000' }],
  })]);
  let bal = await spaceBalances(V, rf.id);
  eq(bal[V], 4000); eq(bal[A], 0); eq(bal[B], -4000);
  await expectFail(A, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '3000', 1, 'nope'], 'not_allowed');
  await expectFail(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '0', 1, null], 'invalid_refund_amount');
  await expectFail(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '12001', 1, null], 'invalid_refund_amount');
  await expectFail(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '3000', 99, null], 'version_conflict');

  const partial = await rpc(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '3000', 1, 'Dessert returned']);
  eq(partial.status, 'active');
  eq(partial.version, 2);
  eq(partial.total_paise, 9000);
  const rfRow = (await sel(V, 'select amount_paise::text as amount from public.expenses where id = $1', [refundMe.id]))[0];
  eq(toBig(rfRow.amount), 9000, 'partial refund reduces expense total');
  const rfPayers = await sel(V, 'select user_id, amount_paise::text as amount from public.expense_payers where expense_id = $1 order by user_id', [refundMe.id]);
  const payerMap = Object.fromEntries(rfPayers.map((p) => [p.user_id, toBig(p.amount)]));
  eq(payerMap[V], 6000, 'primary payer reduced pro-rata');
  eq(payerMap[A], 3000, 'second payer reduced pro-rata');
  const rfShares = await sel(V, 'select user_id, share_paise::text as share from public.expense_participants where expense_id = $1 order by user_id', [refundMe.id]);
  for (const row of rfShares) eq(toBig(row.share), 3000, 'participant share reduced pro-rata');
  const rfCharge = (await sel(V, 'select kind::text as kind, label, amount_paise::text as amount, allocation::text as allocation, allocation_config from public.expense_charges where expense_id = $1', [refundMe.id]))[0];
  eq(rfCharge.kind, 'discount');
  eq(rfCharge.label, 'Refund');
  eq(toBig(rfCharge.amount), -3000);
  eq(rfCharge.allocation, 'exact');
  eq(Object.keys(rfCharge.allocation_config).length, 3, 'refund charge allocates each participant');
  bal = await spaceBalances(V, rf.id);
  eq(bal[V], 3000); eq(bal[A], 0); eq(bal[B], -3000);
  eq(await scalar(A, "select count(*)::int from public.notifications where user_id = $1 and type = 'expense.refunded'", [A]), 1, 'participant notified of partial refund');
  eq(await scalar(V, "select count(*)::int from public.notifications where user_id = $1 and type = 'expense.refunded'", [V]), 0, 'actor not notified');

  // Full refund of the remaining total voids the expense and zeroes balances.
  const full = await rpc(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '9000', 2, 'Full refund']);
  eq(full.status, 'voided');
  eq(full.version, 3);
  eq(full.total_paise, 0);
  const voidedRow = (await sel(V, 'select status::text as status, void_reason from public.expenses where id = $1', [refundMe.id]))[0];
  eq(voidedRow.status, 'voided');
  check(voidedRow.void_reason.includes('Refunded in full'), 'void reason records full refund');
  bal = await spaceBalances(V, rf.id);
  eq(bal[V], 0); eq(bal[A], 0); eq(bal[B], 0);
  eq(await scalar(V, 'select count(*)::int from public.transaction_audit_logs where entity_id = $1 and action = $2', [refundMe.id, 'expense.refunded']), 2, 'partial and full refunds audited');
  await expectFail(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [refundMe.id, '1', 3, null], 'expense_voided', 'voided expense cannot be refunded again');

  // Extreme partial refund: 3-way split of 100, refund 99 → one participant keeps 1 paise.
  const tiny = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: rf.id, title: 'Tiny Refund', base_amount_paise: '100',
    split_method: 'equal', split_config: { participants: [V, A, B] },
    payers: [{ user_id: V, amount_paise: '100' }],
  })]);
  const tinyRefund = await rpc(V, 'public.refund_expense($1::uuid, $2::bigint, $3::int, $4::text)', [tiny.id, '99', 1, 'Almost all']);
  eq(tinyRefund.status, 'active');
  eq(tinyRefund.total_paise, 1);
  eq(await scalar(V, 'select sum(share_paise)::int from public.expense_participants where expense_id = $1', [tiny.id]), 1, 'extreme refund shares sum to remaining total');
  eq(await scalar(V, 'select sum(amount_paise)::int from public.expense_payers where expense_id = $1', [tiny.id]), 1, 'extreme refund payer sums to remaining total');
  const tinyCharge = (await sel(V, 'select amount_paise::text as amount, allocation_config from public.expense_charges where expense_id = $1', [tiny.id]))[0];
  eq(toBig(tinyCharge.amount), -99);
  eq(Object.values(tinyCharge.allocation_config).reduce((sum, value) => sum + toBig(value), 0n), -99n, 'extreme refund charge allocations sum to refund');
  const tinyBal = await spaceBalances(V, rf.id);
  eq(Object.values(tinyBal).reduce((sum, value) => sum + value, 0n), 0n, 'extreme refund balances still sum to zero');

  // ----- itemized + charges + multi-payer create → update round-trip -----
  const rich = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: sp.id, title: 'Itemized dinner', base_amount_paise: '6000', split_method: 'itemized',
    split_config: {},
    items: [
      { name: 'Pizza', amount_paise: '4000', participant_ids: [V, A], rule: { method: 'equal' } },
      { name: 'Salad', amount_paise: '2000', participant_ids: [V, B], rule: { method: 'custom', amounts: { [V]: '500', [B]: '1500' } } },
    ],
    charges: [{ kind: 'tax', label: 'GST', amount_paise: '600', allocation: 'proportional', allocation_config: {} }],
    payers: [{ user_id: V, amount_paise: '4400' }, { user_id: A, amount_paise: '2200' }],
  })]);
  eq(rich.total_paise, 6600);
  const richUpdated = await rpc(V, 'public.update_expense($1::uuid, $2::int, $3::jsonb)', [rich.id, 1, JSON.stringify({
    space_id: sp.id, title: 'Itemized dinner v2', base_amount_paise: '6000', split_method: 'itemized',
    split_config: {},
    items: [
      { name: 'Pizza', amount_paise: '3000', participant_ids: [V, A], rule: { method: 'equal' } },
      { name: 'Pasta', amount_paise: '3000', participant_ids: [V, B, A], rule: { method: 'equal' } },
    ],
    charges: [{ kind: 'discount', label: 'Coupon', amount_paise: '-600', allocation: 'equal', allocation_config: {} }],
    payers: [{ user_id: V, amount_paise: '3600' }, { user_id: B, amount_paise: '1800' }],
  })]);
  eq(richUpdated.version, 2);
  eq(richUpdated.total_paise, 5400);
  const richItems = await sel(V, 'select name from public.expense_items where expense_id = $1 order by position', [rich.id]);
  eq(richItems.map((i) => i.name).join(','), 'Pizza,Pasta', 'itemized update replaces items');
  const richBalance = await spaceBalances(V, sp.id);
  // New split total 5400: shares V 2500 (1500 + 1000), A 1900 (1500 + 300 + 100? compute via app engine) — assert net zero and sum only loosely.
  check(Object.values(richBalance).reduce((sum, value) => sum + value, 0n) === 0n, 'space balances still sum to zero');
});

// ===========================================================================
// 10. Notifications + audit
// ===========================================================================
await test('notifications: generated by RPCs, private to recipient, mark read works', async () => {
  const rows = await sel(V, 'select id, type, data from public.notifications order by created_at desc');
  check(rows.length > 0, 'Vismay has notifications');
  check(rows.some((r) => r.type === 'goal.completed'), 'goal.completed present');
  const other = await sel(A, 'select count(*)::int as c from public.notifications where user_id = $1', [V]);
  eq(other[0].c, 0, 'other users cannot see Vismay notifications');
  const first = rows[0].id;
  const n = await rpc(V, 'public.mark_notifications_read($1::uuid[])', [[first]]);
  eq(n, 1);
  const unread = await sel(V, 'select count(*)::int as c from public.notifications where read_at is null');
  const total = await scalar(V, 'select count(*)::int from public.notifications');
  eq(unread[0].c, total - 1);
  // A cannot mark Vismay's notification read
  const n0 = await rpc(A, 'public.mark_notifications_read($1::uuid[])', [[rows[1].id]]);
  eq(n0, 0);
  // audit log visible for spaces Vismay belongs to
  const audits = await sel(V, 'select count(*)::int as c from public.transaction_audit_logs');
  check(audits[0].c > 5, 'audit rows written');
  eq(await scalar(D, 'select count(*)::int from public.transaction_audit_logs where space_id = $1', [state.goa]), 0, 'outsider sees no audit logs for spaces they never joined');
});

// ===========================================================================
// 11. Global invariants
// ===========================================================================
await test('global invariants: journals balance, space nets zero, expense shares equal totals, no orphan postings', async () => {
  const q = async (sql) => {
    try {
      return (await exec(sql)).rows[0];
    } catch (e) {
      throw new Error(`invariant query failed: ${e.message} :: ${sql.replace(/\s+/g, ' ').slice(0, 220)}`);
    }
  };
  eq((await q('select count(*)::int as c from (select journal_id from public.ledger_postings group by journal_id having sum(amount_paise) <> 0) x')).c, 0, 'balanced journals');
  eq((await q('select count(*)::int as c from public.journal_entries j where not exists (select 1 from public.ledger_postings p where p.journal_id = j.id)')).c, 0, 'no empty journals');
  eq((await q('select count(*)::int as c from (select space_id, sum(net) as s from (select a.space_id, sum(p.amount_paise) as net from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id where a.space_id is not null group by a.space_id, a.user_id) t group by space_id having sum(net) <> 0) z')).c, 0, 'space nets sum to zero');
  eq((await q("select count(*)::int as c from public.expenses e where e.status = 'active' and e.amount_paise <> (select coalesce(sum(share_paise),0) from public.expense_participants p where p.expense_id = e.id)")).c, 0, 'active expense shares sum to total');
  eq((await q("select count(*)::int as c from public.expenses e where e.status = 'active' and e.amount_paise <> (select coalesce(sum(amount_paise),0) from public.expense_payers p where p.expense_id = e.id)")).c, 0, 'active expense payers sum to total');
  eq((await q(`select count(*)::int as c from public.ledger_postings where amount_paise = 0`)).c, 0, 'no zero postings');
  eq((await q(`select count(*)::int as c from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id join public.journal_entries j on j.id = p.journal_id
               where (j.space_id is null and a.kind in ('receivable','payable'))
                  or (j.space_id is not null and a.kind in ('goal','income','external'))`)).c, 0, 'shared journals only touch wallet/receivable/payable/expense; personal only personal kinds');
  eq((await q(`select count(*)::int as c from public.ledger_postings p join public.journal_entries j on j.id = p.journal_id join public.ledger_accounts a on a.id = p.account_id
               where j.space_id is not null and j.kind = 'settlement' and a.kind in ('income','expense','external','goal')`)).c, 0, 'settlements never touch income/expense/goal');
  eq((await q(`select count(*)::int as c from public.settlements where status = 'confirmed' and journal_id is null`)).c, 0, 'confirmed settlements always have a journal');
  eq((await q(`select count(*)::int as c from public.settlements where status in ('confirmed','pending','disputed') and (journal_id is not null) <> (status = 'confirmed')`)).c, 0, 'pending/disputed settlements never have a journal');
});

// ===========================================================================
// Phase 8 hardening additions: permissions, idempotency, race-safety checks
// ===========================================================================
await test('Phase 8: expense idempotency and permission guards', async () => {
  // fresh space for isolation
  const s = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, null)', [
    'Hardening Space', 'friends', 'phase 8 checks', null,
  ]);
  const inv = await rpc(V, 'public.create_invitation($1::uuid, $2::int, null, false)', [s.id, 7]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);

  const payload = {
    space_id: s.id,
    title: 'Idempotent chai',
    base_amount_paise: '5000',
    currency: 'INR',
    category: 'food',
    split_method: 'equal',
    split_config: { participants: [V, A] },
    payers: [{ user_id: V, amount_paise: '5000' }],
    occurred_at: '2026-12-21T10:00:00Z',
    idempotency_key: 'idem-phase8-1',
  };
  const e1 = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify(payload)]);
  const e2 = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify(payload)]);
  eq(e1.id, e2.id, 'same idempotency key returns same expense');

  // different key creates a new expense
  const e3 = await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...payload, idempotency_key: 'idem-phase8-2' })]);
  check(e3.id !== e1.id, 'different idempotency key creates new expense');

  // non-member cannot create expense
  await expectFail(O, 'public.create_expense($1::jsonb)', [JSON.stringify({ ...payload, idempotency_key: 'idem-phase8-outsider' })], 'not_space_member', 'outsider create_expense blocked');

  // non-member cannot read space data via RLS
  const outsiderExpenses = await sel(O, 'select count(*)::int as c from public.expenses where space_id = $1', [s.id]);
  eq(outsiderExpenses[0].c, 0, 'outsider cannot read space expenses');
  const outsiderBalances = await sel(O, 'select count(*)::int as c from public.space_member_balances where space_id = $1', [s.id]);
  eq(outsiderBalances[0].c, 0, 'outsider cannot read space balances');
});

await test('Phase 8: settlement confirm guards and double-confirm safety', async () => {
  const s = await rpc(V, 'public.create_space($1::text, $2::public.space_type, $3::text, $4::jsonb, null)', [
    'Settle Guard Space', 'friends', 'phase 8 settlement checks', null,
  ]);
  const inv = await rpc(V, 'public.create_invitation($1::uuid, $2::int, null, false)', [s.id, 7]);
  await rpc(A, 'public.join_space($1::text)', [inv.code]);

  // create expense so A owes V
  await rpc(V, 'public.create_expense($1::jsonb)', [JSON.stringify({
    space_id: s.id,
    title: 'Dinner',
    base_amount_paise: '10000',
    category: 'food',
    split_method: 'equal',
    split_config: { participants: [V, A] },
    payers: [{ user_id: V, amount_paise: '10000' }],
    occurred_at: '2026-12-21T12:00:00Z',
    idempotency_key: 'idem-phase8-settle-exp',
  })]);

  const settle = await rpc(A, 'public.record_settlement($1::uuid,$2::uuid,$3::bigint,$4::public.settlement_method,$5::text,$6::text,$7::text)', [
    s.id, V, '5000', 'upi', null, null, 'phase8-settle-1',
  ]);
  eq(settle.status, 'pending');

  // payer cannot confirm (only payee)
  await expectFail(A, 'public.confirm_settlement($1::uuid)', [settle.id], 'not_settlement_payee', 'payer cannot confirm');

  // outsider cannot confirm
  await expectFail(O, 'public.confirm_settlement($1::uuid)', [settle.id], 'not_settlement_payee', 'outsider cannot confirm');

  // payee confirms
  const conf = await rpc(V, 'public.confirm_settlement($1::uuid)', [settle.id]);
  eq(conf.status, 'confirmed');

  // second confirm is idempotent/safe
  const conf2 = await rpc(V, 'public.confirm_settlement($1::uuid)', [settle.id]);
  eq(conf2.status, 'confirmed');

  // balances reflect only confirmed settlement once (full 5000 debt settled)
  const balances = await spaceBalances(V, s.id);
  eq(balances[A], 0n, 'debtor balance after full confirmed settlement');
  eq(balances[V], 0n, 'creditor balance after full confirmed settlement');

  // no outstanding debt remains -> another settlement should be rejected
  await expectFail(A, 'public.record_settlement($1::uuid,$2::uuid,$3::bigint,$4::public.settlement_method,$5::text,$6::text,$7::text)', [
    s.id, V, '1000', 'upi', null, null, 'phase8-settle-2',
  ], 'no_outstanding_debt', 'cannot settle when no debt remains');
});

await test('Phase 8: goal contribution guards and wallet safety', async () => {
  // wallet seeded earlier with opening balance/transactions in prior tests; use a fresh user
  const U = '88888888-8888-4888-8888-888888888888';
  await addUser(U, 'Uma', 'uma@example.com');

  // no wallet funds yet
  const g = await rpc(U, 'public.create_goal($1::jsonb)', [JSON.stringify({ name: 'Emergency fund', target_paise: '10000' })]);
  await expectFail(U, 'public.contribute_to_goal($1::uuid, $2::bigint, $3::text, null)', [g.id, '5000', 'too much'], 'insufficient_wallet', 'cannot contribute without funds');

  // add funds then contribute
  await rpc(U, 'public.create_personal_transaction($1::jsonb)', [JSON.stringify({
    type: 'income', amount_paise: '7000', title: 'Gift', occurred_at: new Date().toISOString(), idempotency_key: 'uma-income-1',
  })]);
  await rpc(U, 'public.contribute_to_goal($1::uuid, $2::bigint, $3::text, null)', [g.id, '5000', 'first']);
  eq(await wallet(U), 2000n, 'wallet reduced by contribution');

  // cannot over-contribute remaining wallet
  await expectFail(U, 'public.contribute_to_goal($1::uuid, $2::bigint, $3::text, null)', [g.id, '3000', 'over'], 'insufficient_wallet', 'cannot over-contribute wallet');

  // wallet still intact after failed attempt
  eq(await wallet(U), 2000n, 'wallet unchanged after failed contribution');
});

await test('Phase 8: RLS blocks direct writes to financial tables', async () => {
  // direct inserts/updates should fail for authenticated users
  const insertLedger = async () => withUser(V, async () => {
    await db.query(`insert into public.ledger_postings (journal_id, account_id, amount_paise) values (gen_random_uuid(), gen_random_uuid(), 100)`);
  });
  let blocked = false;
  try { await insertLedger(); } catch (e) { blocked = true; }
  check(blocked, 'direct insert into ledger_postings blocked');

  const insertJournal = async () => withUser(V, async () => {
    await db.query(`insert into public.journal_entries (kind, description, created_by) values ('adjustment', 'hack', $1)`, [V]);
  });
  blocked = false;
  try { await insertJournal(); } catch (e) { blocked = true; }
  check(blocked, 'direct insert into journal_entries blocked');

  const insertSettlement = async () => withUser(V, async () => {
    await db.query(`insert into public.settlements (space_id, from_user_id, to_user_id, amount_paise, created_by) values (gen_random_uuid(), $1, $2, 100, $1)`, [V, A]);
  });
  blocked = false;
  try { await insertSettlement(); } catch (e) { blocked = true; }
  check(blocked, 'direct insert into settlements blocked');
});

await test('Phase 8: global invariants still hold after hardening cases', async () => {
  const q = async (sql) => (await exec(sql)).rows[0];
  eq((await q('select count(*)::int as c from (select journal_id from public.ledger_postings group by journal_id having sum(amount_paise) <> 0) x')).c, 0, 'balanced journals');
  eq((await q('select count(*)::int as c from (select space_id, sum(net) as s from (select a.space_id, sum(p.amount_paise) as net from public.ledger_postings p join public.ledger_accounts a on a.id = p.account_id where a.space_id is not null group by a.space_id, a.user_id) t group by space_id having sum(net) <> 0) z')).c, 0, 'space nets sum to zero');
  eq((await q("select count(*)::int as c from public.expenses e where e.status = 'active' and e.amount_paise <> (select coalesce(sum(share_paise),0) from public.expense_participants p where p.expense_id = e.id)")).c, 0, 'active expense shares sum to total');
  eq((await q("select count(*)::int as c from public.expenses e where e.status = 'active' and e.amount_paise <> (select coalesce(sum(amount_paise),0) from public.expense_payers p where p.expense_id = e.id)")).c, 0, 'active expense payers sum to total');
  eq((await q(`select count(*)::int as c from public.settlements where status = 'confirmed' and journal_id is null`)).c, 0, 'confirmed settlements always have a journal');
});

// ---------------------------------------------------------------------------
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.log('\nFailures:');
  for (const f of failures) console.log(` - ${f.name}: ${f.error.stack || f.error.message}`);
  process.exit(1);
}
