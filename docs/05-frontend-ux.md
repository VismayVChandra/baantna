# 05 — Frontend Architecture, Routes, Design System, UX

## 1. Stack choices (deliberately small)

| Concern | Choice | Why |
|---|---|---|
| Build | Vite + React 18 + TypeScript strict | Required; fastest dev loop; static deploy anywhere |
| Styling | Tailwind CSS + CSS variables for theme tokens | Consistent tokens, dark mode via class, no runtime CSS-in-JS |
| Primitives | Radix UI primitives (dialog/sheet/dropdown/tabs/toast/tooltip) styled by us (shadcn-style, copied into repo) | Accessible behaviour without a rigid design kit; avoids looking like stock MUI/Chakra |
| Data | TanStack Query v5 + `@supabase/supabase-js` v2 | Server state, caching, invalidation, mutations; no Redux |
| Routing | React Router v6/v7 (data mode or plain routes; lazy routes) | Simple, familiar, file-route clarity |
| Forms | react-hook-form + zod | Fast forms; zod schemas reused for client validation; server remains authority |
| Client state | Zustand (tiny: UI prefs, draft expense, offline queue) + URL search params for filters | No global state sprawl |
| Charts | Recharts | Simple, readable, responsive; lazy-loaded only on analytics/trip/goal pages |
| Icons | lucide-react | Consistent, tree-shakeable |
| Dates | date-fns (with `Asia/Kolkata` profile TZ via `date-fns-tz`) | Lightweight, tree-shakeable |
| Motion | CSS transitions/keyframes + minimal Tailwind animations; optional `framer-motion` only for the goal progress and bottom-sheet gestures | Subtle, no heavy animation runtime by default |
| Notifications UI | sonner toasts + in-app centre | Accessible, small |
| PWA | `vite-plugin-pwa` (app shell + runtime caching) | Installable, offline shell |
| Testing | Vitest (+ fast-check for properties), Testing Library, Playwright for E2E | Fast unit tests for money; real browser for core flows |

Dependencies are added only with a reason. No moment.js, no lodash, no full UI kit, no chart wrapper
libraries.

## 2. Folder structure (feature-sliced)

```
src/
  app/                    # providers, router, layout shells, error boundary, theme
  components/             # shared UI: Button, Input, Money, Avatar, Sheet, Dialog, Tabs, EmptyState, Skeleton, ...
  features/
    auth/                 # screens + hooks: login, signup, forgot/reset password, onboarding
    profile/              # settings, notification preferences, theme
    spaces/               # list, create, settings, members, invitations, join
    expenses/             # add/edit sheet, feed, ticket card, detail, breakdown, comments, reactions
    balances/             # balances page, settle-up plan, settlement flows, history
    trips/                # trip setup fields, trip dashboard, summary, export
    money/                # personal dashboard, transactions list/form, categories
    goals/                # goals list/detail, contribute/withdraw, milestones
    purpose/              # Spend With Purpose flow, wishlist, cooling-off, psychology insights
    challenges/           # challenges list/detail/check-ins
    notifications/        # centre, unread badge, preference-aware rendering
  lib/
    supabase.ts           # single client
    queryClient.ts        # defaults, query keys
    finance/              # ← preview engine (or imported from packages/finance-core)
      money.ts            # parsePaise, formatPaise, allocate(), roundHalfUp()
      split.ts            # computeExpense(payload) → shares + breakdown + validation errors
      settle.ts           # recommendTransfers(balances)
      errors.ts           # map server error codes to friendly copy
    realtime.ts           # channel helpers, invalidation map
    offlineQueue.ts       # IndexedDB queue (expense creates only)
    format.ts             # dates, relative time, currency
  pages/                  # route components (thin: compose features + layouts)
  styles/                 # tailwind.css, tokens.css
  types/                  # generated Supabase types + domain types
  tests/                  # fixtures/vectors, unit, integration
supabase/
  migrations/             # SQL migrations (schema, functions, RLS, triggers)
  tests/                  # pgTAP / SQL tests
  functions/              # optional Edge Functions (dispatcher fallback, export)
```

