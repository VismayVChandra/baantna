# 03 — Financial Engine: Ledger, Splitting, Settlements, Accounting

This document is the mathematical contract. The TypeScript preview engine and the Postgres RPCs must
both implement exactly this; the SQL implementation is authoritative.

## 1. Non-negotiable principles

1. **Integer minor units only.** All amounts are `BIGINT` paise (₹1 = 100 paise). No `float`, no
   `double`, no `Number` arithmetic on money in TypeScript (use `bigint`; only convert to `number`
   for display after formatting). Percentages are integer basis points (1% = 100 bp).
2. **Every journal balances to zero.** For each `journal_entries` row, `SUM(postings) = 0`. No
   exceptions. This is checked inside every RPC and by a deferred constraint trigger.
3. **Balances are sums of postings.** No balance is ever stored, passed in by a client, or adjusted
   directly. A "correction" is always a new journal, never an update.
4. **Conservation of paise.** In every split, `Σ shares = total` exactly. In every settlement plan,
   `Σ transfers = Σ debts = Σ credits`. In every space, `Σ member balances = 0` at all times.
5. **The client proposes, the server computes and commits.** Requests carry raw inputs (participants,
   rules, items, charges, payers). Shares, balances and plans are computed server-side. The TS engine
   exists for instant previews and is covered by cross-language test vectors.
6. **Server transactions serialise per space.** Every RPC that changes a space's financial state takes
   a transaction-scoped advisory lock on the space id before validating balances, so confirmations,
   edits and settlements cannot interleave.

---

## 2. Chart of accounts

Accounts live in `ledger_accounts`, keyed by `(user_id, kind, currency, space_id, ref_id)`.
Every user has their own accounts; a shared space does not own accounts — it scopes each member's
receivable/payable accounts.

| Kind | Class | Scope (space_id / ref_id) | Meaning | Normal sign in raw postings |
|---|---|---|---|---|
| `wallet` | asset | — | Spendable money the user has recorded | positive |
| `goal` | asset | `ref_id = goal.id` | Money earmarked for a savings goal | positive |
| `receivable` | asset | `space_id = space`, `ref_id = space.id` | Others owe this user in this space | positive |
| `payable` | liability | `space_id = space`, `ref_id = space.id` | This user owes others in this space | negative |
| `expense` | expense | `ref_id = category.id` | Consumption (personal or share of shared) | positive |
| `income` | income | `ref_id = category.id` | Income received | negative |
| `external` | equity | — | Balancing account for opening balances | negative |

**Member net position in a space** = `balance(receivable) + balance(payable)`. Positive → should
receive. Negative → owes. `Σ positions over the space = 0` because every shared journal's receivable and
payable postings sum to zero (the payer's wallet/expense legs belong to the payer's personal books).

**Wallet rule:** expenses (personal or shared, and being a participant) may push the recorded wallet
negative — reality is not blocked by bookkeeping (e.g. a user who never recorded their cash still pays
for lunch). *Transfers* into goals are blocked if the wallet would go negative (you cannot save money
the app has never seen). Withdrawal from a goal is always allowed up to its saved balance.

---

## 3. Posting recipes

All values are signed paise; **debit-positive** convention. Each row's postings sum to zero.

| Event | Journal kind | Postings |
|---|---|---|
| Opening balance ₹A | `opening_balance` | `wallet` +A · `external` −A |
| Personal income ₹A (category c) | `personal_income` | `wallet` +A · `income(c)` −A |
| Personal expense ₹A (category c) | `personal_expense` | `wallet` −A · `expense(c)` +A |
| Refund ₹R of personal expense (category c) | `personal_refund` | `wallet` +R · `expense(c)` −R |
| Goal contribution ₹A (goal g) | `goal_contribution` | `wallet` −A · `goal(g)` +A |
| Goal withdrawal ₹A | `goal_withdrawal` | `wallet` +A · `goal(g)` −A |
| **Shared expense** total T, payer p paid P_p, participant u share S_u (category c, space s) | `shared_expense` | For each payer p: `wallet(p)` −P_p, `receivable(p,s)` +P_p. For each participant u: `expense(u,c)` +S_u, `payable(u,s)` −S_u. |
| **Void / edit-reversal** of journal J | `shared_expense` with `reverses_journal_id = J` | Every posting of J with amount negated. Edit then posts a fresh `shared_expense` journal. |
| **Settlement confirmed** amount X, from u to v, space s | `settlement` | `payable(u,s)` +X · `wallet(u)` −X · `receivable(v,s)` −X · `wallet(v)` +X |
| **Settlement reversed** | `settlement` with `reverses_journal_id` | Every posting of the confirmed settlement journal negated |

