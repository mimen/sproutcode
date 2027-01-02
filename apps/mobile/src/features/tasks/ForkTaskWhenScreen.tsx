import { StackActions, type StaticScreenProps, useNavigation } from "@react-navigation/native";
import {
  forkCalendarPages,
  forkPageOf,
  isForkCalendarOld,
  type ForkPlacedOffer,
} from "@t3tools/client-runtime/state/fork-calendar";
import {
  type ForkCalendarWords,
  forkDaysLabel,
  forkLongDay,
  forkTimeLabel,
  forkWindowLabel,
  forkWindowRange,
} from "@t3tools/client-runtime/state/fork-calendar-text";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  type ForkTaskAsk,
  forkTaskAsk,
  type ForkTaskChoice,
  type ForkTaskChoosing,
  forkTaskChoosing,
  forkTaskFirstChoice,
  forkTaskLengths,
  forkTaskNeed,
  forkTaskResized,
  forkTaskScheduleInput,
  forkTaskSlots,
  forkTaskTimeAt,
} from "@t3tools/client-runtime/state/fork-task-plan";
import {
  forkTaskConfirmLabel,
  forkTaskGroupName,
  forkTaskGroupTitle,
  forkTaskTimeLabel,
} from "@t3tools/client-runtime/state/fork-task-plan-text";
import { forkTaskMinutesLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { type ForkTaskGroup, forkTaskKey } from "@t3tools/client-runtime/state/fork-tasks";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ForkTimeWindow, forkWallDay, forkWallMinutes } from "@t3tools/contracts/forkCalendar";
import type { ForkTaskWeek } from "@t3tools/contracts/forkTaskPlan";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppBar } from "../../components/ui/AppBar";
import { type AppSymbolName, SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { Menu } from "../../components/ui/Menu";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { useBarOverlap } from "../../components/ui/useBarInset";
import { useNowMinuteMs } from "../../lib/clock";
import { cn } from "../../lib/cn";
import { ContentBackSwipeOff } from "../../native/ContentBackSwipeOff";
import { useInboxBots } from "../../state/fork-inbox-list";
import { useForkTaskPlan, useForkTaskPlanAct, useForkTaskWeek } from "../../state/fork-task-plan";
import { useForkTasks } from "../../state/fork-tasks";
import { useCalendarWords } from "../inbox/InboxCalendar";
import { HOUR, InboxCalendarDays, TILE } from "../inbox/InboxCalendarDays";
import { useInboxTime } from "../inbox/InboxFacts";
import { QUESTION_CARD } from "../threads/forkQuestionPlaces";
import { ForkTaskSummary, useForkTaskFacts } from "./ForkTaskRow";

/** From here a whole week's columns are wide enough for a time. */
const WEEK_WIDTH = 620;
const LEAST = (TILE / HOUR) * 60;
/** How tall the days are where large text makes the whole page scroll. */
const DAYS_IN_PAGE = 440;

/** The time being chosen: on the days like any event, with an end to pull. */
function ChosenTime(props: {
  readonly placed: ForkPlacedOffer;
  readonly words: ForkCalendarWords;
  readonly disabled: boolean;
  readonly onNudge: (
    step: "earlier" | "later" | "longer" | "shorter" | "previousDay" | "nextDay",
  ) => void;
}) {
  const gt = useGT();
  const { words, disabled } = props;
  const { window, from, to, lane, lanes } = props.placed;
  const height = ((to - from) / 60) * HOUR;
  const steps = {
    earlier: gt`Earlier`,
    later: gt`Later`,
    longer: gt`Longer`,
    shorter: gt`Shorter`,
    previousDay: gt`Day before`,
    nextDay: gt`Day after`,
  } as const;
  return (
    <View
      accessible
      accessibilityLabel={gt`Chosen: ${{ time: forkWindowLabel(window, words) }}`}
      accessibilityActions={
        disabled ? [] : Object.entries(steps).map(([name, label]) => ({ name, label }))
      }
      onAccessibilityAction={({ nativeEvent: { actionName } }) => {
        if (actionName in steps) props.onNudge(actionName as keyof typeof steps);
      }}
      className={cn(
        "absolute z-20 overflow-hidden rounded-md bg-primary px-1.5",
        height < 34 ? "justify-center" : "pt-1",
      )}
      style={{
        top: (from / 60) * HOUR + 1,
        height: height - 2,
        left: `${(lane / lanes) * 100}%`,
        width: `${100 / lanes - 3}%`,
        marginLeft: 1,
      }}
    >
      <AppText
        // It has to fit the hours it is in. The words below the days grow with the text.
        allowFontScaling={false}
        numberOfLines={height < 50 ? 1 : 2}
        className="font-t3-medium text-3xs tabular-nums text-primary-foreground"
        style={{ lineHeight: 14 }}
      >
        {height < 34 || lanes > 1 ? forkTimeLabel(from, words) : forkWindowRange(window, words)}
      </AppText>
      {disabled ? null : (
        <View className="absolute inset-x-0 bottom-0.5 items-center">
          <View className="h-1 w-7 rounded-full bg-primary-foreground/80" />
        </View>
      )}
    </View>
  );
}

interface Parts {
  readonly ask: ForkTaskAsk;
  readonly choice: ForkTaskChoice;
  readonly choosing: ForkTaskChoosing;
  readonly nowMs: number;
  readonly onChange: (change: Partial<ForkTaskChoice>) => void;
}

function WhichTask(props: {
  readonly task: ForkTaskAsk["tasks"][number];
  readonly nowMs: number;
  readonly first: boolean;
  /** Null where it is the only one, and there is nothing to leave out. */
  readonly kept: boolean | null;
  readonly locked: boolean;
  readonly onToggle: () => void;
}) {
  const { task, nowMs, kept } = props;
  const bots = useInboxBots();
  const { label } = useForkTaskFacts({ task, bots, nowMs });
  const { fontScale } = useWindowDimensions();
  const edge = props.first ? "" : "border-t border-border";
  const summary = <ForkTaskSummary task={task} bots={bots} nowMs={nowMs} />;
  if (kept === null)
    return (
      <View accessible accessibilityLabel={label} className={cn("px-4 py-3", edge)}>
        {summary}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: kept, disabled: props.locked }}
      disabled={props.locked}
      className={cn("flex-row gap-3 px-4 py-3 active:bg-subtle", edge)}
      onPress={props.onToggle}
    >
      <View className="justify-center" style={{ height: 23 * fontScale }}>
        <SymbolView
          name={kept ? "checkmark.square.fill" : "square"}
          size={21}
          tintColorClassName={cn(
            kept ? "accent-primary-text" : "accent-foreground-muted",
            props.locked && "opacity-50",
          )}
        />
      </View>
      <View className={cn("min-w-0 flex-1", !kept && "opacity-45")}>{summary}</View>
    </Pressable>
  );
}

