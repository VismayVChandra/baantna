# Baantna — Architecture & Product Blueprint

> **Status: Phases 0–8a implemented (space analytics, personal CSV export, notification realtime polish, PWA offline, accessibility, micro-interactions, finance property tests).** Product name **Baantna**
> (domain `baantna.com` chosen — registrar purchase pending). The docs below remain the source of truth
> for the architecture; `supabase/migrations/` and `src/` implement them. See the root `README.md` for
> setup and current status.

Working product name used throughout: **Baantna** (from Hindi/Marathi "baantna": "to divide / to share"). Alternatives in `01-product.md`.

## Documents

| File | Covers (prompt deliverables) |
|---|---|
| `01-product.md` | 1–5: vision, brand, feature breakdown, missing real-world scenarios, MVP & priorities |
| `02-database.md` | 6: complete relational schema, keys, constraints, indexes, RLS, consistency rules |
| `03-financial-engine.md` | 7–10: ledger architecture, splitting algorithms, settlement logic, personal vs shared accounting |
| `04-security-backend.md` | 11: Supabase security, RPC boundary, storage, realtime, notifications, offline |
| `05-frontend-ux.md` | 12–13: frontend architecture, routes, components, design system, UX direction |
| `06-roadmap-risks.md` | 14–15: phased roadmap, risks, and decisions needed from you |

## The ten architectural decisions that matter most

1. **One ledger, two scopes.** Personal money and shared money are recorded in the same double-entry
   ledger (`journal_entries` + `ledger_postings`, all amounts `BIGINT` paise). This is what makes
   "repayments are not income", "savings transfers are not expenses" and "never double-count" structural
   facts rather than rules we have to remember in UI code.
2. **Balances are derived, never stored.** Member balances, goal saved amounts, wallet balances and
   receivables are `SUM()` over immutable postings. There is no `balances` column to drift out of sync.
3. **The client never writes financial tables.** All financial mutations go through PostgreSQL
   `SECURITY DEFINER` functions (`RPC`s) that validate inputs, compute shares **server-side**, post the
   journal and write audit logs in one transaction. The client only computes a live *preview* using the
   same algorithm, for UX.
4. **Editing financially is reversal + repost.** Postings are append-only (enforced by trigger). An
   edit or void appends a reversing journal plus a new journal, links them, and bumps the expense
   `version`. History is never rewritten.
5. **Integer paise everywhere; rounding by largest-remainder.** Every split is exact to the paise and
   sums to the total. No floats in any money path (TypeScript or SQL).
6. **Settlements are two-party confirmed.** A settlement is `pending` until the counterparty confirms.
   Pending settlements do not change ledger balances. Disputed settlements never auto-complete.
7. **Trips are just Shared Spaces with `type = 'trip'` and an extra `trip_details` row.** One code path,
   one splitting engine, one settlement engine.
8. **One currency per ledger (space or user) at MVP.** International trips record the original currency
   and an FX rate snapshot on the expense, while the ledger stays in the space currency. This avoids
   multi-currency balance/FX-gain complexity while still letting users type "€40".
9. **RLS on everything; financial tables read-only to clients.** RLS lets members *read* what they are
   entitled to and blocks all direct writes. Cross-table invariants live in the RPC layer and constraints.
10. **MVP is the smallest financially-correct slice:** auth → spaces + invites → expense entry with
    equal/exact/percentage/shares splits → server balances → confirmed settlements → simple personal
    transactions → simple savings goals. Itemized splitting, charges, wishlist, psychology insights and
    challenges follow immediately after, on the same schema.

## Things I push back on (details in `01-product.md`)

- **"Unequal" and "exact amount" splits are the same method.** Build one "custom amounts" mode.
- **Full splitting engine in v1 is too much surface area.** Build equal + custom + percentage + shares
  first; itemized + charges keep their schema from day one but ship in Phase 3b.
- **Multi-currency as *balances* is a trap.** FX gains/losses, payout rounding and cross-currency
  settlements are a separate product problem. Currency-per-space + FX snapshot is the 95% value at 20%
  of the risk.
- **On-device offline settlement confirmation is unsafe.** Offline queue only for creating expenses
  (idempotent); confirmation/dispute flows require connectivity.
- **"Minimise number of settlements" optimally is NP-hard.** Use deterministic greedy with exact-match
  priority (≤ n−1 transfers); optional exact subset-DP only for small spaces.
- **Challenges must not become leaderboards or guilt mechanics.** No public comparisons, no "streak
  loss" punishment, opt-in only, and avoided spending is never counted as saved money.
- **One nominal table you listed is unnecessary:** `income_records` collapses into
  `personal_transactions` with `type = 'income'`. A separate "wallet / available balance" table is also
  unnecessary — it is a ledger account.

## What I need from you to start Phase 2

See "Decisions needed" at the end of `06-roadmap-risks.md`. The blocking ones are:

1. Approve the product name direction (Baantna vs. alternatives).
2. Approve the double-entry ledger + RPC-only write architecture.
3. Confirm MVP scope and deferral list.
4. Confirm settlement flow (debtor records → creditor confirms; non-zero balance blocks leaving).
5. Confirm single-currency-per-space for MVP with FX snapshot for foreign-currency entry.
6. Confirm Supabase as backend and target of responsive web PWA (no native app in v1).
