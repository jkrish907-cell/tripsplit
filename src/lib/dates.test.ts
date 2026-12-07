import { describe, expect, it } from "vitest";
import { addDays, dayToTimestamp, formatDateRange, toDay, tripDayNumber } from "./dates";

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
