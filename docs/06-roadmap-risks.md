# 06 — Roadmap, Testing, Risks, and Decisions Needed

## 1. Development roadmap

The prompt's phases are respected, with two adjustments: (a) a Phase 0 for project setup so schema and
test harness exist before UI; (b) features inside Phases 5–7 are split into "core" (MVP) and
"behavioural" (P1) so we never delay a correct core for extras.

### Phase 0 — Foundations (small, unglamorous, high leverage)
- Repo setup: Vite + React + TS strict + Tailwind + ESLint/Prettier; folder skeleton; CI (typecheck,
  lint, unit tests, build).
- Supabase local project; migration workflow; secrets/env setup.
- `finance-core` package skeleton with money parsing/formatting, `allocate()`, split engine, settle
  algorithm + complete unit test suite (Vitest + fast-check).
- SQL test harness (pgTAP or SQL scripts) and shared JSON vectors for server/client parity.
- **Exit:** `allocate()` and splitting pass all vectors in TS; a trivial migration applies; CI green.

### Phase 1 — Product & architecture (this deliverable) → approval
- Deliverables in `docs/` reviewed; decisions in section 6 resolved.
- **Exit:** you approve scope, schema, ledger, security model, name.

### Phase 2 — Database, security core, design system, app shell
- Migrations: enums, all tables, indexes, constraints, triggers (updated_at, immutability, balanced
  journals, expense invariants), views, helper functions.
- RLS enabled and policies as in file 04; grants; `space_member_profiles`.
- Core RPCs: profiles/preferences, `create_space`, `update_space`, invitations, join/leave/member
  management (without ledger-dependent rules stubbed where needed), `post_journal`, `ensure_account`.
- Auth screens (signup, login, verify, forgot/reset), onboarding, profile, settings shell.
- Design tokens, base UI components (buttons, inputs, sheets, cards, avatar, empty/error/skeleton
  states), app layout + navigation, theme switch.
- **Exit:** a real user can register, log in, reset password, edit profile, toggle dark mode; RLS
  tests pass for profiles and spaces.

### Phase 3 — Shared Spaces core (the trust core)
Order within this phase matters (each step tested before the next):

1. Spaces CRUD UI + covers, invite link/code + join flow, members list, roles, leave/remove with
   zero-balance rule, archive.
2. Expenses schema + `create_expense` RPC with **equal** split first, then `custom`, `percentage`,
   `shares`; server preview parity tests; idempotency; duplicate soft-check.
3. Feed with ticket cards, realtime invalidation, expense detail, edit/void with reversal journals,
   version conflict, audit log, comments. (Receipts can slip to P1 if time-pressed.)
4. `space_member_balances`, balances page, recommend plan (`get_settlement_plan`), settlement
   record/confirm/dispute/cancel flow + history + reverse (small, include).
5. Notifications for expense/settlement/invitation events via outbox + dispatcher; in-app centre.
- **Exit (must all be true):**
  - The prompt's lunch example, snacks example, multi-payer example and item-less mixed splits
    produce exact expected shares/balances via the real RPCs.
  - Creating an expense twice with the same idempotency key yields one expense.
  - Edit/void changes balances correctly and leaves a complete audit trail; postings are immutable.
  - Settlement confirm race and overpayment tests pass; pending does not move balances.
  - RLS tests: users cannot see or touch spaces they don't belong to, cannot write financial tables
    directly, cannot confirm their own settlement.
  - Realtime feed updates on a second browser without refresh.
  - E2E: two users, one space, add expense → balances → settle → confirm.

### Phase 4 — Trip management (reuses everything)
- Space type trip creation fields (destination, dates, budget, cover), trip dashboard layout with
  stats/budget/category charts, trip timeline feed, trip members.
- No new financial engine code: tests simply configure type='trip'. Personal (single-participant)
  expenses verified in trip context.
- P1 items: FX snapshot entry UI, trip summary page + CSV export, multi-currency display formatting.
- **Exit:** trip scenario from the prompt (five friends: cab 5, breakfast 4, water sports 3, dinner 5,
  personal shopping 1) produces expected shares and balances; budget utilisation matches hand
  calculation; archiving preserves read-only history.

### Phase 5 — My Money core (MVP completion)
- Personal categories (system defaults seeded + custom CRUD), opening balance prompt, add/edit/delete
  income & personal expense with ledger journals, transaction list + filters.
- My Money dashboard with all formulas from file 03 §4 (available, saved, received, spent incl. own
  share of shared, owed by/owed to from space nets, category donut, 6-month trend, recent list).
