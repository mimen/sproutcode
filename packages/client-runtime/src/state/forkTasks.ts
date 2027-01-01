import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkTaskBlock } from "@t3tools/contracts/forkTaskPlan";
import type {
  ForkTask,
  ForkTaskAction,
  ForkTaskKind,
  ForkTasksSnapshot,
} from "@t3tools/contracts/forkTasks";
import { isForkTaskOpen } from "@t3tools/contracts/forkTasks";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  filterForkInboxRows,
  type ForkInboxFilter,
  forkInboxFilterId,
  type ForkInboxPick,
  forkInboxPicks,
  type ForkInboxPlaces,
} from "./forkInboxFilter.ts";
import { type ForkInboxReach, forkInboxReach } from "./forkInboxList.ts";
import type { EnvironmentConnectionSummary } from "./presentation.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

/** Fork: the tasks bots hand the user, from every machine, the same on every client. */

export interface ForkTaskEntry extends ForkTask {
  readonly environmentId: EnvironmentId;
  /** Its machine is out of reach, so this is how the task was last seen and nothing can change it. */
  readonly offline?: true;
}
export const forkTaskKey = ({ environmentId, id }: Pick<ForkTaskEntry, "environmentId" | "id">) =>
  `${environmentId}\n${id}`;

export function createForkTaskAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
  machinesAtom: Atom.Atom<readonly EnvironmentConnectionSummary[]>,
) {
  const snapshotAtom = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "environment-data:fork-tasks",
    tag: WS_METHODS.subscribeForkTasks,
  });
  return {
    act: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:fork-tasks:act",
      tag: WS_METHODS.forkTaskAct,
      concurrency: {
        mode: "serial",
        key: ({ environmentId, input }) => JSON.stringify([environmentId, input.taskId]),
      },
    }),
    listAtom: Atom.make((get) =>
      mergeForkTasks(
        get(machinesAtom)
          .filter(({ isEnabled }) => isEnabled)
          .map(({ environmentId, environmentLabel, connectionState }) => ({
            environmentId,
            label: environmentLabel,
            connectionState,
            result: get(snapshotAtom({ environmentId, input: {} })),
          })),
      ),
    ),
  };
}

export interface ForkTaskList {
  readonly open: readonly ForkTaskEntry[];
  /** Those the user finished with lately, newest first. */
  readonly recent: readonly ForkTaskEntry[];
  readonly reach: ForkInboxReach;
  /** No machine has answered yet, and one still may. */
  readonly loading: boolean;
  /** At least one machine answered, so an empty list means there is nothing to do there. */
  readonly answered: boolean;
}
export function mergeForkTasks(
  machines: readonly {
    readonly environmentId: EnvironmentId;
    readonly label: string;
    readonly connectionState: EnvironmentConnectionSummary["connectionState"];
    readonly result: AsyncResult.AsyncResult<ForkTasksSnapshot, unknown>;
  }[],
): ForkTaskList {
  const open: ForkTaskEntry[] = [];
  const recent: ForkTaskEntry[] = [];
  const reached = machines.map(({ environmentId, label, connectionState, result }) => {
    const connected = connectionState === "connected";
    const value = Option.getOrUndefined(AsyncResult.value(result));
    const own = (task: ForkTask): ForkTaskEntry => ({
      ...task,
      environmentId,
      ...(connected ? {} : { offline: true }),
    });
    open.push(...(value?.open ?? []).map(own));
    recent.push(...(value?.recent ?? []).map(own));
    // A server too old to have tasks fails the read or never answers it.
    const answer =
      result._tag === "Failure" || (!connected && connectionState !== "connecting")
        ? ("failed" as const)
        : connected && result._tag !== "Initial"
          ? ("answered" as const)
          : ("pending" as const);
    return { environmentId, label, answer };
  });
  const answered = reached.some(({ answer }) => answer === "answered");
  return {
    open,
    recent: recent.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    reach: forkInboxReach(reached),
    loading: !answered && reached.some(({ answer }) => answer === "pending"),
    answered,
  };
}

const FORK_TASK_KINDS: readonly ForkTaskKind[] = [
  "payment",
  "conversation",
  "computer",
  "errand",
  "hands",
];
export const FORK_TASK_LENGTHS = ["any", "15", "30", "60", "long"] as const;
export type ForkTaskLength = (typeof FORK_TASK_LENGTHS)[number];

export interface ForkTaskFilters {
  /** One department or one bot, or null for all of them. */
  readonly from: ForkInboxFilter | null;
  readonly length: ForkTaskLength;
  /** The name of a place, or null for anywhere. */
  readonly place: string | null;
}
export const NO_FORK_TASK_FILTERS: ForkTaskFilters = { from: null, length: "any", place: null };
export const isForkTaskFiltered = ({ from, length, place }: ForkTaskFilters) =>
  from !== null || length !== "any" || place !== null;

