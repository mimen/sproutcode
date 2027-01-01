import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import {
  FORK_CALENDAR_STEP,
  type ForkCalendar,
  type ForkTimeWindow,
  forkWallDay,
  forkWallMinutes,
} from "@t3tools/contracts/forkCalendar";
import type {
  ForkTaskBlock,
  ForkTaskPlan,
  ForkTaskPlanInput,
  ForkTaskWeek,
} from "@t3tools/contracts/forkTaskPlan";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  FORK_DAY_MINUTES,
  forkCalendarNow,
  forkDayPlus,
  forkSlots,
  forkWindow,
  forkWindowClash,
} from "./forkCalendar.ts";
import {
  type ForkTaskEntry,
  type ForkTaskGroup,
  type ForkTaskGroupStatus,
  forkTaskKey,
} from "./forkTasks.ts";
import type { EnvironmentConnectionSummary } from "./presentation.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** Fork: when the user does their tasks, the same on every client. */

export type ForkTaskPlans = ReadonlyMap<EnvironmentId, ForkTaskPlan>;

export function createForkTaskPlanAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
  machinesAtom: Atom.Atom<readonly EnvironmentConnectionSummary[]>,
) {
  const planAtom = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "environment-data:fork-task-plan",
    tag: WS_METHODS.subscribeForkTaskPlan,
  });
  return {
    /** The machines where a bot plans the user's time. One too old to have a plan is not among them. */
    plansAtom: Atom.make((get): ForkTaskPlans => {
      const plans = new Map<EnvironmentId, ForkTaskPlan>();
      for (const { environmentId, isEnabled } of get(machinesAtom)) {
        if (!isEnabled) continue;
        const plan = Option.getOrNull(
          AsyncResult.value(get(planAtom({ environmentId, input: {} }))),
        );
        if (plan) plans.set(environmentId, plan);
      }
      return plans;
    }),
    /** The user's calendar, read only while a page draws it. */
    weekAtom: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:fork-task-week",
      tag: WS_METHODS.subscribeForkTaskWeek,
    }),
    act: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:fork-tasks:plan",
      tag: WS_METHODS.forkTaskPlan,
      concurrency: { mode: "serial", key: ({ environmentId }) => environmentId },
    }),
  };
}

const ORDER: Record<ForkTaskGroupStatus, number> = {
  passed: 0,
  failed: 1,
  booking: 2,
  scheduled: 2,
  suggested: 3,
};
/** Minutes and days in the block's own zone, which is where its times are written. */
const isBefore = (wall: string, now: ReturnType<typeof forkCalendarNow>) =>
  forkWallDay(wall) < now.day ||
  (forkWallDay(wall) === now.day && forkWallMinutes(wall) <= now.minutes);

function statusOf({ state, start, end, timeZone }: ForkTaskBlock, nowMs: number) {
  const now = forkCalendarNow(timeZone, nowMs);
  if (state === "failed") return state;
  if (state === "booking" || state === "scheduled") return isBefore(end, now) ? "passed" : state;
  // A suggestion nobody took in time is no longer one.
  return state === "suggested" && !isBefore(start, now) ? state : null;
}

export const forkTaskBlockKey = (environmentId: EnvironmentId, id: ForkTaskBlock["id"]) =>
  `${environmentId}\n${id}`;

/** Every time that holds a task still open, what needs the user first, then the soonest. */
export function forkTaskGroups(
  open: readonly ForkTaskEntry[],
  plans: ForkTaskPlans,
  nowMs: number,
): readonly ForkTaskGroup[] {
  const byKey = new Map(open.map((task) => [forkTaskKey(task), task]));
  return [...plans]
    .flatMap(([environmentId, { blocks }]) =>
      blocks.flatMap((block): ForkTaskGroup[] => {
        const status = statusOf(block, nowMs);
        const tasks = block.taskIds.flatMap(
          (id) => byKey.get(forkTaskKey({ environmentId, id })) ?? [],
        );
        return status && tasks.length > 0
          ? [
              {
                key: forkTaskBlockKey(environmentId, block.id),
                status,
                block: { ...block, environmentId },
                tasks,
              },
            ]
          : [];
      }),
    )
    .sort(
      (a, b) => ORDER[a.status] - ORDER[b.status] || a.block.start.localeCompare(b.block.start),
    );
}
export const forkTaskGroupOf = (groups: readonly ForkTaskGroup[], task: ForkTaskEntry) =>
  groups.find((group) => group.tasks.some((other) => forkTaskKey(other) === forkTaskKey(task)));

/** What a page to choose a time is about. */
export interface ForkTaskAsk {
  readonly environmentId: EnvironmentId;
  readonly tasks: readonly ForkTaskEntry[];
  readonly group: ForkTaskGroup | null;
}
/** From a block's key or a task's. A task that has a time brings the others in it along. */
export function forkTaskAsk(
  key: string,
  open: readonly ForkTaskEntry[],
  groups: readonly ForkTaskGroup[],
): ForkTaskAsk | null {
  const task = open.find((entry) => forkTaskKey(entry) === key);
  const group =
    groups.find((entry) => entry.key === key) ?? (task && forkTaskGroupOf(groups, task));
  if (group) return { environmentId: group.block.environmentId, tasks: group.tasks, group };
  return task ? { environmentId: task.environmentId, tasks: [task], group: null } : null;
}

