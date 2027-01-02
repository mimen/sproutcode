import {
  FORK_DAY_MINUTES,
  type ForkAllDay,
  forkAllDay,
  forkBestWindow,
  forkCalendarDay,
  forkDayPlus,
  forkFirstHour,
  forkFreeWindow,
  type ForkPlacedEvent,
  type ForkPlacedOffer,
  forkSlots,
  forkWindow,
  forkWindowClash,
  type ForkWindows,
  isForkDayCovered,
  isForkWeekend,
  nudgeForkWindow,
  placeForkWindow,
  sameForkWindow,
} from "@t3tools/client-runtime/state/fork-calendar";
import { forkEventPaint } from "@t3tools/client-runtime/state/fork-calendar-color";
import {
  type ForkCalendarWords,
  forkDateNumber,
  forkForeignZone,
  forkLongDay,
  forkRangeLabel,
  forkShortRange,
  forkTimeLabel,
  forkWeekdayLabel,
  forkWindowLabel,
  forkWindowRange,
} from "@t3tools/client-runtime/state/fork-calendar-text";
import type { ForkMoved } from "@t3tools/client-runtime/state/fork-clash";
import type { ForkHours } from "@t3tools/client-runtime/state/fork-invite";
import {
  type ForkCalendar,
  type ForkCalendarEvent,
  type ForkTimeWindow,
  forkWallDay,
  forkWallMinutes,
} from "@t3tools/contracts/forkCalendar";
import { useGT } from "gt-react-native";
import { type ReactNode, useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { cn } from "../../lib/cn";

const GUTTER = 48;
/** Points an hour takes. A half-hour tile still fits its time. */
export const HOUR = 42;
/** What a tap on a free spot adds. */
const TAP_MINUTES = 60;
/** How long a finger rests before it draws or moves a time instead of scrolling. */
const HOLD_MS = 280;
/** The least a tile can be tall and still name its time. */
export const TILE = 16;
/** The names of the days on one line. */
export const LOW_HEAD = 30;
/** Text on the grid keeps its size: it has to fit the hour it is in. The sheet has the large one. */
const FIXED = { allowFontScaling: false } as const;

const minutesAt = (y: number) => (y / HOUR) * 60;
const topOf = (minutes: number, hour = HOUR) => (minutes / 60) * hour;

/** Where in its day's column an offered time goes. Beside events it laps over them, or "12:30 PM" would not fit. */
const acrossOf = ({ lane, lanes }: ForkPlacedOffer) => {
  const width = Math.max(1 / lanes, lanes > 1 ? 0.58 : 0);
  return { left: Math.min(lane / lanes, 1 - width), width };
};

/** The color an event is known by, filled or outlined. */
const forkEventFill = (box: { borderColor?: string; backgroundColor?: string }) =>
  box.backgroundColor ?? box.borderColor;

function EventText(props: {
  event: ForkCalendarEvent;
  color: string | undefined;
  lines: number;
  /** It is no longer there. */
  struck?: boolean;
}) {
  return (
    <AppText
      {...FIXED}
      numberOfLines={props.lines}
      ellipsizeMode="tail"
      className={cn("font-t3-medium text-3xs", props.struck && "line-through")}
      style={{ color: props.color, lineHeight: 14 }}
    >
      {props.event.title}
    </AppText>
  );
}

/** Solid, or as Google draws an invite that waits for an answer: an outline. */
function useEventLook() {
  const { colorScheme } = useControlTheme();
  return (event: ForkCalendarEvent) => {
    const { fill, text } = forkEventPaint(event.color, colorScheme === "dark");
    return event.answered === false
      ? { color: fill, box: { borderWidth: 1, borderColor: fill } }
      : { color: text, box: { backgroundColor: fill } };
  };
}

function CalendarEvent(props: {
  placed: ForkPlacedEvent;
  words: ForkCalendarWords;
  hourHeight: number;
  moved: ForkMoved | undefined;
}) {
  const gt = useGT();
  const look = useEventLook();
  const { moved, hourHeight } = props;
  const { event, from, to, lane, lanes } = props.placed;
  const height = Math.max(14, topOf(to - from, hourHeight) - 2);
  const { color, box } = look(event);
  const name = `${event.title}, ${forkRangeLabel(props.placed, props.words)}`;
  const left = moved?.from.has(event) === true;
  const put = moved?.to.has(event) === true;
  const place = {
    top: topOf(from, hourHeight) + 1,
    height,
    left: `${(lane / lanes) * 100}%` as const,
    width: `${100 / lanes - 3}%` as const,
    marginLeft: 1,
  };
  const block = (
    <View
      accessible
      accessibilityLabel={
        left ? gt`${{ event: name }}, before` : put ? gt`${{ event: name }}, after` : name
      }
      className={cn(
        "absolute overflow-hidden rounded-md",
        event.answered === false && "bg-card",
        lanes > 1 ? "px-0.5" : "px-1.5",
        height < 28 ? "justify-center" : "pt-0.5",
      )}
      style={{
        ...place,
        ...(left
          ? { borderWidth: 1, borderStyle: "dashed", borderColor: forkEventFill(box) }
          : box),
      }}
    >
      <EventText
        event={event}
        color={left ? forkEventFill(box) : color}
        struck={left}
        lines={Math.max(1, Math.min(5, Math.floor((height - 2) / 14)))}
      />
    </View>
  );
  if (!put) return block;
  // Around it and not on it: the name needs all the room there is.
  return (
    <>
      {block}
      <View
        pointerEvents="none"
        className="absolute rounded-lg border-2 border-primary"
        style={{
          ...place,
          top: place.top - 2,
          height: height + 4,
          marginLeft: -1,
          paddingRight: 4,
        }}
      />
    </>
  );
}

function AllDayEvent({ placed, column }: { placed: ForkAllDay; column: number }) {
  const look = useEventLook();
  const { event, from, to, row, before, after } = placed;
  const { color, box } = look(event);
  return (
    <View
      accessible
      accessibilityLabel={event.title}
      className={cn(
        "absolute h-5 justify-center px-1.5",
        event.answered === false && "bg-card",
        !before && "rounded-l-md",
        !after && "rounded-r-md",
      )}
      style={{
        top: row * 23,
        left: from * column,
        width: (to - from + 1) * column - (after ? 0 : 6),
        ...box,
      }}
    >
      <EventText event={event} color={color} lines={1} />
    </View>
  );
}

/** One piece holding a tile for each start the other person can choose, as Google draws them. */
function OfferedTime(props: {
  placed: ForkPlacedOffer;
  calendar: ForkCalendar;
  words: ForkCalendarWords;
  hourHeight: number;
  best: boolean;
  selected: boolean;
  disabled: boolean;
  onOpen: () => void;
  onChange: (next: ForkTimeWindow | null) => void;
}) {
  const gt = useGT();
  const { placed, calendar, words, best, selected, hourHeight } = props;
  const { window, from, to, lanes } = placed;
  const across = acrossOf(placed);
  const beside = lanes > 1;
  const over = forkWindowClash(window, calendar.events);
  const actions = {
    earlier: gt`Earlier`,
    later: gt`Later`,
    longer: gt`Longer`,
    shorter: gt`Shorter`,
    previousDay: gt`Day before`,
    nextDay: gt`Day after`,
  } as const;
  const block = (
    <View
      accessible
      accessibilityRole="button"
      accessibilityState={{ disabled: props.disabled, selected }}
      accessibilityLabel={[
        forkWindowLabel(window, words),
        ...(best ? [gt`Best time`] : []),
        ...(over ? [gt`Over ${{ event: over.title }}`] : []),
      ].join(". ")}
      accessibilityHint={gt`Opens it to change or remove`}
      accessibilityActions={
        props.disabled
          ? []
          : [
              { name: "activate" },
              ...Object.entries(actions).map(([name, label]) => ({ name, label })),
              { name: "remove", label: gt`Stop offering` },
            ]
      }
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName === "activate") props.onOpen();
        else if (actionName === "remove") props.onChange(null);
        else if (actionName in actions)
          props.onChange(nudgeForkWindow(calendar, window, actionName as keyof typeof actions));
      }}
      className={cn(
        "absolute z-10 flex-row overflow-hidden rounded-md border bg-card",
        over ? "border-warning-foreground" : "border-primary",
        selected && "border-2",
      )}
      style={{
        top: topOf(from, hourHeight),
        height: topOf(to - from, hourHeight),
        left: `${across.left * 100}%`,
        width: `${across.width * 100 - 3}%`,
      }}
    >
      {beside ? null : (
        <View className="w-3.5 items-center bg-primary/10 pt-1">
          {over ? (
            <SymbolView
              name="exclamationmark.triangle"
              size={10}
              tintColorClassName="accent-warning-foreground"
            />
          ) : best ? (
            <SymbolView name="star.fill" size={10} tintColorClassName="accent-primary-text" />
          ) : null}
        </View>
      )}
      <View className="min-w-0 flex-1">
        {forkSlots(placed, calendar.minutes, (TILE / hourHeight) * 60).map((slot) => (
          <View
            key={slot.from}
            className={cn(
              "absolute justify-center overflow-hidden rounded-sm bg-primary/20",
              beside ? "inset-x-px px-px" : "inset-x-0.5 px-1.5",
            )}
            style={{
              top: `${((slot.from - from) / (to - from)) * 100}%`,
              height: Math.max(1, topOf(slot.to - slot.from, hourHeight) - 2),
            }}
          >
            <AppText
              {...FIXED}
              numberOfLines={1}
              className="font-t3-medium text-3xs tabular-nums text-primary-text"
              style={{ lineHeight: 13, fontSize: beside ? 9 : 11 }}
            >
              {forkTimeLabel(slot.from, words)}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
  if (!beside || !over) return block;
  // No room for the strip there, so its sign sits on the corner.
  return (
    <>
      {block}
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="absolute z-20 size-4 items-center justify-center rounded-full bg-card"
        style={{
          top: topOf(from, hourHeight) - 9,
          left: `${(across.left + across.width) * 100 - 14}%`,
        }}
      >
        <SymbolView
          name="exclamationmark.triangle"
          size={11}
          tintColorClassName="accent-warning-foreground"
        />
      </View>
    </>
  );
}

/** A time the user picked before, only to look at: one block, since nobody chooses a start here. */
function PickedTime(props: {
  placed: ForkPlacedOffer;
  words: ForkCalendarWords;
  hourHeight: number;
}) {
  const { placed, words, hourHeight } = props;
  const { window, from, to } = placed;
  const across = acrossOf(placed);
  return (
    <View
      accessible
      accessibilityLabel={forkWindowLabel(window, words)}
      className="absolute z-10 overflow-hidden rounded-md border border-primary bg-card"
      style={{
        top: topOf(from, hourHeight),
        height: topOf(to - from, hourHeight),
        left: `${across.left * 100}%`,
        width: `${across.width * 100 - 3}%`,
      }}
    >
      {/* Over the card's own color, or the lines of the hours would show through. */}
      <View className="absolute inset-0 bg-primary/15 px-1">
        <AppText
          {...FIXED}
          numberOfLines={1}
          className="font-t3-medium text-3xs tabular-nums text-primary-text"
          style={{ lineHeight: 14 }}
        >
          {forkShortRange(window, words)}
        </AppText>
      </View>
    </View>
  );
}

/** A start the user can choose, behind the events. The day under it takes the tap. */
function FreeTime(props: {
  window: ForkTimeWindow;
  words: ForkCalendarWords;
  disabled: boolean;
  onChoose: () => void;
}) {
  const gt = useGT();
  const { window, words, disabled } = props;
  const [from, to] = [forkWallMinutes(window.start), forkWallMinutes(window.end)];
  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={gt`Free: ${{
        time: `${forkLongDay(forkWallDay(window.start), words.locale)}, ${forkTimeLabel(from, words)}`,
      }}`}
      accessibilityActions={disabled ? [] : [{ name: "activate" }]}
      onAccessibilityAction={props.onChoose}
      // Opaque, or the hour lines would cross the time.
      className="absolute left-0.5 right-1 overflow-hidden rounded-md bg-card"
      style={{ top: topOf(from) + 1, height: topOf(to - from) - 2 }}
    >
      <View className="flex-1 justify-center bg-primary/20 px-1.5">
        <AppText
          {...FIXED}
          numberOfLines={1}
          className="font-t3-medium text-3xs tabular-nums text-primary-text"
          style={{ lineHeight: 13 }}
        >
          {forkTimeLabel(from, words)}
        </AppText>
      </View>
    </View>
  );
}

// React Compiler takes a capitalized call for a component, and would leave the whole page unoptimized.
const newPan = () => Gesture.Pan();
const panFrom = (distance: number) => Gesture.Pan().minDistance(distance);
const newTap = () => Gesture.Tap();
const firstOf = (...gestures: Parameters<typeof Gesture.Exclusive>) =>
  Gesture.Exclusive(...gestures);

interface Drag {
  readonly previous: ForkTimeWindow | null;
  readonly next: ForkTimeWindow;
}

/**
 * All hours of the days, opened at some of them. Where only a few hours are shown, they are drawn in
 * their place: iOS uses a scroll view again for another calendar, and it can stand where that one
 * left it. The events are out of sight there, and a full day looks free.
 */
function DayHours(props: {
  readonly opensAt: number;
  readonly isFixed: boolean;
  readonly canScroll: boolean;
  readonly children: ReactNode;
}) {
  const { opensAt } = props;
  const scroller = useRef<ScrollViewInstance>(null);
  if (props.isFixed)
    return (
      <View className="flex-1 overflow-hidden">
        <View style={{ marginTop: -opensAt }}>{props.children}</View>
      </View>
    );
  return (
    <ScrollView
      ref={scroller}
      nestedScrollEnabled
      directionalLockEnabled
      showsVerticalScrollIndicator={false}
      scrollEnabled={props.canScroll}
      contentOffset={{ x: 0, y: opensAt }}
      onContentSizeChange={() => scroller.current?.scrollTo({ y: opensAt, animated: false })}
    >
      {props.children}
    </ScrollView>
  );
}

/** Some days with everything on them, scrolled by hour. The page beside them is another of these. */
export function InboxCalendarDays(props: {
  readonly calendar: ForkCalendar;
  readonly days: readonly string[];
  readonly windows: ForkWindows;
  /** Shows these hours alone, as tall as they are. A single day then has its name over the calendar. */
  readonly hours?: ForkHours;
  /** Less than usual where the days have to fit a small place. Only for days nobody draws on. */
  readonly hourHeight?: number;
  /** What a picked answer would move, to draw where it was and where it goes. */
  readonly moved?: ForkMoved | undefined;
  readonly selected: ForkTimeWindow | null;
  readonly now: { readonly day: string; readonly minutes: number };
  readonly words: ForkCalendarWords;
  readonly disabled: boolean;
  readonly width: number;
  /** The windows are only to look at. */
  readonly isPicked?: boolean;
  /** Of all of it. Not needed with `hours`. */
  readonly height?: number;
  readonly onSelect: (window: ForkTimeWindow | null) => void;
  /** `next` is the time after the change, or null once it is gone. */
  readonly onChange: (windows: ForkWindows, next: ForkTimeWindow | null) => void;
  /** Nothing scrolls while a finger holds a time. */
  readonly onDragging: (dragging: boolean) => void;
  /** To choose one time instead: what a tap or a drag landed on, in place of the two above. */
  readonly one?: {
    /** Free spots to point out, drawn behind everything. */
    readonly free: readonly ForkTimeWindow[];
    readonly onPress: (day: string, minute: number) => void;
    readonly onPlace: (window: ForkTimeWindow) => void;
    readonly Time: (props: {
      readonly placed: ForkPlacedOffer;
      readonly words: ForkCalendarWords;
      readonly disabled: boolean;
      readonly onNudge: (step: Parameters<typeof nudgeForkWindow>[2]) => void;
    }) => ReactNode;
  };
}) {
  const { one } = props;
  const gt = useGT();
  const { calendar, days, windows, selected, now, words, disabled } = props;
  const [drag, setDrag] = useState<Drag | null>(null);
  // From touch-down on a handle. A hold under the same finger would otherwise draw a new time.
  const [gripped, setGripped] = useState(false);
  const column = (props.width - GUTTER) / days.length;
  const shown = drag
    ? one
      ? [drag.next]
      : [
          ...windows.filter((window) => !drag.previous || !sameForkWindow(window, drag.previous)),
          drag.next,
        ]
    : windows;
  const held = drag?.next ?? selected;
  const best = forkBestWindow(calendar, shown);
  const allDay = forkAllDay(days, calendar.events);
  const rows = Math.max(0, ...allDay.map(({ row }) => row + 1));
  const isNamed = props.hours !== undefined && days.length === 1;
  // Beside the hours that matter, the days' names take one line.
  const isLow = props.hours !== undefined && !isNamed;
  const headHeight = isNamed ? 0 : isLow ? LOW_HEAD : 58;
  const above = headHeight + 4 + rows * 23;
  const { hourHeight = HOUR } = props;
  const height = props.hours ? above + props.hours.count * hourHeight : (props.height ?? 0);
  const zone = forkForeignZone(calendar.timeZone, days[0]!, words.locale);
  const placedOf = days.map((day) => forkCalendarDay(day, calendar.events, shown));
  const [firstHour] = useState(() =>
    props.hours ? props.hours.from : forkFirstHour(days, windows, (height - above) / HOUR),
  );

  /** An hour right at the edge would have its name cut through, so it goes without. */
  const isWhole = (hour: number) =>
    !props.hours ||
    [props.hours.from, props.hours.from + props.hours.count].every(
      (edge) => Math.abs(hour - edge) * hourHeight >= 7,
    );

  const canChange = (day: string) => isForkDayCovered(calendar, day) && day >= now.day;
  const columnAt = (x: number) => Math.min(days.length - 1, Math.max(0, Math.floor(x / column)));
  /** The time under a finger, with room around the short ones. */
  const timeAt = (x: number, y: number) => {
    const index = columnAt(x);
    const across = (x - index * column) / column;
    const minutes = minutesAt(y);
    return placedOf[index]!.find(
      (placed): placed is ForkPlacedOffer =>
        placed.type === "offer" &&
        minutes >= placed.from &&
        minutes < placed.to &&
        across >= acrossOf(placed).left &&
        across < acrossOf(placed).left + acrossOf(placed).width,
    )?.window;
  };
  /** The block a held time is drawn as, for the handles over it. */
  const handleBox = (window: ForkTimeWindow) => {
    const index = days.indexOf(forkWallDay(window.start));
    const placed = placedOf[index]?.find(
      (one): one is ForkPlacedOffer => one.type === "offer" && sameForkWindow(one.window, window),
    );
    const across = placed ? acrossOf(placed) : { left: 0, width: 1 };
    return { left: (index + across.left) * column, width: across.width * column };
  };
  const commit = (previous: ForkTimeWindow | null, next: ForkTimeWindow) => {
    // Together with the change, or the dragged time is drawn beside the one it became.
    setDrag(null);
    if (one) return one.onPlace(next);
    const placed = placeForkWindow(windows, previous, next);
    props.onChange(
      placed,
      placed.find(({ start, end }) => start <= next.start && end >= next.end) ?? null,
    );
  };
  const moved = (window: ForkTimeWindow, x: number, y: number) => {
    const from = days.indexOf(forkWallDay(window.start));
    const to = Math.min(days.length - 1, Math.max(0, from + Math.round(x / column)));
    const day = forkDayPlus(forkWallDay(window.start), to - from);
    const by = minutesAt(y);
    return forkWindow(
      canChange(day) ? day : forkWallDay(window.start),
      forkWallMinutes(window.start) + by,
      forkWallMinutes(window.end) + by,
      calendar.minutes,
      "length",
    );
  };
  const stretched = (window: ForkTimeWindow, edge: "start" | "end", y: number) => {
    const [from, to] = [forkWallMinutes(window.start), forkWallMinutes(window.end)];
    const by = minutesAt(y);
    return edge === "end"
      ? forkWindow(forkWallDay(window.start), from, Math.max(from, to + by), calendar.minutes)
      : forkWindow(forkWallDay(window.start), Math.min(to, from + by), to, calendar.minutes, "end");
  };
  const begin = (previous: ForkTimeWindow | null, next: ForkTimeWindow) => {
    setDrag({ previous, next });
    props.onDragging(true);
  };
  const follow = (next: ForkTimeWindow) =>
    setDrag((current) =>
      current && !sameForkWindow(current.next, next) ? { ...current, next } : current,
    );
  const release = () => {
    setDrag(null);
    props.onDragging(false);
  };
  /** Follows the finger from the time as it was, so a frame drawn late cannot add up. */
  const dragOf = (
    gesture: ReturnType<typeof Gesture.Pan>,
    next: (x: number, y: number) => ForkTimeWindow,
  ) =>
    gesture
      .runOnJS(true)
      .enabled(!disabled && selected !== null)
      .maxPointers(1)
      .onBegin(() => setGripped(true))
      .onStart(() => selected && begin(selected, selected))
      .onUpdate(({ translationX, translationY }) => follow(next(translationX, translationY)))
      .onEnd(({ translationX, translationY }, finished) => {
        if (finished && selected) commit(selected, next(translationX, translationY));
      })
      .onFinalize(() => {
        setGripped(false);
        release();
      });

  const tap = newTap()
    .runOnJS(true)
    .enabled(!disabled)
    .maxDuration(HOLD_MS)
    .onEnd(({ x, y }, finished) => {
      if (!finished) return;
      const window = timeAt(x, y);
      if (one) {
        const day = days[columnAt(x)]!;
        if (!window && canChange(day)) one.onPress(day, minutesAt(y));
        return;
      }
      if (window) return props.onSelect(window);
      // With a time open, a tap beside it only puts it away.
      if (selected) return props.onSelect(null);
      const day = days[columnAt(x)]!;
      if (!canChange(day)) return;
      const from = Math.min(Math.floor(minutesAt(y) / 30) * 30, FORK_DAY_MINUTES - TAP_MINUTES);
      commit(
        null,
        forkWindow(day, from, from + Math.max(TAP_MINUTES, calendar.minutes), calendar.minutes),
      );
    });
  const drawn = (x: number, y: number, by: number) =>
    forkWindow(days[columnAt(x)]!, minutesAt(y), minutesAt(y + by), calendar.minutes);
  /** A finger that rests first moves the time it is on, or draws a new one. */
  const hold = newPan()
    .runOnJS(true)
    .enabled(!disabled && !gripped)
    .maxPointers(1)
    .activateAfterLongPress(HOLD_MS)
    .onStart(({ x, y }) => {
      if (gripped) return;
      const window = timeAt(x, y);
      if (window) begin(window, window);
      else if (canChange(days[columnAt(x)]!)) begin(null, drawn(x, y, 0));
    })
    .onUpdate(({ x, y, translationX, translationY }) => {
      if (!drag) return;
      follow(
        drag.previous
          ? moved(drag.previous, translationX, translationY)
          : drawn(x - translationX, y - translationY, translationY),
      );
    })
    .onEnd((_event, finished) => {
      if (finished && drag) commit(drag.previous, drag.next);
    })
    .onFinalize(release);

  return (
    <View style={{ width: props.width, height }}>
      <View
        className={cn("flex-row", isNamed && "hidden")}
        style={{ height: headHeight, paddingLeft: GUTTER }}
      >
        {zone ? (
          <AppText
            {...FIXED}
            numberOfLines={1}
            className="absolute bottom-1.5 left-0 text-right text-3xs text-foreground-muted"
            style={{ width: GUTTER - 8, fontSize: 10 }}
          >
            {zone}
          </AppText>
        ) : null}
        {days.map((day) => {
          const today = day === now.day;
          return (
            <View
              key={day}
              accessible
              accessibilityRole="header"
              accessibilityLabel={
                today
                  ? gt`Today, ${{ day: forkLongDay(day, words.locale) }}`
                  : forkLongDay(day, words.locale)
              }
              accessibilityActions={
                !disabled && !one && canChange(day) ? [{ name: "add", label: gt`Add a time` }] : []
              }
              onAccessibilityAction={() => {
                const free = forkFreeWindow(calendar, windows, [day], now);
                if (free) commit(null, free);
              }}
              className={cn("flex-1 items-center", isLow && "flex-row justify-center gap-1 pb-1")}
            >
              <AppText
                {...FIXED}
                className={cn(
                  "font-t3-medium text-2xs",
                  today ? "text-primary-text" : "text-foreground-muted",
                )}
              >
                {forkWeekdayLabel(day, words.locale)}
              </AppText>
              <View
                className={cn(
                  "items-center justify-center rounded-full",
                  isLow ? "h-6 min-w-6 px-1" : "size-[36px]",
                  today && "bg-primary",
                )}
              >
                <AppText
                  {...FIXED}
                  className={cn(
                    "font-t3-medium tabular-nums",
                    isLow ? "text-sm" : "text-[20px] leading-6",
                    today
                      ? "text-primary-foreground"
                      : (isForkWeekend(day) || day < now.day) && "text-foreground-muted",
                  )}
                >
                  {forkDateNumber(day)}
                </AppText>
              </View>
            </View>
          );
        })}
      </View>
      <View className="border-b border-border" style={{ height: rows * 23 + 4 }}>
        <View className="absolute inset-y-0 right-0" style={{ left: GUTTER }}>
          {allDay.map((placed) => (
            <AllDayEvent
              key={`${placed.event.start}${placed.event.title}${placed.row}`}
              placed={placed}
              column={column}
            />
          ))}
        </View>
      </View>
      <DayHours
        opensAt={(props.hours?.from ?? firstHour) * hourHeight}
        isFixed={props.hours !== undefined}
        canScroll={drag === null}
      >
        <View style={{ height: 24 * hourHeight }}>
          {Array.from({ length: 23 }, (_, index) => index + 1).map((hour) => (
            <View
              key={hour}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              className="absolute left-0 right-0 flex-row items-center"
              style={{ top: topOf(hour * 60, hourHeight) - 7, height: 14 }}
            >
              <AppText
                {...FIXED}
                numberOfLines={1}
                className="text-right text-3xs tabular-nums text-foreground-muted"
                style={{ width: GUTTER - 8, lineHeight: 14 }}
              >
                {isWhole(hour) ? forkTimeLabel(hour * 60, words) : ""}
              </AppText>
              <View className="ml-1 flex-1 border-t border-border" />
            </View>
          ))}
          <GestureDetector gesture={firstOf(hold, tap)}>
            <View
              collapsable={false}
              className="absolute inset-y-0 right-0 flex-row"
              style={{ left: GUTTER }}
            >
              {days.map((day, index) => (
                <View
                  key={day}
                  className={cn(
                    "h-full flex-1 border-l border-border",
                    isForkWeekend(day) && "bg-foreground/5",
                  )}
                >
                  {one?.free.map((window) =>
                    forkWallDay(window.start) === day ? (
                      <FreeTime
                        key={`free${window.start}`}
                        window={window}
                        words={words}
                        disabled={disabled}
                        onChoose={() => one.onPress(day, forkWallMinutes(window.start))}
                      />
                    ) : null,
                  )}
                  {calendar.offers
                    .filter(({ gone, start }) => gone && forkWallDay(start) === day)
                    .map((window) => (
                      <View
                        key={window.start}
                        accessible
                        accessibilityLabel={gt`No longer free: ${{ time: forkWindowLabel(window, words) }}`}
                        className="absolute left-0 right-1 rounded-md border border-dashed border-danger-foreground bg-danger/15 px-1.5 pt-0.5"
                        style={{
                          top: topOf(forkWallMinutes(window.start)),
                          height: topOf(
                            forkWallMinutes(window.end) - forkWallMinutes(window.start),
                          ),
                        }}
                      >
                        <AppText
                          {...FIXED}
                          numberOfLines={1}
                          className="font-t3-medium text-3xs text-danger-foreground line-through"
                        >
                          {forkWindowRange(window, words)}
                        </AppText>
                      </View>
                    ))}
                  {placedOf[index]!.map((placed) =>
                    placed.type === "event" ? (
                      <CalendarEvent
                        key={`${placed.event.start}${placed.event.title}${placed.lane}`}
                        placed={placed}
                        words={words}
                        hourHeight={hourHeight}
                        moved={props.moved}
                      />
                    ) : props.isPicked ? (
                      <PickedTime
                        key={`picked${placed.window.start}`}
                        placed={placed}
                        words={words}
                        hourHeight={hourHeight}
                      />
                    ) : one ? (
                      <one.Time
                        key="chosen"
                        placed={placed}
                        words={words}
                        disabled={disabled}
                        onNudge={(step) =>
                          one.onPlace(nudgeForkWindow(calendar, placed.window, step))
                        }
                      />
                    ) : (
                      <OfferedTime
                        hourHeight={hourHeight}
                        key={`offer${placed.window.start}`}
                        placed={placed}
                        calendar={calendar}
                        words={words}
                        best={best === placed.window}
                        selected={held !== null && sameForkWindow(held, placed.window)}
                        disabled={disabled}
                        onOpen={() => props.onSelect(placed.window)}
                        onChange={(next) =>
                          next
                            ? commit(placed.window, next)
                            : props.onChange(placeForkWindow(windows, placed.window, null), null)
                        }
                      />
                    ),
                  )}
                  {day === now.day ? (
                    <View
                      pointerEvents="none"
                      className="absolute left-0 right-0 h-0.5 bg-red-500"
                      style={{ top: topOf(now.minutes, hourHeight) - 1 }}
                    >
                      <View className="absolute -left-1.5 -top-[5px] size-3 rounded-full bg-red-500" />
                    </View>
                  ) : null}
                </View>
              ))}
              {held && days.includes(forkWallDay(held.start)) && (selected || drag) ? (
                <Handles
                  window={held}
                  pulled={one !== undefined}
                  {...handleBox(held)}
                  body={dragOf(panFrom(4), (x, y) => moved(selected!, x, y))}
                  start={dragOf(panFrom(1), (_x, y) => stretched(selected!, "start", y))}
                  end={dragOf(panFrom(1), (_x, y) => stretched(selected!, "end", y))}
                />
              ) : null}
            </View>
          </GestureDetector>
        </View>
      </DayHours>
    </View>
  );
}

type Pan = ReturnType<typeof Gesture.Pan>;

/**
 * Over the time that is open: its block to move it, and a dot on each end to stretch it. A `pulled`
 * one draws its own bar, and its lower edge is what a finger pulls.
 */
function Handles(props: {
  window: ForkTimeWindow;
  pulled: boolean;
  left: number;
  width: number;
  body: Pan;
  start: Pan;
  end: Pan;
}) {
  const from = topOf(forkWallMinutes(props.window.start));
  const to = topOf(forkWallMinutes(props.window.end));
  const dot = (gesture: Pan, place: { top: number; left: number }) => (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        className="absolute size-11 items-center justify-center"
        style={{ top: place.top - 22, left: place.left - 22 }}
      >
        <View className="size-3.5 rounded-full border-2 border-primary bg-card" />
      </View>
    </GestureDetector>
  );
  return (
    <View
      pointerEvents="box-none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute inset-y-0 z-30"
      style={{ left: props.left, width: props.width }}
    >
      <GestureDetector gesture={props.body}>
        <View
          collapsable={false}
          className="absolute left-0 right-0"
          style={{ top: from, height: to - from }}
        />
      </GestureDetector>
      {props.pulled ? (
        <GestureDetector gesture={props.end}>
          <View
            collapsable={false}
            className="absolute left-0 right-0"
            // Mostly under the edge, so a short time still has a body to move it by.
            style={{ top: to - Math.min(14, (to - from) / 3), height: 36 }}
          />
        </GestureDetector>
      ) : (
        <>
          {dot(props.start, { top: from, left: Math.min(14, props.width / 8) })}
          {dot(props.end, { top: to, left: props.width - Math.min(20, props.width / 6) })}
        </>
      )}
    </View>
  );
}
