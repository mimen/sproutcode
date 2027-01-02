import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import {
  forkInviteCalendar,
  forkInviteFit,
  forkInviteHours,
  forkInviteOver,
  forkInviteProgress,
  forkInviteTime,
  forkInviteWhen,
  isForkInviteOver,
  forkWholeHours,
} from "./forkInvite.ts";

const words = { locale: "en-US", hour12: true, m: mSource };
const invite = (more: Partial<ForkInvite> = {}): ForkInvite => ({
  id: "walk",
  by: "Priya Nair",
  timeZone: "America/Los_Angeles",
  readAt: "2040-01-02T17:00:00.000Z",
  event: { title: "Walk", start: "2040-01-03T14:00", end: "2040-01-03T15:00", answered: false },
  from: "2040-01-03",
  to: "2040-01-03",
  others: [],
  ...more,
});
const at = (time: string) => Date.parse(time);

it("names what already takes that time, and not what only touches it or is shown as free", () => {
  const over = (start: string, end: string, more: object = {}) =>
    forkInviteOver(invite({ others: [{ title: "Other", start, end, ...more }] }));
  expect(over("2040-01-03T14:30", "2040-01-03T16:00")).toEqual(["Other"]);
  expect(over("2040-01-03T13:00", "2040-01-03T14:00")).toEqual([]);
  expect(over("2040-01-03T14:00", "2040-01-03T15:00", { busy: false })).toEqual([]);
  // A birthday takes no time. A day off does.
  expect(over("2040-01-03", "2040-01-04")).toEqual([]);
  expect(over("2040-01-03", "2040-01-04", { busy: true })).toEqual(["Other"]);
});

it("is over when it ends, on the clock of its own calendar", () => {
  expect(isForkInviteOver(invite(), at("2040-01-03T14:59:00-08:00"))).toBe(false);
  expect(isForkInviteOver(invite(), at("2040-01-03T15:00:00-08:00"))).toBe(true);
  const day = invite({ event: { title: "Fair", start: "2040-01-03", end: "2040-01-04" } });
  expect(isForkInviteOver(day, at("2040-01-03T23:59:00-08:00"))).toBe(false);
  expect(isForkInviteOver(day, at("2040-01-04T00:00:00-08:00"))).toBe(true);
});

it("says when, for a late evening and across midnight", () => {
  const late = invite({
    event: { title: "Late", start: "2040-01-03T22:00", end: "2040-01-04T00:00" },
  });
  expect(forkInviteWhen(invite(), words)).toBe("2 to 3 PM");
  expect(forkInviteTime(late, words)).toBe("10 PM to 12 AM");
  expect(forkInviteCalendar(invite({ to: "2040-01-09" })).days).toHaveLength(3);
});

it("opens on all of the invite and all it overlaps, with air around them", () => {
  const room = { least: 6, most: 10 };
  const timed = (start: string, end: string) => ({
    title: "Other",
    start: `2040-01-03T${start}`,
    end: `2040-01-03T${end}`,
  });
  const hours = (own: [string, string], ...others: [string, string][]) =>
    forkInviteHours(
      invite({ event: timed(...own), others: others.map((other) => timed(...other)) }),
      room,
    );
  const fits = (from: number, to: number, shown: { from: number; count: number }) =>
    shown.from < from && shown.from + shown.count > to;
  expect(hours(["14:00", "15:00"]).count).toBe(6);
  expect(fits(14, 15, hours(["14:00", "15:00"]))).toBe(true);
  expect(fits(11, 18.5, hours(["14:00", "15:00"], ["14:30", "18:30"], ["11:00", "14:15"]))).toBe(
    true,
  );
  // What is not in the way is there whole, or not at all.
  expect(hours(["14:00", "15:00"], ["11:30", "12:30"]).from).toBeLessThan(11.5);
  expect(hours(["14:00", "15:00"], ["08:00", "12:30"]).from).toBe(12.5);
  // Longer than fits: the invite itself stays whole.
  expect(fits(16, 17, hours(["16:00", "17:00"], ["07:00", "22:00"]))).toBe(true);
  const days = invite({
    event: { title: "Fair", start: "2040-01-03T15:00", end: "2040-01-04T12:00" },
    to: "2040-01-04",
  });
  expect(forkInviteHours(days, room)).toEqual({ from: 14.25, count: 6 });
  // The ends of the day.
  expect(hours(["00:00", "01:00"]).from).toBe(0);
  const late = hours(["22:30", "23:30"]);
  expect(late.from + late.count).toBe(24);
});

