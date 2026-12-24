# 01 — Product: Vision, Brand, Features, Gaps, MVP

## 1. Refined product vision

**Baantna is a financial companion for people who share life and money.**

Students and young adults live in a web of small, shared obligations: a friend pays for lunch, someone
books the cab, the hostel electrician is paid in cash, the Goa trip has one big pool and a dozen side
expenses. Existing tools split the problem: expense splitters ignore your own wallet, personal finance
apps ignore your friends, and nobody helps you *not* buy the thing you will regret.

Baantna closes that loop in one product:

> **Manage your money. Share your expenses. Spend with purpose.**

### What makes it different (and must stay true)

| Common product | Baantna's stance |
|---|---|
| Splitwise-style "who owes whom" | Every shared rupee is split into *my consumption* (an expense I incurred) and *recoverable / payable* (a balance), so personal spending is always accurate. |
| Budgeting apps that shame you | Behavioral features are opt-in, warm and non-judgmental. We never call skipped spending "savings". |
| Group tools that only work for groups | Each module works alone. A user with no friends on the app still gets a useful personal wallet and goal tracker. |
| Accountants' spreadsheets | The expense entry feels like sending a message; the feed looks like a shared story of the friendship, not an invoice ledger. |

### Users and core jobs

| Persona | Job to be done | Primary module |
|---|---|---|
| College student (primary) | "How much do I actually have left this month, and who owes me for lunch?" | My Money + Shared Spaces |
| Friend group treasurer | "Record the bill in 10 seconds and tell everyone what they owe." | Shared Spaces |
| Trip organiser | "Did we stay under budget, who paid for what, and who skipped the water sports?" | Shared Spaces (trip) + Insights |
| Goal-oriented saver | "I want the headphones in 3 months — help me redirect impulses into that goal." | Goals |
| Later: public user | Same, at scale, with privacy and reliability they trust. | All |

### Success signals (for later measurement)

- Time from opening "add expense" to saved expense (target median < 15s; fast path < 10s).
- Share of expenses that use non-default participants (proves per-expense fairness is used).
- Settlements confirmed within 7 days (proves the settle flow closes loops).
- Goal contributions sourced from Spend With Purpose (proves the differentiating loop).
- Zero balance mismatches in reconciliation tests and production invariants.

### Module independence and interconnection

```
                    ┌─────────────── auth.users / profiles ───────────────┐
                    │        (one account, one wallet currency)            │
                    ▼                        ▼                           ▼
             MY MONEY                  SHARED SPACES                   GOALS
   personal_transactions          spaces, expenses,            savings_goals, wishlist,
   wallet + categories            settlements, trip             decisions, challenges
             │                        │                              │
             └────────── shared double-entry ledger ─────────────────┘
```

- **My Money** reads the ledger: wallet balance (asset), income, personal expense accounts
  (including your share of shared bills), receivables and payables from Shared Spaces, and goal
  balances.
- **Shared Spaces** writes to the ledger: each expense posts receivables for payers, payables and
  personal consumption for participants; settlements transfer wallet ↔ receivable/payable.
- **Goals** moves money between the wallet asset and restricted goal assets; Spend With Purpose can
  create a goal contribution and an optional personal transaction, never an expense.
- A user can ignore any module. No module silently creates data in another except the ledger links
  described (e.g. a shared lunch contributing your ₹100 share to My Money analytics).

---

## 2. Brand: name and direction

**Chosen name: Baantna** — /baant-naa/ — "to divide, to share, to distribute" (domain `baantna.com` chosen, purchase pending).
Short, Indian-rooted, easy to type, describes the core act (sharing a bill), and flexes to savings
("share with your future self"). Verify trademark/domain availability before committing.

Alternatives if Baantna is taken:

| Name | Meaning / feel | Best if |
|---|---|---|
| **Gullak** | piggy bank; warm, saving-first | Goals become the hero |
| **Chukta** | "settled / paid off"; satisfying | Settlements become the hero |
| **Hisaab** | "account / reckoning"; familiar | You want a more classic financial tone |
| **Saath** | "together"; social-first | Shared Spaces becomes the hero |

Tagline (locked regardless of name): **Manage your money. Share your expenses. Spend with purpose.**

### Brand direction

