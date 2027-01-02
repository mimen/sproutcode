// fork: inbox. The days a message is about, as they were when the user answered: the times they
// picked, or what their answer moves. Only to look at.
import { forkLongDay, forkOfferedLabels } from "@t3tools/client-runtime/state/fork-calendar-text";
import {
  forkHoursAround,
  forkHoursOf,
  forkWholeHours,
} from "@t3tools/client-runtime/state/fork-invite";
import { type ForkCalendarEvent, forkWallDay } from "@t3tools/contracts/forkCalendar";
import type { ForkDraftDays } from "@t3tools/contracts/forkDraftDays";
import { useGT } from "gt-react-native";
import { View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { useCalendarWords } from "./InboxCalendar";
import { HOUR, LOW_HEAD } from "./InboxCalendarDays";
import { ClashDays, clashKeepsOnComposer } from "./InboxClash";
import { InboxDayCard } from "./InboxInvite";

const DAYS = 3;
const HOURS = { least: 5, most: 7 };
const LOWEST = 22;
/** The names of the days, and over them the heading on a page. */
const NAMES = LOW_HEAD + 4;
const HEADING = 56;
/** Room over the first picked hour and under the last, so that their names are whole. */
const EDGE = 0.35;

/** About what they take at their lowest. */
export const draftDaysKeep = ({ clash }: ForkDraftDays) =>
  clash ? clashKeepsOnComposer(clash.clash, true) : NAMES + HOURS.most * LOWEST;

export function InboxDraftDays(props: {
  readonly days: ForkDraftDays;
  readonly nowMs: number;
  readonly room: number;
  /** On its Inbox page, where they are a card of their own. */
  readonly isCard?: boolean;
}) {
  const { clash, times } = props.days;
  if (clash)
    return <ClashDays {...props} isSaid={!props.isCard} clash={clash.clash} pick={clash.pick} />;
  return times && times.offered.windows.length > 0 ? (
    <PickedTimes {...props} times={times} />
  ) : null;
}

function PickedTimes({
  times: { calendar, offered },
  nowMs,
  room,
  isCard = false,
}: {
  readonly times: NonNullable<ForkDraftDays["times"]>;
  readonly nowMs: number;
  readonly room: number;
  readonly isCard?: boolean;
}) {
  const gt = useGT();
  const words = useCalendarWords();
  const { windows } = offered;
  const days = [...new Set(windows.map(({ start }) => forkWallDay(start)))].sort().slice(0, DAYS);
  const shown = windows.filter(({ start }) => days.includes(forkWallDay(start)));
  const hidden = windows.filter((window) => !shown.includes(window));
  const picked = shown.map((window) => forkHoursOf(window, forkWallDay(window.start)));
  const beside = calendar.events.flatMap((event) => {
    const day = forkWallDay(event.start);
    return event.start.length > 10 && days.includes(day) ? [forkHoursOf(event, day)] : [];
  });
  const whole = forkWholeHours(forkHoursAround(picked, picked, HOURS), beside, picked, HOURS.most);
  const from = Math.max(0, Math.min(whole.from, Math.min(...picked.map((one) => one.from)) - EDGE));
  const to = Math.min(
    24,
    Math.max(whole.from + whole.count, Math.max(...picked.map((one) => one.to)) + EDGE),
  );
  const hours = { from, count: to - from };
  /** In the room at the edge, the end of something that is over would only be a sliver. */
  const isInSight = (event: ForkCalendarEvent) => {
    const day = forkWallDay(event.start);
    if (event.start.length === 10 || !days.includes(day)) return true;
    const block = forkHoursOf(event, day);
    return block.to > whole.from && block.from < whole.from + whole.count;
  };
  const head = NAMES + (isCard ? HEADING : hidden.length > 0 ? 24 : 0);
  return (
    <InboxDayCard
      isFlat={!isCard}
      title={days.length === 1 ? forkLongDay(days[0]!, words.locale) : gt`The times you picked`}
      lead={
        isCard || hidden.length > 0 ? (
          <View>
            {isCard ? (
              <AppText textRole="body" className="font-t3-medium">
                {gt`The times you picked`}
              </AppText>
            ) : null}
            {hidden.length > 0 ? (
              <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
                {gt`Also ${{
                  times: forkOfferedLabels(
                    { timeZone: calendar.timeZone, windows: hidden },
                    words,
                  ).join("; "),
                }}`}
              </AppText>
            ) : null}
          </View>
        ) : null
      }
      // What the bot liked best no longer matters. These are the user's.
      calendar={{ ...calendar, offers: [], events: calendar.events.filter(isInSight) }}
      days={days}
      hours={hours}
      hourHeight={Math.floor(Math.min(HOUR, Math.max(LOWEST, (room - head) / hours.count)))}
      windows={shown}
      nowMs={nowMs}
      words={words}
    />
  );
}
