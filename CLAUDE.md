@AGENTS.md

# TripSplit — project guide for Claude

Hackathon project. Full problem statement: `SPEC.md` (source of truth). Deadline 8 Dec 18:00 IST.

## Stack
- Next.js (App Router, `src/`), TypeScript, Tailwind CSS v4, shadcn/ui, lucide-react icons
- Supabase: Postgres + Realtime + Anonymous Auth (`@supabase/supabase-js`, `@supabase/ssr`)
- Recharts for charts, Vitest for tests
- Deploy on Vercel

## Non-negotiable rules
- **Money is integer paise** (`bigint` in DB, `number` integer in TS). Never floats for amounts. Format only at display time.
- **All money logic lives in `src/lib/money/`** as pure, deterministic TS functions with Vitest tests. Never computed by an LLM.
- Equal splits use largest-remainder rounding so shares sum exactly to the total.
- Split membership is decided when an expense is saved (stored in `expense_shares`); balances are always derived from stored shares.
- Late joiner / early leaver: a member is eligible for an expense by default only if `joined_at <= expense_date` and (`left_at` is null or `left_at >= expense_date`). Admin can override.
- Stops are ordered by a fractional `position` (double precision). Use `src/lib/route/position.ts` (`positionBetween`, `positionForMove`); never renumber everything. A unique-violation (23505) on insert means someone used the same spot: recompute and retry.
- Concurrent edits: rows carry a `version` int that a DB trigger bumps; updates use `.eq('version', v)` and treat 0 rows as a conflict. `save_expense` raises SQLSTATE 40001 on conflict.
- Database: single migration `supabase/migrations/20261207000000_init.sql` (paste into Supabase SQL editor). Row types in `src/lib/db/types.ts` (keep in sync by hand). Expenses are written ONLY via the `save_expense` RPC (validates shares, enforces late-joiner rule for non-admins). Trips via `create_trip`, joining via `get_trip_preview` + `join_trip` (optional `p_joined_at` to backdate, never later than now).
- `supabase/tests/schema.test.ts` runs ALL migrations in PGlite with RLS as different users, starting from zero table privileges (like a new Supabase project). Add a test there for any SQL change. Never edit an applied migration; add a new numbered file (the user pastes each new file into the Supabase SQL editor). Postgres regex repetition counts max at 255.
- Auth: anonymous sign-in per browser (`ensureSignedIn()` in `src/lib/auth.ts`). Trip data: `TripProvider`/`useTrip()` in `src/lib/trip-context.tsx`. Live updates: `useTripChanges(tripId, tables, refetch)` in `src/lib/realtime.ts`, which must sign in and call `realtime.setAuth` BEFORE subscribing (otherwise RLS silently drops every event).
- Versioned updates from the client: `updateVersioned()` in `src/lib/db/mutations.ts`. User-facing errors: `friendlyError()` in `src/lib/errors.ts`. Join/leave days are stored as `dayToTimestamp(day)` (12:00 UTC) from `src/lib/dates.ts`.
- Testing two users locally: open one session on http://localhost:3000 and another on http://127.0.0.1:3000 (separate sign-ins; 127.0.0.1 is in `allowedDevOrigins`).
- Secrets only in `.env.local` (gitignored). Every new env var goes in `.env.example`.
- External APIs (maps, Gemini) must fail gracefully; core app works without them.
- Mobile first. Every data view needs loading, empty and error states.
- **Next.js 16 with `cacheComponents: true`**: any server code reading `params`, `cookies()`, `headers()` or uncached data must be inside `<Suspense>`, or `npm run build` fails. Trip tabs are mostly Client Components (Supabase + Realtime), reading the trip id via `useParams()`. Check `node_modules/next/dist/docs/` before using unfamiliar Next APIs (e.g. `proxy.ts` replaces `middleware.ts`).
- Run `npm test` and `npm run build` before every commit.

## Commands
- `npm run dev` — dev server
- `npm run build` — production build (must pass before deploy)
- `npm test` — Vitest

## Acceptance criteria (SPEC.md §5 — test each on the live site)
- Mid-trip joiner not charged for earlier expenses unless explicitly included
- Early leaver not charged after exit
- Partial splits affect only selected people
- Payer's own share not owed to themselves
- Uneven amounts: shares sum exactly to total
- Circular debts simplified in settlement
- Simultaneous edits: no data loss
- Stop inserted in the middle: order correct for everyone
- Travel mode change saved and shown for that leg

## Declared open-source libraries / boilerplate
create-next-app, Next.js, React, Tailwind CSS, tw-animate-css, shadcn/ui (Base UI, cn, class-variance-authority), lucide-react, Supabase JS + @supabase/ssr, Recharts, Leaflet, react-leaflet, Sonner, next-themes, Vitest, PGlite. Keep this list and the README's list in sync when adding libraries.