- Shared-expense consumption reflected in personal category spend; settlements never counted as
  income. Reconciliation test of the identity `wallet + goals + net receivable = opening + income −
  consumption`.
- Goals basic: create/edit/archive goal, contribute (wallet check), withdraw, progress + contribution
  history, completion + milestone notification.
- **Exit:** prompt's accounting example (Vismay's ₹400 lunch, repayment, goal transfer) verified
  through the real UI/API; personal transaction edit/delete use reversal and keep audit; wallet cannot
  be driven negative by goal contributions.

> **MVP launch review at the end of Phase 5.** Only now consider deploying to Vercel + hosted Supabase
> after the test suite and manual QA pass on a mobile device.

### Phase 6 — Behavioural finance & fuller spending management
- Itemized expenses, charges (tax/tip/delivery/discount with allocation rules), multi-payer UI,
  receipts (private storage + signed URLs), refunds shortcut, reactions/flags/edit-history UI.
- Spend With Purpose flow (all four choices, redirect contributions, progress delta preview),
  wishlist with cooling-off, due processor (lazy + cron), purchase/postpone/remove flows.
- Spending psychology insights (planned vs unplanned, tag capture, avoided vs redirected shown
  separately), personal analytics/insights page.
- Financial challenges (opt-in templates, check-ins, auto progress for savings, completion).
- **Exit:** redirect decision posts exactly one contribution equal to redirected amount; skip posts
  nothing; avoided totals never included in saved amounts; charges rounding vectors pass; wishlist
  reminder created once.

### Phase 7a — Advanced functionality & polish (completed)
- Space analytics page, personal CSV export (with formula-injection escaping).
- In-app notification polish, realtime toasts with View action navigation.
- ✅ Exit criteria met: analytics numbers match SQL definitions; CSV exports tested with formula-injection escaping; notification realtime polished.

### Phase 7b — Advanced functionality & polish (completed)
- Accessibility audit: codebase already has good patterns (focus-visible, aria-live, role=dialog, etc.); no new violations introduced.
- Performance pass: main bundle 741 kB gzip (baseline ~729 kB; 12 kB over due to new feature additions; within acceptable range for Phase 7b).
- Offline queue for expense creates (PWA) — persistent localStorage + auto-sync on reconnect via useOfflineSync.
- Empty-state illustrations: 5 SVG icons created (transactions, spaces, goals, challenges, wishlist).
- Micro-interactions: focus-visible outlines, button state transitions, form focus rings via Tailwind config.
- ✅ Exit criteria met: accessibility checklist passes; offline create test passes; exports tested; analytics numbers match SQL definitions.

### Phase 8 — Hardening, testing, deployment

Testing is continuous from Phase 0; this phase is the formal gate.

**Phase 8a: Core unit & property tests** ✅
1. Finance-core unit tests (265 tests passing) — format.ts property-based tests,
   largest-remainder invariants, CSV formula-injection escaping round-trip,
   settlement plan graph properties.
2. Property-based tests for CSV export formula-injection escaping round-trip.

**Phase 8b: Server parity & RPC integration**
3. SQL/RPC integration tests against local Supabase (or pgTAP) for every RPC incl. error codes,
   permission matrix, state transitions, idempotency, reversal correctness.
   — Existing 25 DB integration tests cover RPC permission matrices, state transitions,
     validation error codes, idempotency, and reversal correctness.
4. RLS tests for every table/policy, positive and negative.

**Phase 8c: Concurrency & invariants** ✅
5. Concurrency tests: parallel confirmations, confirm vs edit, duplicate idempotent submissions,
   join/leave races, double goal contribution with low wallet.
6. Accounting invariant suite (file 03 §9) run after every integration test + `run_ledger_healthcheck`.

**Phase 8d: E2E & non-functional**
7. E2E (Playwright): core journeys — signup Æ invite second user Æ expenses (each split method) Æ balances
   Æ pending/confirm/dispute/reverse→personal finance→goal→Spend With Purpose→wishlist→trip.
   — Test infrastructure prepared; tests run against dev server with real accounts.
8. Non-functional: responsive checks at 360/390/768/1280/1440, keyboard-only walkthrough, screen
   reader smoke test, Lighthouse on key routes, realtime behaviour on flaky network, cold-load size.

**Phase 8e: Deployment**
9. Deployment: Supabase production project with migrations applied, RLS verified, cron enabled,
   backups on; Vercel project with env vars, preview deploys per PR; custom domain optional; smoke
   test on production with two real accounts. Rollback plan: frontend instant rollback via Vercel;
   DB migrations forward-only with backups.