/** Which tasks it is for. One of several can stay out this time. */
function Which({ ask, choice, choosing, nowMs, onChange }: Parts) {
  const gt = useGT();
  const m = useMessages();
  const travel = ask.group?.block.travel;
  const several = ask.tasks.length > 1;
  const fact = (label: string, value: string, key = label) => (
    <View key={key} className="flex-row justify-between gap-3">
      <AppText textRole="footnote" className="text-foreground-muted">
        {label}
      </AppText>
      <AppText textRole="footnote" className="min-w-0 shrink text-right tabular-nums">
        {value}
      </AppText>
    </View>
  );
  return (
    <View className={QUESTION_CARD}>
      {ask.tasks.map((task, index) => {
        const key = forkTaskKey(task);
        const kept = !choice.without.includes(key);
        return (
          <WhichTask
            key={key}
            task={task}
            nowMs={nowMs}
            first={index === 0}
            kept={several ? kept : null}
            locked={kept && choosing.tasks.length === 1}
            onToggle={() =>
              onChange({
                without: kept
                  ? [...choice.without, key]
                  : choice.without.filter((other) => other !== key),
              })
            }
          />
        );
      })}
      {several || travel !== undefined || choosing.tasks.some(({ hours }) => hours) ? (
        <View className="gap-1 border-t border-border bg-subtle px-4 py-2.5">
          {several || travel !== undefined
            ? fact(
                travel ? gt`With the way there` : gt`Together`,
                forkTaskMinutesLabel(choosing.need, m),
              )
            : null}
          {choosing.tasks.flatMap(({ id, hours }) =>
            hours ? [fact(gt({ context: "opening hours" })`Hours`, hours, id)] : [],
          )}
        </View>
      ) : null}
    </View>
  );
}

