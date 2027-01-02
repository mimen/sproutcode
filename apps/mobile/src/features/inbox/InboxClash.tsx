import {
  forkClashCalendar,
  forkClashDays,
  forkClashSays,
} from "@t3tools/client-runtime/state/fork-clash";
import type { ForkClash } from "@t3tools/contracts/forkClash";
import { use, useEffect, useEffectEvent, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { useKeyboardState } from "react-native-keyboard-controller";

import { AppText } from "../../components/ui/AppText";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { PageScroller } from "../../state/fork-card-typing";
import { PICK_TAGS_HEIGHT } from "../threads/ForkPickTags";
import { useCalendarWords } from "./InboxCalendar";
import { HOUR, LOW_HEAD } from "./InboxCalendarDays";
import { InboxDayCard } from "./InboxInvite";
import { InboxRoom } from "./InboxPageFrame";

const HOURS = { least: 5.5, most: 9 };
/** Any shorter, and a half hour no longer holds its name. */
const SHORTEST = 24;
/** On the composer, where the answers need the room more. A half hour still holds its name there. */
const LOWEST = 22;
/** What stands over the hours: two lines, the days, and a row for events that last all day. */
const SAID = 56;
const HEAD = SAID + LOW_HEAD + 4;
const ROW = 23;
const GAP = 12;

/** Another row above the hours, where something lasts all day. */
const rowsOf = ({ events }: ForkClash) =>
  events.some(({ start }) => start.length === 10) ? ROW : 0;

/** The least the card takes with all it has to show. The answers scroll before they take that. */
export const inboxClashKeeps = (clash: ForkClash) =>
  HEAD + rowsOf(clash) + forkClashCalendar(clash, undefined, HOURS).hours.count * SHORTEST;

/** The least its days take on the composer. */
export const clashKeepsOnComposer = (clash: ForkClash, isSaid = false) =>
  HEAD -
  (isSaid ? SAID : 0) +
  rowsOf(clash) +
  forkClashCalendar(clash, undefined, HOURS).hours.count * LOWEST;

/** Its days on the composer, in the room the answers leave, and never less than they take. */
export function ClashDays(props: {
  readonly clash: ForkClash;
  readonly pick: string | undefined;
  readonly nowMs: number;
  readonly room: number;
  /** Where an answer stands that was given already. */
  readonly progress?: string | null;
  /** On a page, where it is a card of its own. */
  readonly isCard?: boolean;
  /** What is above it has said what moves. */
  readonly isSaid?: boolean;
}) {
  const { clash, room, isSaid = false } = props;
  const count = forkClashCalendar(clash, undefined, HOURS).hours.count;
  const head = HEAD - (isSaid ? SAID : 0) + rowsOf(clash);
  return (
    <Days
      {...props}
      isFlat={props.isCard !== true}
      hourHeight={Math.floor(Math.min(HOUR, Math.max(LOWEST, (room - head) / count)))}
    />
  );
}

/** What the picked answer moves, in words. Alone where the text is too large for a day beside it. */
export function ClashSays(props: {
  readonly clash: ForkClash;
  readonly pick: string | undefined;
  readonly isSmall?: boolean;
  /** Where an answer stands that was given already. */
  readonly progress?: string | null;
}) {
  const { lines, warning, note } = forkClashSays(props.clash, props.pick, useCalendarWords(), true);
  return (
    <View accessibilityLiveRegion="polite">
      {lines.map((line) => (
        <AppText
          key={line}
          textRole={props.isSmall ? "footnote" : "body"}
          className="font-t3-medium tabular-nums"
        >
          {line}
        </AppText>
      ))}
      {props.progress ? (
        <AppText textRole="footnote">{props.progress}</AppText>
      ) : warning ? (
        <AppText textRole="footnote" className="tabular-nums text-warning-foreground">
          {warning}
        </AppText>
      ) : note && !props.isSmall ? (
        <AppText textRole="footnote" className="text-foreground-muted">
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

/**
 * The days of events that are in each other's way. The answers are on the reply box, and picking one
 * shows here what it would move. While they are open the day takes the room they leave, so that
 * where an event was and where it goes are both in sight.
 */
export function InboxClash(props: {
  readonly clash: ForkClash;
  /** The answer that is picked, by its label. */
  readonly pick: string | undefined;
  /** Where an answer stands that was given already. */
  readonly progress?: string | null;
  readonly nowMs: number;
}) {
  const { clash, pick } = props;
  const room = use(InboxRoom);
  const page = use(PageScroller);
  const { height } = useWindowDimensions();
  const [card, setCard] = useState<{ y: number; height: number } | null>(null);
  const { hours } = forkClashCalendar(clash, pick, HOURS);
  const above = HEAD + rowsOf(clash);
  // The tag of a picked answer makes the box taller. Counted from the start, or the day would jump.
  const left = room === null ? null : room - (pick === undefined ? PICK_TAGS_HEIGHT : 0);
  const hourHeight =
    left === null
      ? HOUR
      : Math.floor(Math.min(HOUR, Math.max(SHORTEST, (left - above - 2 * GAP) / hours.count)));
  const covered = page?.covered ?? 0;
  const bar = useBarOverlap();
  const isTyping = useKeyboardState((keyboard) => keyboard.isVisible);
  const isOpening = useRef(true);
  const bringIntoView = useEffectEvent(() => {
    // The box also grows with what is typed, and that is no reason to move the page.
    if (!page || !card || covered === 0 || isTyping) return;
    // By its place on the page. Where it is on the screen is told late while the page still moves.
    const top = page.topOf(card.y);
    const over = top - (bar + GAP);
    const under = top + card.height - (height - covered - GAP);
    // Where it does not fit, its first line says what the rest would show.
    const by = under > over ? over : Math.max(under, Math.min(over, 0));
    if (Math.abs(by) > 2) page.scroll(by, !isOpening.current);
    isOpening.current = false;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- brings the card between the bar and the answers, for each answer, each height of the box and each of its own, never against the user's own scrolling
  useEffect(() => {
    bringIntoView();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- once for each of these
  }, [pick, covered, card]);
  return (
    <View
      onLayout={({ nativeEvent: { layout } }) =>
        setCard((known) =>
          known?.y === layout.y && known.height === layout.height
            ? known
            : { y: layout.y, height: layout.height },
        )
      }
    >
      <Days {...props} hourHeight={hourHeight} />
    </View>
  );
}

function Days(props: {
  readonly clash: ForkClash;
  readonly pick: string | undefined;
  readonly nowMs: number;
  readonly hourHeight: number;
  readonly isFlat?: boolean;
  /** Where an answer stands that was given already. */
  readonly progress?: string | null;
  readonly isSaid?: boolean;
}) {
  const { clash, pick, nowMs, hourHeight, isFlat } = props;
  const words = useCalendarWords();
  const { calendar, days, hours, moved } = forkClashCalendar(clash, pick, HOURS);
  return (
    <InboxDayCard
      isFlat={isFlat === true}
      title={forkClashDays(days, words)}
      calendar={calendar}
      days={days}
      hours={hours}
      hourHeight={hourHeight}
      moved={moved}
      nowMs={nowMs}
      words={words}
      lead={
        props.isSaid ? null : (
          <ClashSays clash={clash} pick={pick} progress={props.progress ?? null} />
        )
      }
    />
  );
}
