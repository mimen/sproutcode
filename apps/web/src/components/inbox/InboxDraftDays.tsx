import type { ForkWindows } from "@t3tools/client-runtime/state/fork-calendar";
import {
  forkOfferedLabels,
  forkShortRange,
  forkWeekdayLabel,
} from "@t3tools/client-runtime/state/fork-calendar-text";
import { forkClashSays } from "@t3tools/client-runtime/state/fork-clash";
import {
  forkHoursAround,
  forkHoursOf,
  forkWholeHours,
} from "@t3tools/client-runtime/state/fork-invite";
import { forkWallDay } from "@t3tools/contracts/forkCalendar";
import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import { useGT } from "gt-react";

import { useCalendarWords } from "./InboxCalendar";
import { InboxClash } from "./InboxClash";
import { InboxDayCard, roomIn } from "./InboxInvite";

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** Words that only say that the user picked something, which the heading does. */
const PICK_WORDS = wordsOf(
  "you your the this that these times time picked chose answer pick is are",
);

/** The days in one line: "Tue 10 to 11:30, Wed 2 to 3:30", or what moves where. */
export function useDraftDaysLine({ clash, times }: ForkDraftDays) {
  const words = useCalendarWords();
  if (clash) return forkClashSays(clash.clash, clash.pick, words, true).lines.join(", ");
  return (times?.offered.windows ?? [])
    .map(
      (window) =>
        `${forkWeekdayLabel(forkWallDay(window.start), words.locale)} ${forkShortRange(window, words)}`,
    )
    .join(", ");
}

/**
 * Whether the bot's own line says no more than the heading over the days. One word more, such as a
 * name or "asked", and it stays. So does any other language.
 */
export function useRepeatsDays(days: ForkDraftDays | undefined, line: string | undefined) {
  const gt = useGT();
  const words = useCalendarWords();
  if (!days || !line) return false;
  const { clash } = days;
  const heading = clash
    ? forkClashSays(clash.clash, clash.pick, words).lines.join(" ")
    : gt`The times you picked`;
  const known = new Set([...wordsOf(heading), ...PICK_WORDS]);
  return wordsOf(line).every((word) => known.has(word));
}

/** Fewer hours look empty, and with more the message leaves the page. */
const ROOM = { least: 5, most: 8 };

/**
 * The days a message is about, as they were when the user answered: the times they picked, or what
 * their answer moves. Only to look at. The message is what goes out, and the bot changes the times.
 */
export function InboxDraftDays(props: {
  days: ForkDraftDays;
  nowMs: number;
  /** What the composer has for the hours, in pixels. */
  space?: number | undefined;
}) {
  const { clash, times } = props.days;
  if (clash) return <InboxClash {...props} clash={clash.clash} pick={clash.pick} />;
  return times && times.offered.windows.length > 0 ? (
    <PickedTimes {...props} times={times} />
  ) : null;
}

function PickedTimes({
  times: { calendar, offered },
  nowMs,
  space,
}: Omit<Parameters<typeof InboxDraftDays>[0], "days"> & {
  times: NonNullable<ForkDraftDays["times"]>;
}) {
  const gt = useGT();
  const words = useCalendarWords();
  const windows: ForkWindows = offered.windows;
  const all = [...new Set(windows.map(({ start }) => forkWallDay(start)))].sort();
  const days = all.slice(0, space ? 3 : 7);
  const shown = windows.filter(({ start }) => days.includes(forkWallDay(start)));
  const hidden = windows.filter((window) => !shown.includes(window));
  const hours = shown.map((window) => forkHoursOf(window, forkWallDay(window.start)));
  const room = space ? roomIn(space) : ROOM;
  const beside = calendar.events.flatMap((event) => {
    const day = forkWallDay(event.start);
    return event.start.length > 10 && days.includes(day) ? [forkHoursOf(event, day)] : [];
  });
  const fit = forkWholeHours(forkHoursAround(hours, hours, room), beside, hours, room.most);
  return (
    <InboxDayCard
      label={gt`The times you picked`}
      title={gt`The times you picked`}
      // What the bot liked best no longer matters. These are the user's.
      calendar={{ ...calendar, offers: [] }}
      days={days}
      hours={fit}
      windows={shown}
      nowMs={nowMs}
      words={words}
      onComposer={space && space / fit.count}
      lead={
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-medium whitespace-nowrap">{gt`The times you picked`}</p>
          {hidden.length > 0 && (
            <p className="text-muted-foreground tabular-nums">
              {gt`Also ${{
                times: forkOfferedLabels(
                  { timeZone: calendar.timeZone, windows: hidden },
                  words,
                ).join("; "),
              }}`}
            </p>
          )}
        </div>
      }
    />
  );
}