`finance-core` (money/split/settle) has **zero React or Supabase imports** so it is unit-testable and
portable to an Edge Function if we ever move RPCs. Its test vectors (JSON cases: inputs → expected
shares/transfers) are shared with the SQL test suite to prove server and client agree paise-for-paise.

## 3. Routes

```
/                                  → landing (marketing) if signed out; redirect /app/money if signed in
/auth/login  /auth/signup  /auth/forgot-password  /auth/reset-password
/join/:token                       → after login: join space by token
/join/code/:code                   → optional deep link (prompts login if needed); also in-app entry

/app                               → AppLayout (auth guard; redirects to onboarding/login)
  /app/money                       → My Money dashboard (default home)
  /app/money/transactions          → full list with filters (type, category, month, tag)
  /app/money/transactions/new      → add income/expense (also FAB sheet)
  /app/money/transactions/:id/edit
  /app/money/categories            → manage custom categories
  /app/money/insights              → spending psychology + personal analytics (P1)

  /app/spaces                      → spaces list + create + join by code
  /app/spaces/new
  /app/spaces/:spaceId             → Overview/feed (trip spaces render the Trip Dashboard as overview)
  /app/spaces/:spaceId/balances    → balances, settle-up plan, settlement history
  /app/spaces/:spaceId/insights    → analytics (P1)
  /app/spaces/:spaceId/settings    → details, members, invitations, archive (admin)
  /app/spaces/:spaceId/expenses/new       → full-page add (mobile sheet is default)
  /app/spaces/:spaceId/expenses/:expenseId → detail + comments + history + actions
  /app/trips/:spaceId/export       → trip report preview / download (P1)

  /app/goals                       → goals dashboard + wishlist entry + challenges entry
  /app/goals/new  /app/goals/:goalId
  /app/goals/wishlist  /app/goals/wishlist/new  /app/goals/wishlist/:itemId
  /app/goals/purpose               → Spend With Purpose flow (also opened as sheet from anywhere)
  /app/goals/challenges  /app/goals/challenges/:id
  /app/goals/insights              → optional alias to psychology insights

  /app/notifications
  /app/settings                    → profile, preferences, currency, theme, security, about
```

Legacy/extra routes: `/app/spaces/:id/settle` can redirect to `/balances?settle=1`; expense detail
opens as a right drawer on desktop (route-driven) and full page on mobile.

## 4. Navigation and layout

**Mobile-first (< 768 px):**
- Bottom tab bar with 5 slots: **Money**, **Spaces**, **＋ (center FAB)**, **Goals**, **Profile/Settings**
  (notifications bell lives in the top header with unread badge).
- The center FAB opens a bottom sheet: "Add personal expense", "Add income", "Add shared expense"
  (if the user has spaces; else shows "Create a space"), "Put money in a goal". In a space context
  the primary button is always "Add expense".
- Top header per screen: back button, title, contextual action (space switcher on feed; filter icon;
  notification bell with badge).
- Pages are single-column, 16 px gutters, cards rounded-2xl.

**Desktop (≥ 1024 px):**
- Left sidebar: brand, primary nav (My Money, Shared Spaces, Goals), secondary (Notifications,
  Settings), space quick-list with tiny balance indicators, user card at bottom.
- Content max-width ~1120 px, dashboard grids (2–3 columns), expense detail as right-hand sheet,
  "Add expense" button top-right + keyboard shortcut `N`.
- Tablet: collapsed icon sidebar or top nav.

**Accessibility of navigation:** skip-to-content link, focus trap in sheets/dialogs, Escape closes,
aria-current on active nav, route changes move focus to main heading and announce via `aria-live`.

## 5. Data layer

- **Query keys** (examples): `['me']`, `['spaces']`, `['space', id]`, `['space', id, 'feed', filters]`,
  `['space', id, 'balances']`, `['space', id, 'members']`, `['expense', id]`,
  `['money', 'dashboard', month]`, `['money', 'transactions', filters]`, `['goals']`, `['goal', id]`,
  `['wishlist']`, `['notifications']`.