Key properties that fall out automatically:

- A payer's own share is **not** special-cased: the payer gets `receivable +P` and also
  `payable −S_p` and `expense +S_p`. Net position = `P − S_p`.
- A payer who is not a participant still gets `receivable +P` and no expense/payable.
- A settlement moves only wallet and receivable/payable. **No income or expense account is touched**,
  so repayments can never appear as income and settlements can never appear as expenses.
- A goal contribution moves only wallet and goal. **No expense account is touched**, so saving is
  never spending.
- Deleting a voided expense is impossible (journal immutable); the reversal is visible in history.

### Worked check against the prompt's example (₹400 lunch, four friends, Vismay pays)

Postings: `wallet(V) −40000`; `receivable(V) +40000`; for each of V, A, B, C:
`expense(u, food) +10000`, `payable(u) −10000`. Sum = 0.

| Member | receivable | payable | Expense (own consumption) | Net position | Wallet |
|---|---|---|---|---|---|
| Vismay | +40000 | −10000 | 10000 | **+30000 (₹300 to receive)** | −40000 |
| Friend A | 0 | −10000 | 10000 | **−10000 (₹100 owed)** | 0 |
| Friend B | 0 | −10000 | 10000 | −10000 | 0 |
| Friend C | 0 | −10000 | 10000 | −10000 | 0 |

Vismay's My Money view: personal consumption +₹100, net receivable +₹300 (shown as "owed by friends
₹300", "you owe ₹0"). Not ₹400 expense and not ₹300 income.

---

## 4. My Money accounting (what each dashboard number means)

All derived from accounts via `SUM(ledger_postings.amount_paise)` with `security_invoker` views. Let
`bal(acc)` be the account balance.

| Dashboard figure | Formula | Notes |
|---|---|---|
| **Available balance** | `bal(wallet, primary currency)` | Money recorded as spendable. Can be negative if the user paid for things without recording income. |
| **Saved in goals** | `Σ bal(goal accounts, active goals)` | Still the user's money, just earmarked. |
| **Money in hand (total)** | available + saved in goals | Shown separately from receivables. |
| **Income this month** | `−Σ bal(income accounts)` over postings with `journal.occurred_at` in month | Only `personal_income` journals hit income accounts. Settlements/refunds never do. |
| **Personal consumption this month** | `Σ bal(expense accounts)` over postings in month | Includes own share of shared expenses. Refunds reduce it. |
| **Owed by friends (receivables)** | `Σ over spaces max(0, space_net(user))` | Net per space, not gross account balance, so being both payer and participant nets correctly. |
| **Owed to friends (payables)** | `Σ over spaces max(0, −space_net(user))` | Pending settlements excluded until confirmed. |
| **Net worth inside the app** | available + saved + receivables − payables | Identity: equals opening + income − consumption (for the same currency) when all movements are recorded. Useful reconciliation invariant. |

"Owed by friends" is computed **per space** then clamped, because a member can be a net creditor in
one space and a net debtor in another; we do not pretend they can net across unrelated groups.

### Full worked sequence (Vismay)

1. Parents send allowance ₹5,000 → `wallet +500000`, `income(Allowance) −500000`.
   Dashboard: wallet ₹5,000; income ₹5,000; expense ₹0.