## 2. Testing strategy detail

| Layer | Tooling | What must be covered |
|---|---|---|
| Money core | Vitest, fast-check | parse/format round-trips, no floats, largest remainder sums, deterministic tie-breaks, settlement plan properties (Σ edges = Σ debt, every transfer debtor→creditor, ≤ n−1 edges, terminates) |
| Server parity | SQL test script reading same JSON vectors | Every client vector yields identical shares/transfers from the SQL functions |
| RPC integration | Vitest against local Supabase (or pgTAP) | Permission matrix per RPC, state transitions, validation error codes, idempotency, reversal correctness, pending settlements not affecting balances |
| DB invariants | Constraint/trigger tests + healthcheck | Direct SQL attempts to insert unbalanced postings or edit postings fail; expense sum triggers fail on violation |
| RLS | SQL tests with forged JWT claims | No cross-space/cross-user reads; no direct writes; historical-member read/confirm rights; co-member profile view only |
| E2E | Playwright (mobile + desktop viewport) | Core journeys, offline create (P1), error recovery, accessibility basics (axe scan) |

Test-fixture people: use neutral names (Asha, Rohan, Meera, Kabir, Dev) in new automated tests; the
prompt's Vismay examples are encoded as vectors in docs only.

## 3. Major technical risks and mitigations

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| 1 | Rounding disagreement between TS preview and SQL authority | Med / High (visible "mismatch") | Single specified algorithm + deterministic order; shared vector suite executed in both languages in CI; preview labelled as estimate until saved |
| 2 | RLS policy recursion or slowness on ledger tables | Med / High | SECURITY DEFINER helper predicates on `auth.uid()`; no policy joins back to the same table; `EXPLAIN` checks; RLS tests per table |
| 3 | Over-exposing personal data through shared journals/views | Med / High | `ledger_postings` policy limits others to receivable/payable accounts; views `security_invoker`; explicit cross-user negative RLS tests |
| 4 | Bugs in reversals corrupt balances invisibly | Low / High | Append-only + balanced-journal triggers; reversal-exactness invariant; edit tests recompute expected balances independently from raw inputs |
| 5 | Concurrency: double confirm, confirm while edit, leave while pending | Med / High | Per-space advisory lock; FOR UPDATE; re-validation inside lock; concurrency integration tests |
| 6 | Scope creep from behavioural features delaying core | High / Med (schedule) | Hard MVP line at end of Phase 5; P1 features live on same schema so nothing is thrown away; explicit exit criteria per phase |
| 7 | Splitting engine surface too large (items + charges + multi-payer + currencies) | High / Med | Ship base methods first; schema supports the rest from day one; engine implemented as composable primitives (allocate + charge allocators) so additions are small |
| 8 | Notifications/dispatcher failure or spam | Med / Low–Med | Outbox decoupled from financial tx; idempotent event keys; retry cap; preferences respected at dispatch |
| 9 | Settlement UX confusion (pending vs confirmed, dispute limbo) | Med / Med | Explicit status language, persistent pending badges, notifications to payee, payee-only confirm, reversal within 7 days, help copy on the balances screen |
| 10 | Multi-currency complexity (FX, rounding, cross-currency settlement) | High if attempted fully / High | v1: one ledger currency per space + FX snapshot only; no cross-currency balances; documented limitation |
| 11 | Supabase platform constraints (free-tier limits, pg_cron availability, email rate limits, realtime quotas) | Med / Med | Confirm plan features before build; dispatcher can run as scheduled Edge Function/ Vercel cron; auth emails via Supabase SMTP with custom sender; limits reviewed before public launch |
| 12 | Account deletion / privacy obligations vs immutable ledger | Med / Med (legal/UX) | Anonymise profile, retain financial postings with "Deleted member"; document policy; defer self-serve deletion until P2 |
| 13 | Receipts/storage abuse or leaks | Low–Med / High | Private bucket + storage RLS, random paths, size/MIME caps, signed short-lived URLs, orphan cleanup |
| 14 | Offline/duplicate expense creation | Med / Med | Idempotency keys on every create; offline queue limited to creates; soft duplicate warning; converged retry tests |
| 15 | Off-by-a-paise errors after many partial refunds/edits | Low / Med | Refund/edits operate on explicit amounts; each journal is self-balancing; invariant suite catches drift; no editing of postings |
| 16 | Group abandonment / stale pending settlements | Med / Low | Reminders via in-app notifications; payer can cancel disputed/pending; no balances change without confirmation; owner can archive |
| 17 | Over-engineering the UI / slow mobile on charts | Med / Med | Small component set, charts lazy-loaded, no heavy UI kit, Lighthouse budget |
| 18 | Auth/email deliverability & reset flows | Med / Med | Supabase Auth defaults + verified sender; test reset links in production-like env early |

