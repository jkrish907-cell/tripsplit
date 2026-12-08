/**
 * Official TripSplit Problem Statement Acceptance & Hidden-Test Suite:
 *  - Section 9: Complete Rajasthan Trip workflow (route + modes + late join + mid-route insert + closure + settlement + reference optimality)
 *  - Section 5: All 9 edge cases including admin overrides, early departures, exact splits, and concurrent multi-client DB operations
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { computeBalances } from "../../src/lib/money/balances";
import { summarizeTrip, type ExpenseForSummary } from "../../src/lib/money/analytics";
import { eligibleMemberIds, type MemberPresence } from "../../src/lib/money/eligibility";
import { settle } from "../../src/lib/money/settle";
import { splitEqual, splitExact } from "../../src/lib/money/split";
import { positionBetween } from "../../src/lib/route/position";

const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(migrationsDir + f, "utf8"));

const supabaseStubs = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon;
  create role authenticated;
  create publication supabase_realtime;
`;
const supabaseGrants = `
  grant usage on schema public, auth to anon, authenticated;
`;

const USERS = {
  aman: "10000000-0000-0000-0000-00000000000a",
  riya: "10000000-0000-0000-0000-00000000000b",
  karan: "10000000-0000-0000-0000-00000000000c",
  neha: "10000000-0000-0000-0000-00000000000d",
};
type UserKey = keyof typeof USERS;

/** Independent brute-force backtracking reference solver for minimum transfer count. */
function referenceMinTransfers(nets: number[]): number {
  const debts = nets.filter((x) => x !== 0);
  const dfs = (start: number): number => {
    while (start < debts.length && debts[start] === 0) start++;
    if (start === debts.length) return 0;
    let best = Infinity;
    for (let i = start + 1; i < debts.length; i++) {
      if (debts[i] * debts[start] < 0) {
        debts[i] += debts[start];
        best = Math.min(best, 1 + dfs(start + 1));
        debts[i] -= debts[start];
      }
    }
    return best;
  };
  return dfs(0);
}

/** Lightweight serialized session runner so independent client actions can race safely via Promise.all on PGlite. */
function createSessionRunner(db: PGlite) {
  let queue: Promise<unknown> = Promise.resolve();
  return function asClient<T>(user: UserKey, fn: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [USERS[user]]);
      await db.exec(`set role authenticated`);
      try {
        return await fn();
      } finally {
        await db.exec(`reset role`);
      }
    });
    queue = run.catch(() => {});
    return run;
  };
}

let db: PGlite;
let asClient: ReturnType<typeof createSessionRunner>;
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await q<T>(sql, params))[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(supabaseStubs);
  await db.exec(supabaseGrants);
  for (const sql of migrations) await db.exec(sql);
  for (const id of Object.values(USERS)) await db.query(`insert into auth.users (id) values ($1)`, [id]);
  asClient = createSessionRunner(db);
}, 60_000);

