import {
  blocksForkOffer,
  FORK_CALENDAR_STEP,
  type ForkCalendar,
  type ForkCalendarEvent,
  type ForkTimeWindow,
  forkWallDay,
  forkWallMinutes,
  isForkAllDay,
} from "@t3tools/contracts/forkCalendar";
import type { ForkInboxTalk } from "@t3tools/contracts/forkInboxTalk";
import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import { FORK_DAY_MINUTES, forkCalendarNow, forkDayPlus } from "./forkCalendar.ts";
import {
  type ForkCalendarWords,
  forkDaysLabel,
  forkLongDay,
  forkRangeLabel,
  forkTimeLabel,
} from "./forkCalendarText.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/** Fork: an invite on the user's own day, the same on every client. */

type Question = ThreadPendingUserInput["questions"][number];

/** The answers that are buttons on the day as well. For a series the second is this one date. */
export function forkAccepts(
  question: Pick<Question, "forkInvite" | "forkFacts" | "options">,
): readonly string[] {
  const { forkInvite, forkFacts, options } = question;
  const labels = options.map(({ label }) => label);
  return (forkInvite && forkFacts?.accepts?.filter((label) => labels.includes(label))) ?? [];
}

/** More than this and a phone's columns get too narrow. The event still says until when. */
const DAYS = 3;

/** Its days as the calendar draws them, with nothing to offer on them. */
export function forkInviteCalendar(invite: ForkInvite): {
  readonly calendar: ForkCalendar;
  readonly days: readonly string[];
} {
  const { timeZone, readAt, from, to, event, others } = invite;
  const days: string[] = [];
  for (let day = from; day <= to && days.length < DAYS; day = forkDayPlus(day, 1)) days.push(day);
  return {
    calendar: {
      minutes: FORK_CALENDAR_STEP,
      timeZone,
      readAt,
      from,
      to,
      events: [...others, event],
      offers: [],
    },
    days,
  };
}

/** The hours a calendar opens on, in hours from midnight. */
export interface ForkHours {
  readonly from: number;
  readonly count: number;
}

/** Room over the first block for its hour, and under the last one to see that it ends. */
const AIR = { above: 0.75, below: 0.5 };
const MORNING = 8.75;

interface Block {
  readonly from: number;
  readonly to: number;
}
const around = (blocks: readonly Block[]) => ({
  from: Math.min(...blocks.map(({ from }) => from)) - AIR.above,
  to: Math.max(...blocks.map(({ to }) => to)) + AIR.below,
});
const inDay = (from: number, count: number): ForkHours => ({
  from: Math.max(0, Math.min(from, 24 - count)),
  count,
});
/** The part of an event that is on a day. */
export const forkHoursOf = ({ start, end }: ForkTimeWindow, day: string): Block => ({
  from: forkWallDay(start) < day ? 0 : forkWallMinutes(start) / 60,
  to: forkWallDay(end) > day ? 24 : forkWallMinutes(end) / 60,
});
/** The hours that hold all of `blocks` with air around, or `first` of them where that is too long. */
export function forkHoursAround(
  blocks: readonly Block[],
  first: readonly Block[],
  { least, most }: { readonly least: number; readonly most: number },
): ForkHours {
  if (blocks.length === 0) return inDay(MORNING, least);
  const all = around(blocks);
  const span = all.to - all.from;
  if (span > most) return inDay(around(first).from, most);
  const count = Math.max(least, span);
  return inDay(all.from - (count - span) / 2, count);
}

/** Air over and under what stands at the edge, which also keeps the hour beside it readable. */
const EDGE = 0.25;

/**
 * The same hours without an event cut through at either end: with all of it where it fits into
 * `most`, and otherwise without it, as long as what has to be seen stays.
 */
export function forkWholeHours(
  hours: ForkHours,
  beside: readonly Block[],
  seen: readonly Block[],
  most: number,
): ForkHours {
  const need = {
    from: Math.min(...seen.map((one) => one.from)),
    to: Math.max(...seen.map((one) => one.to)),
  };
  let { from } = hours;
  let to = from + hours.count;
  const over = beside.filter((one) => one.from < from && one.to > from);
  if (over.length > 0) {
    const start = Math.min(...over.map((one) => one.from)) - EDGE;
    from = to - start <= most ? start : Math.min(need.from, Math.max(...over.map((one) => one.to)));
  }
  const under = beside.filter((one) => one.from < to && one.to > to - EDGE);
  if (under.length > 0) {
    const end = Math.max(...under.map((one) => one.to)) + EDGE;
    to = end - from <= most ? end : Math.max(need.to, Math.min(...under.map((one) => one.from)));
  }
  return { from: Math.max(0, from), count: Math.min(24, to) - Math.max(0, from) };
}

/**
 * The hours to open an invite's day on: all of it and all it overlaps, with a little air. `least`
 * and `most` are the hours that fit. Where the overlap is longer than that, the invite goes first.
 * One over several days fits no window, so it opens on its start.
 */
export function forkInviteHours(
  invite: ForkInvite,
  { least, most }: { readonly least: number; readonly most: number },
): ForkHours {
  const { event, others, from: day } = invite;
  const [start, end] = edges(event) as [string, string];
  const onDay = (one: ForkCalendarEvent) => forkHoursOf(one, day);
  const timed = others.filter((other) => !isForkAllDay(other));
  const overlaps = (other: ForkCalendarEvent) => other.start < end && start < other.end;
  const beside = timed.filter(overlaps).map(onDay);
  const own = isForkAllDay(event) ? [] : [onDay(event)];
  const first = own.length ? own : beside;
  if (day !== invite.to && first.length > 0) return inDay(around(first).from, least);
  const seen = [...own, ...beside];
  const hours = forkHoursAround(seen, first, { least, most });
  if (seen.length === 0) return hours;
  const rest = timed.filter((other) => !overlaps(other)).map(onDay);
  // What is not in the way may take half an hour more to be whole. Past that it is left out.
  return forkWholeHours(hours, rest, seen, Math.min(most, hours.count + 0.5));
}

