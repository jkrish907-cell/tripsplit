# TripSplit

**Plan multi-stop group trips together, track shared costs as you go, and settle up fairly with the fewest payments.**

🔗 **Live app: https://tripsplit-kohl.vercel.app/**
👉 Tap **“Try a demo trip”** on the home page for a fully filled copy of the sample Rajasthan trip (you play Aman, the admin). Each visitor gets a private copy, so feel free to edit, close or delete it.

Built for **PromptWars · GDG IIT Patna × Hack2Skill** (1-day solo hackathon). Problem statement: [`SPEC.md`](SPEC.md).

<p>
  <img src="docs/screenshots/01-home.jpg" width="200" alt="Home screen with Create, Join and Try a demo trip" />
  <img src="docs/screenshots/02-route.jpg" width="200" alt="Multi-stop route with travel mode per journey" />
  <img src="docs/screenshots/03-expenses.jpg" width="200" alt="Expenses grouped by trip day" />
  <img src="docs/screenshots/04-late-joiner.jpg" width="200" alt="Expense form leaving out a late joiner automatically" />
</p>
<p>
  <img src="docs/screenshots/05-balances.jpg" width="200" alt="Live balances with budget bar" />
  <img src="docs/screenshots/06-summary-charts.jpg" width="200" alt="Summary charts: paid vs share and category donut" />
  <img src="docs/screenshots/07-settlement.jpg" width="200" alt="Day-wise spending chart and minimised settlement plan" />
  <img src="docs/screenshots/08-simulator.png" width="200" alt="What-if simulator comparing Economy and Premium scenarios" />
  <img src="docs/screenshots/09-route-map.png" width="200" alt="Interactive expense-aware trip route map on the Route tab" />
</p>

---

## Contents

