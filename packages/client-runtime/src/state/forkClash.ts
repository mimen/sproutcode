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
import type { ForkClash } from "@t3tools/contracts/forkClash";
import { msg } from "gt-i18n";

import { forkDayPlus } from "./forkCalendar.ts";
import {
  type ForkCalendarWords,
  forkDaysLabel,
  forkLongDay,
  forkRangeLabel,
  forkTimeLabel,
  forkWeekdayLabel,
  forkWindowRange,
} from "./forkCalendarText.ts";
import { type ForkHours, forkHoursAround, forkHoursOf } from "./forkInvite.ts";

/** Fork: events in each other's way, and what an answer would move, the same on every client. */

/** More than this and a phone's columns get too narrow. */
const DAYS = 3;

const overlaps = (a: ForkTimeWindow, b: ForkTimeWindow) => a.start < b.end && b.start < a.end;
const timed = (event: ForkCalendarEvent) => !isForkAllDay(event);

/** Events to draw another way: where one was, and where the picked answer puts it. */
export interface ForkMoved {
  readonly from: ReadonlySet<ForkCalendarEvent>;
  readonly to: ReadonlySet<ForkCalendarEvent>;
}

/** What gets in each other's way: the events an answer can move, and what lies over them. */
export function forkClashing({ events, moves }: ForkClash): readonly ForkCalendarEvent[] {
  const movable = new Set(moves.map(({ event }) => events[event]!));
  return events
    .filter(
      (event) =>
        movable.has(event) ||
        (timed(event) &&
          blocksForkOffer(event) &&
          [...movable].some((other) => overlaps(event, other))),
    )
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** The days of the clash, then those the answers need, the picked one's before the others'. */
function daysOf(
  clash: ForkClash,
  clashing: readonly ForkCalendarEvent[],
  picked: ForkClash["moves"],
) {
  const targets = (moves: ForkClash["moves"]) =>
    moves.flatMap(({ to }) => (to ? [forkWallDay(to.start)] : []));
  const days = new Set([
    ...clashing.map(({ start }) => forkWallDay(start)).filter((day) => clash.days.includes(day)),
    ...targets(picked),
    ...targets(clash.moves),
  ]);
  return [...days].slice(0, DAYS).sort();
}

/** Its days with the picked answer carried out on them. Nothing has moved for real. */
export function forkClashCalendar(
  clash: ForkClash,
  pick: string | undefined,
  room: { readonly least: number; readonly most: number },
): {
  readonly calendar: ForkCalendar;
  readonly days: readonly string[];
  readonly hours: ForkHours;
  readonly moved: ForkMoved;
} {
  const clashing = forkClashing(clash);
  const picked = clash.moves.filter(({ option }) => option === pick);
  const days = daysOf(clash, clashing, picked);
  const placed = picked.flatMap(({ event, to }) =>
    to ? [{ ...clash.events[event]!, ...to, answered: true }] : [],
  );
  const hoursOf = (windows: readonly ForkTimeWindow[]) =>
    windows.flatMap((one) => {
      const day = forkWallDay(one.start);
      return days.includes(day) ? [forkHoursOf(one, day)] : [];
    });
  const now = hoursOf(clashing);
  const then = hoursOf(placed);
  // Open on all of it from the start, so that nothing jumps when an answer is picked.
  const all = hoursOf([...clashing, ...clash.moves.flatMap(({ to }) => (to ? [to] : []))]);
  return {
    calendar: {
      minutes: FORK_CALENDAR_STEP,
      timeZone: clash.timeZone,
      readAt: clash.readAt,
      from: days[0]!,
      to: days.at(-1)!,
      events: [...clash.events, ...placed],
      offers: [],
    },
    days,
    hours: forkHoursAround(all, then.length > 0 ? then : now, room),
    moved: {
      from: new Set(picked.map(({ event }) => clash.events[event]!)),
      to: new Set(placed),
    },
  };
}

/** Over the calendar: one day, days in a row, or each of them where there are others between. */
export function forkClashDays(days: readonly string[], words: ForkCalendarWords) {
  if (days.length === 1) return forkLongDay(days[0]!, words.locale);
  const inRow = days.every((day, index) => index === 0 || day === forkDayPlus(days[index - 1]!, 1));
  return inRow
    ? forkDaysLabel(days, words)
    : days.map((day) => forkDaysLabel([day], words)).join(", ");
}

const names = (events: readonly ForkCalendarEvent[]) => events.map(({ title }) => title).join(", ");

const lasts = ({ start, end }: ForkTimeWindow) =>
  forkHoursOf({ start, end }, forkWallDay(start)).to - forkWallMinutes(start) / 60;

/** Over the calendar: what is in the way, or what the picked answer does. */
export function forkClashSays(
  clash: ForkClash,
  pick: string | undefined,
  words: ForkCalendarWords,
  /** "Fri 10 AM", for a phone, where one line has to do. The days below have their dates. */
  isShort = false,
): {
  readonly lines: readonly string[];
  readonly warning: string | null;
  readonly note: string | null;
} {
  const { m, locale } = words;
  const clashing = forkClashing(clash);
  if (pick === undefined) {
    const start = clashing
      .map((event) => event.start)
      .sort()
      .at(-1)!;
    const end = clashing.map((event) => event.end).sort()[0]!;
    const range = { from: forkWallMinutes(start), to: forkWallMinutes(end) };
    return {
      lines: [names(clashing)],
      warning:
        clashing.length > 1 && start < end && forkWallDay(start) === forkWallDay(end)
          ? m(msg`At the same time, ${{ time: forkRangeLabel(range, words) }}`)
          : null,
      note: null,
    };
  }
  const picked = clash.moves.filter(({ option }) => option === pick);
  if (picked.length === 0)
    return { lines: [m(msg("Everything stays where it is"))], warning: null, note: null };
  const startOf = ({ start }: ForkTimeWindow) => forkTimeLabel(forkWallMinutes(start), words);
  const gone = new Set(picked.map(({ event }) => clash.events[event]!));
  const over = clash.events.filter(
    (event) =>
      !gone.has(event) &&
      timed(event) &&
      blocksForkOffer(event) &&
      picked.some(({ to }) => to && overlaps(event, to)),
  );
  return {
    lines: picked.map(({ event, to }) => {
      const { title, start, end } = clash.events[event]!;
      if (!to) return m(msg`${{ event: title }} comes off your calendar`);
      // As long as before, its start says it all.
      const time = lasts(to) === lasts({ start, end }) ? startOf(to) : forkWindowRange(to, words);
      const day = forkWallDay(to.start);
      return day === forkWallDay(start)
        ? m(msg`${{ event: title }} moves to ${{ time }}`)
        : isShort
          ? m(
              msg`${{ event: title }} moves to ${{ day: forkWeekdayLabel(day, locale) }} ${{ time }}`,
            )
          : m(msg`${{ event: title }} moves to ${{ day: forkLongDay(day, locale) }}, ${{ time }}`);
    }),
    warning: over.length > 0 ? m(msg`At the same time as ${{ events: names(over) }}`) : null,
    note: m(msg("Nothing has moved yet")),
  };
}