const fits = (minutes: number, length: ForkTaskLength) =>
  length === "any" || (length === "long" ? minutes > 60 : minutes <= Number(length));

export const filterForkTasks = (
  tasks: readonly ForkTaskEntry[],
  places: ForkInboxPlaces,
  { from, length, place }: ForkTaskFilters,
) =>
  filterForkInboxRows(tasks, places, from ? [from] : []).filter(
    (task) => fits(task.minutes, length) && (place === null || task.place?.name === place),
  );

/** Every place a task is at. The chosen one stays, so it can be taken away again. */
export const forkTaskPlaceNames = (tasks: readonly ForkTaskEntry[], chosen: string | null) =>
  [
    ...new Set([
      ...tasks.flatMap(({ place }) => (place ? [place.name] : [])),
      ...(chosen === null ? [] : [chosen]),
    ]),
  ].sort((a, b) => a.localeCompare(b));

const EVERYTHING: Pick<ReadonlySet<string>, "has"> = { has: () => true };
/** Departments with their bots under them, and how many tasks each would show. */
export function forkTaskPicks(
  tasks: readonly ForkTaskEntry[],
  places: ForkInboxPlaces,
  filters: ForkTaskFilters,
  search = "",
): readonly ForkInboxPick[] {
  const others = filterForkTasks(tasks, places, { ...filters, from: null });
  const chosen = filters.from && forkInboxFilterId(filters.from);
  const bots = forkInboxPicks(others, places, { filters: [], search, expanded: EVERYTHING }).find(
    ({ id }) => id === "bots",
  );
  return (bots?.picks ?? []).map((pick) => ({
    ...pick,
    chosen: forkInboxFilterId(pick.filter) === chosen,
  }));
}

/** Those on the list now, and those the user put away for later, the soonest back first. */
export function splitForkTasks(tasks: readonly ForkTaskEntry[], nowMs: number) {
  const isAway = ({ snoozedUntil }: ForkTaskEntry) =>
    snoozedUntil !== undefined && Date.parse(snoozedUntil) > nowMs;
  return {
    awake: tasks.filter((task) => !isAway(task)),
    snoozed: tasks
      .filter(isAway)
      .sort((a, b) => Date.parse(a.snoozedUntil!) - Date.parse(b.snoozedUntil!)),
  };
}

/** What can be done now first, then a real deadline, then the shortest. */
const byEase = (a: ForkTaskEntry, b: ForkTaskEntry) =>
  Number(a.state === "preparing") - Number(b.state === "preparing") ||
  Number(a.waitingSince !== undefined) - Number(b.waitingSince !== undefined) ||
  (a.deadline?.date ?? "9999").localeCompare(b.deadline?.date ?? "9999") ||
  a.minutes - b.minutes ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

/** How a block stands now. `passed`: its time went by and something in it is still open. */
export type ForkTaskGroupStatus = "passed" | "failed" | "booking" | "scheduled" | "suggested";
export interface ForkTaskGroup {
  readonly key: string;
  readonly status: ForkTaskGroupStatus;
  readonly block: ForkTaskBlock & { readonly environmentId: EnvironmentId };
  /** Those still open, in the order to do them. Never empty. */
  readonly tasks: readonly ForkTaskEntry[];
}
export interface ForkTaskColumn {
  readonly kind: string;
  readonly groups: readonly ForkTaskGroup[];
  readonly tasks: readonly ForkTaskEntry[];
  /** How many here match the filters, in a group or not. */
  readonly count: number;
}

/** The columns of the page: every kind, also when it is empty, then any this app does not know. */
export function arrangeForkTasks(
  tasks: readonly ForkTaskEntry[],
  /** Tasks with a time, which stay together in the column of the first one. */
  groups: readonly ForkTaskGroup[] = [],
): readonly ForkTaskColumn[] {
  const matching = new Set(tasks.map(forkTaskKey));
  const placed = new Set(groups.flatMap((group) => group.tasks.map(forkTaskKey)));
  const shown = groups.filter((group) =>
    group.tasks.some((task) => matching.has(forkTaskKey(task))),
  );
  const kindOf = (group: ForkTaskGroup) => group.tasks[0]!.kind;
  const kinds = new Set<string>([
    ...FORK_TASK_KINDS,
    ...[...tasks.map(({ kind }) => kind), ...shown.map(kindOf)].sort(),
  ]);
  return Array.from(kinds, (kind) => {
    const mine = shown.filter((group) => kindOf(group) === kind);
    const loose = tasks
      .filter((task) => task.kind === kind && !placed.has(forkTaskKey(task)))
      .sort(byEase);
    const grouped = mine.flatMap((group) => group.tasks);
    return {
      kind,
      groups: mine,
      tasks: loose,
      count: loose.length + grouped.filter((task) => matching.has(forkTaskKey(task))).length,
    };
  });
}

