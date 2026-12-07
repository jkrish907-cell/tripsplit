import type { MemberId } from "./split";

/**
 * Late-joiner / early-leaver rule (SPEC §4.3.3).
 *
 * Everything is compared as calendar days ("YYYY-MM-DD") in the trip's time zone, so
 * string comparison is chronological. A member is present on a day if
 *   joinedDay <= day  AND  (leftDay is null OR day <= leftDay).
 * Both the join day and the leave day count as present: someone who joins on Day 4
 * shares the Day 4 scooter, and someone leaving on Day 5 still shares Day 5's lunch.
 * The admin can override per expense (handled by the caller).
 */

export type Day = string; // "YYYY-MM-DD"

export interface MemberPresence {
  id: MemberId;
  joinedDay: Day;
  leftDay?: Day | null;
}

export type Ineligibility = "not_joined_yet" | "already_left";

/** Why a member is excluded by default from an expense on `day`, or null if they're included. */
export function ineligibility(member: MemberPresence, day: Day): Ineligibility | null {
  if (day < member.joinedDay) return "not_joined_yet";
  if (member.leftDay && day > member.leftDay) return "already_left";
  return null;
}

/** Ids of members who are included by default in an expense dated `day`, in input order. */
export function eligibleMemberIds(members: MemberPresence[], day: Day): MemberId[] {
  return members.filter((m) => ineligibility(m, day) === null).map((m) => m.id);
}

/**
 * Convert a timestamp (ISO string or Date) to a calendar day in `timeZone`.
 * Default is India time, since the trip's base currency defaults to INR.
 */
export function toDay(timestamp: string | Date, timeZone = "Asia/Kolkata"): Day {
  const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid timestamp: ${String(timestamp)}`);
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