- **Personality:** warm, candid, quietly confident. The friend who is good with money and never makes
  you feel bad about it. Not a bank, not a casino, not a "hustle" app.
- **Voice:** plain language, short sentences, rupee amounts written like people say them
  ("₹400 split 4 ways → ₹100 each"). Errors explain the fix, never blame.
- **Visual world:** "paper & ink meets UPI". Soft off-white paper surfaces, deep ink-navy text, a
  saffron/marigold primary accent and a mint secondary for "money in / settled". Expense cards are
  styled like shareable *tickets/receipts* with subtle perforation and a category glyph. Friendly
  flat illustrations of chai cups, auto-rickshaws, hostel rooms, mountains and piggy banks.
- **Logo idea:** a circle split into three unequal pieces that recombine into a "b" / coin. Wordmark
  in a characterful grotesque.
- **Avoid:** stock photos of handshakes, dollar signs, neon "crypto" gradients, red-in-your-face
  debt shaming, generic purple SaaS gradient.

(Full design tokens and UI direction: `05-frontend-ux.md`.)

---

## 3. Complete feature breakdown

Legend: **P0** = MVP launch blocker · **P1** = fast-follow (Phase 3b+) · **P2** = later (Phase 7+).

### 3.1 Accounts, auth and profile (P0 unless noted)

- Email + password registration with email verification, login, logout, password reset (Supabase Auth).
- Auto-created `profiles` row; edit display name, avatar (upload/remove), timezone, default currency
  (INR default; list of supported currencies), theme (light/dark/system).
- Account settings: change password, notification preferences per category, sign out of all devices (P1),
  delete account request (P2; see data-retention policy).
- One account across all modules; joining any number of spaces uses the same identity.
- Onboarding: first run asks name + monthly starting balance? No — keep optional: "Add money you
  currently have" is an optional prompt that creates an opening wallet balance. Never block the app on it.

### 3.2 Shared Spaces (P0)

- Create space: name, type (friends, trip, outing, hostel, project, custom), description, cover image,
  currency (defaults to profile currency, locked after first expense).
- Membership: invite via short code (8-char code like `7K3P9QMX`) or shareable link
  (`/join/<token>`), expiry (default 7 days), optional max uses, revoke; join by code/link; view
  members; owner can promote admins, transfer ownership, remove members; members can leave.
- Space list with balances/cover; archive space (read-only) and unarchive; owner-only delete allowed
  only when no expenses/settlements exist (otherwise archive). Guard: no leaving/removal with a
  non-zero balance unless explicitly forced-archived by owner with audit (recommended rule).
- Late joiners never inherit historical expenses. Leaving preserves history.

### 3.3 Expense entry and splitting engine

- Form fields: title, category, amount, date & time (defaults now; backdating allowed), payment method
  (UPI, cash, card, bank transfer, other), payer(s), participants, split method, optional note,
  optional receipt photo. Category/method defaults from the space's most-used.
- Fast path: current user as payer, all active members as participants, equal split, amount + title
  required only. Save in one action. (P0)
- Split methods:
  - Equal among selected participants (P0)
  - Custom amounts = "exact amount" = "unequal" (P0, one mode)
  - Percentage (basis points; must total 100%) (P0)
  - Shares / weights (e.g. 2:1:1) (P0)
  - Itemized: line items, each assigned to a subset of participants (P1)
  - Multiple payers: several members paid parts of one bill (P0 schema + engine; P1 UI polish or P0 if cheap)
  - Additional charges: delivery, tax, tip, service charge, discount; allocated equally, proportionally
    to item subtotals, or custom (P1)
- Live breakdown preview before saving: each participant's share, each payer's outlay, who owes whom
  resulting from this expense. Server recomputes authoritatively.
- Receipt photo: camera/gallery upload, client-side resize, 5 MB limit, private bucket, signed URLs (P1 UI; schema P0).
- Duplicate protection: client idempotency key; soft warning if same space has an active expense with
  same amount+payer+title within 24h (requires explicit "add anyway").

### 3.4 Expense lifecycle (P0/P1)