2. Vismay pays ₹400 lunch for four → wallet −40000, receivable +40000, expense +10000, payable −10000.
   Dashboard: wallet ₹4,600; income ₹5,000; consumption ₹100; owed by friends ₹300; owes ₹0.
3. Friend A settles ₹100 via UPI: recorded pending, then Vismay confirms.
   Postings: `payable(A) +10000`, `wallet(A) −10000`, `receivable(V) −10000`, `wallet(V) +10000`.
   Dashboard for Vismay: wallet ₹4,700; income still ₹5,000; consumption still ₹100; owed by friends
   ₹200 (B and C); owes ₹0. **No ₹300 or ₹100 income appears anywhere.**
4. Vismay redirects ₹500 to his "Headphones" goal.
   Postings: `wallet −50000`, `goal(headphones) +50000`.
   Dashboard: wallet ₹4,200; saved in goals ₹500; consumption still ₹100; income still ₹5,000.
5. Vismay buys chai ₹30 from the wallet. Postings: `wallet −3000`, `expense(food) +3000`.
   Wallet ₹4,170; consumption ₹130; identity: income 5,000 − consumption 130 = 4,870 = wallet 4,170 +
   goal 500 + net receivable 200. ✅
6. Edge case: Vismay's friend pays ₹90 for Vismay's dinner (Vismay is the only participant, friend is
   the only payer). Postings: friend `wallet −9000`, friend `receivable +9000`; Vismay `expense +9000`,
   Vismay `payable −9000`. Vismay's dashboard: consumption +₹90, "you owe friends" ₹90, wallet
   unchanged. Identity: 5,000 − 220 = 4,780 = wallet 4,170 + goal 500 + net receivable (200 − 90) = 110.
   ✅

### Space analytics definitions

| Metric | Definition |
|---|---|
| Total group expenditure | `SUM(expenses.amount_paise)` where `status='active'` (voided excluded) |
| Paid by member | `SUM(expense_payers.amount_paise)` over active expenses |
| Consumed by member | `SUM(expense_participants.share_paise)` over active expenses |
| Net balance | `space_member_balances.net_paise` (derived from postings) |
| Category split | active expenses grouped by `category` |
| Monthly spend | active expenses grouped by `date_trunc('month', occurred_at)` in profile timezone |
| Trip budget utilisation | `total_spent / trip_details.budget_paise` (if budget set); over-budget shown, never blocked |
| Cost per participant | `total_spent / count(distinct participants in active expenses)` — plus per-member consumed is shown separately; never "total ÷ all members" as truth |

---

## 5. Splitting engine

### 5.1 Input contract (server RPC `create_expense` / `update_expense`)

```
{
  space_id, title, description?, category, occurred_at?, payment_method,
  base_amount_paise,                   -- for non-itemized: the amount to split by split_method
  split_method,                        -- 'equal' | 'custom' | 'percentage' | 'shares' | 'itemized'
  split_config,                        -- method-specific participant inputs (see 5.3)
  items?: [{ name, amount_paise, participant_ids[], rule? }],   -- required iff itemized
  charges?: [{ kind, label?, amount_paise (signed, discount negative), allocation, allocation_config? }],
  payers: [{ user_id, amount_paise }],
  original_currency?, original_amount_paise?, fx_rate?,   -- optional FX snapshot
  idempotency_key, expected_version?   -- expected_version only for update
}
```

Participant set = the union of users in `split_config` / `items[].participant_ids`. Payers are an
independent selection. Server resolves final `amount_paise`, shares and postings; **the client never
sends final shares**.

### 5.2 The allocation primitive (largest-remainder / Hamilton)

For non-negative integer `total` and integer weights `w_i ≥ 0` with `Σ w_i > 0`, plus a deterministic
tie-break order (the participant order stored on the expense = sorted by `user_id` ascending; the
same order is used for preview and server):

