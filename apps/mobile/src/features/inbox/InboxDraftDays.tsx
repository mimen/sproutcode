// fork: inbox. The days a message is about, as they were when the user answered: the times they
// picked, or what their answer moves. Only to look at.
import { forkOfferedLabels } from "@t3tools/client-runtime/state/fork-calendar-text";
import {
  forkHoursAround,
  forkHoursOf,
  forkWholeHours,
} from "@t3tools/client-runtime/state/fork-invite";
import { forkWallDay } from "@t3tools/contracts/forkCalendar";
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
const HEAD = 56 + LOW_HEAD + 4;

/** About what they take at their lowest. */
export const draftDaysKeep = ({ clash }: ForkDraftDays) =>
  clash ? clashKeepsOnComposer(clash.clash) : HEAD + HOURS.most * LOWEST;

export function InboxDraftDays(props: {
  readonly days: ForkDraftDays;
  readonly nowMs: number;
  readonly room: number;
  /** On its Inbox page, where they are a card of their own. */
  readonly isCard?: boolean;
}) {
  const { clash, times } = props.days;
  if (clash) return <ClashDays {...props} clash={clash.clash} pick={clash.pick} />;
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
  const hours = forkWholeHours(forkHoursAround(picked, picked, HOURS), beside, picked, HOURS.most);
  return (
    <InboxDayCard
      isFlat={!isCard}
      title={gt`The times you picked`}
      lead={
        <View>
          <AppText textRole="body" className="font-t3-medium">
            {gt`The times you picked`}
          </AppText>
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
      }
      // What the bot liked best no longer matters. These are the user's.
      calendar={{ ...calendar, offers: [] }}
      days={days}
      hours={hours}
      hourHeight={Math.floor(Math.min(HOUR, Math.max(LOWEST, (room - HEAD) / hours.count)))}
      windows={shown}
      nowMs={nowMs}
      words={words}
    />
  );
}
