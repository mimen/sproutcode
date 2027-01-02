import {
  forkAllDay,
  forkCalendarNow,
  type ForkWindows,
  isForkCalendarOld,
} from "@t3tools/client-runtime/state/fork-calendar";
import {
  type ForkCalendarWords,
  forkForeignZone,
} from "@t3tools/client-runtime/state/fork-calendar-text";
import type { ForkMoved } from "@t3tools/client-runtime/state/fork-clash";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  type ForkHours,
  forkInviteCalendar,
  forkInviteDays,
  forkInviteFit,
  forkInviteOver,
  forkInviteTells,
  forkInviteTime,
  forkInviteWhen,
  isForkInviteOver,
} from "@t3tools/client-runtime/state/fork-invite";
import type { ForkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { ForkCalendar } from "@t3tools/contracts/forkCalendar";
import type { ForkInvite } from "@t3tools/contracts/forkInvite";
import { useGT } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { QUESTION_CARD } from "../threads/ForkQuestionCard";
import { useCalendarWords } from "./InboxCalendar";
import { HOUR, InboxCalendarDays, LOW_HEAD } from "./InboxCalendarDays";
import { useInboxTime } from "./InboxFacts";
import { InboxItemAction } from "./InboxItemAction";
import { useInboxStage } from "./useInboxStage";

const nothing = () => undefined;

function Fact({ icon, children }: { readonly icon: AppSymbolName; readonly children: string }) {
  return (
    <View className="shrink flex-row items-center gap-1.5">
      <SymbolView
        name={icon}
        size={13}
        weight="medium"
        tintColorClassName="accent-foreground-muted"
      />
      <AppText textRole="footnote" className="shrink text-foreground-muted">
        {children}
      </AppText>
    </View>
  );
}

/** When, where and with whom, under the title. */
export function InboxInviteFacts({ invite }: { readonly invite: ForkInvite }) {
  const { place, people = [], by, repeats } = invite;
  return (
    <>
      <Fact icon="clock">{forkInviteTime(invite, useCalendarWords())}</Fact>
      {repeats ? <Fact icon="repeat">{repeats}</Fact> : null}
      {place ? <Fact icon="mappin">{place}</Fact> : null}
      <Fact icon="person">{[by, ...people].join(", ")}</Fact>
    </>
  );
}

/** The days something is about, as the calendar has them, and below them what can be said or done. */
export function InboxDayCard(props: {
  /** Over the calendar, unless the days below name themselves. */
  readonly title: string;
  /** On the composer, whose panel is the card. */
  readonly isFlat?: boolean;
  /** What to say there first. Null where what is above has said it. */
  readonly lead?: ReactNode;
  readonly calendar: ForkCalendar;
  readonly days: readonly string[];
  readonly hours: ForkHours;
  readonly hourHeight?: number;
  readonly moved?: ForkMoved;
  /** Times the user picked, only to look at. */
  readonly windows?: ForkWindows;
  readonly nowMs: number;
  readonly words: ForkCalendarWords;
  /** Laid out, and not shown yet. */
  readonly isHidden?: boolean;
  readonly onCard?: (event: LayoutChangeEvent) => void;
  readonly onDays?: (event: LayoutChangeEvent) => void;
  readonly children?: ReactNode;
}) {
  const { calendar, days, hours, hourHeight = HOUR, nowMs, words, lead } = props;
  const gt = useGT();
  const formatTime = useInboxTime();
  const [width, setWidth] = useState(0);
  // Columns have a place of their own for it.
  const zone = days.length === 1 && forkForeignZone(calendar.timeZone, days[0]!, words.locale);
  const small = lead !== undefined;
  return (
    <View
      className={props.isFlat ? undefined : QUESTION_CARD}
      style={props.isHidden ? { opacity: 0 } : undefined}
      onLayout={(event) => {
        // The border is inside the measured width.
        setWidth(Math.floor(event.nativeEvent.layout.width) - (props.isFlat ? 0 : 2));
        props.onCard?.(event);
      }}
    >
      <View className={lead === null ? "px-4" : "min-h-12 justify-center px-4 py-1.5"}>
        {lead}
        {!small || days.length === 1 ? (
          <AppText
            accessibilityRole="header"
            textRole={small ? "footnote" : "body"}
            className={cn("tabular-nums", small ? "text-foreground-muted" : "font-t3-medium")}
          >
            {props.title}
          </AppText>
        ) : null}
        {zone ? (
          <AppText textRole="footnote" className="text-foreground-muted">
            {zone}
          </AppText>
        ) : null}
        {isForkCalendarOld(calendar, nowMs) ? (
          <AppText textRole="footnote" numberOfLines={1} className="text-foreground-muted">
            {gt`As of ${{
              time: forkInboxStamp(calendar.readAt, {
                nowMs,
                locale: words.locale,
                formatTime,
                m: words.m,
              }),
            }}`}
          </AppText>
        ) : null}
      </View>
      <View onLayout={props.onDays}>
        {width > 0 ? (
          <InboxCalendarDays
            calendar={calendar}
            days={days}
            windows={props.windows ?? []}
            isPicked
            hours={hours}
            hourHeight={hourHeight}
            moved={props.moved}
            selected={null}
            now={forkCalendarNow(calendar.timeZone, nowMs)}
            words={words}
            disabled
            width={width}
            onSelect={nothing}
            onChange={nothing}
            onDragging={nothing}
          />
        ) : (
          <View style={{ height: hours.count * hourHeight }} />
        )}
      </View>
      {props.children ? (
        <View className="gap-3 border-t border-border px-3 py-3">{props.children}</View>
      ) : null}
    </View>
  );
}

/** An hour any shorter, and half of one no longer holds its name. */
const HOURS = { usual: HOUR, lowest: 24 };
/** The time and the date over the day. */
const LEAD = 60;
/** What the days have over their hours: their names, where there are several, and all-day events. */
function overHours(invite: ForkInvite) {
  const { calendar, days } = forkInviteCalendar(invite);
  const rows = Math.max(0, ...forkAllDay(days, calendar.events).map(({ row }) => row + 1));
  return (days.length === 1 ? 4 : LOW_HEAD + 4) + rows * 23;
}

/** What its day takes on the composer: with its usual hours, and the least that still shows it. */
export function inviteKeeps(invite: ForkInvite) {
  const head = LEAD + overHours(invite);
  const lowest = (room: number) => forkInviteFit(invite, room, HOURS).hours.count * HOURS.lowest;
  return { least: head + lowest(Infinity), fewest: head + lowest(0) };
}

/** What the user reads before pressing: when it is, and what is at that time already. */
export function InviteWhen({
  invite,
  nowMs,
  isSmall = false,
}: {
  readonly invite: ForkInvite;
  readonly nowMs: number;
  readonly isSmall?: boolean;
}) {
  const gt = useGT();
  const over = forkInviteOver(invite);
  return (
    <View>
      <AppText textRole={isSmall ? "footnote" : "body"} className="font-t3-medium tabular-nums">
        {forkInviteWhen(invite, useCalendarWords())}
      </AppText>
      {over.length > 0 && !isForkInviteOver(invite, nowMs) ? (
        <AppText textRole="footnote" className="text-warning-foreground">
          {gt`At the same time as ${{ events: over.join(", ") }}`}
        </AppText>
      ) : null}
    </View>
  );
}

/** The day of an invite on the composer, in the room that is left for it. */
export function InviteDay(props: {
  readonly invite: ForkInvite;
  readonly nowMs: number;
  readonly room: number;
}) {
  const { invite, nowMs, room } = props;
  const words = useCalendarWords();
  const { calendar, days } = forkInviteCalendar(invite);
  return (
    <InboxDayCard
      isFlat
      title={forkInviteDays(days, words)}
      lead={<InviteWhen invite={invite} nowMs={nowMs} />}
      calendar={calendar}
      days={days}
      {...forkInviteFit(invite, room - LEAD - overHours(invite), HOURS)}
      nowMs={nowMs}
      words={words}
    />
  );
}

/** The buttons that accept it, the first being the one most people want. */
function AcceptButtons(props: {
  readonly accepts: readonly string[];
  readonly lead: ForkItemLead;
  readonly disabled: boolean;
  readonly onAccept: (label: string) => void;
}) {
  const [accept, one] = props.accepts;
  return accept ? (
    <InboxItemAction
      lead={props.lead}
      icon="checkmark"
      label={accept}
      disabled={props.disabled}
      onPress={() => props.onAccept(accept)}
      {...(one ? { second: { label: one, onPress: () => props.onAccept(one) } } : {})}
    />
  ) : null;
}

/** What accepts it, and who sees that. Without a button, where the press stands. */
export function InviteAccept(props: {
  readonly invite: ForkInvite;
  readonly nowMs: number;
  readonly disabled: boolean;
  readonly lead: ForkItemLead;
  readonly progress: string | null;
  readonly isWaiting: boolean;
  readonly accepts: readonly string[];
  readonly onAccept: (label: string) => void;
}) {
  const { invite, nowMs, progress, isWaiting } = props;
  const gt = useGT();
  const { m } = useCalendarWords();
  const isPast = isForkInviteOver(invite, nowMs);
  return (
    <View className="gap-1.5 px-4 pb-2 pt-1.5">
      <AppText
        textRole="footnote"
        accessibilityLiveRegion="polite"
        className={progress && !isWaiting ? undefined : "text-foreground-muted"}
      >
        {progress ??
          (isPast ? gt`This is already over` : forkInviteTells(invite, props.accepts, m))}
      </AppText>
      {isWaiting || isPast ? null : <AcceptButtons {...props} />}
    </View>
  );
}

/**
 * The day of an invite with the invite in it, and what accepts it. The press goes to the scheduler,
 * which answers in the user's calendar. T3 changes nothing there itself.
 */
export function InboxInvite(props: {
  readonly invite: ForkInvite;
  readonly nowMs: number;
  readonly disabled: boolean;
  readonly lead: ForkItemLead;
  /** Where an answer stands that was given already. */
  readonly progress: string | null;
  /** The scheduler has it now, so there is nothing to press. */
  readonly isWaiting: boolean;
  /** The answers that accept it. The first is the one most people want. */
  readonly accepts: readonly string[];
  readonly onAccept: (label: string) => void;
}) {
  const { invite, nowMs, progress, isWaiting } = props;
  const gt = useGT();
  const words = useCalendarWords();
  const { calendar, days } = forkInviteCalendar(invite);
  const over = forkInviteOver(invite);
  const isPast = isForkInviteOver(invite, nowMs);
  const hasButton = !isWaiting && !isPast && props.accepts.length > 0;
  // On a short screen the day gives way until the buttons clear the answers.
  const { left, isHidden, onViewer, onStage } = useInboxStage(true, hasButton ? "button" : "");
  return (
    <InboxDayCard
      title={forkInviteDays(days, words)}
      calendar={calendar}
      days={days}
      {...forkInviteFit(invite, left === null ? Infinity : left - overHours(invite), HOURS)}
      isHidden={isHidden}
      onCard={onViewer}
      onDays={onStage}
      nowMs={nowMs}
      words={words}
    >
      <View className="gap-0.5 px-1">
        <AppText textRole="body" className="font-t3-medium tabular-nums">
          {forkInviteWhen(invite, words)}
        </AppText>
        {over.length > 0 && !isPast ? (
          <AppText textRole="footnote" className="text-warning-foreground">
            {gt`At the same time as ${{ events: over.join(", ") }}`}
          </AppText>
        ) : null}
        <AppText
          textRole="footnote"
          accessibilityLiveRegion="polite"
          className={progress && !isWaiting ? undefined : "text-foreground-muted"}
        >
          {progress ??
            (isPast ? gt`This is already over` : forkInviteTells(invite, props.accepts, words.m))}
        </AppText>
      </View>
      {hasButton ? <AcceptButtons {...props} /> : null}
    </InboxDayCard>
  );
}