- View detail: full breakdown by payer/participant/item, receipt, comments, reactions, edit history.
- Edit (P0 for creator; admins P1): any field. On confirmed changes a reversal+repost occurs; UI warns
  if expense already involved settled money. Creator or space owner/admin may edit; others may comment,
  react, or flag. Void (soft-delete) with reason; audit trail. Restore voided expense = undo void
  (new journal) by creator/admin. (P1 for restore UI.)
- Refund: "Record refund" on an expense (full/partial) reduces the total pro-rata and credits original
  payers; represented as edit under the hood. (P1; MVP users can edit the amount.)
- Comments and emoji reactions (P0 comments minimal; reactions P1).
- Flag as incorrect with reason; appears in space "needs attention" for owners/admins; resolve/dismiss. (P1)
- Edit history view from audit log. (P1)

### 3.5 Activity feed and realtime (P0 feed, P1 reactions)

- Per-space chronological feed of ticket-style expense cards: recorder, title, total, payer(s),
  participant avatars, per-person share (expandable), method, date/time, settlement status if linked.
- Filter by category/member/date; search (P1). Infinite/paginated history.
- Realtime: new/updated expenses, settlements, comments appear without refresh (Supabase Realtime
  postgres_changes on RLS-protected tables; invalidate TanStack Query caches).
- Feed shows system events: settlement recorded, confirmed, disputed, member joined/left, expense edited/voided.

### 3.6 Balances, settlements and insights for spaces

- Per-member net balance (positive = receives, negative = owes), computed only from ledger postings.
- "Settle up" recommendation: minimal-transfer plan (greedy with exact-match priority). Display as
  recommended transfers; each can be turned into a settlement with one tap. (P0)
- Settlements: full or partial; methods UPI/cash/card/bank transfer/other; note/UPI reference optional;
  `pending` until counterparty confirms; confirm/dispute; debtor can cancel while pending; history with
  statuses; disputed requires resolution flow (creditor can still confirm later or debtor cancel; both
  can add a comment). Pending amounts shown on balances screen and excluded from confirmed balances.
  (P0)
- Space analytics: total expenditure, by member paid / consumed, category breakdown, monthly trend,
  recent expenses, settlement history. (P1; basic totals P0)
- CSV export of expenses/settlements for a space. (P1)

### 3.7 Trip management (P1, reuses spaces)

- Creation: name, destination, start/end dates, cover, budget, currency, description, members via
  invite (same space invite mechanism). `spaces.type = 'trip'`.
- Trip dashboard: name/destination/dates, member avatars, total spent, budget utilisation bar,
  per-member contributions and shares, outstanding balances, category split, recent activity, timeline.
- Trip expense specifics: all engine features; per-expense participant selection; personal purchases
  are simply expenses with a single participant; categories include transport/accommodation/food/
  activities/shopping; receipts; optional FX entry (original currency + rate snapshot).
- Final settlement plan, trip summary, exportable report (CSV/PDF print view). Archive with history
  intact. (P1, export/PDF P2)

### 3.8 My Money — personal finance (P0 basic, P1 full)

- Wallet/opening balance: user records money they have (opening) or income received; "available balance"
  = wallet asset balance.
- Income: allowance, stipend/salary, freelance, gifts, other — `personal_transactions.type='income'`.
- Personal expenses: Food, Transport, Shopping, Entertainment, Education, Rent/Hostel, Bills & Recharge,
  Health, Travel, Gifts, Subscriptions, Other — custom categories allowed; tags optional
  (necessary/planned/unplanned/impulse).
- Refund of a personal expense (P1).
- Dashboard: available balance, total received this month, personal consumption this month (incl. share
  of shared bills), receivables from friends, payables to friends, monthly spending trend, category
  breakdown, recent transactions. Crucially separates consumption from recoverables (see file 03).
- Transaction history with filters/search, edit/delete personal transactions (with audit; ledger reversal).
- Internal goal transfers never appear as expenses. Repayments from friends never appear as income.
- Spending insights: income vs expense, monthly category trends, planned vs unplanned, top categories. (P1)

### 3.9 Goals — savings, wishlist, behavioural finance

- Savings goals (P0 basic): name, target, optional deadline, cover, description; contribute/withdraw
  wallet→goal; progress bar; contribution history; milestones (25/50/75/100%); auto-complete at target;
  archive. Saved amount derived from goal ledger account.
