import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ForkTask, ForkTaskKind, ForkTasksSnapshot } from "@t3tools/contracts/forkTasks";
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
  /** No machine has answered yet, and one still may. A server too old to have tasks never does. */
  readonly loading: boolean;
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
    const answer =
      connectionState !== "connected" && connectionState !== "connecting"
        ? ("failed" as const)
        : connected && result._tag !== "Initial"
          ? ("answered" as const)
          : ("pending" as const);
    return { environmentId, label, answer };
  });
  return {
    open,
    recent: recent.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    reach: forkInboxReach(reached),
    loading:
      reached.some(({ answer }) => answer === "pending") &&
      !reached.some(({ answer }) => answer === "answered"),
  };
}

export const FORK_TASK_KINDS: readonly ForkTaskKind[] = ["call", "computer", "errand", "hands"];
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

/** What can be done now first, then a real deadline, then the shortest. */
const byEase = (a: ForkTaskEntry, b: ForkTaskEntry) =>
  Number(a.state === "preparing") - Number(b.state === "preparing") ||
  (a.deadline?.date ?? "9999").localeCompare(b.deadline?.date ?? "9999") ||
  a.minutes - b.minutes ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

/** The columns of the page. Every kind is there, also when it is empty. */
export const arrangeForkTasks = (tasks: readonly ForkTaskEntry[]) =>
  FORK_TASK_KINDS.map((kind) => ({
    kind,
    tasks: tasks.filter((task) => task.kind === kind).sort(byEase),
  }));

/** The task before and after this one, in the order the page lists them. */
export function forkTaskNeighbors(tasks: readonly ForkTaskEntry[], key: string) {
  const all = arrangeForkTasks(tasks).flatMap((column) => column.tasks);
  const at = all.findIndex((task) => forkTaskKey(task) === key);
  return { previous: at > 0 ? all[at - 1]! : null, next: at < 0 ? null : (all[at + 1] ?? null) };
}

export interface ForkTaskDraft {
  readonly answers: readonly string[];
  readonly note: string;
}
const EMPTY_DRAFT: ForkTaskDraft = { answers: [], note: "" };

/** What the user typed on a task and did not send, kept while they look at something else. */
export function createForkTaskDrafts() {
  const draftsAtom = Atom.make<ReadonlyMap<string, ForkTaskDraft>>(new Map()).pipe(Atom.keepAlive);
  return {
    draftsAtom,
    of: (drafts: ReadonlyMap<string, ForkTaskDraft>, key: string) => drafts.get(key) ?? EMPTY_DRAFT,
    note: (drafts: ReadonlyMap<string, ForkTaskDraft>, key: string, note: string) =>
      new Map(drafts).set(key, { ...(drafts.get(key) ?? EMPTY_DRAFT), note }),
    answer(drafts: ReadonlyMap<string, ForkTaskDraft>, key: string, index: number, answer: string) {
      const before = drafts.get(key) ?? EMPTY_DRAFT;
      const answers = Array.from({ length: Math.max(before.answers.length, index + 1) }, (_, at) =>
        at === index ? answer : (before.answers[at] ?? ""),
      );
      return new Map(drafts).set(key, { ...before, answers });
    },
    clear(drafts: ReadonlyMap<string, ForkTaskDraft>, key: string) {
      const next = new Map(drafts);
      next.delete(key);
      return next;
    },
  };
}