- **Reads:** direct Supabase selects/views/RPC reads (e.g. `space_member_balances` view, RPC
  `get_space_dashboard(space_id)` if a single round-trip is cheaper). All filtered by RLS.
- **Writes:** `supabase.rpc('create_expense', …)` etc. For preview, call `computeExpense` locally;
  on submit send raw payload only. Map server error codes (`settlement_exceeds_balance`,
  `version_conflict`, `insufficient_wallet`, `space_archived`, …) to specific friendly messages.
- **Optimistic updates:** allowed only for non-financial toggles (reactions, read receipts, comments
  pending state). Never optimistically alter balances, settlement statuses or shares shown as final;
  show a pending/skeleton state and let realtime/refetch update.
- **Realtime invalidation:** `useSpaceRealtime(spaceId)` subscribes to the space channel; events map
  to invalidations:
  - `expenses`/children → `['space', id, 'feed']` (debounced), `['space', id, 'balances']`,
    `['money', 'dashboard']` (if current user's share changed), `['expense', expenseId]`.
  - `settlements`/`settlement_confirmations` → `['space', id, 'balances']`, `['space', id, 'settlements']`,
    `['money', 'dashboard']`.
  - `space_members` → `['space', id, 'members']`, `['spaces']`.
  - `notifications` (user channel) → `['notifications']` + unread badge; optionally toast "New expense in Goa Trip 2027".
- **Realtime resilience:** on `SUBSCRIBED` events/reconnect/focus, invalidate active space queries.
- **Currency formatting:** `formatPaise(paise: bigint, currency = 'INR', opts)` builds the decimal
  string from the integer (no float), then uses `Intl.NumberFormat(locale, { style:'currency',
  currency, minimumFractionDigits: 0 | 2 })` for symbol/grouping. Indian grouping (₹1,23,456) comes
  from `en-IN`. Tables use `font-variant-numeric: tabular-nums`. Compact display (₹1.2L) only in
  charts and stat cards, never for editable/owed amounts.

## 6. Finance preview engine (client mirror)

- `parseAmountToPaise(input: string, currency)` — strict: optional digits, optional `.` + 1–2 digits;
  no negatives, no exponent, max 10 integer digits; returns `{ ok, paise: bigint } | { ok:false, error }`.
  Never goes through `Number` for the integer part: parse string into BigInt.
- `computeExpense(input)` returns `{ ok: true, totalPaise, shares: Map<userId, paise>, payers,
  breakdown } | { ok: false, errors: [{ path, code, message }] }`. Same validation and allocation code
  as file 03 §5. Used for the live review panel and to disable Submit; server recomputes on submit.
- `recommendTransfers(balances)` mirrors §6.1 for instant display of what the settle button will do —
  still confirmed by server-side `record_settlement` validation.
- Unit tests: ≥ 100 vectors including all prompt examples, rounding corner cases (₹1 split among 3,
  prime counts, huge values), charges with discounts, custom/exact sums, malformed inputs,
  percentage sums ≠ 100%, property test: for random totals/weights, Σ shares == total and every share
  differs from the ideal by < 1 paise.

## 7. Design system

### 7.1 Brand tokens (semantic, theme-switchable via CSS variables)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#F7F5F0` (warm paper) | `#0E1116` (ink night) | App background |
| `--surface` | `#FFFFFF` | `#161B22` | Cards, sheets |
| `--surface-2` | `#F1EEE7` | `#1E252E` | Nested panels, inputs |
| `--ink` | `#141A22` | `#F3F5F7` | Primary text |
| `--ink-muted` | `#5B6472` | `#9AA4B2` | Secondary text (≥ 4.5:1 on surfaces) |
| `--border` | `#E6E1D8` | `#2A323D` | Hairlines |
| `--primary` | `#E4572E` (marigold-saffron; AA on white for large text/buttons with white label check) | `#FF7A52` | Primary actions, brand |
| `--primary-ink` | `#FFFFFF` | `#0E1116` | Text on primary — verify contrast; if saffron fails AA on white, use deep ink text on a lighter saffron button |
| `--accent-teal` | `#0F8B8D` | `#2DD4BF` | Links, secondary highlights |
| `--success` | `#1E8E5A` (money in, settled) | `#3DD68C` | Positive balances, confirmations |
| `--danger` | `#C0392B` (you owe, destructive) | `#FF6B6B` | Negative balances, errors, delete |
| `--warning` | `#B7791F` | `#F6C453` | Pending states, budget near limit |
| `--info` | `#2563EB` | `#7EA6FF` | Neutral notices |

Rule: **owe is not "bad red" everywhere** — use a calm terracotta/danger tone with text labels
("You owe ₹100") and never colour alone. Colour is always paired with a sign, word or icon. Validate
all pairings with a contrast checker (WCAG AA 4.5:1 body text, 3:1 large text/UI boundaries).

- **Typography:** headings — *Bricolage Grotesque* or *Plus Jakarta Sans* (characterful, rounded);
  body — *Inter*; amounts use `font-variant-numeric: tabular-nums lining-nums`. Load via
  `@fontsource` or Google Fonts with `display=swap` and preconnect; fallback system UI stack. Type
  scale: 12 / 14 / 16 / 18 / 22 / 28 / 34 px; line-height 1.45–1.25; headings tight tracking.
- **Shape & elevation:** radius `sm 10px`, `md 14px`, `lg 20px`, `xl 28px`, `pill 999px`. Cards use
  1 px border + very soft two-layer shadow (`0 1px 2px rgba(20,26,34,.04), 0 8px 24px rgba(20,26,34,.06)`).
  Expense ticket cards add a subtle top/bottom notch edge (CSS mask/radial-gradient) and a dashed
  perforation line above the "who paid / per person" breakdown.
- **Spacing:** 4 px base; page gutters 16 (mobile) / 24–32 (desktop); vertical rhythm 8/12/16/24.
- **Motion:** 150–220 ms ease-out for sheets/dialogs (translateY + fade), 250 ms for progress bars,
  success micro-animation on goal contribution (coin drop / progress bar fill; respects
  `prefers-reduced-motion`). No bounce/confetti overload.
- **Avatars:** initials with deterministic warm background colour from user id; image if present.
- **Illustrations:** one consistent flat style with 2–3 colours from the palette: empty states (empty
  wallet with a chai cup, friends around a table splitting a bill, piggy bank with a rupee coin, map
  with a pin for trips), onboarding spot illustrations. Small inline SVG set shipped in repo.
- **Category glyphs/colours:** each shared expense category and personal default category gets an
  icon + soft-tinted background (food: bowl, transport: auto-rickshaw or bus, accommodation: bed,
  activities: ticket, shopping: bag, bills: bolt, education: book…).

### 7.2 Core reusable components

`Money` (formatted, tabular, sign-aware), `AmountInput` (big centered numeric input with currency
prefix, paise-aware keypad on mobile), `Button`, `IconButton`, `Input`, `Select`, `Sheet`
(bottom sheet mobile / side drawer desktop), `Dialog`, `Tabs`, `SegmentedControl`, `Avatar`,
`AvatarStack`, `MemberPicker` (searchable multi-select with defaults), `SplitMethodPicker`,
`SplitEditor` variants (equal checkboxes, custom amount rows, percentage rows with live remaining,
shares stepper, item rows), `ChargeEditor`, `PayerPicker`, `ExpenseReviewPanel` (the breakdown),
`ExpenseTicketCard`, `CategoryBadge`, `BalancePill`, `SettleUpList`, `SettlementSheet`,
`SettlementStatusBadge`, `ProgressRing`/`GoalProgressBar`, `MilestoneBadge`, `StatCard`, `ChartCard`
(with table fallback for screen readers), `EmptyState`, `ErrorState`, `Skeleton` variants,
`ConfirmDialog`, `Toast`, `NotificationItem`, `CoverUploader`.

Component rules: each has explicit loading/disabled/error/empty props where relevant; no business
logic inside shared UI primitives; feature components read hooks and call RPCs.

## 8. Signature UX flows

### 8.1 Add an expense in under 10 seconds (shared space)

Entry points: persistent "＋ Add expense" button on the space feed (mobile: floating pill above tab
bar; desktop: top-right) and the global `+` sheet when inside a space.

Form as a single scrollable sheet with a sticky "Save ₹X" button:

1. **Amount** — autofocused big input (₹ prefix), numeric keypad on mobile. Presets of recent amounts
   appear only once typing starts? (keep minimal: no preset chips in v1).
2. **Title** — single-line; inline suggestions from the space's recent titles ("Lunch", "Cab",
   "Snacks") as tappable chips that fill the title and last category/method. Category chips row
   (Food default for first expense or last used), payment method row (UPI default, last used).