- Spend With Purpose (P1, signature feature): from a goal or anywhere, enter an amount you're about to
  spend. Show four friendly options: (1) I'll spend it (optionally log as personal expense),
  (2) redirect full to a chosen goal, (3) redirect a custom portion, (4) skip without transferring.
  Record a `spending_decisions` row. Only actual contributions increase goal saved. Show before/after
  progress and ETA to goal; never shame. Skipping creates no ledger entries.
- Wishlist + cooling-off (P1): add item name, estimated price, image, priority, description, optional
  purchase deadline, cooling-off duration (default 24h, configurable 0–720h, or off). Status `waiting`
  until time passes, then `ready` + "Do you still want this?" prompt. Actions: I bought it (optional log
  as expense), wait a bit longer (postpone), move on (remove). Reminder notification at expiry (in-app;
  computed lazily + scheduled job).
- Spending psychology insights (P1/P2): planned vs unplanned share, impulse frequency, category mix,
  "potential savings from skipped purchases" vs "actually redirected into goals" shown separately and
  clearly labelled, monthly trends. Optional tagging, never forced.
- Financial challenges (P1/P2): opt-in templates (save ₹100 this week, two no-spend days, 7 days no
  unplanned shopping, ₹20/day to a goal), custom; progress via check-ins/ledger signals; gentle
  milestones; no money rankings, no public leaderboards. Abandon freely without penalty.

### 3.10 Notifications (P1; in-app P0 maybe minimal)

In-app notification centre + unread badge; per-category preferences. Events: new expense in a space,
you were made a participant, expense edited/voided/flagged, settlement recorded, settlement confirmed
or disputed, invitation received, trip updates, goal milestone reached, goal completed, wishlist
cooling-off ready, challenge progress/completion. Push notifications later (P2). Delivery must be
non-blocking to financial transactions (outbox pattern).

---

## 4. Missing real-world scenarios (and what I recommend)

These are gaps or ambiguities in the prompt that would cause bugs or security holes if left unaddressed.

### Membership & identity gaps

1. **Settlement after leaving / removing members.** If a member with outstanding balance could simply
   leave, the group can't settle with them and they lose visibility. → Block leave/removal while net
   balance in the space ≠ 0. Owner can remove only settled members. Rejoining restores visibility;
   historical membership rows preserve joins/leaves.
2. **Ownership transfer, last owner leaving, deleting a space.** → Explicit `transfer_ownership` RPC;
   owner must transfer before leaving; space deletion only when it has no expenses/settlements
   (otherwise archive). Owner-only.
3. **Member joins with the same email via different auth provider.** → One account per auth user; later
   add identity linking. Invitation acceptance requires matching/no email — code is bearer proof; keep
   codes revocable, expiring, rate-limited.
4. **Invitation link shared publicly.** → Expiry, optional use cap, revoke, code is high-entropy and
   rate-limited, join events audited. Do not put space financial data behind knowing a code: joining
   first requires login and creates membership (which the owner can remove while balance is zero).
5. **Account deletion with financial history.** → Do not hard-delete users with ledger history; mark
   profile as deleted/anonymised ("Deleted member") and remove personal data; auth user disabled.
   (Policy decision for you; MVP can defer account deletion UI.)
6. **Removed member's personal data & personal finance.** → Space data never exposes another user's
   My Money data. Receivable/payable postings are only visible as part of shared journals, never a
   member's wallet or personal transactions.

### Expense & split gaps

7. **Payer who is not a participant.** Someone pays for the table but doesn't eat. Allowed: payer gets
   full receivable, no expense/payable of their own. Engine supports it naturally.
8. **Payer not currently a member (left).** New expenses only allow current members; editing a
   historical expense keeps original payer/participants valid even if they have since left. → Engine
   validates against "member at time of expense or already referenced".
9. **Zero shares / zero participants / zero amount.** Disallow zero-amount expenses, zero-amount payers,
   and participants with zero share (uncheck them instead). Discounts can make a share zero; allow
   zero resulting shares, skip zero postings.
10. **Discount larger than the bill.** Final total must be > 0; reject if total ≤ 0 (a negative bill is a
    refund/income, not an expense).