/** When, for how long, and the button that says both. */
function Confirm(
  props: Parts & {
    readonly busy: boolean;
    readonly disabled: boolean;
    readonly error: string | null;
    readonly onSuggested: (window: ForkTimeWindow) => void;
    readonly onConfirm: () => void;
  },
) {
  const gt = useGT();
  const m = useMessages();
  const words = useCalendarWords();
  const { ask, choice, choosing, nowMs, onChange } = props;
  const { window } = choice;
  const { calendar, minutes, need, suggested, over, late, early } = choosing;
  const isSuggested =
    suggested !== null && window?.start === suggested.start && window.end === suggested.end;
  const warning = late
    ? gt`After the deadline for ${{ task: late.title }}`
    : early
      ? gt`Too early for ${{ task: early.title }}`
      : over
        ? gt`Over ${{ event: over.title }}`
        : null;
  const lengths = forkTaskLengths(need, minutes);
  const length = forkTaskMinutesLabel(minutes, m);
  return (
    <View className="gap-3">
      {window ? (
        <View className="px-1">
          <View className="flex-row flex-wrap items-center justify-between gap-x-3">
            <AppText textRole="footnote" className="text-foreground-muted">
              {forkLongDay(forkWallDay(window.start), words.locale)}
            </AppText>
            {isSuggested ? (
              <AppText textRole="footnote" className="text-foreground-muted">
                {gt`Suggested`}
              </AppText>
            ) : null}
          </View>
          <AppText textRole="title" className="font-t3-medium tabular-nums">
            {forkWindowRange(window, words)}
          </AppText>
          {warning ? (
            <AppText
              textRole="footnote"
              accessibilityLiveRegion="polite"
              className="text-warning-foreground"
            >
              {warning}
            </AppText>
          ) : null}
        </View>
      ) : suggested ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Suggested: ${{
            time: forkTaskTimeLabel(suggested, calendar.timeZone, nowMs, words),
          }}`}
          className="min-h-11 flex-row items-center gap-2.5 rounded-[14px] border border-dashed border-foreground/30 px-4 active:bg-subtle"
          onPress={() => props.onSuggested(suggested)}
        >
          <SymbolView name="star.fill" size={13} tintColorClassName="accent-foreground" />
          <AppText textRole="body" className="min-w-0 flex-1 tabular-nums">
            {forkTaskTimeLabel(suggested, calendar.timeZone, nowMs, words)}
          </AppText>
        </Pressable>
      ) : (
        <AppText textRole="body" className="px-1 text-foreground-muted">
          {gt`Pick a time on the calendar.`}
        </AppText>
      )}
      <View className="flex-row flex-wrap items-center justify-between gap-2 pl-1">
        <AppText textRole="body" className="text-foreground-muted">
          {gt`Block off`}
        </AppText>
        <Menu
          actions={lengths.map((each) => ({
            id: String(each),
            title: forkTaskMinutesLabel(each, m),
            state: each === minutes ? ("on" as const) : ("off" as const),
          }))}
          onPressAction={({ nativeEvent }) => {
            const next = Number(nativeEvent.event);
            onChange({
              length: next > need ? next : null,
              window: forkTaskResized(choice, calendar, next),
            });
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Block off`}
            accessibilityValue={{ text: length }}
            className="min-h-10 flex-row items-center gap-2 rounded-full border border-border bg-card px-4 active:opacity-60"
          >
            <AppText textRole="body" className="font-t3-medium tabular-nums">
              {length}
            </AppText>
            <SymbolView
              name="chevron.down"
              size={11}
              weight="semibold"
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        </Menu>
      </View>
      {props.error ? (
        <AppText
          accessibilityRole="alert"
          textRole="footnote"
          className="px-1 text-danger-foreground"
        >
          {props.error}
        </AppText>
      ) : null}
      <Button
        fullWidth
        tone="primary"
        icon="calendar.badge.checkmark"
        loading={props.busy}
        disabled={props.disabled || !choosing.ready}
        label={
          window
            ? forkTaskConfirmLabel(window, calendar.timeZone, choosing.tasks.length, nowMs, words)
            : ask.group?.status === "passed"
              ? gt`Choose a new time`
              : gt`Choose a time`
        }
        onPress={props.onConfirm}
      />
    </View>
  );
}

