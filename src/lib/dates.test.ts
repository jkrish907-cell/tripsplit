import { describe, expect, it } from "vitest";
import { addDays, dayToTimestamp, formatDateRange, formatDuration, isoToWallTime, toDay, tripDayNumber, wallTimeToIso } from "./dates";

describe("dayToTimestamp", () => {
  it("lands on the same calendar day in every common trip time zone", () => {
    const zones = ["Asia/Kolkata", "UTC", "Europe/London", "America/New_York", "Asia/Tokyo", "Australia/Sydney", "America/Los_Angeles"];
    for (const tz of zones) {
      for (const day of ["2026-12-01", "2026-03-29", "2026-11-01"]) {
        expect(toDay(dayToTimestamp(day), tz), `${day} in ${tz}`).toBe(day);
      }
    }
  });
});

describe("trip day helpers", () => {
  it("numbers days from the start date", () => {
    expect(tripDayNumber("2026-12-01", "2026-12-01")).toBe(1);
    expect(tripDayNumber("2026-12-04", "2026-12-01")).toBe(4);
    expect(tripDayNumber("2026-11-30", "2026-12-01")).toBe(0);
    expect(tripDayNumber("2027-01-02", "2026-12-31")).toBe(3);
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("formats ranges compactly", () => {
    expect(formatDateRange("2026-12-01", "2026-12-06")).toBe("1 – 6 Dec 2026");
    expect(formatDateRange("2026-11-28", "2026-12-02")).toBe("28 Nov – 2 Dec 2026");
    expect(formatDateRange("2026-12-28", "2027-01-02")).toBe("28 Dec 2026 – 2 Jan 2027");
  });
});


describe("wall time in the trip's time zone", () => {
  it("converts India wall time to UTC and back", () => {
    expect(wallTimeToIso("2026-12-04T09:30", "Asia/Kolkata")).toBe("2026-12-04T04:00:00.000Z");
    expect(isoToWallTime("2026-12-04T04:00:00.000Z", "Asia/Kolkata")).toBe("2026-12-04T09:30");
  });

  it("round-trips in other zones, including across DST changes", () => {
    for (const tz of ["UTC", "America/New_York", "Europe/London", "Australia/Sydney"]) {
      for (const t of ["2026-03-08T12:15", "2026-11-01T08:00", "2026-07-15T23:45"]) {
        expect(isoToWallTime(wallTimeToIso(t, tz), tz), `${t} ${tz}`).toBe(t);
      }
    }
  });
});

describe("formatDuration", () => {
  it("is short and readable", () => {
    expect(formatDuration(90)).toBe("1 h 30 m");
    expect(formatDuration(1440)).toBe("1 day");
    expect(formatDuration(3000)).toBe("2 days 2 h");
    expect(formatDuration(45)).toBe("45 m");
  });
});