it("gives up height and then hours on a short screen, and never the invite or what it is over", () => {
  const hour = { usual: 42, lowest: 24 };
  const lunch = { title: "Lunch", start: "2040-01-03T12:00", end: "2040-01-03T13:00" };
  const day = invite({ others: [lunch] });
  const shown = (room: number, of = day) => {
    const { hours, hourHeight } = forkInviteFit(of, room, hour);
    return { ...hours, to: hours.from + hours.count, hourHeight, height: hours.count * hourHeight };
  };
  const usual = shown(Infinity);
  expect(usual).toEqual({ ...shown(usual.height), hourHeight: 42 });
  // An iPhone SE, with two lines of text over the day: 72 less than it takes.
  const se = shown(138);
  expect(se).toMatchObject({ from: usual.from, count: usual.count });
  expect(se.height).toBeLessThanOrEqual(138);
  for (const room of [120, 100, 80]) {
    const low = shown(room);
    expect(low.hourHeight).toBe(24);
    expect(low.height).toBeLessThanOrEqual(room);
    expect(low.from <= 14 && low.to >= 15).toBe(true);
  }
  // At its least, all of it and of what it is over is still there.
  const over = invite({
    others: [{ title: "Review", start: "2040-01-03T13:00", end: "2040-01-03T16:00" }],
  });
  const least = shown(0, over);
  expect(least.from <= 13 && least.to >= 16).toBe(true);
});

it("says where a press stands, and nothing of typed words", () => {
  const talk = (more: object, pick?: string) => ({
    id: "a",
    messages: [
      { id: "1", from: "user", text: "x", at: "2040-01-02T17:00:00.000Z", revision: 1, pick },
    ],
    ...more,
  });
  const says = (given: object, revision = 1, accepts = ["Accept"]) =>
    forkInviteProgress({ talk: given as never, accepts, bot: "Scheduler", revision }, words.m);
  const waiting = { waitingSince: "2040-01-02T17:00:00.000Z" };
  expect(says(talk(waiting, "Accept"))).toMatch(/Accepted/);
  expect(says(talk(waiting, "Decline"))).not.toMatch(/Accepted/);
  expect(says(talk(waiting))).toBeNull();
  // One date of a series is not the series.
  expect(says(talk(waiting, "Accept Jan 3"), 1, ["Accept all", "Accept Jan 3"])).toMatch(
    /“Accept Jan 3”/,
  );
  expect(says(talk({ news: "unfinished" }, "Accept"))).toMatch(/hasn’t said/);
  // A clash has nothing that accepts it.
  expect(says(talk(waiting, "Move the call"), 1, [])).toMatch(/“Move the call”/);
  // Also once it was opened. A new version of the invite has no answer yet.
  expect(says(talk({}, "Accept"))).toMatch(/hasn’t said/);
  expect(says(talk({ news: "changed" }, "Accept"), 2)).toBeNull();
});

it("cuts no event at the edge of the hours: all of it where it fits, and else none", () => {
  const block = (from: number, to: number) => ({ from, to });
  const picked = [block(10, 11.5)];
  const hours = { from: 9.25, count: 5 };
  // A dentist from 9 to 10 is half out of sight.
  expect(forkWholeHours(hours, [block(9, 10)], picked, 8)).toEqual({ from: 8.75, count: 5.5 });
  // With no room for three hours before it, the day starts where that ends.
  expect(forkWholeHours(hours, [block(6, 10)], picked, 6)).toEqual({ from: 10, count: 4.25 });
  // The same at the end.
  expect(forkWholeHours(hours, [block(14, 15)], picked, 8)).toEqual({ from: 9.25, count: 6 });
  expect(forkWholeHours(hours, [block(14, 20)], picked, 6)).toEqual({ from: 9.25, count: 4.75 });
});
