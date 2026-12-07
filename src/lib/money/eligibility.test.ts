import { describe, expect, it } from "vitest";
import { eligibleMemberIds, ineligibility, toDay, type MemberPresence } from "./eligibility";

const members: MemberPresence[] = [
  { id: "aman", joinedDay: "2026-12-01" },
  { id: "riya", joinedDay: "2026-12-01" },
  { id: "karan", joinedDay: "2026-12-01", leftDay: "2026-12-04" },
  { id: "neha", joinedDay: "2026-12-04" },
];

describe("late joiners and early leavers", () => {
  it("excludes someone from days before they joined", () => {
    expect(eligibleMemberIds(members, "2026-12-02")).toEqual(["aman", "riya", "karan"]);
    expect(ineligibility(members[3], "2026-12-02")).toBe("not_joined_yet");
  });

  it("includes a joiner on their join day and after", () => {
    expect(eligibleMemberIds(members, "2026-12-04")).toContain("neha");
    expect(eligibleMemberIds(members, "2026-12-06")).toContain("neha");
  });

  it("includes a leaver on their last day but not after", () => {
    expect(eligibleMemberIds(members, "2026-12-04")).toContain("karan");
    expect(eligibleMemberIds(members, "2026-12-05")).toEqual(["aman", "riya", "neha"]);
    expect(ineligibility(members[2], "2026-12-05")).toBe("already_left");
  });

  it("keeps input order", () => {
    expect(eligibleMemberIds(members, "2026-12-04")).toEqual(["aman", "riya", "karan", "neha"]);
  });
});

describe("toDay", () => {
  it("uses the trip time zone, not UTC", () => {
    // 20:00 UTC on 3 Dec is 01:30 on 4 Dec in India.
    expect(toDay("2026-12-03T20:00:00Z")).toBe("2026-12-04");
    expect(toDay("2026-12-03T20:00:00Z", "UTC")).toBe("2026-12-03");
  });

  it("rejects invalid timestamps", () => {
    expect(() => toDay("not a date")).toThrow();
  });
});