/** One kind on its own, for a link to it. A kind that is not on the page opens all of it. */
export const findForkTaskKind = (
  columns: readonly ForkTaskColumn[],
  kind: string | undefined,
): ForkTaskColumn | null => columns.find((column) => column.kind === kind) ?? null;

/** What an app draws for a kind, or `other` for one it does not know. */
export const ofForkTaskKind = <T>(known: Record<ForkTaskKind, T>, kind: string, other: T): T =>
  Object.hasOwn(known, kind) ? known[kind as ForkTaskKind] : other;

/** The task before and after this one, in the order the page lists them. */
export function forkTaskNeighbors(columns: readonly ForkTaskColumn[], key: string) {
  const all = columns.flatMap(({ groups, tasks }) => [
    ...groups.flatMap((group) => group.tasks),
    ...tasks,
  ]);
  const at = all.findIndex((task) => forkTaskKey(task) === key);
  return { previous: at > 0 ? all[at - 1]! : null, next: at < 0 ? null : (all[at + 1] ?? null) };
}

export interface ForkTaskDraft {
  /** By question, so each stays with its own when the bot changes the list. */
  readonly answers: Readonly<Record<string, string>>;
  readonly note: string;
}
type Drafts = ReadonlyMap<string, ForkTaskDraft>;
const EMPTY_DRAFT: ForkTaskDraft = { answers: {}, note: "" };

/** What goes to the server: an answer for each question, in order. Empty when none has one. */
export function forkTaskAnswers({ questions = [] }: ForkTask, { answers }: ForkTaskDraft) {
  const given = questions.map((question) => answers[question]?.trim() ?? "");
  return given.some(Boolean) ? given : [];
}

/** Marks a task done with whatever was written on it, from its page or straight from the list. */
export function forkTaskDone(task: ForkTask, draft: ForkTaskDraft) {
  const answers = forkTaskAnswers(task, draft);
  const note = draft.note.trim();
  return {
    type: "done",
    ...(answers.length ? { answers } : {}),
    ...(note ? { note } : {}),
  } satisfies ForkTaskAction;
}

/**
 * What the circle in the list does: the likeliest outcome, with what was written on the task. Null
 * when that outcome asks something, which takes the task itself.
 */
export function forkTaskChecked(task: ForkTask, draft: ForkTaskDraft): ForkTaskAction | null {
  // What changed has to be read before it is paid.
  if (task.payment?.payeeDetails === "changed") return null;
  const [first] = task.outcomes ?? [];
  if (!first) return forkTaskDone(task, draft);
  if (first.questions?.length) return null;
  const note = draft.note.trim();
  return { type: "done", outcome: first.label, ...(note ? { note } : {}) };
}

/** Takes back the last thing done with a task. A snooze is not news to its bot, so it just ends. */
export const forkTaskUndo = (task: ForkTask): ForkTaskAction =>
  isForkTaskOpen(task.state) && task.snoozedUntil !== undefined
    ? { type: "snooze", until: null }
    : { type: "undo" };
/** Whether an action only takes something back, which leaves nothing to undo. */
export const isForkTaskUndo = (action: ForkTaskAction) =>
  action.type === "undo" || (action.type === "snooze" && action.until === null);

/** What the user typed on a task and did not send, kept while they look at something else. */
export function createForkTaskDrafts() {
  const draftsAtom = Atom.make<Drafts>(new Map()).pipe(Atom.keepAlive);
  const of = (drafts: Drafts, key: string) => drafts.get(key) ?? EMPTY_DRAFT;
  return {
    draftsAtom,
    of,
    note: (drafts: Drafts, key: string, note: string): Drafts =>
      new Map(drafts).set(key, { ...of(drafts, key), note }),
    answer(drafts: Drafts, key: string, question: string, answer: string): Drafts {
      const before = of(drafts, key);
      return new Map(drafts).set(key, {
        ...before,
        answers: { ...before.answers, [question]: answer },
      });
    },
    /** Forgets what an action sent. The rest stays, for an undo to find. */
    sent(drafts: Drafts, key: string, action: ForkTaskAction["type"]): Drafts {
      const draft = drafts.get(key);
      if (!draft || action === "drop" || action === "undo" || action === "snooze") return drafts;
      const next = new Map(drafts);
      if (action === "done") next.delete(key);
      else next.set(key, { ...draft, note: "" });
      return next;
    },
    /** After an undo, what was sent is there to change. Anything still here wins. */
    restore(drafts: Drafts, task: ForkTaskEntry): Drafts {
      const key = forkTaskKey(task);
      const { answers: kept, note } = of(drafts, key);
      const sent = (task.questions ?? []).flatMap((question, index) => {
        const answer = task.result?.answers?.[index];
        return answer ? [[question, answer] as const] : [];
      });
      return new Map(drafts).set(key, {
        answers: { ...Object.fromEntries(sent), ...kept },
        note: note || (task.result?.note ?? ""),
      });
    },
  };
}
