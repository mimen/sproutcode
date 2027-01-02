import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import { mSource } from "gt-i18n";
import { expect, it } from "vite-plus/test";

import {
  forkInviteCalendar,
  forkInviteOver,
  forkInviteProgress,
  forkInviteTime,
  forkInviteWhen,
  isForkInviteOver,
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
  expect(forkInviteWhen(invite(), words)).toBe("Tuesday, January 3, 2 to 3 PM");
  expect(forkInviteTime(late, words)).toBe("10 PM to 12 AM");
  expect(forkInviteCalendar(invite({ to: "2040-01-09" })).days).toHaveLength(3);
});

it("says where a press stands, and nothing of typed words", () => {
  const talk = (more: object, pick?: string) => ({
    id: "a",
    messages: [
      { id: "1", from: "user", text: "x", at: "2040-01-02T17:00:00.000Z", revision: 1, pick },
    ],
    ...more,
  });
  const says = (given: object, revision = 1) =>
    forkInviteProgress({ talk: given as never, invite: {}, bot: "Scheduler", revision }, words.m);
  const waiting = { waitingSince: "2040-01-02T17:00:00.000Z" };
  expect(says(talk(waiting, "Accept"))).toMatch(/Accepted/);
  expect(says(talk(waiting, "Decline"))).not.toMatch(/Accepted/);
  expect(says(talk(waiting))).toBeNull();
  expect(says(talk({ news: "unfinished" }, "Accept"))).toMatch(/hasn’t said/);
  // Also once it was opened. A new version of the invite has no answer yet.
  expect(says(talk({}, "Accept"))).toMatch(/hasn’t said/);
  expect(says(talk({ news: "changed" }, "Accept"), 2)).toBeNull();
});