11. **Rounding on ₹100 split 3 ways.** Largest-remainder deterministic tie-break (see file 03): the
    extra paise go to the earliest participants in a stable order, so the same expense previewed twice
    is identical. Tie-break order must never depend on hash-map iteration.
12. **Editing an expense after money has moved.** Balances are derived, so edits are always
    arithmetically safe, but can flip someone from creditor to debtor. → UI warning when the expense
    has linked/confirmed settlements: "This bill has already been partly settled; changing it will
    change what everyone owes." Audit log records change. Do not block.
13. **Editing an expense that included a member who has since left.** Allowed by creator/admin; the
    left member's ledger receives the reversal/new postings (they still see the space read-only for
    spaces they left? Decide: left members retain read-only access to spaces where they have non-zero
    balance or any history? Recommended: `space_members.status='left'` keeps SELECT access to that
    space's history, read-only, and they can still confirm pending settlements.) This is important;
    without it, a debtor who leaves can never confirm.
14. **Deleting an expense used in a settlement calculation.** Voiding is not blocked; balances
    recalculate; if someone overpaid they become a creditor of the space. Show a clear note in the
    void confirmation. No silent mutation of confirmed settlements.
15. **Refund paid to someone other than the original payer, or split refunds.** → MVP: edit expense
    (change payers/total). P1 "record refund" credits original payers pro-rata. Anything more exotic is
    an edit.
16. **Duplicate expense from retry or double-tap.** → idempotency key on expense creation; server
    returns the original expense for repeated key. Soft duplicate warning otherwise.
17. **"Exact amount" vs "unequal" split.** Identical. One UI mode, one engine rule.
18. **Item-level allocation of fees/discounts.** → Each charge needs its own allocation rule: equal over
    participants, proportional to item subtotal, or custom exact. Proportional to items is the sensible
    default for tax/discount. Unitemized charges on an itemized bill default to proportional to each
    participant's item subtotal, or equal if someone has zero items (document the rule clearly).
19. **Bill amount with GST-inclusive entry.** Users often type the final total. → Charges are an
    optional breakdown on top of a base amount; if the user types the final total they simply don't add
    tax. Never auto-add tax.
20. **Decimal / malformed amount input.** → Strict parser for 2-decimal money; reject "12.345",
    negatives, NaN, exponent notation, more than 10 digits. Server re-parses from integer paise only.

### Settlement gaps

21. **Paying a settlement to someone who is not your suggested creditor.** Balances are net per member;
    any payment from a debtor to a creditor reduces both balances correctly. Recommend default plan, but
    allow choosing any creditor where the payer currently owes net money.
22. **Overpayment / advance.** Someone pays more than they owe → their balance flips positive; not an
    error, but block recording a settlement greater than the payer's current net owed amount (per space)
    to avoid accidental typos.
23. **Cash settlement needs a second confirmation?** Both parties tap in the same room; the payer records
    the pending settlement and the receiver confirms. If the receiver is right there, two taps. Do not
    auto-confirm cash.
24. **Multiple pending settlements.** Allow, but warn if pending total from a payer exceeds what they
    owe; confirmation re-validates against current net owed.
25. **Dispute resolution forever.** A disputed settlement stays visible; debtor can cancel, creditor can
    still confirm later (after offline discussion), either can comment. No funds "held". If both agree
    it never happened → debtor cancels. Owner/admin cannot force-confirm someone's settlement.
26. **Settlement recorded in wrong direction.** UI always phrases "You paid Rohan ₹300 via UPI" and the
    counterparty sees "Rohan says they paid you ₹300". Pending state makes mistakes reversible.
27. **Partial settlement + suggestion drift.** Suggested plan is recomputed from confirmed balances and
    shown after excluding (or flagging) pending amounts. Example: A owes B ₹100, A records pending ₹40;
    suggested still says ₹100 until confirmed, with note "₹40 awaiting B's confirmation".
28. **"Confirmed" by the debtor.** Only the counterparty (receiver of the pending claim) can confirm or
    dispute. The creator can cancel while pending. Enforced server-side.

### Personal money, goals, behavioural gaps

29. **What counts as "my spending" for a shared lunch I paid for?** Only my share (₹100), not ₹400.
    Ledger makes this automatic; UI copy on My Money should explain "includes your share of shared
    expenses".
