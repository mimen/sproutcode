import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { currentFixedTimeSlot, isMissedFixedTimeRun } from "./Schedule.ts";

const at = (year: number, month: number, day: number, hour: number, minute = 0) =>
  DateTime.makeZonedUnsafe(
    { year, month, day, hour, minute, second: 0, millisecond: 0 },
    { timeZone: "America/Los_Angeles", adjustForTimeZone: true },
  );

describe("cadence-aware fixed_time catch-up grace window", () => {
  it("catches up a weekly task after a host reboot or multi-day outage up to 72h, then misses", () => {
    // 2026-07-06 is Monday.
    const weekly = { type: "fixed_time", timeOfDay: "09:00", weekdays: [1] } as const;
    const dueAt = at(2026, 7, 6, 9, 0);

    // 30 minutes late (reboot) -> not missed.
    expect(isMissedFixedTimeRun(weekly, dueAt, at(2026, 7, 6, 9, 30))).toBe(false);
    // 24 hours late (Tuesday 09:00) -> not missed.
    expect(isMissedFixedTimeRun(weekly, dueAt, at(2026, 7, 7, 9, 0))).toBe(false);
    // 71 hours late (Thursday 08:00) -> still catches up.
    expect(isMissedFixedTimeRun(weekly, dueAt, at(2026, 7, 9, 8, 0))).toBe(false);
    const caughtUp = currentFixedTimeSlot(weekly, at(2026, 7, 9, 8, 0));
    expect(caughtUp ? DateTime.formatIso(DateTime.toUtc(caughtUp)) : null).toBe(
      DateTime.formatIso(DateTime.toUtc(dueAt)),
    );

    // 73 hours late (Thursday 10:00) -> missed until next Monday.
    expect(isMissedFixedTimeRun(weekly, dueAt, at(2026, 7, 9, 10, 0))).toBe(true);
    expect(currentFixedTimeSlot(weekly, at(2026, 7, 9, 10, 0))).toBeNull();
  });

  it("scales grace across daily (12h), every-other-day (24h), and twice-weekly (36h) schedules", () => {
    // 2026-07-06 is Monday.
    const dueAt = at(2026, 7, 6, 9, 0);

    const daily = { type: "fixed_time", timeOfDay: "09:00" } as const;
    expect(isMissedFixedTimeRun(daily, dueAt, at(2026, 7, 6, 9, 30))).toBe(false);
    expect(isMissedFixedTimeRun(daily, dueAt, at(2026, 7, 6, 20, 59))).toBe(false);
    expect(isMissedFixedTimeRun(daily, dueAt, at(2026, 7, 6, 21, 1))).toBe(true);
    expect(currentFixedTimeSlot(daily, at(2026, 7, 6, 21, 1))).toBeNull();

    const mwf = { type: "fixed_time", timeOfDay: "09:00", weekdays: [1, 3, 5] } as const;
    expect(isMissedFixedTimeRun(mwf, dueAt, at(2026, 7, 7, 8, 59))).toBe(false);
    expect(isMissedFixedTimeRun(mwf, dueAt, at(2026, 7, 7, 9, 1))).toBe(true);

    const monThu = { type: "fixed_time", timeOfDay: "09:00", weekdays: [1, 4] } as const;
    expect(isMissedFixedTimeRun(monThu, dueAt, at(2026, 7, 7, 20, 59))).toBe(false);
    expect(isMissedFixedTimeRun(monThu, dueAt, at(2026, 7, 7, 21, 1))).toBe(true);
  });
});
