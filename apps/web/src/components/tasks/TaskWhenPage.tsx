import {
  forkCalendarPages,
  forkPageOf,
  isForkCalendarOld,
  nudgeForkWindow,
} from "@t3tools/client-runtime/state/fork-calendar";
import {
  forkDaysLabel,
  forkLongDay,
  forkTimeLabel,
  forkWindowLabel,
  forkWindowRange,
} from "@t3tools/client-runtime/state/fork-calendar-text";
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
import {
  type ForkTaskEntry,
  type ForkTaskGroup,
  forkTaskKey,
} from "@t3tools/client-runtime/state/fork-tasks";
import { type ForkTimeWindow, forkWallDay, forkWallMinutes } from "@t3tools/contracts/forkCalendar";
import type { ForkTaskWeek } from "@t3tools/contracts/forkTaskPlan";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  CalendarCheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  RefreshCwIcon,
  StarIcon,
} from "lucide-react";
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { observeResize } from "../../lib/observeResize";
import { useForkTaskPlanAct, useForkTaskWeek, useNowMs } from "../../state/forkTaskPlan";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { useCalendarWords } from "../inbox/InboxCalendar";
import type { InboxCalendarTime } from "../inbox/InboxCalendarTime";
import { TILE } from "../inbox/InboxCalendarTime";
import { HOUR, InboxCalendarWeek } from "../inbox/InboxCalendarWeek";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Empty, EmptyHeader, EmptyTitle } from "../ui/empty";
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuRadioItemIndicator,
  MenuTrigger,
} from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { type Bots, TASK_CARD, TaskSummary, useTaskKind } from "./TaskParts";

/** Below this a week's columns are too narrow for a time. */
const WEEK_WIDTH = 620;
const LEAST = (TILE / HOUR) * 60;

/** The time being chosen: on the week like any event, with an end to pull. */
function ChosenTime(props: Parameters<typeof InboxCalendarTime>[0]) {
  const gt = useGT();
  const { placed, hour, words, disabled, active } = props;
  const { window, from, to, lane, lanes } = placed;
  const height = ((to - from) / 60) * hour;
  return (
    <div
      data-task-chosen
      className={`absolute overflow-hidden rounded-md bg-primary text-2xs leading-3.5 tracking-tight text-primary-foreground ${active ? "z-30 shadow-lg" : "z-20 shadow-sm"}`}
      style={{
        top: (from / 60) * hour + 1,
        height: height - 2,
        insetInlineStart: `calc(${(lane / lanes) * 100}% + 1px)`,
        width: `calc(${100 / lanes}% - ${lane === lanes - 1 ? 9 : 2}px)`,
      }}
    >
      <button
        type="button"
        autoFocus={props.focus}
        disabled={disabled}
        aria-label={gt`Chosen: ${{ time: forkWindowLabel(window, words) }}`}
        aria-describedby="task-when-keys"
        className="absolute inset-0 touch-none rounded-md px-1.5 py-0.75 text-start outline-none not-disabled:cursor-grab focus-visible:ring-2 focus-visible:ring-primary-foreground/70 focus-visible:ring-inset active:not-disabled:cursor-grabbing"
        onPointerDown={(event) => props.onGrab(event, window, "body")}
        onKeyDown={(event) => props.onKey(event, window)}
      >
        <span className="block truncate font-medium tabular-nums">
          {height < 30 ? forkTimeLabel(from, words) : forkWindowRange(window, words)}
        </span>
      </button>
      {!disabled && (
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 flex h-2 cursor-ns-resize touch-none items-end justify-center pb-0.5"
          onPointerDown={(event) => props.onGrab(event, window, "end")}
        >
          <span className="h-1 w-7 rounded-full bg-primary-foreground/80" />
        </span>
      )}
    </div>
  );
}

const STEPS: Record<string, readonly [Step, Step]> = {
  ArrowUp: ["earlier", "shorter"],
  ArrowDown: ["later", "longer"],
  ArrowLeft: ["previousDay", "previousDay"],
  ArrowRight: ["nextDay", "nextDay"],
};
type Step = Parameters<typeof nudgeForkWindow>[2];

interface Parts {
  readonly ask: ForkTaskAsk;
  readonly choice: ForkTaskChoice;
  readonly choosing: ForkTaskChoosing;
  readonly bots: Bots;
  readonly nowMs: number;
  readonly onChange: (change: Partial<ForkTaskChoice>) => void;
}