const quarters = (minutes: number) => Math.ceil(minutes / FORK_CALENDAR_STEP) * FORK_CALENDAR_STEP;
/** What the tasks take, with the way there, in whole quarter hours. */
export const forkTaskNeed = (tasks: readonly ForkTaskEntry[], travel = 0) =>
  quarters(tasks.reduce((sum, { minutes }) => sum + minutes, travel));
const LONGER = [30, 60, 90, 120, 150, 180, 240, 300, 360, 480];
/** What the tasks need, then a few roomier ones. The one chosen stays among them. */
export const forkTaskLengths = (need: number, chosen: number) =>
  [...new Set([need, ...LONGER.filter((minutes) => minutes > need).slice(0, 4), chosen])].sort(
    (a, b) => a - b,
  );

const lengthOf = ({ start, end }: ForkTimeWindow) => forkWallMinutes(end) - forkWallMinutes(start);

/** What the user has set on the page. Everything else follows from it. */
export interface ForkTaskChoice {
  readonly window: ForkTimeWindow | null;
  /** How long to block off when that is more than the tasks need. */
  readonly length: number | null;
  /** Tasks left out this time, by key. */
  readonly without: readonly string[];
}
export function forkTaskFirstChoice({ tasks, group }: ForkTaskAsk): ForkTaskChoice {
  const none = { window: null, length: null, without: [] };
  if (!group) return none;
  const { start, end, travel } = group.block;
  const length = lengthOf({ start, end });
  const roomy = length > forkTaskNeed(tasks, travel) ? length : null;
  // A time that is over, or that could not be booked, is not one to confirm.
  return group.status === "passed" || group.status === "failed"
    ? { ...none, length: roomy }
    : { ...none, window: { start, end }, length: roomy };
}

/** The choice made whole: which tasks, how long, and the days to choose on. */
export function forkTaskChoosing(
  ask: ForkTaskAsk,
  choice: ForkTaskChoice,
  week: ForkTaskWeek,
  groups: readonly ForkTaskGroup[],
  nowMs: number,
  /** What a time of the user's own is called on the calendar. */
  title: (group: ForkTaskGroup) => string,
) {
  const own = ask.group?.block;
  const tasks = ask.tasks.filter((task) => !choice.without.includes(forkTaskKey(task)));
  const need = forkTaskNeed(tasks, own?.travel);
  const minutes = Math.max(need, choice.length ?? 0);
  const picked = groups.filter(
    ({ key, block, status }) =>
      key !== ask.group?.key &&
      block.environmentId === ask.environmentId &&
      (status === "booking" || status === "scheduled"),
  );
  // What was just scheduled may not be in the calendar yet, or may still be at its old time.
  const replaced = new Set(
    [own, ...picked.map(({ block }) => block)].flatMap((block) => block?.eventId ?? []),
  );
  const calendar: ForkCalendar = {
    minutes: Math.max(FORK_CALENDAR_STEP, minutes) as ForkCalendar["minutes"],
    timeZone: week.timeZone,
    readAt: week.readAt,
    from: week.from,
    to: week.to,
    events: [
      ...week.events.filter(({ id }) => !id || !replaced.has(id)),
      ...picked.map((group) => ({
        title: title(group),
        start: group.block.start,
        end: group.block.end,
        color: "#4285f4",
      })),
    ],
    offers: [],
  };
  const now = forkCalendarNow(week.timeZone, nowMs);
  const { window } = choice;
  const day = window && forkWallDay(window.start);
  const late = tasks.find(({ deadline }) => deadline && day && day > deadline.date);
  const early = tasks.find(({ notBefore }) => notBefore && day && day < notBefore);
  const passed = window !== null && isBefore(window.start, now);
  return {
    tasks,
    need,
    minutes,
    calendar,
    now,
    fits: forkTaskFits(calendar, tasks, now),
    suggested: ask.group?.status === "suggested" && own ? { start: own.start, end: own.end } : null,
    /** What speaks against the time. Only the user can take it anyway. */
    over: window ? (forkWindowClash(window, calendar.events) ?? null) : null,
    late: late ?? null,
    early: early ?? null,
    /** The time has started, so it can't be picked. */
    passed,
    ready:
      tasks.length > 0 &&
      window !== null &&
      !passed &&
      !(
        own &&
        ask.group?.status !== "suggested" &&
        own.start === window.start &&
        own.end === window.end &&
        tasks.length === ask.tasks.length
      ),
  };
}
export type ForkTaskChoosing = ReturnType<typeof forkTaskChoosing>;

