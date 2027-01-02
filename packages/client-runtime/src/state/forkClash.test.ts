import type { ForkClash } from "@t3tools/contracts/forkClash";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import { forkAllDay } from "./forkCalendar.ts";
import { forkClashCalendar, forkClashDays, forkClashing, forkClashSays } from "./forkClash.ts";

const words = { locale: "en-US", hour12: true, m: mSource };
const room = { least: 6, most: 9 };
const at = (title: string, day: number, start: string, end: string) => ({
  title,
  start: `2040-01-0${day}T${start}`,
  end: `2040-01-0${day}T${end}`,
});
const clash = (more: Partial<ForkClash> = {}): ForkClash => ({
  timeZone: "America/Los_Angeles",
  readAt: "2040-01-02T17:00:00.000Z",
  days: ["2040-01-03", "2040-01-04"],
  events: [
    at("Payroll", 3, "10:00", "10:45"),
    at("Staff review", 3, "15:00", "16:00"),
    at("Printer call", 3, "15:00", "15:30"),
    at("Deliveries", 4, "12:00", "14:00"),
  ],
  moves: [
    {
      option: "Move the call",
      id: "call",
      event: 2,
      to: { start: "2040-01-04T10:00", end: "2040-01-04T10:30" },
    },
    {
      option: "Move the review",
      id: "review",
      event: 1,
      to: { start: "2040-01-04T13:00", end: "2040-01-04T14:00" },
    },
    { option: "Skip the call", id: "call", event: 2 },
  ],
  ...more,
});

it("names what is in the way, and nothing that only shares the day", () => {
  expect(forkClashing(clash()).map(({ title }) => title)).toEqual(["Staff review", "Printer call"]);
  expect(forkClashSays(clash(), undefined, words)).toMatchObject({
    lines: ["Staff review, Printer call"],
    warning: "At the same time, 3 to 3:30 PM",
  });
});

it("shows a picked answer, and says so while nothing has moved", () => {
  const shown = forkClashCalendar(clash(), "Move the call", room);
  expect([...shown.moved.from].map(({ title }) => title)).toEqual(["Printer call"]);
  expect([...shown.moved.to].map(({ start }) => start)).toEqual(["2040-01-04T10:00"]);
  expect(forkClashSays(clash(), "Move the call", words)).toEqual({
    lines: ["Printer call moves to Wednesday, January 4, 10 AM"],
    warning: null,
    note: "Nothing has moved yet",
  });
  expect(forkClashSays(clash(), "Move the call", words, true).lines).toEqual([
    "Printer call moves to Wed 10 AM",
  ]);
  // The way out can be another clash.
  expect(forkClashSays(clash(), "Move the review", words).warning).toBe(
    "At the same time as Deliveries",
  );
  const later = { start: "2040-01-03T17:00", end: "2040-01-03T17:30" };
  const sameDay = clash({ moves: [{ option: "Later", id: "call", event: 2, to: later }] });
  expect(forkClashSays(sameDay, "Later", words).lines).toEqual(["Printer call moves to 5 PM"]);
  const short = clash({
    moves: [{ option: "Short", id: "review", event: 1, to: later }],
  });
  expect(forkClashSays(short, "Short", words).lines).toEqual([
    "Staff review moves to 5 to 5:30 PM",
  ]);
  expect(forkClashSays(clash(), "Skip the call", words).lines).toEqual([
    "Printer call comes off your calendar",
  ]);
  expect(forkClashSays(clash(), "Keep both", words).lines).toEqual([
    "Everything stays where it is",
  ]);
});

it("keeps its days and hours whatever is picked, and moves only to what would be out of sight", () => {
  const near = ["Move the call", "Skip the call", undefined].map((pick) =>
    forkClashCalendar(clash(), pick, room),
  );
  expect(new Set(near.map(({ hours }) => JSON.stringify(hours))).size).toBe(1);
  expect(near[0]!.hours.from).toBeLessThan(10);
  const far = clash({
    days: ["2040-01-03", "2040-01-05"],
    moves: [
      {
        option: "Late",
        id: "call",
        event: 2,
        to: { start: "2040-01-05T21:00", end: "2040-01-05T21:30" },
      },
      {
        option: "Early",
        id: "call",
        event: 2,
        to: { start: "2040-01-05T08:00", end: "2040-01-05T08:30" },
      },
    ],
  });
  const late = forkClashCalendar(far, "Late", room).hours;
  expect(late.from + late.count).toBeGreaterThan(21.5);
  expect(forkClashCalendar(far, "Early", room).hours.from).toBeLessThan(8);
  expect(forkClashDays(forkClashCalendar(far, "Late", room).days, words)).toBe(
    "January 3, January 5",
  );
});

it("shows the picked day also where answers need more days than fit", () => {
  const to = (day: number) => ({ start: `2040-01-0${day}T10:00`, end: `2040-01-0${day}T10:30` });
  const many = clash({
    days: [3, 4, 5, 6].map((day) => `2040-01-0${day}`),
    moves: [4, 5, 6].map((day) => ({ option: `Day ${day}`, id: "call", event: 2, to: to(day) })),
  });
  expect(forkClashCalendar(many, undefined, room).days).toHaveLength(3);
  expect(forkClashCalendar(many, "Day 6", room).days).toContain("2040-01-06");
});

it("puts an all-day event over its own days, with others left out in between", () => {
  const days = ["2040-01-03", "2040-01-05"];
  const fair = { title: "Fair", start: "2040-01-04", end: "2040-01-06" };
  expect(forkAllDay(days, [fair])).toMatchObject([{ from: 1, to: 1, before: false }]);
  expect(forkAllDay(days, [{ ...fair, end: "2040-01-05" }])).toEqual([]);
});