/** Which tasks it is for. One of several can stay out this time. */
function Which({ ask, choice, choosing, bots, onChange }: Parts) {
  const gt = useGT();
  const m = useMessages();
  const travel = ask.group?.block.travel;
  const together = ask.tasks.length > 1 || travel !== undefined;
  return (
    <div className={TASK_CARD}>
      <div className="divide-y divide-border/60">
        {ask.tasks.map((task) => {
          const key = forkTaskKey(task);
          const kept = !choice.without.includes(key);
          return ask.tasks.length > 1 ? (
            <label key={key} className="flex cursor-pointer items-start ps-3">
              <Checkbox
                checked={kept}
                className="mt-3"
                aria-label={task.title}
                disabled={kept && choosing.tasks.length === 1}
                onCheckedChange={(checked) =>
                  onChange({
                    without: checked
                      ? choice.without.filter((other) => other !== key)
                      : [...choice.without, key],
                  })
                }
              />
              <TaskSummary task={task} bots={bots} className="px-2.5" />
            </label>
          ) : (
            <TaskSummary key={key} task={task} bots={bots} className="px-3" />
          );
        })}
      </div>
      {(together || choosing.tasks.some(({ hours }) => hours)) && (
        <dl className="flex flex-col gap-0.5 border-t bg-foreground/3 px-3 py-2 text-xs leading-5 dark:bg-white/5">
          {together && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">
                {travel ? gt`With the way there` : gt`Together`}
              </dt>
              <dd className="font-medium tabular-nums">{forkTaskMinutesLabel(choosing.need, m)}</dd>
            </div>
          )}
          {choosing.tasks.flatMap(({ id, hours }) =>
            hours
              ? [
                  <div key={id} className="flex justify-between gap-3">
                    <dt className="shrink-0 text-muted-foreground">{gt`Hours`}</dt>
                    <dd dir="auto" className="text-end">
                      {hours}
                    </dd>
                  </div>,
                ]
              : [],
          )}
        </dl>
      )}
    </div>
  );
}