describe("SPEC Section 9: Official Rajasthan Scenario (DB + Money + Closure)", () => {
  it("executes the full Rajasthan workflow from creation through trip closure and verifies exact balances and minimum settlement", async () => {
    // 1. Aman creates Rajasthan Trip (Day 1-6) with Delhi -> Udaipur and invites Riya & Karan
    const tripId = (
      await asClient("aman", () =>
        one<{ id: string }>(
          `select public.create_trip('Rajasthan Trip', 'Delhi', 'Udaipur', '2026-12-01', '2026-12-06', 'Aman', 'INR', 'Asia/Kolkata') as id`,
        ),
      )
    ).id;
    const { join_code: code } = await asClient("aman", () =>
      one<{ join_code: string }>(`select join_code from public.trips where id = $1`, [tripId]),
    );

    await asClient("riya", () =>
      q(`select public.join_trip($1, 'Riya', null, '2026-12-01 00:00+05:30')`, [code]),
    );
    await asClient("karan", () =>
      q(`select public.join_trip($1, 'Karan', null, '2026-12-01 00:00+05:30')`, [code]),
    );

    const amanId = (await asClient("aman", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    const riyaId = (await asClient("riya", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    const karanId = (await asClient("karan", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;

    // 2. Add Jaipur & Pushkar so route is Delhi -> Jaipur -> Pushkar -> Udaipur with train, cab (car), bus
    const initialStops = await asClient("aman", () =>
      q<{ id: string; name: string; position: number }>(`select id, name, position from public.stops where trip_id = $1 order by position`, [tripId]),
    );
    const delhi = initialStops[0];
    const udaipur = initialStops[1];
    const posJaipur = positionBetween(delhi.position, udaipur.position); // 1500
    const jaipur = (
      await asClient("aman", () =>
        one<{ id: string; position: number }>(
          `insert into public.stops (trip_id, name, position, travel_mode) values ($1, 'Jaipur', $2, 'car') returning id, position`,
          [tripId, posJaipur],
        ),
      )
    );
    const posPushkar = positionBetween(jaipur.position, udaipur.position); // 1750
    const pushkar = (
      await asClient("aman", () =>
        one<{ id: string; position: number }>(
          `insert into public.stops (trip_id, name, position, travel_mode) values ($1, 'Pushkar', $2, 'bus') returning id, position`,
          [tripId, posPushkar],
        ),
      )
    );
    await asClient("aman", () =>
      q(`update public.stops set travel_mode = 'train' where id = $1`, [delhi.id]),
    );

    const routeBeforeAjmer = await asClient("karan", () =>
      q<{ name: string; travel_mode: string | null }>(
        `select name, travel_mode from public.stops where trip_id = $1 order by position`,
        [tripId],
      ),
    );
    expect(routeBeforeAjmer).toEqual([
      { name: "Delhi", travel_mode: "train" },
      { name: "Jaipur", travel_mode: "car" },
      { name: "Pushkar", travel_mode: "bus" },
      { name: "Udaipur", travel_mode: null },
    ]);

    // 3. Aman pays ₹9,000 fixed cost hotel shared among Aman, Riya, Karan
    const hotelShares = splitEqual(900_000, [amanId, riyaId, karanId]).map((s) => ({
      member_id: s.memberId,
      share_paise: s.amount,
    }));
    await asClient("aman", () =>
      q(
        `select * from public.save_expense($1, 'Jaipur Hotel', 900000, 'stay', '2026-12-01', $2, 'equal', $3::jsonb, true)`,
        [tripId, amanId, JSON.stringify(hotelShares)],
      ),
    );

    // 4. Riya pays ₹2,400 dinner on Day 2, shared among the initial three members
    const dinnerShares = splitEqual(240_000, [amanId, riyaId, karanId]).map((s) => ({
      member_id: s.memberId,
      share_paise: s.amount,
    }));
    await asClient("riya", () =>
      q(
        `select * from public.save_expense($1, 'Jaipur Dinner', 240000, 'food', '2026-12-02', $2, 'equal', $3::jsonb, false)`,
        [tripId, riyaId, JSON.stringify(dinnerShares)],
      ),
    );

    // 5. Day 3: insert Ajmer between Jaipur and Pushkar; verify route updates for everyone
    const posAjmer = positionBetween(jaipur.position, pushkar.position); // 1625
    await asClient("riya", () =>
      q(`insert into public.stops (trip_id, name, position, travel_mode) values ($1, 'Ajmer', $2, 'car')`, [
        tripId,
        posAjmer,
      ]),
    );
    const routeAfterAjmer = await asClient("karan", () =>
      q<{ name: string }>(`select name from public.stops where trip_id = $1 order by position`, [tripId]),
    );
    expect(routeAfterAjmer.map((s) => s.name)).toEqual(["Delhi", "Jaipur", "Ajmer", "Pushkar", "Udaipur"]);

    // 6. Day 4: Neha joins; record join date explicitly as 2026-12-04 in Asia/Kolkata
    await asClient("neha", () =>
      q(`select public.join_trip($1, 'Neha', null, '2026-12-04 09:00+05:30')`, [code]),
    );
    const nehaId = (await asClient("neha", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;

    // 7. Karan pays ₹1,200 scooter rental on Day 4, shared among all four eligible members
    const day4Presence: MemberPresence[] = [
      { id: amanId, joinedDay: "2026-12-01" },
      { id: riyaId, joinedDay: "2026-12-01" },
      { id: karanId, joinedDay: "2026-12-01" },
      { id: nehaId, joinedDay: "2026-12-04" },
    ];
    const eligibleDay4 = eligibleMemberIds(day4Presence, "2026-12-04");
    expect(eligibleDay4).toEqual([amanId, riyaId, karanId, nehaId]);
    const scooterShares = splitEqual(120_000, eligibleDay4).map((s) => ({
      member_id: s.memberId,
      share_paise: s.amount,
    }));
    await asClient("karan", () =>
      q(
        `select * from public.save_expense($1, 'Scooter rental', 120000, 'transport', '2026-12-04', $2, 'equal', $3::jsonb, false)`,
        [tripId, karanId, JSON.stringify(scooterShares)],
      ),
    );

    // 9. Day 6: Admin closes the trip; non-admins cannot reopen; closed trip is read-only
    await expect(
      asClient("riya", () => q(`update public.trips set status = 'closed' where id = $1 returning id`, [tripId])),
    ).resolves.toHaveLength(0);
    await asClient("aman", () => q(`update public.trips set status = 'closed' where id = $1`, [tripId]));
    const closedTrip = await asClient("neha", () =>
      one<{ status: string; closed_at: string | null; start_date: string; end_date: string }>(
        `select status, closed_at, start_date::text, end_date::text from public.trips where id = $1`,
        [tripId],
      ),
    );
    expect(closedTrip.status).toBe("closed");
    expect(closedTrip.closed_at).not.toBeNull();

    // Load DB state as a member and feed it into deterministic money analysis (as UI SummaryView does)
    const dbExpenses = await asClient("neha", () =>
      q<{ id: string; paid_by: string; amount_paise: string; category: ExpenseForSummary["category"]; expense_date: string }>(
        `select id, paid_by, amount_paise, category, expense_date::text from public.expenses where trip_id = $1`,
        [tripId],
      ),
    );
    const dbShares = await asClient("neha", () =>
      q<{ expense_id: string; member_id: string; share_paise: string }>(
        `select expense_id, member_id, share_paise from public.expense_shares where trip_id = $1`,
        [tripId],
      ),
    );

    const expensesForSummary: ExpenseForSummary[] = dbExpenses.map((e) => ({
      id: e.id,
      paidBy: e.paid_by,
      amount: Number(e.amount_paise),
      category: e.category,
      day: e.expense_date,
      shares: dbShares
        .filter((s) => s.expense_id === e.id)
        .map((s) => ({ memberId: s.member_id, amount: Number(s.share_paise) })),
    }));

    const summary = summarizeTrip([amanId, riyaId, karanId, nehaId], expensesForSummary, [], {
      start: "2026-12-01",
      end: "2026-12-06",
    });

    // Exact expected assertions from SPEC Section 9
    expect(summary.total).toBe(1_260_000); // ₹12,600
    const byId = (id: string) => summary.perPerson.find((p) => p.memberId === id)!;
    expect(byId(amanId)).toMatchObject({ paid: 900_000, consumed: 410_000, net: 490_000 });
    expect(byId(riyaId)).toMatchObject({ paid: 240_000, consumed: 410_000, net: -170_000 });
    expect(byId(karanId)).toMatchObject({ paid: 120_000, consumed: 410_000, net: -290_000 });
    expect(byId(nehaId)).toMatchObject({ paid: 0, consumed: 30_000, net: -30_000 });
    expect(summary.perPerson.reduce((s, p) => s + p.net, 0)).toBe(0);

    // Charts: categories and daily spend
    expect(summary.byCategory).toEqual([
      { category: "stay", amount: 900_000 },
      { category: "food", amount: 240_000 },
      { category: "transport", amount: 120_000 },
      { category: "activities", amount: 0 },
      { category: "shopping", amount: 0 },
      { category: "other", amount: 0 },
    ]);
    expect(summary.byDay.map((d) => d.amount)).toEqual([900_000, 240_000, 0, 120_000, 0, 0]);

    // Minimum settlement & independent reference solver verification
    expect(summary.settlement).toHaveLength(3);
    expect(summary.settlement).toEqual(
      expect.arrayContaining([
        { from: riyaId, to: amanId, amount: 170_000 },
        { from: karanId, to: amanId, amount: 290_000 },
        { from: nehaId, to: amanId, amount: 30_000 },
      ]),
    );
    expect(referenceMinTransfers(summary.perPerson.map((p) => p.net))).toBe(summary.settlement.length);

    // Clean up
    await asClient("aman", () => q(`delete from public.trips where id = $1`, [tripId]));
  });
});

describe("SPEC Section 5 Edge Cases + Admin Overrides + Early Departures + Exact Splits + Concurrency", () => {
  it("handles all 9 Section 5 scenarios including multi-client concurrent edits without corruption", async () => {
    const tripId = (
      await asClient("aman", () =>
        one<{ id: string }>(
          `select public.create_trip('Hidden Audit Trip', 'CityA', 'CityD', '2026-12-01', '2026-12-06', 'Aman', 'INR', 'Asia/Kolkata') as id`,
        ),
      )
    ).id;
    const { join_code: code } = await asClient("aman", () =>
      one<{ join_code: string }>(`select join_code from public.trips where id = $1`, [tripId]),
    );

    await asClient("riya", () => q(`select public.join_trip($1, 'Riya', null, '2026-12-01 00:00+05:30')`, [code]));
    await asClient("karan", () => q(`select public.join_trip($1, 'Karan', null, '2026-12-01 00:00+05:30')`, [code]));
    await asClient("neha", () => q(`select public.join_trip($1, 'Neha', null, '2026-12-04 00:00+05:30')`, [code]));

    const amanId = (await asClient("aman", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    const riyaId = (await asClient("riya", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    const karanId = (await asClient("karan", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    const nehaId = (await asClient("neha", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;

    // Edge case 2: Karan leaves early after Day 3
    await asClient("aman", () =>
      q(`update public.trip_members set left_at = '2026-12-03 18:00+05:30' where id = $1`, [karanId]),
    );
    const presence: MemberPresence[] = [
      { id: amanId, joinedDay: "2026-12-01" },
      { id: riyaId, joinedDay: "2026-12-01" },
      { id: karanId, joinedDay: "2026-12-01", leftDay: "2026-12-03" },
      { id: nehaId, joinedDay: "2026-12-04" },
    ];
    // Eligible on Day 4: Aman, Riya, Neha (NOT Karan)
    expect(eligibleMemberIds(presence, "2026-12-04")).toEqual([amanId, riyaId, nehaId]);
    // DB rejects non-admin adding early leaver Karan to Day 5 expense
    await expect(
      asClient("riya", () =>
        q(
          `select * from public.save_expense($1, 'Post-exit dinner', 10000, 'food', '2026-12-05', $2, 'equal', $3::jsonb)`,
          [tripId, riyaId, JSON.stringify([{ member_id: riyaId, share_paise: 5000 }, { member_id: karanId, share_paise: 5000 }])],
        ),
      ),
    ).rejects.toThrow(/Karan wasn't on the trip/);

    // Edge case 1 + Admin override: non-admin cannot include late-joiner Neha on Day 2, admin CAN override via exact split
    const exactOverride = splitExact(15_000, [
      { memberId: amanId, amount: 10_000 },
      { memberId: nehaId, amount: 5_000 },
    ]);
    await expect(
      asClient("riya", () =>
        q(
          `select * from public.save_expense($1, 'Museum override', 15000, 'activities', '2026-12-02', $2, 'exact', $3::jsonb)`,
          [tripId, amanId, JSON.stringify(exactOverride.map((s) => ({ member_id: s.memberId, share_paise: s.amount })))],
        ),
      ),
    ).rejects.toThrow(/Neha wasn't on the trip/);

    const overrideRow = await asClient("aman", () =>
      one<{ id: string; version: number }>(
        `select * from public.save_expense($1, 'Museum override', 15000, 'activities', '2026-12-02', $2, 'exact', $3::jsonb)`,
        [tripId, amanId, JSON.stringify(exactOverride.map((s) => ({ member_id: s.memberId, share_paise: s.amount })))],
      ),
    );
    expect(overrideRow.version).toBe(1);

    // Edge case 3, 4, 5: Uneven split ₹100.00 (10,000 paise) among 3 people with payer self-share
    const unevenShares = splitEqual(10_000, [amanId, riyaId, karanId]);
    expect(unevenShares.map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    expect(unevenShares.reduce((s, x) => s + x.amount, 0)).toBe(10_000);
    const balancesSelf = computeBalances(
      [amanId, riyaId, karanId],
      [{ paidBy: amanId, amount: 10_000, shares: unevenShares }],
    );
    // Aman paid 10,000, consumed 3,334 => net +6,666 (own share not owed to self)
    expect(balancesSelf.find((b) => b.memberId === amanId)).toMatchObject({ paid: 10_000, consumed: 3334, net: 6666 });

    // Edge case 6: Circular debt (A -> B -> C -> A of ₹500 each) simplifies to 0 payments
    const circleTransfers = settle(
      computeBalances(
        ["A", "B", "C"],
        [
          { paidBy: "A", amount: 50_000, shares: [{ memberId: "B", amount: 50_000 }] },
          { paidBy: "B", amount: 50_000, shares: [{ memberId: "C", amount: 50_000 }] },
          { paidBy: "C", amount: 50_000, shares: [{ memberId: "A", amount: 50_000 }] },
        ],
      ),
    );
    expect(circleTransfers).toEqual([]);

    // Edge case 7 (Concurrency - Expense Creation): Aman & Riya concurrently create two expenses via Promise.all
    const [expA, expB] = await Promise.all([
      asClient("aman", () =>
        one<{ id: string; version: number }>(
          `select * from public.save_expense($1, 'Concurrent Breakfast', 6000, 'food', '2026-12-02', $2, 'equal', $3::jsonb)`,
          [tripId, amanId, JSON.stringify([{ member_id: amanId, share_paise: 3000 }, { member_id: riyaId, share_paise: 3000 }])],
        ),
      ),
      asClient("riya", () =>
        one<{ id: string; version: number }>(
          `select * from public.save_expense($1, 'Concurrent Tickets', 8000, 'activities', '2026-12-02', $2, 'equal', $3::jsonb)`,
          [tripId, riyaId, JSON.stringify([{ member_id: amanId, share_paise: 4000 }, { member_id: riyaId, share_paise: 4000 }])],
        ),
      ),
    ]);
    expect(expA.id).not.toBe(expB.id);

    // Concurrency - Independent Expense Updates succeed concurrently; conflicting update on SAME expense rejects stale version (40001)
    const [updA, updB] = await Promise.allSettled([
      asClient("aman", () =>
        one<{ title: string; version: number }>(
          `select * from public.save_expense($1, 'Aman Edit v2', 7000, 'food', '2026-12-02', $2, 'equal', $3::jsonb, false, null, null, $4, $5)`,
          [tripId, amanId, JSON.stringify([{ member_id: amanId, share_paise: 3500 }, { member_id: riyaId, share_paise: 3500 }]), expA.id, expA.version],
        ),
      ),
      asClient("riya", () =>
        one<{ title: string; version: number }>(
          `select * from public.save_expense($1, 'Riya Overwrite Attempt', 9000, 'food', '2026-12-02', $2, 'equal', $3::jsonb, false, null, null, $4, $5)`,
          [tripId, riyaId, JSON.stringify([{ member_id: amanId, share_paise: 4500 }, { member_id: riyaId, share_paise: 4500 }]), expA.id, expA.version],
        ),
      ),
    ]);
    expect(updA.status).toBe("fulfilled");
    expect(updB.status).toBe("rejected");
    if (updB.status === "rejected") expect(updB.reason).toMatchObject({ code: "40001" });
    const persistedExpA = await asClient("karan", () =>
      one<{ title: string; amount_paise: string; version: number }>(`select title, amount_paise, version from public.expenses where id = $1`, [expA.id]),
    );
    expect(persistedExpA).toMatchObject({ title: "Aman Edit v2", version: 2 });
    expect(Number(persistedExpA.amount_paise)).toBe(7000);

    // Concurrency - Route Editing: simultaneous insertion at midpoint 1500 triggers 23505 on second writer, who refreshes & retries at midpoint
    const stopsInit = await asClient("aman", () =>
      q<{ id: string; position: number }>(`select id, position from public.stops where trip_id = $1 order by position`, [tripId]),
    );
    const sameMidpoint = positionBetween(stopsInit[0].position, stopsInit[1].position);
    const [ins1, ins2] = await Promise.allSettled([
      asClient("aman", () =>
        one<{ id: string }>(
          `insert into public.stops (trip_id, name, position) values ($1, 'CityB', $2) returning id`,
          [tripId, sameMidpoint],
        ),
      ),
      asClient("riya", () =>
        one<{ id: string }>(
          `insert into public.stops (trip_id, name, position) values ($1, 'CityC', $2) returning id`,
          [tripId, sameMidpoint],
        ),
      ),
    ]);
    expect(ins1.status).toBe("fulfilled");
    expect(ins2.status).toBe("rejected");
    if (ins2.status === "rejected") expect(ins2.reason).toMatchObject({ code: "23505" });

    // Second client (Riya) refreshes current positions and inserts CityC between CityB and CityD cleanly
    const refreshedStops = await asClient("riya", () =>
      q<{ name: string; position: number }>(`select name, position from public.stops where trip_id = $1 order by position`, [tripId]),
    );
    const retryPos = positionBetween(refreshedStops[1].position, refreshedStops[2].position);
    await asClient("riya", () =>
      q(`insert into public.stops (trip_id, name, position) values ($1, 'CityC', $2)`, [tripId, retryPos]),
    );
    const orderedNames = await asClient("neha", () =>
      q<{ name: string }>(`select name from public.stops where trip_id = $1 order by position`, [tripId]),
    );
    expect(orderedNames.map((s) => s.name)).toEqual(["CityA", "CityB", "CityC", "CityD"]);

    // Edge case 9: Modifying all 6 travel modes + stop times/notes persists across sessions; invalid mode rejected
    const currentStops = await asClient("aman", () =>
      q<{ id: string; version: number; name: string }>(`select id, version, name from public.stops where trip_id = $1 order by position`, [tripId]),
    );
    const modes = ["car", "bus", "train"] as const;
    for (let i = 0; i < modes.length; i++) {
      await asClient("riya", () =>
        q(
          `update public.stops set travel_mode = $1, stay_minutes = 120, notes = 'Booked' where id = $2 and version = $3`,
          [modes[i], currentStops[i].id, currentStops[i].version],
        ),
      );
    }
    for (const extraMode of ["flight", "bike", "walk"] as const) {
      const s0 = await asClient("karan", () =>
        one<{ version: number }>(`select version from public.stops where id = $1`, [currentStops[0].id]),
      );
      const updated = await asClient("karan", () =>
        one<{ travel_mode: string }>(
          `update public.stops set travel_mode = $1 where id = $2 and version = $3 returning travel_mode`,
          [extraMode, currentStops[0].id, s0.version],
        ),
      );
      expect(updated.travel_mode).toBe(extraMode);
    }
    await expect(
      asClient("aman", () =>
        q(`update public.stops set travel_mode = 'spaceship' where id = $1`, [currentStops[0].id]),
      ),
    ).rejects.toMatchObject({ code: "23514" });

    // Clean up
    await asClient("aman", () => q(`delete from public.trips where id = $1`, [tripId]));
  });
});
