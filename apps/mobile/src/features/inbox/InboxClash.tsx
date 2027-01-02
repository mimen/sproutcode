import {
  forkClashCalendar,
  forkClashDays,
  forkClashSays,
} from "@t3tools/client-runtime/state/fork-clash";
import type { ForkClash } from "@t3tools/contracts/forkClash";
import { use, useEffect, useRef } from "react";
import { useWindowDimensions, View, type ViewInstance } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { PageScroller } from "../../state/fork-card-typing";
import { PICK_TAGS_HEIGHT } from "../threads/ForkPickTags";
import { useCalendarWords } from "./InboxCalendar";
import { HOUR } from "./InboxCalendarDays";
import { InboxDayCard } from "./InboxInvite";
import { InboxRoom } from "./InboxPageFrame";

const HOURS = { least: 5.5, most: 9 };
/** Any shorter, and a half hour no longer holds its name. */
const SHORTEST = 24;
/** What stands over the hours: two lines, the days, and a row for events that last all day. */
const HEAD = 62 + 62;
const ROW = 23;
const GAP = 12;

/**
 * The days of events that are in each other's way. The answers are on the reply box, and picking one
 * shows here what it would move. While they are open the day takes the room they leave, so that
 * where an event was and where it goes are both in sight.
 */
export function InboxClash(props: {
  readonly clash: ForkClash;
  /** The answer that is picked, by its label. */
  readonly pick: string | undefined;
  readonly nowMs: number;
}) {
  const { clash, pick, nowMs } = props;
  const words = useCalendarWords();
  const room = use(InboxRoom);
  const page = use(PageScroller);
  const { height } = useWindowDimensions();
  const card = useRef<ViewInstance>(null);
  const { calendar, days, hours, moved } = forkClashCalendar(clash, pick, HOURS);
  const { lines, warning, note } = forkClashSays(clash, pick, words);
  const rows = calendar.events.some(({ start }) => start.length === 10) ? ROW : 0;
  // The tag of a picked answer makes the box taller. Counted from the start, or the day would jump.
  const left = room === null ? null : room - (pick === undefined ? PICK_TAGS_HEIGHT : 0);
  const hourHeight =
    left === null
      ? HOUR
      : Math.floor(Math.min(HOUR, Math.max(SHORTEST, (left - HEAD - rows - GAP) / hours.count)));
  const covered = page?.covered ?? 0;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- brings the card over the answers once one is picked, which only the laid out page can tell
  useEffect(() => {
    if (pick === undefined) return;
    card.current?.measureInWindow((_x, top, _width, tall) => {
      const under = top + tall - (height - covered - GAP);
      if (under > 4) page?.scroll(under);
    });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each answer and each height of the box, never against the user's own scrolling
  }, [pick, covered]);
  return (
    <View ref={card} collapsable={false}>
      <InboxDayCard
        title={forkClashDays(days, words)}
        calendar={calendar}
        days={days}
        hours={hours}
        hourHeight={hourHeight}
        moved={moved}
        nowMs={nowMs}
        words={words}
        lead={
          <View accessibilityLiveRegion="polite">
            {lines.map((line) => (
              <AppText key={line} textRole="body" className="font-t3-medium tabular-nums">
                {line}
              </AppText>
            ))}
            {warning ? (
              <AppText textRole="footnote" className="tabular-nums text-warning-foreground">
                {warning}
              </AppText>
            ) : note ? (
              <AppText textRole="footnote" className="text-foreground-muted">
                {note}
              </AppText>
            ) : null}
          </View>
        }
      />
    </View>
  );
}