function Step(props: {
  readonly icon: AppSymbolName;
  readonly label: string;
  readonly disabled: boolean;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      className={cn(
        "size-11 items-center justify-center active:opacity-60",
        props.disabled && "opacity-35",
      )}
      onPress={props.onPress}
    >
      <SymbolView
        name={props.icon}
        size={15}
        weight="semibold"
        tintColorClassName="accent-foreground-muted"
      />
    </Pressable>
  );
}

function Choose(props: {
  readonly ask: ForkTaskAsk;
  readonly week: ForkTaskWeek;
  readonly groups: readonly ForkTaskGroup[];
}) {
  const gt = useGT();
  const m = useMessages();
  const navigation = useNavigation();
  const words = useCalendarWords();
  const formatTime = useInboxTime();
  const nowMs = useNowMinuteMs();
  const insets = useSafeAreaInsets();
  const barOverlap = useBarOverlap();
  // Text this large leaves the days no room between the rest, so there the whole page scrolls.
  const scrolls = useWindowDimensions().fontScale >= 1.5;
  const { ask, week, groups } = props;
  const [choice, setChoice] = useState(() => forkTaskFirstChoice(ask));
  const [opened, setOpened] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState(false);
  const choosing = forkTaskChoosing(ask, choice, week, groups, nowMs, forkTaskGroupName(m));
  const { calendar, now, need } = choosing;
  const offline = ask.tasks.some((task) => task.offline);
  const { act, error, disabled } = useForkTaskPlanAct(ask.environmentId, offline);

  const pager = useRef<ScrollViewInstance>(null);
  const [box, setBox] = useState({ width: 0, height: 0, x: 0 });
  const [shownDay, setShownDay] = useState(() =>
    forkWallDay((choice.window ?? choosing.fits[0])?.start ?? now.day),
  );
  const { width } = box;
  const height = scrolls ? DAYS_IN_PAGE : box.height;
  // Days that are over hold nothing to choose. And a newer copy, which begins with today, then
  // leaves the pages where they are.
  const pagesAt = (across: number) =>
    forkCalendarPages(
      now.day < week.from ? week : { ...week, from: now.day },
      across >= WEEK_WIDTH ? 7 : 3,
    );
  const pages = pagesAt(width);
  const page = forkPageOf(pages, shownDay);
  const open = (index: number) => {
    setShownDay(pages[index]![0]!);
    pager.current?.scrollTo({ x: index * width, animated: true });
  };

  const change = (next: Partial<ForkTaskChoice>) =>
    setChoice((before) => {
      const after = { ...before, ...next };
      if (next.without === undefined) return after;
      // Fewer tasks need less time, unless the user asked for more.
      const tasks = ask.tasks.filter((task) => !after.without.includes(forkTaskKey(task)));
      const minutes = Math.max(forkTaskNeed(tasks, ask.group?.block.travel), after.length ?? 0);
      return { ...after, window: forkTaskResized(after, calendar, minutes) };
    });
  const place = (window: ForkTimeWindow) => {
    const length = forkWallMinutes(window.end) - forkWallMinutes(window.start);
    change({ window, length: length > need ? length : null });
    const day = forkWallDay(window.start);
    if (!pages[page]!.includes(day)) open(forkPageOf(pages, day));
  };
  const confirm = async () => {
    if (!choice.window) return;
    setWorking(true);
    const done = await act(forkTaskScheduleInput(ask, choosing.tasks, choice.window));
    setWorking(false);
    if (done && navigation.isFocused())
      navigation.dispatch(StackActions.popTo("ForkTasks", undefined, { merge: true }));
  };
  const refresh = async () => {
    setAsked(week.readAt);
    if (!(await act({ type: "refresh" }))) setAsked(null);
  };
  const parts = { ask, choice, choosing, nowMs, onChange: change };

  const reading = asked === week.readAt;
  const which = (
    <View className="border-b border-border">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${forkTaskGroupTitle(choosing.tasks, m)}, ${forkTaskMinutesLabel(need, m)}`}
        accessibilityHint={gt`Shows the tasks`}
        accessibilityState={{ expanded: opened }}
        className="min-h-12 flex-row items-center gap-2 px-4 py-2 active:opacity-60"
        onPress={() => setOpened(!opened)}
      >
        <AppText
          textRole="body"
          numberOfLines={scrolls ? 3 : 1}
          className="min-w-0 shrink font-t3-medium"
        >
          {forkTaskGroupTitle(choosing.tasks, m)}
        </AppText>
        <AppText textRole="body" className="tabular-nums text-foreground-muted">
          {forkTaskMinutesLabel(need, m)}
        </AppText>
        <View className="flex-1" />
        <SymbolView
          name={opened ? "chevron.up" : "chevron.down"}
          size={13}
          weight="semibold"
          tintColorClassName="accent-foreground-muted"
        />
      </Pressable>
      {!opened ? null : scrolls ? (
        <View className="px-4 pb-4">
          <Which {...parts} />
        </View>
      ) : (
        <ScrollView style={{ maxHeight: 332 }} contentContainerClassName="px-4 pb-4">
          <Which {...parts} />
        </ScrollView>
      )}
    </View>
  );
  const head = (
    <View className="min-h-12 flex-row items-center pl-4 pr-1">
      <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-2">
        <AppText accessibilityRole="header" textRole="body" className="font-t3-medium tabular-nums">
          {forkDaysLabel(pages[page]!, words)}
        </AppText>
        {reading ? (
          <AppText
            textRole="footnote"
            accessibilityLiveRegion="polite"
            className="min-w-0 shrink text-foreground-muted"
          >
            {gt`Reading your calendar again`}
          </AppText>
        ) : isForkCalendarOld(week, nowMs) ? (
          <Pressable
            accessibilityRole="button"
            accessibilityHint={gt`Reads the calendar again`}
            accessibilityState={{ disabled }}
            disabled={disabled}
            hitSlop={10}
            className="min-w-0 shrink flex-row items-center gap-1.5 active:opacity-60"
            onPress={() => void refresh()}
          >
            <AppText textRole="footnote" className="min-w-0 shrink text-foreground-muted">
              {gt`As of ${{
                time: forkInboxStamp(week.readAt, {
                  nowMs,
                  locale: words.locale,
                  formatTime,
                  m: words.m,
                }),
              }}`}
            </AppText>
            <SymbolView
              name="arrow.clockwise"
              size={13}
              weight="medium"
              tintColorClassName="accent-primary-text"
            />
          </Pressable>
        ) : null}
      </View>
      <Step
        icon="chevron.left"
        label={gt`Days before`}
        disabled={page === 0}
        onPress={() => open(page - 1)}
      />
      <Step
        icon="chevron.right"
        label={gt`Days after`}
        disabled={page === pages.length - 1}
        onPress={() => open(page + 1)}
      />
    </View>
  );
  const days = (
    <View
      className={scrolls ? undefined : "min-h-0 flex-1"}
      style={scrolls ? { height: DAYS_IN_PAGE } : undefined}
      onLayout={({ nativeEvent: { layout } }) => {
        const across = Math.floor(layout.width);
        if (across === box.width && layout.height === box.height) return;
        // Where the pager starts. Moving it later is a scroll, never a new start.
        const x = across === width ? box.x : forkPageOf(pagesAt(across), shownDay) * across;
        setBox({ width: across, height: layout.height, x });
      }}
    >
      {width > 0 ? (
        <ScrollView
          // Another width has other pages, which starts the pager anew on the same day.
          key={width}
          ref={pager}
          horizontal
          pagingEnabled
          nestedScrollEnabled
          directionalLockEnabled
          showsHorizontalScrollIndicator={false}
          scrollEnabled={!dragging}
          contentOffset={{ x: box.x, y: 0 }}
          onMomentumScrollEnd={({ nativeEvent }) => {
            const index = Math.round(nativeEvent.contentOffset.x / width);
            const first = pages[Math.min(pages.length - 1, Math.max(0, index))]![0]!;
            if (first !== pages[page]![0]) setShownDay(first);
          }}
        >
          {pages.map((shown, index) =>
            Math.abs(index - page) > 1 ? (
              <View key={shown[0]} style={{ width, height }} />
            ) : (
              <View
                key={shown[0]}
                accessibilityElementsHidden={index !== page}
                importantForAccessibility={index === page ? "auto" : "no-hide-descendants"}
              >
                <InboxCalendarDays
                  calendar={{ ...calendar, minutes: Math.max(15, need) as typeof calendar.minutes }}
                  days={shown}
                  windows={choice.window ? [choice.window] : []}
                  selected={choice.window}
                  now={now}
                  words={words}
                  disabled={disabled}
                  width={width}
                  height={height}
                  onSelect={() => {}}
                  onChange={() => {}}
                  onDragging={setDragging}
                  one={{
                    free: forkTaskSlots(choosing, choice.window, LEAST),
                    onPress: (day, minute) => place(forkTaskTimeAt(choosing, day, minute, LEAST)),
                    onPlace: place,
                    Time: ChosenTime,
                  }}
                />
              </View>
            ),
          )}
        </ScrollView>
      ) : null}
    </View>
  );
  const foot = (
    <View
      className="border-t border-border bg-screen px-4 pt-3"
      style={{ paddingBottom: Math.max(insets.bottom, 12) + 4 }}
    >
      <Confirm
        {...parts}
        busy={working}
        disabled={disabled}
        error={error}
        onSuggested={place}
        onConfirm={() => void confirm()}
      />
    </View>
  );
  return scrolls ? (
    <ScrollView
      className="flex-1 bg-screen"
      contentContainerStyle={{ paddingTop: barOverlap }}
      scrollEnabled={!dragging}
    >
      {which}
      {head}
      {days}
      {foot}
    </ScrollView>
  ) : (
    <View className="flex-1 bg-screen" style={{ paddingTop: barOverlap }}>
      {which}
      {head}
      {days}
      {foot}
    </View>
  );
}

const Middle = ({ children }: { readonly children: ReactNode }) => (
  <View className="flex-1 items-center justify-center bg-screen">{children}</View>
);

function WithWeek(props: { readonly ask: ForkTaskAsk; readonly groups: readonly ForkTaskGroup[] }) {
  const gt = useGT();
  const week = useForkTaskWeek(props.ask.environmentId);
  return week ? (
    <Choose {...props} week={week} />
  ) : (
    <Middle>
      <AppActivityIndicator
        colorClassName="accent-icon-muted"
        accessibilityLabel={gt`Loading your calendar…`}
      />
    </Middle>
  );
}

type Params = {
  readonly environmentId: string;
  /** A time's id or a task's. */
  readonly id: string;
};

/** fork: tasks. One place to choose a time, whichever way the user came. */
export function ForkTaskWhenScreen({ route }: StaticScreenProps<Params>) {
  const gt = useGT();
  const navigation = useNavigation();
  const { open, loading } = useForkTasks();
  const { groups } = useForkTaskPlan(open);
  const { environmentId, id } = route.params;
  const found = forkTaskAsk(`${EnvironmentId.make(environmentId)}\n${id}`, open, groups);
  // What changes meanwhile must not change the page under the user's hands. The server says so.
  const [ask, setAsk] = useState(found);
  if (!ask && found) setAsk(found);
  const toList = () =>
    navigation.dispatch(StackActions.popTo("ForkTasks", undefined, { merge: true }));
  return (
    <>
      <AppBar
        title={gt`Choose a time`}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : toList())}
      />
      <ScreenContent surface="screen">
        {/* A time is dragged sideways here, which must not leave the page. */}
        <ContentBackSwipeOff />
        {ask ? (
          <WithWeek ask={ask} groups={groups} />
        ) : loading ? (
          <Middle>
            <AppActivityIndicator
              colorClassName="accent-icon-muted"
              accessibilityLabel={gt`Loading tasks…`}
            />
          </Middle>
        ) : (
          <Middle>
            <EmptyState
              variant="plain"
              title={gt`This is no longer open`}
              detail={gt`It was finished on another device, or its bot took it back.`}
              actionLabel={gt`Back to Tasks`}
              onAction={toList}
            />
          </Middle>
        )}
      </ScreenContent>
    </>
  );
}
