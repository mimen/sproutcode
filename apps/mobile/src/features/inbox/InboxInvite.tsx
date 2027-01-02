import { forkCalendarNow, isForkCalendarOld } from "@t3tools/client-runtime/state/fork-calendar";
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
  forkInviteHours,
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
import { View } from "react-native";

import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { QUESTION_CARD } from "../threads/ForkQuestionCard";
import { useCalendarWords } from "./InboxCalendar";
import { HOUR, InboxCalendarDays } from "./InboxCalendarDays";
import { useInboxTime } from "./InboxFacts";
import { InboxItemAction } from "./InboxItemAction";

/** Hours that fit: fewer look empty, and with more the button leaves a small phone. */
const ROOM = { least: 5.5, most: 8 };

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
  /** What to say there first. */
  readonly lead?: ReactNode;
  readonly calendar: ForkCalendar;
  readonly days: readonly string[];
  readonly hours: ForkHours;
  readonly hourHeight?: number;
  readonly moved?: ForkMoved;
  readonly nowMs: number;
  readonly words: ForkCalendarWords;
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
      className={QUESTION_CARD}
      // The border is inside the measured width.
      onLayout={({ nativeEvent }) => setWidth(Math.floor(nativeEvent.layout.width) - 2)}
    >
      <View className="min-h-12 justify-center px-4 py-1.5">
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
      {width > 0 ? (
        <InboxCalendarDays
          calendar={calendar}
          days={days}
          windows={[]}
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
      {props.children ? (
        <View className="gap-3 border-t border-border px-3 py-3">{props.children}</View>
      ) : null}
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
  const [accept, one] = props.accepts;
  return (
    <InboxDayCard
      title={forkInviteDays(days, words)}
      calendar={calendar}
      days={days}
      hours={forkInviteHours(invite, ROOM)}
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
      {isWaiting || isPast || !accept ? null : (
        <InboxItemAction
          lead={props.lead}
          icon="checkmark"
          label={accept}
          disabled={props.disabled}
          onPress={() => props.onAccept(accept)}
          {...(one ? { second: { label: one, onPress: () => props.onAccept(one) } } : {})}
        />
      )}
    </InboxDayCard>
  );
}