/** The hours T3 offers by itself. The user can put a time anywhere. */
const [FIRST, LAST] = [8 * 60, 21 * 60];
/** Where all of it fits between what is on the calendar, on days the tasks allow. */
function forkTaskFits(
  calendar: ForkCalendar,
  tasks: readonly ForkTaskEntry[],
  now: ReturnType<typeof forkCalendarNow>,
): readonly ForkTimeWindow[] {
  const starts = [calendar.from, now.day, ...tasks.flatMap(({ notBefore }) => notBefore ?? [])];
  const ends = [calendar.to, ...tasks.flatMap(({ deadline }) => deadline?.date ?? [])];
  const first = starts.reduce((a, b) => (a > b ? a : b));
  const last = ends.reduce((a, b) => (a < b ? a : b));
  const fits: ForkTimeWindow[] = [];
  for (let day = first; day <= last; day = forkDayPlus(day, 1)) {
    let from = day === now.day ? Math.max(FIRST, quarters(now.minutes + 1)) : FIRST;
    while (from + calendar.minutes <= LAST) {
      const busy = forkWindowClash(
        forkWindow(day, from, from + FORK_CALENDAR_STEP, FORK_CALENDAR_STEP),
        calendar.events,
      );
      if (busy) {
        // Past midnight, or a whole day, leaves nothing of this one.
        const until = forkWallDay(busy.end) > day ? FORK_DAY_MINUTES : forkWallMinutes(busy.end);
        from = quarters(Math.max(until, from + 1));
        continue;
      }
      let to = from + FORK_CALENDAR_STEP;
      while (
        to < LAST &&
        !forkWindowClash(
          forkWindow(day, to, to + FORK_CALENDAR_STEP, FORK_CALENDAR_STEP),
          calendar.events,
        )
      )
        to += FORK_CALENDAR_STEP;
      if (to - from >= calendar.minutes) fits.push(forkWindow(day, from, to, calendar.minutes));
      from = to;
    }
  }
  return fits;
}

/** Each start to point out inside the free time, leaving the one chosen alone. */
export function forkTaskSlots(
  { calendar, fits }: Pick<ForkTaskChoosing, "calendar" | "fits">,
  chosen: ForkTimeWindow | null,
  least: number,
): readonly ForkTimeWindow[] {
  return fits.flatMap((fit) =>
    forkSlots(
      { from: forkWallMinutes(fit.start), to: forkWallMinutes(fit.end) },
      calendar.minutes,
      least,
    )
      .map(({ from, to }) => forkWindow(forkWallDay(fit.start), from, to, FORK_CALENDAR_STEP))
      .filter((slot) => !chosen || slot.end <= chosen.start || slot.start >= chosen.end),
  );
}

/** The time a press on the week means: the free spot under it, or else the half hour it is in. */
export function forkTaskTimeAt(
  { calendar, fits }: Pick<ForkTaskChoosing, "calendar" | "fits">,
  day: string,
  minute: number,
  /** The least a spot can be tall, in minutes, as it is drawn. */
  least: number,
): ForkTimeWindow {
  const { minutes } = calendar;
  const fit = fits.find(
    ({ start, end }) =>
      forkWallDay(start) === day &&
      forkWallMinutes(start) <= minute &&
      minute < forkWallMinutes(end),
  );
  const slots = fit
    ? forkSlots({ from: forkWallMinutes(fit.start), to: forkWallMinutes(fit.end) }, minutes, least)
    : [];
  const from =
    slots.find((slot) => slot.from <= minute && minute < slot.to)?.from ??
    // The end of a free spot holds no whole slot, so it means the last time that fits.
    (fit ? forkWallMinutes(fit.end) - minutes : Math.floor(minute / 30) * 30);
  return forkWindow(day, from, from + minutes, minutes, "length");
}

/** Another length, or other tasks: the time keeps its start while it still fits there. */
export function forkTaskResized(
  choice: ForkTaskChoice,
  calendar: ForkCalendar,
  minutes: number,
): ForkTimeWindow | null {
  const { window } = choice;
  if (!window) return null;
  const start = forkWallMinutes(window.start);
  if (start + minutes > FORK_DAY_MINUTES) return null;
  const next = forkWindow(forkWallDay(window.start), start, start + minutes, minutes);
  const over = forkWindowClash(window, calendar.events);
  return !over && forkWindowClash(next, calendar.events) ? null : next;
}

export function forkTaskScheduleInput(
  { group }: ForkTaskAsk,
  tasks: readonly ForkTaskEntry[],
  { start, end }: ForkTimeWindow,
): ForkTaskPlanInput {
  return {
    type: "schedule",
    taskIds: tasks.map(({ id }) => id),
    start,
    end,
    ...(group ? { block: { blockId: group.block.id, version: group.block.version } } : {}),
  };
}

/** A map with every stop in order, for a group that goes to more than one place. */
export function forkTaskRouteUrl(tasks: readonly ForkTaskEntry[]) {
  const stops = [...new Set(tasks.flatMap(({ place }) => (place?.address ? [place.address] : [])))];
  if (stops.length < 2) return null;
  const query = new URLSearchParams({
    api: "1",
    destination: stops.at(-1)!,
    waypoints: stops.slice(0, -1).join("|"),
  });
  return `https://www.google.com/maps/dir/?${query}`;
}