```
S = Σ w_i
for each i:  base_i = floor(total * w_i / S)      # exact integer division
             rem_i  = (total * w_i) mod S          # 0 ≤ rem_i < S
leftover = total − Σ base_i                        # 0 ≤ leftover < number of i with w_i > 0
rank participants with w_i > 0 by (rem_i desc, order asc)
add 1 to base_i for the first `leftover` ranked participants
return base[]                                      # Σ base_i == total guaranteed
```

- For signed totals (discount charges), allocate the absolute value and negate each result.
- `total * w_i` is computed in `NUMERIC` (SQL) / `BigInt` (TS) — never in floating point. Even at the
  amount cap (₹100 crore = 10^11 paise) times a weight of 10^6, the product stays far below `NUMERIC`
  limits.
- **Equal split** is the primitive with `w_i = 1` for every selected participant.
- Example: ₹100 among 3 participants, order A < B < C → 10000 × 1 / 3: base 3333, rem 1 each;
  leftover 1 → A gets +1 → **3334, 3333, 3333**. Example: ₹400 among 4 → 10000 each.
- Example: ₹70 among 3 (V, A, B; order by user id V < A < B for this illustration) → base 2333 each,
  rem 1 each, leftover 1 → V 2334, A 2333, B 2333. If V paid all ₹70 and participates: V net =
  7000 − 2334 = 4666 receivable; A −2333; B −2333. Σ = 0.

### 5.3 Method rules

Let `P` be the participant list and `B = base_amount_paise`.

| Method | Input in `split_config` | Validation | Base share for each u |
|---|---|---|---|
| `equal` | `{ participants: [ids] }` (non-empty) | every id distinct, active/historical member of the space, no zeros | `allocate(B, [1…], order)` |
| `custom` | `{ shares: {user_id: amount_paise} }` | each amount ≥ 0; Σ amount == B; at least two entries unless single-participant expense; zero amounts filtered out (not added as postings) | the given amounts (exact, no rounding) |
| `percentage` | `{ percentages_bp: {user_id: bp} }` | each bp ≥ 0 integer; Σ bp == 10000; no duplicate users | `allocate(B, weights=bp, order)` |
| `shares` | `{ weights: {user_id: int} }` | each weight integer ≥ 0; Σ weights > 0; at least one > 0 | `allocate(B, weights, order)` |
| `itemized` | `items[]` each with `participant_ids[]`; no top-level split_config | at least 1 item; each item amount ≥ 0; Σ item amounts == B; each item has ≥ 1 participant; per-item rule defaults to `equal` (P1: custom/percentage/shares per item using the same primitive) | sum of the item allocations the member participates in |

Notes:

- "Unequal split" and "exact amount split" are the same thing → **`custom`**.
- A single-participant expense is allowed (e.g. personal shopping inside a trip): that member carries
  the whole share. It still posts through the shared ledger (payer may be someone else).
- Zero-share participants are dropped from postings but may remain on the expense for audit? **Decision:**
  drop them from `expense_participants` entirely when their final share is 0 — simpler invariants
  (every participant owes > 0), and the UI simply shows who is included.

### 5.4 Charges (fees, tax, tip, service, discount)