/** Hours that fit: fewer look empty, and with more the button leaves a small phone. */
const ROOM = { least: 5.5, most: 8 };
/** An hour with a little around it, for a screen that has no room for more. */
const FEWEST = 2.25;

/**
 * The hours of an invite's day and how tall each is in `room`: the usual ones as long as they stay
 * readable, and then fewer, down to the invite and what it overlaps. Less than that is never shown.
 */
export function forkInviteFit(
  invite: ForkInvite,
  room: number,
  hour: { readonly usual: number; readonly lowest: number },
): { readonly hours: ForkHours; readonly hourHeight: number } {
  const usual = forkInviteHours(invite, ROOM);
  const height = Math.floor(room / usual.count);
  if (height >= hour.lowest) return { hours: usual, hourHeight: Math.min(hour.usual, height) };
  // Half an hour is what it may add to keep another event whole.
  const least = Math.min(ROOM.least, Math.max(FEWEST, room / hour.lowest - 0.5));
  return { hours: forkInviteHours(invite, { ...ROOM, least }), hourHeight: hour.lowest };
}

/** Wall times of one zone. A whole day runs from midnight to midnight. */
const edges = ({ start, end }: ForkCalendarEvent) =>
  isForkAllDay({ start }) ? [`${start}T00:00`, `${end}T00:00`] : [start, end];

/** What already takes that time. An all-day note does not, unless the calendar says busy. */
export function forkInviteOver({ event, others }: ForkInvite): readonly string[] {
  const [start, end] = edges(event) as [string, string];
  return others
    .filter((other) => {
      const [from, to] = edges(other) as [string, string];
      return blocksForkOffer(other) && from < end && start < to;
    })
    .map(({ title }) => title);
}

/** Nothing is left to accept. */
export function isForkInviteOver({ event, timeZone }: ForkInvite, nowMs: number) {
  const now = forkCalendarNow(timeZone, nowMs);
  const [, end] = edges(event) as [string, string];
  const day = forkWallDay(end);
  return day < now.day || (day === now.day && forkWallMinutes(end) <= now.minutes);
}

/** "2 to 3 PM", "All day", or from one day to another. */
export function forkInviteTime(invite: ForkInvite, words: ForkCalendarWords) {
  const { event, from, to } = invite;
  const { m, locale } = words;
  if (isForkAllDay(event))
    return from === to ? m(msg("All day")) : forkDaysLabel([from, to], words);
  const [start, end] = [forkWallMinutes(event.start), forkWallMinutes(event.end)];
  if (from === to) return forkRangeLabel({ from: start, to: end || FORK_DAY_MINUTES }, words);
  return m(
    msg`${{ start: forkTimeLabel(start, words) }} to ${{ day: forkLongDay(to, locale) }}, ${{ end: forkTimeLabel(end, words) }}`,
  );
}

/** Beside the button. The day is over the calendar, unless it is one of several. */
export function forkInviteWhen(invite: ForkInvite, words: ForkCalendarWords) {
  const time = forkInviteTime(invite, words);
  return isForkAllDay(invite.event) || invite.from === invite.to
    ? time
    : `${forkLongDay(invite.from, words.locale)}, ${time}`;
}

/** Over the calendar: "Tuesday, January 5", or "January 5 to 7" over columns that name theirs. */
export const forkInviteDays = (days: readonly string[], words: ForkCalendarWords) =>
  days.length === 1 ? forkLongDay(days[0]!, words.locale) : forkDaysLabel(days, words);

const firstName = (by: string) => by.split(" ")[0]!;
/** What the buttons do and who sees it, in words the user reads before pressing. */
export function forkInviteTells(
  { by, repeats }: ForkInvite,
  accepts: readonly string[],
  m: M,
): string {
  const name = firstName(by);
  if (accepts.length > 1) return m(msg`Every date, or only this one. ${{ name }} sees your yes.`);
  return repeats
    ? m(msg`Answers every date. ${{ name }} sees your yes.`)
    : m(msg`${{ name }} sees your yes.`);
}

/** What was pressed, where the last thing the user did was a press. */
export const forkInvitePressed = (talk: ForkInboxTalk | undefined) => talk?.messages.at(-1)?.pick;

/** Where a press stands, while its bot has it and when the bot left it there. */
export function forkInviteProgress(
  input: {
    readonly talk: ForkInboxTalk | undefined;
    /** What accepts it, or nothing where this is no invite. */
    readonly accepts: readonly string[];
    /** The version on screen. An answer to an older one says nothing about it. */
    readonly revision: number | undefined;
    readonly bot: string;
  },
  m: M,
): string | null {
  const { talk, accepts, bot, revision } = input;
  const pressed = forkInvitePressed(talk);
  if (pressed === undefined || accepts.length === 0) return null;
  // With two of them it has to say which one it was.
  const accepted = accepts.length === 1 && pressed === accepts[0];
  if (talk?.waitingSince)
    return accepted
      ? m(msg`Accepted. ${{ bot }} is answering the invite`)
      : m(msg`You answered “${{ pressed }}”. ${{ bot }} is on it`);
  // Until it says so. That it came back is news only once, and this is not.
  return talk?.messages.at(-1)?.revision === revision
    ? m(msg`${{ bot }} hasn’t said whether this is done`)
    : null;
}