30. **Money "in goals" is still your money, but not available to spend.** Show Available balance
    (wallet) separately from Saved in goals. Total = wallet + goals + net receivable (or "money in
    hand" = wallet + goals). Be consistent and explain.
31. **Contributing more than a goal needs.** Allow, mark Completed, show overfunded amount; or cap at
    remaining. Recommendation: allow (people round up), status completed, clearly show extra.
32. **Withdrawing from a goal.** Allowed; wallet increases, goal decreases; both journaled. Deleting a
    goal with saved money requires withdrawing first (or auto-withdraw and audit). Choose explicit
    withdraw with confirmation.
33. **Spend With Purpose redirect when wallet has insufficient funds.** Wallet balance is informational
    (we don't custody real money); allow the contribution journal, but show a gentle note if wallet
    would go negative? Recommendation: forbid wallet going negative through *any* action except
    recording an expense (expenses are facts, they can exceed recorded wallet). For goal redirects,
    require enough wallet balance OR show "add money you have" prompt. Simpler and avoids nonsense
    savings. Define: expense and shared expense postings may take wallet negative (reality > app
    bookkeeping); transfers to goals are blocked if wallet would go negative. Good rule.
34. **"Avoided spending" being counted as savings.** No ledger entry for skipping; `spending_decisions`
    records it as avoided-potential only, shown separately. Only redirects/contributions hit ledger.
35. **Wishlist purchase while in cooling-off.** Allowed ("Buy now" with confirm) but recorded as
    `purchased` before `ready`; impulses happen. No blocking, no scolding. (Optional log expense.)
36. **Cooling-off reminder delivery.** Needs a clock. → Compute due items lazily via RPC on app open +
    scheduled SQL function (pg_cron) to create notifications once (idempotent unique key per item +
    cycle). Don't rely on client timers.
37. **Challenges measured automatically vs check-ins.** "Save ₹100 this week" can auto-track goal
    contributions; "two no-spend days" needs either check-in or deriving from zero-expense days
    (which can feel like surveillance/gaming). Recommendation: check-in based for day-count habits,
    ledger-based for savings amounts, always user-confirmable; allow manual check-in.
38. **Timezone for "days" and monthly analytics.** Use profile timezone (default Asia/Kolkata) for
    personal analytics and day boundaries; store timestamps in `timestamptz` (UTC). Trip dates are
    `date` (destination-local intent, no TZ math).

### Concurrency, connectivity, ops gaps

39. **Two members edit the same expense concurrently.** → optimistic version in update RPC
    (`expected_version`); mismatch → "This expense changed, reload". Space-level advisory lock
    serialises financial writes per space.
40. **Settlement confirmation race with another pending settlement or expense edit.** → advisory lock
    on space in every financial RPC; confirmation re-checks payer's net balance.
41. **Offline / interrupted connectivity.** → offline queue for *creating* expenses with client-generated
    idempotency key; retry safely; never queue confirms/edits/settlement decisions. Query cache shows
    last-known data with "offline" indicator; balances are not trusted from cache for decisions.
42. **Realtime event lost or duplicated while disconnected.** → Realtime is only a cache-invalidation
    hint; on reconnect refetch. Never apply deltas from realtime payloads to balances.
43. **Notification service failure.** → Outbox; financial transaction never depends on notification
    insert success.
44. **Abuse: huge groups or spam invitations.** → Invitations rate-limited per user/space, cap active
    invitations, expense amount cap, text length checks. Realtime channels scale per active viewer.
45. **Receipts leaking.** → Private bucket, path scoped to space id, signed URL short TTL, storage RLS
    checks space membership via a join table/path convention. Removed/left members: left members keep
    read access to historical receipts? Decide: yes for spaces they have history in (or restrict to
    active members only; privacy calls are safer to restrict receipts to active members + uploader).
    Recommended: active members + original uploader.
46. **CSV/report export formula injection.** → Prefix cells beginning with `= + - @` with `'`. Escape
    properly. Reports are read-only snapshots.
47. **Legacy data migration / schema evolution.** → Migrations in versioned files; ledger postings
    immutable but schema can evolve; never backfill by editing postings, use correcting journals.

---

## 5. MVP definition and feature priorities

### MVP goal

A group of four friends can sign up, create a space, invite each other, record real expenses in
seconds with fair splits, see accurate running balances, and settle up with confirmation — while each
person can also record their allowance and daily spends and put money toward one savings goal.
Everything is financially correct, secured by RLS and server-side validation, and pleasant on a phone.

### MVP (Phase 1–5 in roadmap) — must ship, must be correct

**Accounts**
- Email/password auth, email verification, password reset, profile (name, avatar), currency (INR
  default), theme, logout. Notification prefs stored (even if only a few triggers yet).

**Shared Spaces**
- Create/edit space (all types incl. trip basics: destination, dates, budget in `trip_details`),
  cover image upload, archive.
- Invite via link + code with expiry/revoke; join via link/code; member list; roles (owner/admin/member);
  remove/leave with zero-balance rule; ownership transfer.

**Expenses**
- Quick-add with defaults; full form: title, amount, category, datetime, method, payer (single for MVP
  UI; multi-payer if it lands cleanly in Phase 3), participants, split method equal / custom amounts /
  percentage / shares, note, receipt (optional, Phase 5 if needed).
- Server-side split computation, validation, idempotency, duplicate warning.
- Feed with ticket cards; detail view; comments (basic); edit & void by creator/admin with audit and
  reversal posting; version conflict detection. Reactions/flag/edit-history P1.
- Realtime feed updates.

**Balances & Settlements**
- Derived member balances view; recommended transfer plan (min-cash-flow).
- Pending → confirmed / disputed settlements (full or partial, methods incl. UPI/cash/card/bank/other,
  note); cancel by payer; history; balance screen integrates pending status. Confirm re-validates.

**My Money (basic)**
- Opening balance; add income; add personal expense (default + custom categories); history list with
  edit/delete; dashboard: available balance, this month's received, this month's personal consumption
  (incl. shared share), receivables, payables, category donut, recent transactions.
- Correct accounting for shared expenses and settlements (no double count, no repayment-as-income).

**Goals (basic)**
- Create goal (name, target, deadline, cover), contribute from wallet, withdraw, progress bar,
  contribution history, milestones in-app notification, complete.

**Platform**
- RLS on all tables, RPC-only financial writes, audit log for expense/settlement/membership/ledger
  events, in-app notifications for the core events (new expense, added as participant, settlement
  recorded/confirmed/disputed, invitation, goal milestone).
- Responsive mobile-first UI, desktop layout, light/dark, empty/loading/error states, accessible
  contrast and focus states.
- Unit tests on finance engine (shared test vectors SQL + TS parity), RLS policy tests, integration
  tests of RPCs on a test Supabase instance, reconciliation invariant checks.

### P1 — "complete product" (Phases 6–7, still on the same schema)

- Itemized expenses, additional charges (tax/tip/delivery/discount with allocation rules), multiple
  payers UI, receipts, comments/reactions/flag/edit-history full UX, refunds shortcut.
- Trip dashboard with budget utilisation, category charts, timeline, final summary, CSV export.
- Spend With Purpose full flow; wishlist + cooling-off reminders; spending psychology insights;
  challenges; advanced personal analytics; category/tag management UI; CSV export personal.
- Notifications centre polish + lazy/cron wishlist reminders; admin tools for space owners.
- Multi-currency expense entry with FX snapshot; currency formatting for supported currencies.

### P2 — later (Phase 7+/post-launch)

- Exact minimum settlement solver (subset DP for ≤16 members), push notifications, OAuth logins,
  account deletion/anonymisation, multi-currency wallets/balances, PDF trip reports, recurring
  expenses, receipt OCR, shared-goal pots, native apps/PWA install enhancements, granular admin roles.

### Why this ordering

- Auth + spaces + expenses + balances + settlements is the trust core. A finance app that gets a split
  wrong once is abandoned; a beautiful app that lacks wishlist is still useful.
- Personal expense tracking and basic goals are cheap once the ledger exists and deliver the "one
  companion" promise on day one.
- Behavioural features need user trust and a habit; shipping them as P1 means they arrive with real
  usage data and without delaying the reliable core.
- Trips reuse everything; the only new work is `trip_details` + a dashboard view, so they land right
  after the shared core stabilises.