Total `T = B + Σ charges.amount_paise` (discounts are negative). Computed after base shares
`base_u` (for itemized, `base_u` = member's item subtotal).

| Allocation | Weights | Rule |
|---|---|---|
| `equal` | 1 for every participant | `allocate(charge, [1…], order)` |
| `proportional` | `base_u` for each participant | if Σ base_u == 0 → fall back to equal; otherwise `allocate(abs(charge), base_u, order)` then re-apply sign |
| `exact` | — | `allocation_config` supplies explicit signed amounts per user, Σ == charge amount; zero entries allowed/ignored |

Final share `S_u = base_u + Σ_charges charge_u`. Validation after charges:

- `T > 0` and `T ≤ 100_000_000_000` paise cap.
- Every `S_u ≥ 0` (a discount cannot make someone's net share negative; reject with a clear message
  if it does).
- `Σ S_u == T` exactly (assertion).
- `B ≥ 0`; if there are no charges `T == B > 0`.
- Charges sum to `T − B`; discounts may not exceed `B + positive charges`.

Default charge allocation in the UI: **proportional to base share** (for equal splits that is equal;
for itemized it is proportional to what each person ordered; for percentage/shares it follows their
weighting). This is also the fair default for tax and discounts. User can switch to equal or exact.

Receipt example (itemized, from prompt): Pizza ₹300 all four → 7500 each; Cold coffee ₹120 V & A →
6000 each; Fries ₹80 B & C → 4000 each. Item subtotal: V 13500, A 13500, B 11500, C 11500
(Σ 50000). Add 5% tax ₹25 (2500 paise, proportional): 2500 × 13500 / 50000 = 675 exactly (V, A);
2500 × 11500 / 50000 = 575 exactly (B, C); Σ 2500. Final: V 14175, A 14175, B 12075, C 12075;
Σ 52500 = total (₹525.00). Every receipt row sums exactly. (When weights do not divide evenly, the
largest-remainder step assigns the leftover paise in user-id order.)

### 5.5 Payers and multiple payers

- `payers[]` non-empty; each `amount_paise > 0`; Σ payers = `T` exactly; distinct users.
- Payers need not be participants. Payers must be members of the space with an active membership or
  historical membership (editing only).
- Balance effect for a member u: `+ paid_u − S_u`. Example: bill ₹800, V pays ₹500, A pays ₹300, four
  equal participants (₹200 each): V +300, A +100, B −200, C −200. Σ = 0. Recommended plan:
  B → V ₹200; C → V ₹100; C → A ₹100.

### 5.6 FX snapshot (international trips, P1)

- `amount_paise` is always in the space currency and is what the ledger splits.
- User may enter `original_currency` (≠ space currency), `original_amount_paise` (minor units of that
  currency, 2-decimal currencies only in v1) and `fx_rate` = space-currency units per 1 original unit
  (e.g. 1 EUR = ₹100.25 → `100.25`).
- Server computes `amount_paise = round_half_up(original_amount_paise * fx_rate)` (one rounding, half
  up; in SQL `round(numeric)`, in TS BigInt rational arithmetic on the 8-decimal rate). The rounded
  space-currency amount is displayed alongside the original ("€40.00 ≈ ₹4,010.00 @ 100.25").
- No FX gains/losses, no revaluation, no cross-currency settlement in v1. Changing the space currency
  after the first non-void expense is blocked; before that it is allowed only if no ledger journal for
  the space exists.

### 5.7 Validation summary (server)

1. Caller is an active member of the space; space is active (not archived).
2. Input types are already integer paise (Postgres types guarantee it); lengths and enum values hold.
3. Participants and payers are distinct where required and are members (active, or historical for
   editing an existing expense's existing users).
4. Method-specific rules from the tables above.
5. Computed `T`, shares, and payers balance exactly (assertions raise on failure).
6. Idempotency key: if an expense in this space already has this key, return that expense (200, same
   id) instead of creating a second one.
7. Advisory lock on `space_id` taken first; all reads/inserts happen inside the same transaction.
8. If `original_currency` is present, rate/cross-check as in 5.6.

---

## 6. Settlement engine

### 6.1 Recommended plan (minimise transfers)

Input: `space_member_balances` for the space, excluding zeros. Let creditors = members with balance
> 0, debtors = members with balance < 0.

```
recommend(balances):
  creditors ← [{u, amt: b} | b > 0]  sorted by (amt desc, u asc)
  debtors   ← [{u, amt: -b} | b < 0] sorted by (amt desc, u asc)
  plan ← []
  while creditors ≠ ∅ and debtors ≠ ∅:
     # 1) Prefer an exact-amount match (closes two members in one transfer)
     if ∃ (c ∈ creditors, d ∈ debtors) with c.amt == d.amt:
         pick the first such pair by (c.amt desc, c.u asc, d.u asc)
     else:
         c ← creditors[0]; d ← debtors[0]          # largest creditor, largest debtor
     x ← min(c.amt, d.amt)
     plan.append(transfer(from = d.u, to = c.u, amount = x))
     c.amt -= x; d.amt -= x
     drop entries whose amt == 0; re-establish the sort order
  return plan
```

Guarantees: terminates; every step zeroes at least one member → **at most n − 1 transfers**; exact-match
steps zero two members; Σ transfer amounts is conserved and matches both sides; every transfer is from
a net debtor to a net creditor. Determinism: the same balances always produce the same plan.

Optimality caveat: finding the true minimum number of transfers is NP-hard. Greedy with exact-match is
excellent in practice (usually equal to optimal for small groups). Optional P2 improvement: exact DP
over subsets for n ≤ 16 (`dp[mask]` = max number of disjoint zero-sum groups using O(n·2^n) time),
which yields `n − k` transfers. Do not build this for MVP; the API returns a plan either way.

Example from the prompt: V +450, A −200, B −150, C −100 → A→V 200, B→V 150, C→V 100 (3 = n−1).
Example: V +300, A −100, B −100, C −100 → any order, 3 transfers. Example with exact match: creditors
V 100, A 200; debtors B 300 → B→A 200, B→V 100 (2). Example: creditors V 500, A 450; debtors B 600,
C 350: largest V 500/B 600 → B→V 500; A 450/C 350 → C→A 350; B 100 → A 100 (3 transfers; exact-match
check would have picked A 450? no exact equal; same result).

### 6.2 Pending settlements and balances

- A `settlements` row with status `pending` is only a claim ("u says they paid v"). **It creates no
  journal and does not change any balance.**
- The balances screen shows every member's confirmed net position plus a note of pending claims
  ("₹40 from Rohan awaiting your confirmation"; "₹60 you said you paid, awaiting confirmation").
- The recommended plan is computed from confirmed balances only. A pending claim from a debtor does
  not reduce their suggested amount; the UI annotates the debtor's suggested payment with their
  pending amount so users don't double-pay.
- On confirmation, the ledger is updated and all numbers change immediately (realtime refresh).

Definitions for validations inside a space:

```
net(u)          = SUM(postings on receivable(u,s) and payable(u,s))
pendingOut(u)   = SUM(pending settlements in s where from_user = u)
pendingIn(u)    = SUM(pending settlements in s where to_user = u)
```

### 6.3 State machine

```
                 confirm (to_user)              reverse (to_user, ≤7 days, reason)
  pending ───────────────────────► confirmed ────────────────────────────────► reversed
     │  │                              ▲
     │  │ dispute (to_user)            │ confirm (to_user, later)
     │  └──────────────► disputed ─────┘
     │                       │
     │ cancel (from_user)    │ cancel (from_user)
     ▼                       ▼
  cancelled ◄───────────────┘
```

Rules (all enforced in RPCs after taking the space advisory lock and `SELECT … FOR UPDATE` on the
settlement):

| Action | Allowed actor | From status | Conditions | Ledger effect | Notification to |
|---|---|---|---|---|---|
| Record | `from_user` | — | active space, both users active members (`to_user` may be historical? no — both active), `from ≠ to`, amount > 0, `net(from) < 0`, `net(to) > 0`, amount ≤ `min(−net(from) − pendingOut(from), net(to) − pendingIn(to))`, method/note valid, idempotency key | none | `to_user`: "X says they paid you ₹A" |
| Confirm | `to_user` | `pending`, `disputed` | re-check amount ≤ `min(−net(from), net(to))` at confirm time | posts `settlement` journal; status → confirmed; `journal_id` | `from_user`: confirmed |
| Dispute | `to_user` | `pending` | comment optional | none | `from_user`: disputed |
| Cancel | `from_user` | `pending`, `disputed` | — | none | `to_user`: cancelled |
| Reverse | `to_user` (who confirmed) | `confirmed`, within 7 days of `confirmed_at` | reason required | posts exact negation of settlement journal; status → reversed; `reversal_journal_id` | `from_user` |

Only `to_user` can confirm/dispute/reverse; the payer can only cancel. An owner/admin cannot confirm on
someone else's behalf. IDs are always checked against `auth.uid()` server-side — the client never sends
"acting as".

### 6.4 Partial and full repayments

- Partial: any amount within the bounds above. Example: B owes V ₹200 and records ₹50 via UPI. Pending:
  balances still show B −200, V +200. V confirms → B −150, V +150. Another settlement of ₹150 clears.
- Full: same flow with the full amount; after confirmation both positions become 0 (or move toward 0
  when cross-debts exist).
- Overpayment is impossible through confirmation: the re-check rejects amounts above what the payer
  currently owes (or the payee is currently owed) with a clear error, leaving the settlement pending
  so it can be disputed/cancelled.

### 6.5 Duplicate / repeated submissions

- `idempotency_key` unique per space: retries return the existing settlement.
- Soft guard at record time: if an open (`pending`/`disputed`) settlement exists with same from, to
  and exact amount, RPC returns a specific error (`duplicate_pending_settlement`) with its id so the
  UI can say "You already recorded this; it's awaiting confirmation."
- Confirmation is idempotent for the same caller: confirming an already-confirmed settlement returns
  the existing confirmed row (no second journal); a different actor gets an authorisation error.

---

## 7. Edits, voids, refunds, restores (append-only correctness)

### 7.1 Edit (`update_expense`)

1. Lock space (advisory), load expense `FOR UPDATE`, verify `expected_version = expenses.version`
   (otherwise `version_conflict`).
2. Authorise: expense `created_by` (if still an active member) or an active space owner/admin. Space
   must be active.
3. Recompute the new split exactly like `create_expense` (section 5).
4. Insert reversal journal: copy every posting of `expenses.current_journal_id` with negated amount,
   `reverses_journal_id = current_journal_id`, same `space_id`, actor = caller.
5. Insert new `shared_expense` journal with the new postings.
6. Replace `expense_payers`, `expense_participants`, `expense_items` (+ item participants),
   `expense_charges` with new values; update the expense fields, `version += 1`,
   `current_journal_id = new journal`. (Child rows are business state, not financial history; the
   ledger + audit log are the history.)
7. Audit log: `before` / `after` snapshots + journal ids. Notifications to participants whose share,
   inclusion, or total changed.
8. If the expense had linked confirmed settlements, the UI must have shown a warning before calling;
   the RPC returns the unchanged facts and does not touch settlements.

### 7.2 Void (`void_expense`)

Authorise as edit; insert the reversal journal only; set `status='voided'`, `voided_at`, `voided_by`,
`void_reason`, `version += 1`; keep child rows and `current_journal_id` pointing at the last active
journal (so a future restore can copy it). Audit + notify affected members. Voiding is allowed even if
settlements exist; balances simply recalculate (someone may become a creditor). No confirmed settlement
is silently modified.

### 7.3 Restore (P1)

`restore_expense`: status voided → active; posts a fresh copy of the last active journal as a new
journal; `version += 1`; audit; notifications. Version stays monotonic across void/restore.

### 7.4 Refund shortcut (P1)

`refund_expense(expense_id, refund_amount_paise, reason)`: full refund = void semantics? No — a refund
is not a void; it reduces the effective expense and returns money to the original payers. It is
implemented as a pro-rata reduction:

- Compute each payer's refund portion = `allocate(R, payer_amounts, order)`.
- Compute each participant's share reduction = `allocate(R, participant_shares, order)` (weights =
  current shares), never reducing a share below zero (R ≤ total).
- Post a journal: for each payer `wallet(p) +refund_p`, `receivable(p,s) −refund_p`; for each
  participant `expense(u,c) −reduction_u`, `payable(u,s) +reduction_u`. (This is the exact negation of
  the refunded fraction of the bill.)
- Update `amount_paise −= R`, `base_amount_paise −= R` (if itemized, create a dedicated refund record
  in P1 rather than rewriting items; simplest UX: full refund = edit to the remaining amount), bump
  version, audit with reason.
- Simpler MVP alternative: editing the total downward achieves the same numbers; the refund shortcut
  only adds a nicer audit trail. Ship edit first.

### 7.5 Personal transactions, goal contributions

- Edit personal transaction: reverse current journal, post new journal, update row, bump audit.
  Delete: reverse current journal, stamp `deleted_at`; list queries filter `deleted_at is null`.
- Goal contribution/withdrawal rows are one-to-one with journals and immutable; a withdrawal is a new
  journal + history row, not an edit. A goal with saved balance > 0 cannot be hard-deleted; archive or
  withdraw first.
- Wishlist/spending decisions: status fields updated in place (non-financial), every change audited;
  only actual goal contributions post journals.
- Spending decision redirect: single RPC posts the goal contribution journal (wallet → goal) and
  inserts `spending_decisions` + `goal_contributions` linked to each other, atomically. If the wallet
  check fails, nothing is recorded (the user can still choose "skip" or add income first).

---

## 8. Concurrency, idempotency, offline

- **Per-space lock:** `PERFORM pg_advisory_xact_lock(hashtextextended(space_id::text, 0));` at the top
  of every space-financial RPC (expense create/update/void/restore, settlement record/confirm/dispute/
  cancel/reverse, member leave/remove, space archive/currency change, invitation join if it affects
  membership). This serialises validation + posting per space while allowing different spaces to run
  in parallel. Personal-finance RPCs lock `hashtextextended(user_id::text || ':personal', 0)`.
- **Idempotency keys:** generated client-side per user action (UUID v4 string, length ≥ 8), unique
  partial indexes in `journal_entries`, `expenses`, `settlements`, `personal_transactions`. On
  duplicate key, RPC returns the already-created entity (no error) after checking the same actor/space.
- **Optimistic versioning:** `update_expense` takes `expected_version`; mismatch → `version_conflict`.
- **Double-submit on flaky network:** retry with same key returns the same result; UI disables the
  button while in flight. Offline queue (P1) replays creates only, in order, with their keys.
- **Realtime is not used for math.** It only invalidates queries; the refetched server view is truth.
- **Deferred constraints** make the DB the last line of defence: even a buggy RPC cannot commit an
  unbalanced journal or an expense whose shares don't sum to its amount.

---

## 9. Invariants and reconciliation (test + production checks)

Run these as automated tests after every mutation in the test suite, and as a scheduled production
health check that alerts (never auto-fixes):

1. **Journal balance:** no journal has `SUM(amount_paise) <> 0`.
2. **Expense balance:** every active expense has `SUM(payers) = amount = SUM(participants.share)`;
   itemized `SUM(items) = base_amount`; `base + SUM(charges) = amount`.
3. **Space zero-sum:** for every space, `SUM(space_member_balances.net_paise) = 0`.
4. **No orphan payables/receivables:** every receivable/payable account with non-zero balance belongs
   to a member row for that space (active or historical).
5. **Reversals are exact:** for each journal with `reverses_journal_id = J`, the multiset of its
   postings is exactly the negation of J's postings.
6. **Settlement integrity:** confirmed settlements have a journal of kind `settlement` with exactly the
   four postings of section 3; no expense/income account appears in any settlement journal.
7. **Personal identity (per user, per currency):** `wallet + Σ goals + net receivable = opening +
   income − consumption` (receivables/payables netted per space), when there are no failed/partial
   operations.
8. **No income from settlements:** no posting with `journal.kind = 'settlement'` touches an `income`
   or `expense` account.
9. **No expense from goals:** no posting with `journal.kind in ('goal_contribution','goal_withdrawal')`
   touches an `expense` account.
10. **Wallet non-negative for transfers:** a goal contribution journal never leaves the wallet below
    zero at the time it was posted (checked in RPC; historical check optional since later expenses may
    push the wallet negative legitimately).