3. **Who paid** — defaults to the current user, single-select chips with avatars; "Multiple payers"
   toggle reveals amount split for payers (P1 UI).
4. **Who's included** — all active members selected by default; tap avatars to toggle. Shows live
   "₹100 each" under Equal.
5. **Split** — segmented control: Equal · Custom · % · Shares (+ Items, Charges in P1). Each editor
   shows a live remaining/over indicator and disables Save with a specific inline message until valid.
6. **Review panel** (always visible collapsed to one line "₹400 · 4 people · ₹100 each"; expands to
   per-person shares and payer net). Tapping opens full breakdown sheet.
7. Save → RPC `create_expense` with idempotency key (generated on sheet open, regenerated after
   success) → success haptic/toast, feed shows new ticket at top, sheet closes. On network failure the
   draft is preserved and the button retries with the same key.

Target: amount (2s) → title chip (1s) → Save with defaults already correct (1 tap) ≈ **under 8 seconds**.
Nothing beyond amount + title is *required* if defaults fit. Advanced fields (date/time, note, receipt,
category) are visible but low-emphasis; date defaults to "Now".

### 8.2 Balances and settling up

- Balances page: a friendly summary first ("You're owed ₹300 across 2 spaces" or "You're all settled
  🎉"), then per-space sections. Within a space, each member row shows net position with clear words
  ("Rohan owes ₹150" / "You owe ₹150" / "Settled"). Pending items are chip rows under the relevant
  pair: "₹50 awaiting Rohan's confirmation".
- "Settle up" section lists the recommended transfers as cards: "You → Rohan ₹150" with one primary
  button "I paid this" (records pending settlement) and the payee sees "Rohan says they paid you ₹150"
  with "Yes, received" / "Not received". Payer sees "Waiting for Rohan" with "Cancel".
- Payee's pending state is prominent (badge on spaces nav + notification) because confirmations close
  the loop. Dispute opens a small sheet asking what's wrong (optional comment) — never auto-confirms.
- Settlement history is a simple timeline with status chips and method icons.

### 8.3 Trip dashboard

Cover hero with name, destination, date range, days-to/from chip and member avatar stack.
Below: budget utilisation ring/bar (spent vs budget, over-budget in warning tone with words),
stat tiles (total spent, your share, your net position, cost per person). Tabs or sections:
Feed (timeline grouped by day), Balances (same settle component), Insights (category donut, paid vs
consumed bars, daily cumulative line), Members. A "Trip summary" button (P1) produces a shareable
read-only report page/print view. Personal purchases appear as normal expenses with one participant
and a "personal" hint chip.

### 8.4 My Money

Header: greeting + available balance big, split into "Available ₹4,200" and "In goals ₹500".
Cards: received this month, spent this month (with note "includes your share of shared bills"),
owed by friends, you owe. Category donut with list legend (amount + %), monthly bars for last 6
months, recent transactions (each row: category glyph, title, date, signed amount). A tiny
"Where your money is" stacked bar: available / goals / owed to you / owed by you. Add-money prompt
shows the simple income form (amount, source/category, note, date).

### 8.5 Goals, Spend With Purpose, wishlist

- Goals list: cards with cover, name, saved/target, progress bar, deadline chip; completed goals
  celebrate subtly and move to a "Achieved" section. Goal detail: big progress ring, "₹600 of ₹1,500",
  "₹900 to go", contribute/withdraw buttons, timeline of contributions, milestones.
- Contribute sheet: preset chips (₹100, ₹500, custom), wallet balance shown, source auto "From
  available balance". Disabled with a friendly "Add money you have first" link if wallet is short.
- Spend With Purpose: a calm full-screen flow. Step 1: "How much are you about to spend?" amount +
  optional "what is it?" Step 2: pick a goal ("Put it towards: Headphones · 40% → 45%"). Show the
  four options as large cards, each with the outcome spelled out:
  - **I'll buy it** — "Log it as an expense" (optional) — no goal change.
  - **Redirect all ₹70** — "Goal goes from ₹600 → ₹670 (+4.7%), 2 days sooner" (computed from actual
    contribution; ETA only if a monthly rate exists, otherwise show % progress change).
  - **Redirect part** — slider/input for amount; remaining optionally logged? (no auto-expense).
  - **Skip it** — "You kept ₹70. Nothing moved." Records `skipped` for your insights.
  Copy is neutral: "All options are fine. This is just a pause." Never "You could have saved".
- Wishlist: grid/list cards with image, price, priority chip, and cooling-off countdown/status.
  `waiting` items show "Ready to decide in 18h" with an option to "Decide now" (allowed, no
  judgment). `ready` items surface the prompt "Do you still want this?" with three actions:
  Bought it (optional log expense) · Wait a bit longer · I'm good (remove).
- Challenges: opt-in gallery of templates + custom; detail shows a simple progress ring and check-in
  button ("I did it today") or auto-tracked contribution progress; gentle completion state.

### 8.6 States and feedback

- **Empty states** illustrated with one clear action ("No expenses yet — add the first one", "No
  goals yet — what are you saving for?"). Space list empty state explains join by code as well as
  create.
- **Loading:** skeletons shaped like the real content (ticket cards, stat cards), no full-page
  spinners on navigation; buttons show inline spinner + keep width.
- **Errors:** inline under fields with the exact fix; server errors mapped to readable sentences
  ("This bill changed while you were editing. Reload to see the latest."). Network offline banner
  persistent but slim. Never show raw Postgres errors.
- **Success:** toast confirmation; new ticket briefly highlighted in feed; haptic on mobile where
  supported.
- **Destructive:** void/delete/leave/remove/archive require confirmation dialogs explaining the
  financial consequence ("Voiding this will recalculate balances; if anyone already settled, they will
  show as overpaid.").

## 9. Accessibility and performance checklist

- WCAG 2.1 AA: contrast (test tokens with a checker), visible focus ring (2 px accent offset), full
  keyboard operation for sheets/forms/charts alternatives, labels tied to inputs, error text linked
  with `aria-describedby`, `aria-live="polite"` for toasts/balances changes, `role="dialog"` with
  focus trap, reduced-motion media query disables non-essential motion.
- Touch targets ≥ 44 px; bottom nav respects safe-area insets; inputs use correct `inputmode`
  (`decimal`/`numeric`) and font-size ≥ 16 px on mobile to avoid iOS zoom.
- Charts have text summaries and an accessible table toggle; colour never the only encoding.
- Performance: route-level code splitting; charts lazy; feed paginated (20–30 per page,
  infinite scroll with "load more" fallback); realtime invalidations debounced; images compressed and
  lazy-loaded (`loading="lazy"`, width/height set); Lighthouse mobile target ≥ 90 performance and
  accessibility on primary screens; guard against layout shift by reserving avatar/chart space.
- Locale/currency: default `en-IN` + `INR`; currency and date formats derived from profile settings;
  all copy lives in a strings module ready for i18n later (no hard-coded strings scattered in JSX).
