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
import { type ForkInvite, forkAcceptLabel } from "@t3tools/contracts/forkInvite";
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

/** The answer with a button of its own, apart from the others, which go out from the reply box. */
export function splitForkAccept(question: Question): {
  readonly accept: Question["options"][number] | null;
  readonly question: Question;
} {
  const label = question.forkFacts?.accepts;
  const accept = question.options.find((option) => option.label === label) ?? null;
  return accept === null || !question.forkInvite
    ? { accept: null, question }
    : {
        accept,
        question: {
          ...question,
          options: question.options.filter((option) => option !== accept),
        },
      };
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
  const beside = others
    .filter((other) => !isForkAllDay(other) && other.start < end && start < other.end)
    .map(onDay);
  const own = isForkAllDay(event) ? [] : [onDay(event)];
  const first = own.length ? own : beside;
  if (day !== invite.to && first.length > 0) return inDay(around(first).from, least);
  return forkHoursAround([...own, ...beside], first, { least, most });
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
/** Who sees it, in words the user reads before pressing. */
export const forkInviteTells = ({ by, repeats }: ForkInvite, m: M) =>
  repeats
    ? m(msg`Answers every date. ${{ name: firstName(by) }} sees your yes.`)
    : m(msg`${{ name: firstName(by) }} sees your yes.`);

/** What was pressed, where the last thing the user did was a press. */
export const forkInvitePressed = (talk: ForkInboxTalk | undefined) => talk?.messages.at(-1)?.pick;

/** Where a press stands, while its bot has it and when the bot left it there. */
export function forkInviteProgress(
  input: {
    readonly talk: ForkInboxTalk | undefined;
    readonly invite: Pick<ForkInvite, "repeats"> | undefined;
    /** The version on screen. An answer to an older one says nothing about it. */
    readonly revision: number | undefined;
    readonly bot: string;
  },
  m: M,
): string | null {
  const { talk, invite, bot, revision } = input;
  const pressed = forkInvitePressed(talk);
  if (pressed === undefined || !invite) return null;
  const accepted = pressed === forkAcceptLabel(invite);
  if (talk?.waitingSince)
    return accepted
      ? m(msg`Accepted. ${{ bot }} is answering the invite`)
      : m(msg`You answered “${{ pressed }}”. ${{ bot }} is on it`);
  // Until it says so. That it came back is news only once, and this is not.
  return talk?.messages.at(-1)?.revision === revision
    ? m(msg`${{ bot }} hasn’t said whether this is done`)
    : null;
}
