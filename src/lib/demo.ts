"use client";

/**
 * "Try a demo trip": builds a fresh copy of the SPEC §9 sample scenario for the
 * current visitor, who plays Aman (the admin). Everyone else is a placeholder member,
 * so evaluators can click around, edit and close the trip without affecting anyone.
 *
 * Uses only the app's normal, permission-checked calls (create_trip, inserts allowed
 * by RLS for admins, save_expense), so the demo exercises the same rules as real use.
 * Dates are relative to today: Day 1 was 3 days ago and Neha joins today (Day 4).
 */
import { ensureSignedIn } from "@/lib/auth";
import { addDays, browserTimeZone, dayToTimestamp, todayIn, wallTimeToIso } from "@/lib/dates";
import type { Stop, TravelMode, TripMember } from "@/lib/db/types";
import { splitEqual, type Category } from "@/lib/money";
import { getSupabase } from "@/lib/supabase/client";

type Who = "aman" | "riya" | "karan" | "neha";

interface DemoExpense {
  title: string;
  amount: number; // paise
  category: Category;
  day: number; // trip day, 1-based
  paidBy: Who;
  among: Who[];
  exact?: Partial<Record<Who, number>>;
  fixed?: boolean;
  notes?: string;
}

const EXPENSES: DemoExpense[] = [
  { title: "Jaipur hotel (2 nights)", amount: 900000, category: "stay", day: 1, paidBy: "aman", among: ["aman", "riya", "karan"], fixed: true, notes: "Booked in advance for the three of us" },
  { title: "Train Delhi → Jaipur", amount: 225000, category: "transport", day: 1, paidBy: "karan", among: ["aman", "riya", "karan"], fixed: true },
  { title: "Dinner at Chokhi Dhani", amount: 240000, category: "food", day: 2, paidBy: "riya", among: ["aman", "riya", "karan"] },
  { title: "Amber Fort tickets", amount: 60000, category: "activities", day: 2, paidBy: "aman", among: ["aman", "riya", "karan"] },
  { title: "Cab Jaipur → Ajmer → Pushkar", amount: 350000, category: "transport", day: 3, paidBy: "aman", among: ["aman", "riya", "karan"] },
  { title: "Chai & kachori stop", amount: 10000, category: "food", day: 3, paidBy: "riya", among: ["aman", "riya", "karan"], notes: "₹100 split 3 ways → 33.34 + 33.33 + 33.33" },
  { title: "Scooter rental", amount: 120000, category: "transport", day: 4, paidBy: "karan", among: ["aman", "riya", "karan", "neha"] },
  { title: "Lunch by Pushkar Lake", amount: 100000, category: "food", day: 4, paidBy: "neha", among: ["aman", "riya", "karan", "neha"] },
  { title: "Bandhani dupattas", amount: 175000, category: "shopping", day: 4, paidBy: "riya", among: ["riya", "neha"], exact: { riya: 100000, neha: 75000 } },
];

