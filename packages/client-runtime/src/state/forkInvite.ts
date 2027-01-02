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
  /** Where to scroll to. Not drawn. */
  readonly window: ForkTimeWindow | null;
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
    window: isForkAllDay(event) ? null : { start: event.start, end: event.end },
  };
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

/** "Tuesday, January 5, 2 to 3 PM", beside the button. */
export function forkInviteWhen(invite: ForkInvite, words: ForkCalendarWords) {
  const time = forkInviteTime(invite, words);
  return isForkAllDay(invite.event) && invite.from !== invite.to
    ? time
    : `${forkLongDay(invite.from, words.locale)}, ${time}`;
}

const firstName = (by: string) => by.split(" ")[0]!;
/** Who hears of it, in words the user reads before pressing. */
export const forkInviteTells = ({ by, repeats }: ForkInvite, m: M) =>
  repeats
    ? m(msg`Answers every date. ${{ name: firstName(by) }} hears your yes.`)
    : m(msg`${{ name: firstName(by) }} hears your yes.`);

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
