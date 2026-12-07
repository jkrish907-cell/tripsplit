import { formatDay, toDay, tripDayNumber } from "@/lib/dates";
import type { Trip, TripMember } from "@/lib/db/types";
import type { MemberPresence } from "@/lib/money";

/** A member's join/leave as calendar days in the trip's time zone (input for the money rules). */
export function presenceOf(m: TripMember, trip: Pick<Trip, "time_zone">): MemberPresence {
  return {
    id: m.id,
    joinedDay: toDay(m.joined_at, trip.time_zone),
    leftDay: m.left_at ? toDay(m.left_at, trip.time_zone) : null,
  };
}

/** "From Day 1", "Joined Day 4 · 4 Dec", "Left Day 5 · 5 Dec" */
export function presenceLabel(m: TripMember, trip: Pick<Trip, "time_zone" | "start_date">): string {
  const p = presenceOf(m, trip);
  const joined =
    p.joinedDay <= trip.start_date
      ? "From Day 1"
      : `Joined Day ${tripDayNumber(p.joinedDay, trip.start_date)} · ${formatDay(p.joinedDay)}`;
  if (!p.leftDay) return joined;
  return `${joined} · Left Day ${tripDayNumber(p.leftDay, trip.start_date)} · ${formatDay(p.leftDay)}`;
}