export async function createDemoTrip(): Promise<string> {
  await ensureSignedIn();
  const supabase = getSupabase();
  const tz = browserTimeZone();
  const today = todayIn(tz);
  const day = (n: number) => addDays(today, n - 4); // Day 4 = today
  const at = (n: number, time: string) => wallTimeToIso(`${day(n)}T${time}`, tz);

  const { data: tripId, error } = await supabase.rpc("create_trip", {
    p_name: "Rajasthan Trip (demo)",
    p_origin: "Delhi",
    p_destination: "Udaipur",
    p_start_date: day(1),
    p_end_date: day(6),
    p_display_name: "Aman",
    p_base_currency: "INR",
    p_time_zone: tz,
    p_budget_paise: 4000000,
  });
  if (error) throw error;

  try {
    // People: Riya and Karan from Day 1, Neha joins on Day 4 (today).
    const { data: added, error: mErr } = await supabase
      .from("trip_members")
      .insert([
        { trip_id: tripId, display_name: "Riya", joined_at: dayToTimestamp(day(1)) },
        { trip_id: tripId, display_name: "Karan", joined_at: dayToTimestamp(day(1)) },
        { trip_id: tripId, display_name: "Neha", joined_at: dayToTimestamp(day(4)) },
      ])
      .select();
    if (mErr) throw mErr;
    const { data: meRow } = await supabase.rpc("my_member_id", { p_trip: tripId });
    const ids: Record<Who, string> = {
      aman: meRow as string,
      riya: (added as TripMember[]).find((m) => m.display_name === "Riya")!.id,
      karan: (added as TripMember[]).find((m) => m.display_name === "Karan")!.id,
      neha: (added as TripMember[]).find((m) => m.display_name === "Neha")!.id,
    };

    // Route: Delhi → Jaipur → Pushkar → Udaipur, then Ajmer is added in the middle on Day 3.
    const { data: base } = await supabase.from("stops").select("*").eq("trip_id", tripId).order("position");
    const [delhi, udaipur] = base as Stop[];
    const { error: sErr } = await supabase.from("stops").insert([
      { trip_id: tripId, name: "Jaipur", position: 1250, lat: 26.9124, lng: 75.7873, arrive_at: at(1, "11:30"), depart_at: at(3, "09:00"), notes: "Hotel near Hawa Mahal. Amber Fort on Day 2." },
      { trip_id: tripId, name: "Pushkar", position: 1750, lat: 26.4897, lng: 74.5511, arrive_at: at(3, "16:00"), depart_at: at(5, "08:00"), notes: "Sunset at Savitri temple, lake ghats" },
    ]);
    if (sErr) throw sErr;
    const { error: aErr } = await supabase
      .from("stops")
      .insert({ trip_id: tripId, name: "Ajmer", position: 1500, lat: 26.4499, lng: 74.6399, arrive_at: at(3, "11:00"), depart_at: at(3, "14:30"), notes: "Added on Day 3: quick stop for the Dargah" });
    if (aErr) throw aErr;

    const { data: all } = await supabase.from("stops").select("*").eq("trip_id", tripId).order("position");
    const byName = Object.fromEntries((all as Stop[]).map((s) => [s.name, s]));
    const modes: [Stop, TravelMode, string, Record<string, unknown>][] = [
      [delhi, "train", "Shatabdi, departs 6:05 am", { depart_at: at(1, "06:05"), lat: 28.6139, lng: 77.209 }],
      [byName.Jaipur, "car", "Pre-booked cab", {}],
      [byName.Ajmer, "car", "Same cab continues", {}],
      [byName.Pushkar, "bus", "RSRTC Volvo, 5 hrs", {}],
    ];
    await Promise.all(
      modes.map(([stop, mode, notes, extra]) =>
        supabase.from("stops").update({ travel_mode: mode, travel_notes: notes, ...extra }).eq("id", stop.id),
      ),
    );
    await supabase.from("stops").update({ arrive_at: at(5, "13:30"), lat: 24.5854, lng: 73.7125 }).eq("id", udaipur.id);

    // Expenses, through the same validated RPC the app uses (admin may include anyone).
    for (const e of EXPENSES) {
      const shares = e.exact
        ? Object.entries(e.exact).map(([who, amount]) => ({ member_id: ids[who as Who], share_paise: amount! }))
        : splitEqual(e.amount, e.among.map((w) => ids[w])).map((s) => ({ member_id: s.memberId, share_paise: s.amount }));
      const { error: xErr } = await supabase.rpc("save_expense", {
        p_trip_id: tripId,
        p_title: e.title,
        p_amount_paise: e.amount,
        p_category: e.category,
        p_expense_date: day(e.day),
        p_paid_by: ids[e.paidBy],
        p_split_type: e.exact ? "exact" : "equal",
        p_shares: shares,
        p_is_fixed_cost: !!e.fixed,
        p_stop_id: e.day <= 2 ? byName.Jaipur.id : e.day === 3 ? byName.Ajmer.id : byName.Pushkar.id,
        p_notes: e.notes ?? null,
      });
      if (xErr) throw xErr;
    }
    return tripId as string;
  } catch (e) {
    // Don't leave a half-built demo behind.
    await supabase.from("trips").delete().eq("id", tripId);
    throw e;
  }
}