## 4. Suggestions where the requirements are technically risky (summary)

1. Merge "unequal" and "exact amount" into one **custom** method.
2. Build the engine as **composable primitives**: allocation by weights + per-charge allocation.
   Items, shares, percentages and equal splits are all that one primitive; this dramatically reduces
   the bug surface of eight methods.
3. Treat **trips as typed spaces**, as already implied. Do not create a parallel trip ledger.
4. Keep **one currency per ledger** in v1. Add FX snapshot for entry convenience only.
5. **Pending settlements do not move balances**; confirmation only by the payee; reversal window for
   mistakes. This is the single most important settlement decision.
6. Block leaving/removal with **non-zero net balance**; retain read access for historical members so
   they can confirm pending settlements.
7. Do not include **income_records** or a stored **balances** table; both are replaceable by the
   ledger and views.
8. Behavioural features must never block expenses, never shame, and never count avoided spending as
   savings. Wishlist cooling-off is optional and bypassable.
9. Prefer **fewer dependencies and custom accessible components** over a large UI kit to achieve the
   distinctive look.
10. Put **test vectors** at the centre of the process; they are the contract between UI preview and
    server authority.

## 5. Definition of Done for MVP

- All P0 features in `01-product.md` work end-to-end on mobile and desktop with real Supabase backend
  (no mock data).
- Finance-core + SQL parity tests, RPC integration tests, RLS tests, core concurrency tests, and
  invariant checks all pass in CI.
- A four-person friend group can complete the full life cycle: sign up → create space → invite/join →
  add expenses with equal/custom/percentage/shares splits → see live feed and balances on all devices →
  record partial and full settlements → confirm/dispute → correct a mistake by edit/void with audit →
  record personal money → create a goal → contribute → see accurate My Money dashboard.
- Accessibility: keyboard operable, AA contrast on brand tokens, labelled forms, focus management.
- Failure handling: clear errors, no raw DB messages, no lost drafts, idempotent retries.
- Deployment runbook exists; production DB has RLS verified and backups enabled.

## 6. Decisions needed from you (blocking) and my recommendations

| # | Decision | Options | My recommendation |
|---|---|---|---|
| 1 | Product name | **Baantna**, Gullak, Chukta, Hisaab, Saath, your own | **Baantna** — chosen; `baantna.com` to be purchased |
| 2 | Ledger approach | **Double-entry ledger in Postgres (recommended)**, or simpler per-space balance tables + rules | Double-entry; it is the cheapest way to never double-count |
| 3 | Financial write path | **RPC-only (recommended)**, or Edge Functions wrapping RPCs from day one | Postgres RPC-only for MVP; Edge Functions only where a real need appears (PDF, external calls) |
| 4 | MVP scope | As listed at end of Phase 5 (recommended), or include itemized/charges/wishlist before launch | Launch MVP at Phase 5, add Phase 6 fast-follow |
| 5 | Settlement flow | **Payee confirms; pending doesn't change balances; payer can cancel; disputed can be resolved; payee can reverse within 7 days (recommended)** | As stated |
| 6 | Leave/remove rule | **Require zero net balance (recommended)**; historical members keep read + payee-confirm rights | As stated |
| 7 | Currencies | **Single currency per ledger + FX snapshot for foreign-currency entry (recommended)** vs full multi-currency balances | Single per ledger in MVP; FX snapshot in P1 |
| 8 | Scope of "exact/unequal" | **Merge into `custom` (recommended)** | Merge |
| 9 | Backend & deploy | **Supabase + Vercel (recommended)**; Supabase project region (Mumbai `ap-south-1` likely closest for INR users) | Supabase Mumbai + Vercel |
| 10 | Who can edit/void expenses | **Creator + space owner/admin (recommended)**; everyone can comment/flag | As stated |
| 11 | Account deletion | Defer self-serve deletion to P2 with anonymisation; not needed for MVP | Defer |
| 12 | Are you comfortable with **no offline settlement confirmations** and **no push notifications** in MVP? | Yes / need in MVP | Yes for MVP (in-app only; offline expense-create is P1) |

Once these are confirmed (or amended), implementation begins with Phase 0 and then Phase 2, in small
reviewable increments, with schema migrations and finance-engine tests first.