/** When, for how long, and the button that says both. */
function Confirm(props: Parts & { busy: boolean; error: string | null; onConfirm: () => void }) {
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
  const setLength = (next: number) =>
    onChange({
      length: next > need ? next : null,
      window: forkTaskResized(choice, calendar, next),
    });
  return (
    <div className="flex flex-col gap-3">
      {window ? (
        <div className="px-1 tabular-nums">
          <p className="flex items-center text-sm leading-5 text-muted-foreground">
            <span className="flex-1">{forkLongDay(forkWallDay(window.start), words.locale)}</span>
            {isSuggested && <span className="text-xs">{gt`Suggested`}</span>}
          </p>
          <p className="text-xl leading-7 font-medium tracking-tight">
            {forkWindowRange(window, words)}
          </p>
          {warning && (
            <p dir="auto" className="text-xs leading-5 text-warning-foreground">
              {warning}
            </p>
          )}
        </div>
      ) : suggested ? (
        <button
          type="button"
          className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-dashed border-foreground/25 px-3 text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset dark:border-white/25"
          onClick={() => onChange({ window: suggested, length: null })}
        >
          <StarIcon aria-hidden className="size-3.5 fill-current" strokeWidth={0} />
          <span className="flex-1 text-start tabular-nums">
            {forkTaskTimeLabel(suggested, calendar.timeZone, nowMs, words)}
          </span>
        </button>
      ) : (
        <p className="px-1 text-sm text-muted-foreground max-md:hidden">
          {gt`Pick a time on the calendar.`}
        </p>
      )}
      <div className="flex items-center justify-between ps-1 text-sm">
        <span className="text-muted-foreground">{gt`Block off`}</span>
        <Menu>
          <MenuTrigger render={<Button size="sm" variant="outline" />}>
            <span className="tabular-nums">{forkTaskMinutesLabel(minutes, m)}</span>
            <ChevronDownIcon className="size-3" />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuRadioGroup value={minutes} onValueChange={setLength}>
              {forkTaskLengths(need, minutes).map((length) => (
                <MenuRadioItem key={length} value={length} closeOnClick>
                  <MenuRadioItemIndicator />
                  <span className="tabular-nums">{forkTaskMinutesLabel(length, m)}</span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuPopup>
        </Menu>
      </div>
      {props.error && (
        <p role="alert" className="px-1 text-sm text-destructive-foreground">
          {props.error}
        </p>
      )}
      <Button size="lg" disabled={props.busy || !choosing.ready} onClick={props.onConfirm}>
        <CalendarCheckIcon />
        {window
          ? forkTaskConfirmLabel(window, calendar.timeZone, choosing.tasks.length, nowMs, words)
          : ask.group?.status === "passed"
            ? gt`Choose a new time`
            : gt`Choose a time`}
      </Button>
    </div>
  );
}

function Choose(props: {
  ask: ForkTaskAsk;
  week: ForkTaskWeek;
  groups: readonly ForkTaskGroup[];
  bots: Bots;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const kind = useTaskKind();
  const words = useCalendarWords();
  const nowMs = useNowMs();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const { ask, week, groups, bots } = props;
  const [choice, setChoice] = useState(() => forkTaskFirstChoice(ask));
  const [focused, setFocused] = useState<ForkTimeWindow | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const choosing = forkTaskChoosing(ask, choice, week, groups, nowMs, forkTaskGroupName(m));
  const { calendar, now, need } = choosing;
  const offline = ask.tasks.some((task) => task.offline);
  const { act, error, disabled } = useForkTaskPlanAct(ask.environmentId, offline);

  const card = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(7);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- how many days fit is known only from the week's own width
  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    const fit = () => setSize(element.clientWidth < WEEK_WIDTH ? 3 : 7);
    fit();
    return observeResize(element, fit);
  }, []);
  // Days that are over hold nothing to choose. And a newer copy, which begins with today, then
  // leaves the pages where they are.
  const pages = forkCalendarPages(now.day < week.from ? week : { ...week, from: now.day }, size);
  const [shownDay, setShownDay] = useState(() =>
    choice.window
      ? forkWallDay(choice.window.start)
      : choosing.fits[0]
        ? forkWallDay(choosing.fits[0].start)
        : now.day,
  );
  const page = forkPageOf(pages, shownDay);
  const days = pages[page]!;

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
    setFocused(window);
    setShownDay((day) =>
      days.includes(forkWallDay(window.start)) ? day : forkWallDay(window.start),
    );
  };
  const onKey = (event: KeyboardEvent, window: ForkTimeWindow) => {
    if (disabled || event.metaKey || event.ctrlKey || event.altKey) return;
    const step = STEPS[event.key]?.[event.shiftKey ? 1 : 0];
    if (!step) return;
    event.preventDefault();
    place(nudgeForkWindow({ ...calendar, minutes: need as typeof calendar.minutes }, window, step));
  };
  const confirm = async () => {
    if (!choice.window) return;
    if (await act(forkTaskScheduleInput(ask, choosing.tasks, choice.window)))
      void navigate({ to: "/bots/tasks", search: kind });
  };
  const refresh = async () => {
    setAsked(week.readAt);
    if (!(await act({ type: "refresh" }))) setAsked(null);
  };
  const parts = { ask, choice, choosing, bots, nowMs, onChange: change };
  const done = (
    <Confirm {...parts} busy={disabled} error={error} onConfirm={() => void confirm()} />
  );
  const old = isForkCalendarOld(week, nowMs);

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-[19.5rem] shrink-0 flex-col gap-4 overflow-y-auto border-e px-5 pt-5 pb-8 max-md:hidden">
        <h2 className="text-base font-medium tracking-tight">
          {choosing.tasks.length > 1 ? gt`When will you do these?` : gt`When will you do this?`}
        </h2>
        <Which {...parts} />
        {done}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <details className="group shrink-0 border-b md:hidden">
          <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm">
            <span dir="auto" className="min-w-0 truncate font-medium">
              {forkTaskGroupTitle(choosing.tasks, m)}
            </span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {forkTaskMinutesLabel(need, m)}
            </span>
            <ChevronDownIcon
              aria-hidden
              className="ms-auto size-4 shrink-0 text-muted-foreground group-open:rotate-180"
            />
          </summary>
          <div className="max-h-[45dvh] overflow-y-auto px-4 pb-4">
            <Which {...parts} />
          </div>
        </details>
        <div ref={card} className="flex min-h-0 min-w-0 flex-1 flex-col pe-2">
          <div className="flex h-12 shrink-0 items-center gap-1 ps-4">
            <h2 className="text-base font-medium tracking-tight whitespace-nowrap tabular-nums">
              {forkDaysLabel(days, words)}
            </h2>
            <span className="flex min-w-0 flex-1 items-center gap-1 ps-3 text-xs text-muted-foreground">
              {asked === week.readAt ? (
                <span role="status" className="truncate">{gt`Reading your calendar again`}</span>
              ) : (
                old && (
                  <>
                    <span className="truncate">
                      {gt`As of ${{ time: formatDayAwareTimestamp(week.readAt, timestampFormat) }}`}
                    </span>
                    <Button
                      size="icon-xs"
                      variant="ghost-muted"
                      aria-label={gt`Read the calendar again`}
                      disabled={disabled}
                      onClick={() => void refresh()}
                    >
                      <RefreshCwIcon />
                    </Button>
                  </>
                )
              )}
            </span>
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={size === 7 ? gt`Week before` : gt`Days before`}
              disabled={page === 0}
              onClick={() => setShownDay(pages[page - 1]![0]!)}
            >
              <ChevronLeftIcon className="rtl:-scale-x-100" />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost-muted"
              aria-label={size === 7 ? gt`Week after` : gt`Days after`}
              disabled={page === pages.length - 1}
              onClick={() => setShownDay(pages[page + 1]![0]!)}
            >
              <ChevronRightIcon className="rtl:-scale-x-100" />
            </Button>
          </div>
          <InboxCalendarWeek
            calendar={{ ...calendar, minutes: Math.max(15, need) as typeof calendar.minutes }}
            days={days}
            windows={choice.window ? [choice.window] : []}
            now={now}
            words={words}
            disabled={disabled}
            focused={focused}
            onChange={() => {}}
            onKey={onKey}
            one={{
              free: forkTaskSlots(choosing, choice.window, LEAST),
              onPress: (day, minute) => place(forkTaskTimeAt(choosing, day, minute, LEAST)),
              onPlace: place,
              Time: ChosenTime,
            }}
          />
          <span id="task-when-keys" className="sr-only">
            {gt`Arrow keys move it. Shift with up or down changes its end.`}
          </span>
        </div>
        <div className="shrink-0 border-t bg-background px-4 pt-3 pb-4 md:hidden">{done}</div>
      </div>
    </div>
  );
}

