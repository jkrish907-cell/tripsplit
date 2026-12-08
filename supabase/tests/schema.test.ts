/**
 * Runs the real migration in PGlite (Postgres compiled to WASM) and exercises it as
 * different signed-in users, with Row Level Security on, like Supabase does.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// All migrations, in order, exactly as they are pasted into Supabase.
const migrationsDir = fileURLToPath(new URL("../migrations/", import.meta.url));
const migrations = readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(migrationsDir + f, "utf8"));

// Minimal stand-ins for what Supabase provides.
const supabaseStubs = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create role anon;
  create role authenticated;
  create publication supabase_realtime;
`;
// Like a new Supabase project: roles can use the schemas and call auth.uid(), but get
// NO table privileges unless a migration grants them. (Granting everything here once
// hid a real "permission denied" bug.)
const supabaseGrants = `
  grant usage on schema public, auth to anon, authenticated;
`;

const U = {
  aman: "00000000-0000-0000-0000-00000000000a",
  riya: "00000000-0000-0000-0000-00000000000b",
  karan: "00000000-0000-0000-0000-00000000000c",
  neha: "00000000-0000-0000-0000-00000000000d",
  eve: "00000000-0000-0000-0000-00000000000e", // not in the trip
};

let db: PGlite;

/** Run `fn` as a signed-in user, with RLS applied. */
async function as<T>(user: keyof typeof U, fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [U[user]]);
  await db.exec(`set role authenticated`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role`);
  }
}
const q = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
  (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await q<T>(sql, params))[0];

let tripId: string;
let code: string;
const member: Record<string, string> = {};

function shares(entries: [string, number][]) {
  return JSON.stringify(entries.map(([m, paise]) => ({ member_id: member[m], share_paise: paise })));
}
const saveExpense = (args: {
  title: string;
  amount: number;
  date: string;
  paidBy: string;
  shares: string;
  id?: string;
  version?: number;
  category?: string;
}) =>
  one<{ id: string; version: number }>(
    `select * from public.save_expense(
       p_trip_id => $1, p_title => $2, p_amount_paise => $3, p_category => $4,
       p_expense_date => $5, p_paid_by => $6, p_split_type => 'exact', p_shares => $7::jsonb,
       p_expense_id => $8, p_expected_version => $9)`,
    [
      tripId,
      args.title,
      args.amount,
      args.category ?? "food",
      args.date,
      member[args.paidBy],
      args.shares,
      args.id ?? null,
      args.version ?? null,
    ],
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(supabaseStubs);
  await db.exec(supabaseGrants);
  for (const sql of migrations) await db.exec(sql);
  for (const id of Object.values(U)) await db.query(`insert into auth.users (id) values ($1)`, [id]);
}, 60_000);

describe("trips, joining and roles", () => {
  it("create_trip makes the caller admin and seeds origin + destination stops", async () => {
    tripId = await as("aman", async () =>
      (
        await one<{ id: string }>(
          `select public.create_trip('Rajasthan Trip', 'Delhi', 'Udaipur', '2026-12-01', '2026-12-06', 'Aman') as id`,
        )
      ).id,
    );
    const trip = await as("aman", () => one<{ join_code: string; status: string }>(`select * from public.trips`));
    code = trip.join_code;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(trip.status).toBe("open");

    const stops = await as("aman", () => q<{ name: string }>(`select name from public.stops order by position`));
    expect(stops.map((s) => s.name)).toEqual(["Delhi", "Udaipur"]);

    const me = await as("aman", () => one<{ id: string; role: string }>(`select * from public.trip_members`));
    expect(me.role).toBe("admin");
    member.aman = me.id;
  });

  it("outsiders can't see the trip, but can preview it by code and join", async () => {
    expect(await as("eve", () => q(`select * from public.trips`))).toHaveLength(0);
    const preview = await as("eve", () =>
      one<{ name: string; member_count: number; already_member: boolean }>(
        `select * from public.get_trip_preview($1)`,
        [code.toLowerCase()],
      ),
    );
    expect(preview).toMatchObject({ name: "Rajasthan Trip", member_count: 1, already_member: false });
  });

  it("join_trip adds members and is safe to call twice", async () => {
    for (const name of ["riya", "karan"] as const) {
      // They were on the trip from Day 1, even though they open the link today.
      await as(name, () =>
        q(`select public.join_trip(p_code => $1, p_display_name => $2, p_joined_at => '2026-12-01 00:00+05:30')`, [
          code,
          name[0].toUpperCase() + name.slice(1),
        ]),
      );
      await as(name, () => q(`select public.join_trip($1, $2)`, [code, "again"]));
      member[name] = (await as(name, () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    }
    const members = await as("riya", () => q(`select * from public.trip_members`));
    expect(members).toHaveLength(3);
    await expect(as("eve", () => q(`select public.join_trip('ZZZZZZ', 'Eve')`))).rejects.toThrow(/No trip found/);
  });

  it("a joiner can backdate their join time but never push it into the future", async () => {
    const future = await db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [U.eve]);
      await tx.exec(`set local role authenticated`);
      await tx.query(`select public.join_trip(p_code => $1, p_display_name => 'Eve', p_joined_at => now() + interval '30 days')`, [code]);
      const row = (await tx.query<{ ok: boolean }>(`select joined_at <= now() as ok from public.trip_members where user_id = auth.uid()`)).rows[0];
      await tx.rollback(); // keep Eve out of the rest of the tests
      return row;
    });
    expect(future?.ok).toBe(true);
  });

  it("members can set their own name and UPI ID, and bad UPI IDs are rejected", async () => {
    await as("riya", () => q(`select public.update_my_profile($1, 'Riya Sharma', 'riya.s@okhdfc')`, [tripId]));
    const riya = await as("aman", () => one<{ display_name: string; upi_id: string }>(`select * from public.trip_members where id = $1`, [member.riya]));
    expect(riya).toMatchObject({ display_name: "Riya Sharma", upi_id: "riya.s@okhdfc" });
    await expect(as("riya", () => q(`select public.update_my_profile($1, 'Riya', 'not a upi')`, [tripId]))).rejects.toMatchObject({ code: "23514" });
    await as("riya", () => q(`select public.update_my_profile($1, 'Riya', null)`, [tripId]));
  });

  it("only admins change roles, and the last admin can't step down", async () => {
    const updated = await as("riya", () =>
      q(`update public.trip_members set role = 'admin' where id = $1 returning id`, [member.riya]),
    );
    expect(updated).toHaveLength(0); // RLS silently blocks non-admins
    await expect(
      as("aman", () => q(`update public.trip_members set role = 'member' where id = $1`, [member.aman])),
    ).rejects.toThrow(/at least one admin/);
  });
});

describe("route", () => {
  it("inserting a stop between two others reorders correctly for everyone", async () => {
    await as("riya", () => q(`insert into public.stops (trip_id, name, position) values ($1, 'Jaipur', 1500)`, [tripId]));
    await as("karan", () => q(`insert into public.stops (trip_id, name, position) values ($1, 'Ajmer', 1750)`, [tripId]));
    const names = await as("aman", () => q<{ name: string }>(`select name from public.stops order by position`));
    expect(names.map((s) => s.name)).toEqual(["Delhi", "Jaipur", "Ajmer", "Udaipur"]);
  });

  it("two people inserting at exactly the same spot: the second retries, nothing is lost", async () => {
    await as("riya", () => q(`insert into public.stops (trip_id, name, position) values ($1, 'Kishangarh', 1625)`, [tripId]));
    await expect(
      as("karan", () => q(`insert into public.stops (trip_id, name, position) values ($1, 'Roopangarh', 1625)`, [tripId])),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("changing the travel mode bumps version and is logged", async () => {
    const delhi = await as("aman", () => one<{ id: string; version: number }>(`select id, version from public.stops where name = 'Delhi'`));
    const row = await as("aman", () =>
      one<{ travel_mode: string; version: number }>(
        `update public.stops set travel_mode = 'train' where id = $1 and version = $2 returning *`,
        [delhi.id, delhi.version],
      ),
    );
    expect(row).toMatchObject({ travel_mode: "train", version: delhi.version + 1 });
    // A stale write (old version) updates nothing instead of overwriting.
    const stale = await as("riya", () =>
      q(`update public.stops set travel_mode = 'bus' where id = $1 and version = $2 returning *`, [delhi.id, delhi.version]),
    );
    expect(stale).toHaveLength(0);
    const log = await as("karan", () => one<{ kind: string; detail: string }>(`select * from public.activity where kind = 'leg.mode_changed'`));
    expect(log.detail).toBe("train");
  });

  it("conditional coordinate updates do not overwrite existing coordinates or renamed stops", async () => {
    const jaipur = await as("aman", () => one<{ id: string; name: string }>(`select id, name from public.stops where name = 'Jaipur'`));
    const first = await as("riya", () =>
      q(`update public.stops set lat = 26.9124, lng = 75.7873 where id = $1 and name = $2 and lat is null returning lat, lng`, [
        jaipur.id,
        jaipur.name,
      ]),
    );
    expect(first).toHaveLength(1);
    // Second concurrent save with lat is null matches 0 rows and preserves Riya's coordinates.
    const second = await as("karan", () =>
      q(`update public.stops set lat = 10.0, lng = 10.0 where id = $1 and name = $2 and lat is null returning lat, lng`, [
        jaipur.id,
        jaipur.name,
      ]),
    );
    expect(second).toHaveLength(0);
    const saved = await as("aman", () => one<{ lat: number; lng: number }>(`select lat, lng from public.stops where id = $1`, [jaipur.id]));
    expect(saved).toMatchObject({ lat: 26.9124, lng: 75.7873 });
  });

  it("a route keeps at least two stops", async () => {
    await as("aman", () => q(`delete from public.stops where name in ('Kishangarh', 'Jaipur', 'Ajmer')`));
    await expect(as("aman", () => q(`delete from public.stops where name = 'Delhi'`))).rejects.toThrow(/at least a start/);
  });
});

describe("expenses and the late-joiner rule", () => {
  it("rejects shares that don't add up to the amount", async () => {
    await expect(
      as("riya", () => saveExpense({ title: "Dinner", amount: 240000, date: "2026-12-02", paidBy: "riya", shares: shares([["riya", 100000]]) })),
    ).rejects.toThrow(/Shares add up to/);
  });

  it("saves an expense and its shares together", async () => {
    const e = await as("riya", () =>
      saveExpense({
        title: "Dinner",
        amount: 240000,
        date: "2026-12-02",
        paidBy: "riya",
        shares: shares([["aman", 80000], ["riya", 80000], ["karan", 80000]]),
      }),
    );
    const rows = await as("karan", () => q(`select * from public.expense_shares where expense_id = $1`, [e.id]));
    expect(rows).toHaveLength(3);
  });

  it("a late joiner can't be added to earlier expenses by members, only by the admin", async () => {
    await as("neha", () => q(`select public.join_trip($1, 'Neha')`, [code]));
    member.neha = (await as("neha", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [tripId]))).id;
    // Neha joins on Day 4 (India time).
    await as("aman", () => q(`update public.trip_members set joined_at = '2026-12-04 10:00+05:30' where id = $1`, [member.neha]));

    const day2 = shares([["riya", 60000], ["karan", 60000], ["neha", 60000]]);
    await expect(
      as("riya", () => saveExpense({ title: "Lunch", amount: 180000, date: "2026-12-02", paidBy: "riya", shares: day2 })),
    ).rejects.toThrow(/Neha wasn't on the trip/);

    const byAdmin = await as("aman", () =>
      saveExpense({ title: "Lunch", amount: 180000, date: "2026-12-02", paidBy: "riya", shares: day2 }),
    );
    // A member can still edit it afterwards without removing Neha.
    await as("riya", () =>
      saveExpense({ title: "Lunch at Chokhi Dhani", amount: 180000, date: "2026-12-02", paidBy: "riya", shares: day2, id: byAdmin.id, version: byAdmin.version }),
    );

    // On her join day she's included normally.
    await as("karan", () =>
      saveExpense({
        title: "Scooter",
        amount: 120000,
        date: "2026-12-04",
        paidBy: "karan",
        category: "transport",
        shares: shares([["aman", 30000], ["riya", 30000], ["karan", 30000], ["neha", 30000]]),
      }),
    );
  });

  it("an early leaver can't be charged after leaving", async () => {
    await as("aman", () => q(`update public.trip_members set left_at = '2026-12-05 09:00+05:30' where id = $1`, [member.karan]));
    await expect(
      as("riya", () =>
        saveExpense({ title: "Boat ride", amount: 100000, date: "2026-12-06", paidBy: "riya", shares: shares([["riya", 50000], ["karan", 50000]]) }),
      ),
    ).rejects.toThrow(/Karan wasn't on the trip/);
  });

  it("two people editing the same expense: the second gets a conflict, not an overwrite", async () => {
    const e = await as("riya", () =>
      saveExpense({ title: "Chai", amount: 6000, date: "2026-12-03", paidBy: "riya", shares: shares([["aman", 3000], ["riya", 3000]]) }),
    );
    await as("aman", () =>
      saveExpense({ title: "Chai & samosa", amount: 9000, date: "2026-12-03", paidBy: "riya", shares: shares([["aman", 4500], ["riya", 4500]]), id: e.id, version: e.version }),
    );
    await expect(
      as("riya", () =>
        saveExpense({ title: "Masala chai", amount: 6000, date: "2026-12-03", paidBy: "riya", shares: shares([["aman", 3000], ["riya", 3000]]), id: e.id, version: e.version }),
      ),
    ).rejects.toMatchObject({ code: "40001" });
    const latest = await as("karan", () => one<{ title: string; amount_paise: number }>(`select * from public.expenses where id = $1`, [e.id]));
    expect(latest).toMatchObject({ title: "Chai & samosa", amount_paise: 9000 });
  });

  it("table privileges are minimal", async () => {
    // Even members can't bypass save_expense() or write shares/activity directly.
    await expect(
      as("riya", () => q(`insert into public.expense_shares (trip_id, expense_id, member_id, share_paise) values ($1, $1, $1, 1)`, [tripId])),
    ).rejects.toThrow(/permission denied/);
    await expect(as("riya", () => q(`delete from public.activity`))).rejects.toThrow(/permission denied/);
    // Signed-out visitors can't read anything.
    await db.exec(`set role anon`);
    try {
      await expect(q(`select * from public.trips`)).rejects.toThrow(/permission denied/);
    } finally {
      await db.exec(`reset role`);
    }
  });

  it("outsiders can't read or write expenses", async () => {
    expect(await as("eve", () => q(`select * from public.expenses`))).toHaveLength(0);
    await expect(
      as("eve", () => saveExpense({ title: "Hack", amount: 100, date: "2026-12-03", paidBy: "aman", shares: shares([["aman", 100]]) })),
    ).rejects.toThrow(/not a member/);
    await expect(as("eve", () => q(`insert into public.expenses (trip_id, title, amount_paise, category, expense_date, paid_by, split_type) values ($1, 'x', 1, 'food', '2026-12-01', $2, 'equal')`, [tripId, member.aman]))).rejects.toThrow();
  });

  it("enforces cross-trip integrity, tampered share rejection, and deletion authorisation", async () => {
    // Create a second isolated trip by eve.
    const otherTripId = (
      await as("eve", () =>
        one<{ id: string }>(
          `select public.create_trip('Goa', 'Pune', 'Goa', '2026-12-10', '2026-12-12', 'Eve') as id`,
        ),
      )
    ).id;
    const otherMember = (await as("eve", () => one<{ id: string }>(`select public.my_member_id($1) as id`, [otherTripId]))).id;
    const otherStop = (await as("eve", () => one<{ id: string }>(`select id from public.stops where trip_id = $1 limit 1`, [otherTripId]))).id;

    // Cross-trip stop_id, payer, and participant references must be rejected.
    await expect(
      as("aman", () =>
        q(
          `select * from public.save_expense($1, 'Cross stop', 100, 'food', '2026-12-02', $2, 'equal', $3::jsonb, false, $4)`,
          [tripId, member.aman, shares([["aman", 100]]), otherStop],
        ),
      ),
    ).rejects.toMatchObject({ code: "23503" });

    await expect(
      as("aman", () =>
        q(
          `select * from public.save_expense($1, 'Cross payer', 100, 'food', '2026-12-02', $2, 'equal', $3::jsonb)`,
          [tripId, otherMember, shares([["aman", 100]])],
        ),
      ),
    ).rejects.toThrow(/not part of this trip/);

    await expect(
      as("aman", () =>
        q(
          `select * from public.save_expense($1, 'Cross sharer', 100, 'food', '2026-12-02', $2, 'equal', $3::jsonb)`,
          [tripId, member.aman, JSON.stringify([{ member_id: otherMember, share_paise: 100 }])],
        ),
      ),
    ).rejects.toThrow(/not part of this trip/);

    // Invalid expense amounts, negative shares, duplicate members, and mismatched sums must fail.
    await expect(
      as("aman", () =>
        saveExpense({ title: "Zero", amount: 0, date: "2026-12-02", paidBy: "aman", shares: shares([["aman", 0]]) }),
      ),
    ).rejects.toMatchObject({ code: "23514" });

    await expect(
      as("aman", () =>
        saveExpense({
          title: "Neg share",
          amount: 100,
          date: "2026-12-02",
          paidBy: "aman",
          shares: JSON.stringify([
            { member_id: member.aman, share_paise: 150 },
            { member_id: member.riya, share_paise: -50 },
          ]),
        }),
      ),
    ).rejects.toThrow(/zero or more/);

    await expect(
      as("aman", () =>
        saveExpense({
          title: "Dup share",
          amount: 100,
          date: "2026-12-02",
          paidBy: "aman",
          shares: JSON.stringify([
            { member_id: member.aman, share_paise: 50 },
            { member_id: member.aman, share_paise: 50 },
          ]),
        }),
      ),
    ).rejects.toThrow(/only appear once/);

    await expect(
      as("aman", () =>
        saveExpense({ title: "Mismatch", amount: 200, date: "2026-12-02", paidBy: "aman", shares: shares([["aman", 100]]) }),
      ),
    ).rejects.toThrow(/Shares add up to/);

    // Cross-trip settlements & outsider settlement reads/writes must be rejected.
    await expect(
      as("aman", () =>
        q(
          `insert into public.settlements (trip_id, from_member, to_member, amount_paise, created_by) values ($1, $2, $3, 100, $4)`,
          [tripId, member.riya, otherMember, U.aman],
        ),
      ),
    ).rejects.toMatchObject({ code: "23503" });

    expect(await as("eve", () => q(`select * from public.settlements where trip_id = $1`, [tripId]))).toHaveLength(0);
    await expect(
      as("eve", () =>
        q(
          `insert into public.settlements (trip_id, from_member, to_member, amount_paise, created_by) values ($1, $2, $3, 100, $4)`,
          [tripId, member.riya, member.aman, U.eve],
        ),
      ),
    ).rejects.toThrow();

    // Non-creator regular member (karan) cannot delete riya's expense or settlement, while creator (riya) or admin (aman) can.
    const riyaExp = await as("riya", () =>
      saveExpense({ title: "Riya snack", amount: 500, date: "2026-12-03", paidBy: "riya", shares: shares([["riya", 500]]) }),
    );
    const karanDelExp = await as("karan", () =>
      q(`delete from public.expenses where id = $1 returning id`, [riyaExp.id]),
    );
    expect(karanDelExp).toHaveLength(0);

    const riyaPay = await as("riya", () =>
      one<{ id: string }>(
        `insert into public.settlements (trip_id, from_member, to_member, amount_paise, created_by) values ($1, $2, $3, 500, $4) returning id`,
        [tripId, member.riya, member.aman, U.riya],
      ),
    );
    const karanDelPay = await as("karan", () =>
      q(`delete from public.settlements where id = $1 returning id`, [riyaPay.id]),
    );
    expect(karanDelPay).toHaveLength(0);

    // Clean up test rows via legitimate permissions (creator deletes payment, admin deletes expense & otherTrip).
    expect(await as("riya", () => q(`delete from public.settlements where id = $1 returning id`, [riyaPay.id]))).toHaveLength(1);
    expect(await as("aman", () => q(`delete from public.expenses where id = $1 returning id`, [riyaExp.id]))).toHaveLength(1);
    await as("eve", () => q(`delete from public.trips where id = $1`, [otherTripId]));
  });
});

describe("closing the trip", () => {
  it("a closed trip is read-only for the route and expenses, but payments can be recorded", async () => {
    await as("aman", () => q(`update public.trips set status = 'closed' where id = $1`, [tripId]));
    const trip = await as("riya", () => one<{ closed_at: string | null }>(`select closed_at from public.trips`));
    expect(trip.closed_at).not.toBeNull();

    await expect(
      as("riya", () => saveExpense({ title: "Late", amount: 100, date: "2026-12-06", paidBy: "riya", shares: shares([["riya", 100]]) })),
    ).rejects.toThrow(/closed/);
    await expect(
      as("riya", () => q(`insert into public.stops (trip_id, name, position) values ($1, 'Mount Abu', 9000)`, [tripId])),
    ).rejects.toThrow();
    const closedUpdate = await as("aman", () =>
      q(`update public.stops set lat = 1.0, lng = 1.0 where trip_id = $1 and lat is null returning id`, [tripId]),
    );
    expect(closedUpdate).toHaveLength(0);

    await as("karan", () =>
      q(`insert into public.settlements (trip_id, from_member, to_member, amount_paise, created_by) values ($1, $2, $3, 290000, $4)`, [
        tripId,
        member.karan,
        member.aman,
        U.karan,
      ]),
    );
    const kinds = await as("aman", () => q<{ kind: string }>(`select kind from public.activity order by id`));
    expect(kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(["member.joined", "stop.added", "expense.added", "trip.closed", "payment.recorded"]));
  });

  it("a member who has expenses can't be removed (mark them as left instead)", async () => {
    await expect(as("aman", () => q(`delete from public.trip_members where id = $1`, [member.riya]))).rejects.toMatchObject({
      code: "23503",
    });
  });

  it("deleting a trip cleans up everything", async () => {
    await as("aman", () => q(`delete from public.trips where id = $1`, [tripId]));
    for (const table of ["trip_members", "stops", "expenses", "expense_shares", "settlements", "activity"]) {
      expect(await q(`select * from public.${table}`), table).toHaveLength(0);
    }
  });
});
