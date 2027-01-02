import { type ForkTimeWindow, forkWallDay, forkWallMinutes } from "@t3tools/contracts/forkCalendar";
import type { ForkTaskPlanError } from "@t3tools/contracts/forkTaskPlan";
import { type M, msg } from "gt-i18n";

import { forkCalendarNow, forkDateOf, forkDayPlus } from "./forkCalendar.ts";
import { type ForkCalendarWords, forkTimeLabel, forkWindowRange } from "./forkCalendarText.ts";
import type { ForkTaskEntry, ForkTaskGroup } from "./forkTasks.ts";

/** Fork: what the times on the Tasks page say, the same on every client. */

export const forkTaskStatusLabel = ({ status, block }: ForkTaskGroup, m: M) =>
  ({
    passed: m(msg("Time passed")),
    failed: block.unconfirmed ? m(msg("Not confirmed")) : m(msg("Not booked")),
    booking: m(msg("Scheduled")),
    scheduled: m(msg("Scheduled")),
    suggested: m(msg("Suggested")),
  })[status];

/** What kept the last pick off the calendar, then why this time. */
export const forkTaskTimeNote = ({ status, block }: ForkTaskGroup) =>
  [block.problem, status === "suggested" ? block.reason : undefined].filter(Boolean).join("\n");

const named = (day: string, locale: string | undefined, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(forkDateOf(day));
/** "Today", "Tomorrow", "Thursday", "January 21". */
function dayLabel(day: string, today: string, { locale, m }: ForkCalendarWords) {
  if (day === today) return m(msg("Today"));
  if (day === forkDayPlus(today, 1)) return m(msg("Tomorrow"));
  if (day === forkDayPlus(today, -1)) return m(msg("Yesterday"));
  return day > today && day < forkDayPlus(today, 7)
    ? named(day, locale, { weekday: "long" })
    : named(day, locale, { month: "long", day: "numeric" });
}
const todayIn = (timeZone: string, nowMs: number) => forkCalendarNow(timeZone, nowMs).day;

/** "Thursday, 1 to 2:15 PM". */
export const forkTaskTimeLabel = (
  window: ForkTimeWindow,
  timeZone: string,
  nowMs: number,
  words: ForkCalendarWords,
) =>
  `${dayLabel(forkWallDay(window.start), todayIn(timeZone, nowMs), words)}, ${forkWindowRange(window, words)}`;

/** "Do them Thursday at 1 PM". */
export function forkTaskConfirmLabel(
  window: ForkTimeWindow,
  timeZone: string,
  count: number,
  nowMs: number,
  words: ForkCalendarWords,
) {
  const { m } = words;
  const wall = forkWallDay(window.start);
  const today = todayIn(timeZone, nowMs);
  const time = forkTimeLabel(forkWallMinutes(window.start), words);
  // A day's own name keeps its capital inside a sentence, where "Today" loses it.
  if (wall === today)
    return count > 1 ? m(msg`Do them today at ${{ time }}`) : m(msg`Do it today at ${{ time }}`);
  if (wall === forkDayPlus(today, 1))
    return count > 1
      ? m(msg`Do them tomorrow at ${{ time }}`)
      : m(msg`Do it tomorrow at ${{ time }}`);
  const day = dayLabel(wall, today, words);
  return count > 1
    ? m(msg`Do them ${{ day }} at ${{ time }}`)
    : m(msg`Do it ${{ day }} at ${{ time }}`);
}

/** What a group is called on the calendar and when it was just scheduled. */
export const forkTaskGroupTitle = (tasks: readonly ForkTaskEntry[], m: M) =>
  tasks.length === 1 ? tasks[0]!.title : m(msg`${{ count: tasks.length }} tasks`);
export const forkTaskGroupName = (m: M) => (group: ForkTaskGroup) =>
  forkTaskGroupTitle(group.tasks, m);

export const forkTaskPlanErrorLabel = (reason: ForkTaskPlanError["reason"] | undefined, m: M) => {
  switch (reason) {
    case "gone":
    case "changed":
      return m(msg("This just changed. Look at it again first."));
    case "closed":
      return m(msg("One of these is already finished."));
    case "passed":
      return m(msg("That time has already started."));
    case "invalid":
      return m(msg("That time is outside the days on the calendar."));
    case "told":
      return m(msg("It’s too late to undo. Change the time instead."));
    default:
      return m(msg("That didn’t go through. Try again."));
  }
};