/** fork: tasks. One place to choose a time, whichever way the user came. */
export function TaskWhenPage(props: {
  /** A block's key or a task's. */
  at: string;
  open: readonly ForkTaskEntry[];
  groups: readonly ForkTaskGroup[];
  bots: Bots;
  loading: boolean;
}) {
  const gt = useGT();
  const kind = useTaskKind();
  const { open, groups, bots } = props;
  const found = forkTaskAsk(props.at, open, groups);
  // What changes meanwhile must not change the page under the user's hands. The server says so.
  const [ask, setAsk] = useState(found);
  if (!ask && found) setAsk(found);
  return (
    <>
      <WorkspacePageHeader className="border-b">
        <Button
          size="sm"
          variant="ghost-muted"
          className="-ms-2"
          render={<Link to="/bots/tasks" search={kind} />}
        >
          <ArrowLeftIcon className="rtl:rotate-180" />
          {gt`Tasks`}
        </Button>
      </WorkspacePageHeader>
      {ask ? (
        <WithWeek ask={ask} groups={groups} bots={bots} />
      ) : props.loading ? (
        <Waiting />
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{gt`This is no longer open`}</EmptyTitle>
          </EmptyHeader>
          <Button variant="outline" render={<Link to="/bots/tasks" search={kind} />}>
            {gt`Back to Tasks`}
          </Button>
        </Empty>
      )}
    </>
  );
}

const Waiting = () => (
  <div className="flex flex-1 items-center justify-center">
    <Spinner />
  </div>
);

function WithWeek(props: { ask: ForkTaskAsk; groups: readonly ForkTaskGroup[]; bots: Bots }) {
  const week = useForkTaskWeek(props.ask.environmentId);
  return week ? <Choose {...props} week={week} /> : <Waiting />;
}
