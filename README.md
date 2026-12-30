# Baantna

**Manage your money. Share your expenses. Spend with purpose.**

Baantna is a personal-finance and shared-expense web app for life in India: one honest double-entry
ledger for your own wallet, shared tabs with friends and trips, savings goals, and wishlist
cooling-off. Every amount is stored as whole **paise** in integers — shares always add up, and
balances are always derived from immutable postings.

- Product & architecture blueprint: [`docs/README.md`](docs/README.md)
- Stack: React 19 · TypeScript · Vite · Tailwind CSS v4 · Supabase (Postgres + Auth + RLS)

---

## Quick start

```powershell
npm install
Copy-Item .env.example .env.local   # then fill in the two Supabase values
npm run dev
```

Without Supabase env vars the app still boots and shows a guided setup screen at `/`.

### 1. Create the backend

1. Create a free **Supabase** project.
2. Apply every migration in [`supabase/migrations/`](supabase/migrations) **in filename order**
   (`20261224000001_enums.sql` → `20261224000010_rls_policies.sql`). Use either:
   - Supabase CLI: `supabase link --project-ref <ref>` then `supabase db push`
   - or paste each file into the Supabase SQL editor, in order.
3. In **Project Settings → API**, copy the Project URL and the `anon` (publishable) key into
   `.env.local`:

   ```dotenv
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon-or-publishable-key>
   VITE_APP_URL=http://localhost:5173
   ```

4. In **Authentication → URL Configuration**, set the Site URL to your app URL and add redirect URLs:
   - `http://localhost:5173/auth/callback` (email confirmation)
   - `http://localhost:5173/auth/reset-password` (password recovery)

> The `anon` key is safe in a browser build — row-level security protects every row. **Never** put a
> `service_role` key in any `VITE_*` variable.

### 2. Run

| Command | What it does |
|---|---|
| `npm run dev` | Start Vite with HMR |
| `npm run build` | Type-check and build the production bundle to `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (TypeScript, React Hooks, React Refresh) |
| `npm test` | Unit tests: finance engine, error mapping, auth schemas, page smoke tests (Vitest) |
| `npm run test:db` | Full Postgres/SQL integration suite on in-process PGlite — **no Docker or Postgres needed** |

`npm run test:db` runs every migration in a fresh PGlite database, then exercises the RPCs as real
`authenticated` users (auth schema stubbed, RLS enforced via `SET ROLE`): profiles, spaces, invites,
expenses, charges, settlements, goals, wishlist, challenges, notifications, and global ledger
invariants.

---

## Project layout

```
src/
  lib/finance/        Pure TypeScript finance engine: paise money, split algorithms, settle-up
                      (largest-remainder rounding etc. — 46 vectors in finance.test.ts)
  lib/                Supabase client, friendly error map, query client, CSV escaping, utils
  types/domain.ts     Shared domain types (Profile, notification preferences, …)
  styles/tailwind.css Design tokens (light/dark) + component primitives
  components/ui/      Accessible primitives: Button, Field, Input/Select, Sheet, Avatar, Theme*, …
  components/illustrations/  Flat inline SVG illustrations
  app/                Providers (Theme, Auth), router, RequireAuth, AppShell, error boundaries
  features/
    landing/          Public marketing page
    auth/             Login, signup, forgot/reset password, callback, zod schemas
    money/            My Money dashboard, transactions, categories, opening balance
    spaces/           Shared spaces, invites, members, roles, covers, space analytics
    expenses/         Add/edit expense (itemized, charges, multi-payer), receipts, reactions,
                      flags, refunds, edit history, comments, splits
    balances/         Balances, settle-up plan, settlement flows
    trips/            Trip dashboard, analytics, summary & CSV export
    goals/            Savings goals, contribute/withdraw, milestones
    purpose/          Spend With Purpose, wishlist cooling-off, spending insights
    challenges/       Opt-in financial challenges and check-ins
    notifications/    Notification inbox, bell, unread count, mark-read mutations
    settings/         Profile, notification preferences, appearance, account
  pages/              Join-by-invite, 404, route error, app placeholders (Money, Spaces, Goals)
supabase/migrations/  13 ordered SQL migrations: schema, ledger, RPCs, RLS policies, goals & notifications, expense extras
scripts/db-test.mjs   PGlite integration harness (the database test suite lives here)
docs/                 Architecture & product blueprint (source of truth)
```

### Architecture rules worth knowing before contributing

1. **Money is `BIGINT` paise in SQL and `bigint` in TS.** No floats on any money path. Splits round by
   largest remainder so shares always sum to the total.
2. **Balances are derived, never stored.** Member balances, wallet, goal saved and receivables are sums
   over `ledger_postings`.
3. **The client never writes financial tables.** All mutations go through `SECURITY DEFINER` RPCs that
   read the actor from `auth.uid()`, lock the scope, validate, compute shares server-side, and post
   journals atomically. Edits/voids are reversal + repost.
4. **Settlements are pending until the receiver confirms them.** Pending never changes balances.
5. **Errors are codes, not strings.** RPCs `raise exception '<code>'`; the UI maps them via
   `friendlyError` (`src/lib/errors.ts`) so raw Postgres messages never reach users.

---

## Current status

| Area | Status |
|---|---|
| Phase 1: architecture blueprint (`docs/`) | ✅ Approved |
| Phase 0: tooling, finance engine, design tokens | ✅ Done |
| Phase 2: DB schema + RLS + RPCs, auth, app shell, landing, settings, notifications, join-by-invite | ✅ Done (21 DB tests, 71 unit tests) |
| Phase 3: Shared Spaces (invites, members/roles, expenses, feed, balances, settlements, notifications) | ✅ Done |
| Phase 4: Trip management, covers, FX snapshots, trip summary & CSV export | ✅ Done |
| Phase 5: My Money core (wallet, transactions, categories, dashboard), personal goals & milestone notifications | ✅ Done |
| Phase 6a: Behavioural finance — Spend With Purpose, wishlist cooling-off, spending insights, challenges | ✅ Done |
| Phase 6b: Fuller expense entry — itemized/charges/multi-payer UI, receipts, reactions, flags, edit-history UI, refund shortcut | ✅ Done |
| Phase 7a: Space analytics page, personal CSV export, notification realtime polish | ✅ Done |
| Phase 7b: PWA offline expense creates, accessibility/performance pass, polish | ✅ Done |
| Phase 8: Hardening, testing, deployment | ⏳ In Progress |

Phases 0–7a are implemented end-to-end against the real Supabase schema/RPCs (no mock data): auth,
shared spaces and expenses (including itemized lines, charges, multi-payer entry, private receipts,
reactions, flags, versions/history and refunds), settlements, trips, space analytics (active-expense
totals, category split, paid vs consumed with ledger-derived nets, monthly spend, recent expenses,
settlement history), My Money, goals, notifications (realtime toasts with direct links), Spend With
Purpose, wishlist, insights, challenges, and formula-safe CSV exports for trips/spaces and personal
transactions. The test suite currently has 224 unit tests and 25 database integration tests
(PGlite).

## Deploying to production (later)

1. Push this repo to GitHub and import it in **Vercel** (Vite preset; build `npm run build`, output `dist`).
2. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_APP_URL=https://baantna.com` in Vercel.
3. Add `https://baantna.com/auth/callback` and `https://baantna.com/auth/reset-password` to Supabase
   Auth redirect URLs and set the Site URL. Add a SPA rewrite (`/* → /index.html`) for client routing.
4. Point the domain (e.g. **baantna.com** via Cloudflare Registrar) at Vercel.