- [Features](#features)
- [Extra features](#extra-features-beyond-the-core-requirements)
- [How the money logic works](#how-the-money-logic-works)
- [Edge cases (SPEC §5)](#edge-cases-spec-5)
- [Tech stack](#tech-stack)
- [Run it locally](#run-it-locally)
- [Environment variables](#environment-variables)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Security and data integrity](#security-and-data-integrity)
- [Open-source libraries and boilerplate](#open-source-libraries-and-boilerplate)

---

## Features

### Trips, groups and roles
- Create a trip with name, origin, destination, dates, base currency and an optional budget.
- Invite with a **6-character join code** or a **shareable link** (copy, WhatsApp, or the phone's share sheet).
- People can **join at any time**; the join date/time is recorded. When a trip has already started, the joiner can say “I’ve been here since Day 1” (it can only move their join time *earlier*, which can only add to what they owe).
- The admin can **mark someone as left** from a given day, change roles, edit join/leave days, add people who haven’t opened the app yet (they claim their spot when they join) and remove people.
- Two roles: **Admin** (members, settings, close/reopen/delete trip, can include anyone in any expense) and **Member**. A trip always keeps at least one admin.
- **Real-time sync**: every change appears on everyone’s screen within a second or two (Supabase Realtime), with a refetch on refocus as a fallback.

### Multi-stop route
- Origin, destination and **any number of stops**; add a stop **between any two stops**, at the end, edit, remove and **reorder**.
- A **travel mode for every journey**: car/cab, bus, train, flight, bike/two-wheeler, walk, plus details (train number, pickup time…).
- Each stop has planned arrival and departure (in the trip’s time zone), length of stay (worked out from the times, or entered) and notes.

### Expenses
- Title, amount, category (stay, food, transport, activities, shopping, other), date, **who paid** and **who shares it**.
- Split **equally**, by **exact amounts** (with a live “₹X left to assign” counter) or **by shares**.
- **Late joiner / early leaver rule** built in: people who weren’t on the trip that day are unticked by default, with the reason shown. Only the admin can include them, and the database enforces this too.
- **Fixed costs booked in advance** (hotel, cab, rental, tickets) with exactly who must pay.
- Rounding always adds up to the exact total.
- Quick entry: amount → category → save is enough (the title defaults to the category).

### Live balances
- Your position at a glance (“You get back ₹3,800”), everyone’s running net balance, and what each person **paid vs. consumed**.
- **Balances at any point in the trip**: pick “End of Day N”.

### End-of-trip analysis and settlement
When the admin closes the trip (a live preview is available before that):
- **Total trip cost**, expense count, average per day, busiest day.
- **Per-person** paid, share (what they consumed) and net.
- **Category breakdown** (donut chart + table), **day-wise trend** (bar chart, including days without spending), **paid vs. share** per person (grouped bars).
- **Settlement plan with the minimum number of payments**: provably minimal for groups of up to 16 people with a non-zero balance (exact bitmask DP), and at most n − 1 payments beyond that. It shows “Simplified from N debts to M payments”.

### Experience
- Mobile-first, consistent design system (teal brand colour, spacing and type scale, owed/owes colours), shadcn/ui components.
- Loading skeletons, friendly empty states and clear error messages everywhere (offline, conflicts, permissions…).
- Charts use a **colour-blind-safe palette** (validated for CVD separation in light and dark) with legends/tables so colour is never the only cue.

---

## Extra features (beyond the core requirements)

All of these work on the deployed site:

1. **One-tap demo trip**: a private copy of the SPEC §9 scenario (4 people, Neha joins on Day 4, Ajmer added mid-route, 9 expenses including fixed costs, an uneven ₹100 ÷ 3 split and a partial exact split).
2. **Real-time collaboration** across devices (the spec’s bonus), including the route, members, expenses and payments.
3. **Settle up inside the app**: “Mark as paid”, payment history with undo, and balances that update as people pay.
4. **One-tap UPI payment links** (opens GPay / PhonePe / Paytm with the amount filled in) when the person being paid has added a UPI ID.
5. **Split by shares** (e.g. a couple counts as 2), in addition to equal and exact splits.
6. **Balances “as of” any trip day.**
7. **Trip budget** with a progress bar and near/over-budget warnings.
8. **Simultaneous-edit protection**: if two people edit the same expense or stop, the second save is rejected with a clear message instead of silently overwriting.
9. **Add people before they join** and let them **claim their spot** from the invite link; **backdated joining** for people who join the app after the trip started.
10. **Directions for every journey**: Google Maps directions (or a flight search for flights) with no API key needed.
11. **Link expenses to route stops.**
12. **Share the summary** to WhatsApp or any app, **export all expenses to CSV** (safe against spreadsheet formula injection) and **print / save as PDF**.
13. **Close and reopen** a trip; closed trips are read-only.
14. **Multi-currency trips** (INR, USD, EUR, GBP, AED, SGD, THB, AUD) shown in the right format.
15. **Trip Simulator (what-if scenarios)**: explore hypothetical expenses, per-person costs, real-expense replacements or skips, and budget overrides without ever modifying real trip data or balances.

    Use **Quick** to test a single what-if expense with instant budget and per-person share feedback, **Builder** to assemble multi-item scenarios stored locally in the browser with daily stacked and category comparison charts plus projected settlements, and **Compare** to evaluate up to three saved scenarios side by side against the current trip baseline—automatically flagging the cheapest option, over-budget scenarios, and any changes made to the underlying real trip.
16. **Interactive expense-aware Route Map**: collapsible OpenStreetMap + Leaflet map at the top of the **Route** tab showing numbered destination markers (`1`, `2`, `3`… with distinct start/end styling), straight-line journey legs styled by travel mode (car/cab, bus, train, flight, bike, walk), Haversine straight-line distance & route stats, destination expenditure chips, and rich interactive popups with per-category spend, travellers, notes, and one-tap **View Stop** scroll-to-card linking.

    Stops without coordinates are located sequentially on the client (respecting Nominatim's max 1 req/sec rate limit, deduplicating identical queries, caching normalized results in `localStorage`, and never sending notes, traveller identities, or financial data). Resolved coordinates are persisted conditionally to Supabase (`stops.lat`, `stops.lng` only when open, unrenamed, and still unset), invalidated automatically on stop rename, and never written on closed trips. No paid Maps API key or extra database migration is required (`stops.lat`/`stops.lng` already exist in `20261207000000_init.sql`). Optionally set `NEXT_PUBLIC_GEOCODER_URL` (see [`.env.example`](.env.example)) to use a custom Nominatim-compatible endpoint.

---

## How the money logic works

All money logic is **deterministic TypeScript** in [`src/lib/money/`](src/lib/money), covered by unit tests. No AI or LLM is involved in any calculation.

**Integer paise everywhere.** Amounts are stored and computed as whole paise (`bigint` in Postgres, integers in TypeScript). They are converted to rupees only for display.

### Late joiners and early leavers
- Each member has a `joined_at` and an optional `left_at`. For an expense dated *D* (a calendar day in the trip’s time zone), a member is **included by default** only if `joinedDay ≤ D` and (`leftDay` is empty or `D ≤ leftDay`). Both the join day and the leave day count as present.
- The expense form pre-selects exactly those people and shows why anyone else is excluded (“Joined 7 Dec, after this date”).
- **Only the admin can include someone who wasn’t there.** This is enforced twice: in the UI, and in the `save_expense` database function, so it can’t be bypassed. People the admin already included stay included when a member later edits the expense.
- Who shares an expense is **stored with the expense** (`expense_shares`). Changing someone’s join or leave day later affects new expenses and never silently rewrites old ones.

### Rounding (totals always match)
`splitEqual` / `splitByWeights` use the **largest-remainder method**: everyone gets the rounded-down share, then the leftover paise go one at a time to the largest remainders (ties broken by list order). ₹100 ÷ 3 = ₹33.34 + ₹33.33 + ₹33.33. A property test checks thousands of random amounts to confirm the shares always sum exactly to the total.

### Balances
For each person: **net = paid − consumed** (+ payments sent − payments received). When the payer is also in the split, their own share is in both terms and cancels out, so it is never “owed to themselves”.

### Settlement (debt simplification)
`settle()` works only on each person’s **net** balance, so chains and circles (A→B→C→A) collapse automatically: if everyone’s net is 0, no payments are needed. Since v1.1 it finds the **provably minimum number of payments** for groups of up to 16 people with a non-zero balance.

**Why the old greedy algorithm was replaced.** The first version paired exact matches and then had the biggest debtor pay the biggest creditor. That always settles everyone in at most n − 1 payments, but it is **not always minimal**. Counterexample (amounts in ₹):

| | A | B | C | D | E | F |
|---|---|---|---|---|---|---|
| net | −300 | −300 | −200 | −200 | +600 | +400 |

- *Greedy (old):* A→E 300, B→F 300, C→E 200, D→E 100, D→F 100 = **5 payments**
- *Optimal (new):* A→E 300, B→E 300 · C→F 200, D→F 200 = **4 payments**

**The idea: zero-sum groups.** Any set of people whose balances add up to zero can settle among themselves in (group size − 1) payments, and no fewer, because every payment fully settles at most one person except the last, which settles two. So if the *n* people with a non-zero balance are split into *k* disjoint zero-sum groups:

> **minimum payments = n − (maximum number of disjoint zero-sum groups)**

In the example, {A, B, E} and {C, D, F} are two zero-sum groups, so the minimum is 6 − 2 = 4.

**Bitmask dynamic programming** (for n ≤ 16). Each subset of people is a bitmask:

```
sums[mask] = sum of the balances in mask
best[0]    = 0
best[mask] = max over members i in mask of best[mask without i]  +  (sums[mask] == 0 ? 1 : 0)
```

`best[mask]` is the largest number of zero-sum prefixes over all orderings of the subset, and for the full set it equals the maximum number of disjoint zero-sum groups. `last[mask]` stores the member added last, which rebuilds an optimal ordering. Cutting that ordering every time the running total returns to zero gives the groups. Each group is then settled with a deterministic two-pointer pass: debtors and creditors are each sorted largest-first, with ties broken by member id.

- **Time:** O(n · 2ⁿ). **Memory:** O(2ⁿ): 65,536 states at n = 16.
- **Why 16:** at 16 it still takes about 5 ms; each extra person doubles the work, so beyond 16 it could noticeably slow the page on a phone. Real trip groups are almost always smaller.
- **Exact arithmetic:** the zero-sum check uses BigInt, and subset sums switch to 64-bit integers if the amounts are large enough that ordinary floating-point numbers could round.

**Large-group fallback** (more than 16 people with a non-zero balance): a single sorted two-pointer pass, O(n log n). It always settles everyone exactly, in **at most n − 1 payments**, but it is **not guaranteed to be minimal**.

**Guarantees, for every input:**
- deterministic output, whatever order the balances arrive in
- the input is never changed
- no zero, negative or self-payments
- it rejects duplicate members, non-integer or unsafe amounts, and balances that don’t sum to zero

Payments already recorded are applied to the balances before settling, so suggestions only cover what is still owed.

This is the well-known **optimal account balancing** problem (e.g. LeetCode 465). The zero-sum-partition technique is established; it isn’t a new invention. The implementation in [`src/lib/money/settle.ts`](src/lib/money/settle.ts) was written for this project from the mathematical description above.

---

## Edge cases (SPEC §5)

| Scenario | How TripSplit handles it |
|---|---|
| Person joins mid-trip | Excluded by default from expenses dated before they joined; only the admin can include them (UI + database) |
| Person leaves early | Excluded by default from expenses after their last day |
| Expense split among only some people | Only the selected people’s balances change |
| Payer is also in the split | Their own share cancels out (net = paid − consumed) |
| Amounts that don’t divide evenly | Largest-remainder rounding; shares always sum to the exact total |
| Circular debts (A→B→C→A) | Settlement uses net balances, so the circle disappears |
| Two people editing at the same time | Every row has a `version`; a stale save is rejected (“someone else changed this, reload”) instead of overwriting |
| New stop between two existing stops | Stops are ordered by a fractional `position`; inserting takes the midpoint, and only the new row is written |
| Travel mode changed between two stops | Saved on that journey and synced live to everyone |

---

## Tech stack

| Layer | Choice |
|---|---|
| Frontend | **Next.js 16** (App Router) · React 19 · TypeScript · **Tailwind CSS v4** · **shadcn/ui** (Base UI) · lucide-react |
| Database / auth / realtime | **Supabase**: Postgres with Row Level Security, Anonymous sign-in, Realtime |
| Charts | Recharts |
| Tests | Vitest + **PGlite** (real Postgres in WebAssembly, for database tests) |
| Hosting | Vercel |

**No passwords:** each browser signs in as an anonymous guest automatically, and the join code or link is what gives access to a trip.

---

## Run it locally

Requirements: Node.js 20+ and a free [Supabase](https://supabase.com) project.

```bash
git clone https://github.com/jkrish907-cell/tripsplit.git
cd tripsplit
npm install
cp .env.example .env.local      # then fill in your Supabase URL and anon key
```

**Set up Supabase (one time):**
1. **SQL Editor →** run each file in [`supabase/migrations/`](supabase/migrations) **in order**:
   1. `20261207000000_init.sql` (tables, security rules, functions, realtime)
   2. `20261207010000_grants.sql` (table privileges)
   3. `20261207020000_fix_upi_check.sql`
2. **Authentication → Sign In / Providers →** enable **Anonymous sign-ins**.
3. **Project Settings → API →** copy the Project URL and the `anon` public key into `.env.local`.

```bash
npm run dev      # http://localhost:3000
npm test         # unit + database tests
npm run build    # production build
```

**Deploy:** import the repo in Vercel, add the two environment variables below, and add your Vercel URL under Supabase **Authentication → URL Configuration**.

> Tip for testing two people on one computer: open one session on `http://localhost:3000` and another on `http://127.0.0.1:3000`. They are separate guest sign-ins.

---

## Environment variables

| Variable | Required | What it is |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Your Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase `anon` public key (safe in the browser; Row Level Security protects the data) |
| `NEXT_PUBLIC_GEOCODER_URL` | no | Optional Nominatim-compatible geocoding endpoint (defaults to `https://nominatim.openstreetmap.org/search`) |

See [`.env.example`](.env.example). `.env.local` is git-ignored, and no secrets are committed.

---

## Project structure

```
src/
  app/
    page.tsx                     Home (create / join / demo / your trips)
    trips/new/                   Create a trip
    join/[code]/                 Invite link: preview, claim a spot, join
    trips/[tripId]/
      route/                     Multi-stop route, interactive OSM map, travel modes, reorder
      expenses/                  Expense list + add/edit sheet
      balances/                  Live balances, budget, settle up
      summary/                   End-of-trip analysis, charts, settlement
      simulator/                 What-if simulator (Quick, Builder, Compare)
      members/                   Invite, members, roles, trip settings
  lib/
    money/                       Pure money logic + tests (split, eligibility, balances, settle, analytics, report, simulate)
    route/
      position.ts                Fractional ordering for stops
      geocode.ts                 Rate-limited Nominatim geocoder + cache + conditional DB persistence
      map-utils.ts               Haversine distance, mode styling, stop expense aggregation
    simulator/scenarios.ts       Browser-local what-if scenario storage & fingerprinting
    dates.ts                     Trip-time-zone date helpers
    auth.test.ts                 Retryable & deduplicated anonymous sign-in tests
    realtime.ts                  Live updates (signs in before subscribing so RLS applies)
    demo.ts                      One-tap demo trip builder (with route coordinates)
supabase/
  migrations/                    SQL to paste into Supabase (in order)
  tests/schema.test.ts           Runs the migrations in PGlite as different users with RLS on
  tests/acceptance.test.ts       SPEC §9 Rajasthan & §5 edge-case/concurrency acceptance tests
```

---

## Testing

```bash
npm test
```

**152 tests** across 20 files:
- **Money logic & simulator:** equal / exact / weighted splits, largest-remainder rounding (thousands of random cases), late joiners and early leavers, balances (`balances.test.ts` with overflow/validation checks), analytics (`analytics.test.ts`), settlement (circular debts, at most n − 1 payments, 500 random trips that must settle to zero), the full SPEC §9 scenario, OWASP-sanitized CSV/UPI helpers, pure `simulate()` what-if projections, and `localStorage` scenario helpers.
- **Auth & state:** `auth.test.ts` (concurrent sign-in deduplication and retry after transient failure).
- **Optimal settlement:**
  - the greedy counterexample (4 payments, where greedy needed 5) and the zero-sum groups it finds
  - empty, all-zero, exact-match, circular and uneven-circular balances
  - one debtor with many creditors, and many debtors with one creditor
  - several independent groups
  - validation: duplicate ids, balances that don’t sum to zero, NaN / Infinity / fractions / unsafe integers
  - amounts near the 2⁵³ limit, input not changed, and the same output for any input order
  - exactly 16 people, and the fallback at 17, 25, 50 and 100 people
  - payments already recorded
  - **500 reproducible random groups** checked against an independent exhaustive (backtracking) solver: optimal in 500/500, with fewer payments than the old greedy in 39
  - 200 random groups of 9–16 people that must settle to exactly zero
  - a performance benchmark (4 → 100 people, repeated What-if recalculations, and `CompareSim` scenario batching)
- **Database & End-to-End Acceptance (PGlite):** runs the real migrations and acts as Aman, Riya, Karan, Neha and an outsider with Row Level Security on (`schema.test.ts` & `acceptance.test.ts`). It checks:
  - the full SPEC §9 Rajasthan workflow (route + train/car/bus modes + ₹9,000 hotel + Day 2 dinner + Day 3 Ajmer insert + Day 4 Neha join + ₹1,200 scooter + trip closure + exact settlement checked against the exhaustive reference solver)
  - all 9 SPEC §5 edge cases including admin overrides, early departures, exact splits, multi-client concurrent expense creation, versioned conflict rejection (`40001`), and concurrent stop-insertion (`23505`) recovery
  - creating and joining trips
  - the late-joiner rule enforced in the database
  - edit conflicts, conditional stop coordinate persistence (`lat is null`), and inserting stops at the same spot at the same moment
  - closed-trip read-only rules (including stop coordinate updates) and the last-admin guard
  - cross-trip integrity, tampered share rejection, and creator/admin deletion rules
  - minimal table privileges, so outsiders see nothing
  - cascade deletes
- **Dates, route ordering, geocoding & map utilities:** date/time-zone helpers, fractional stop positioning, Nominatim response parsing, coordinate validation, 1 req/sec rate limiting, caching, request deduplication, Haversine distances, and stop-expense aggregation.

---

## Security and data integrity

- **Row Level Security** on every table: only trip members can read a trip, only admins manage members and settings, and outsiders get nothing.
- **Minimal grants**: expenses can only be written through the validated `save_expense` function, which:
  - checks the shares add up exactly to the amount
  - checks everyone in the split belongs to the trip
  - enforces the late-joiner rule for non-admins
  - saves the expense and its shares together, in one transaction
- **Composite foreign keys** make it impossible for an expense, share or payment to reference a person from another trip.
- **Optimistic locking** (`version` columns) prevents lost updates when people edit at the same time.
- No secrets in the repo; the only key used in the browser is the Supabase anon key.

---

## Open-source libraries and boilerplate

Declared as required by the rules:
- [create-next-app](https://nextjs.org/docs/app/api-reference/cli/create-next-app) (initial boilerplate)
- [Next.js](https://nextjs.org) and [React](https://react.dev)
- [Tailwind CSS](https://tailwindcss.com) and [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css)
- [shadcn/ui](https://ui.shadcn.com) components (with [Base UI](https://base-ui.com), `cn`, [class-variance-authority](https://cva.style))
- [lucide-react](https://lucide.dev) icons
- [Supabase JS](https://github.com/supabase/supabase-js) and `@supabase/ssr`
- [Recharts](https://recharts.org)
- [Leaflet](https://leafletjs.com) and [React Leaflet](https://react-leaflet.js.org) (interactive OpenStreetMap route map)
- [Sonner](https://sonner.emilkowal.ski) toasts and [next-themes](https://github.com/pacocoursey/next-themes)
- [Vitest](https://vitest.dev) and [PGlite](https://pglite.dev)

**AI assistance (disclosed):** this project was built with AI coding assistants: [Claude Code](https://claude.com/claude-code) (Anthropic) and Google Antigravity. ChatGPT (OpenAI) was also used for planning and writing prompts. Every feature was reviewed and tested, and all money logic is deterministic code in this repository; no AI runs in the app. AI-assisted code can resemble existing public code, so originality can’t be fully guaranteed. Established techniques are credited where used (for example, optimal account balancing above).

### Known limitations
- Guest identities live in the browser. Opening the invite link on a new device joins as a new person, unless you claim an admin-added spot.
- Only currencies with 2 decimal places are supported, because amounts are stored in hundredths.
- Settlement is provably minimal for up to 16 people with a non-zero balance; larger groups use a fast fallback that is correct but not always minimal.
- Stops are reordered with ↑/↓ buttons (accessible and reliable on phones) rather than drag-and-drop.
- Route map polylines show approximate straight-line sequence (Haversine distance) rather than turn-by-turn road, rail, or flight navigation; if public Nominatim is rate-limited or cannot locate a remote stop, travellers can retry or enter manual coordinates in the stop dialog.
