import { useAtomValue } from "@effect/atom-react";
import { createForkInboxPlaces } from "@t3tools/client-runtime/state/fork-inbox-filter";
import {
  createForkTaskAtoms,
  createForkTaskDrafts,
  forkTaskDone,
  type ForkTaskEntry,
  type ForkTaskFilters,
  forkTaskKey,
  NO_FORK_TASK_FILTERS,
} from "@t3tools/client-runtime/state/fork-tasks";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { type ForkTaskAction, ForkTaskError } from "@t3tools/contracts/forkTasks";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react-native";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "./atom-registry";
import { useProjects, useThreadShells } from "./entities";
import { inboxBotsAtom } from "./fork-inbox-list";
import { environmentSummariesAtom } from "./presentation";
import { useMobileProjectGroupingSettings } from "./project-grouping";

/** fork: tasks. What bots hand the user on every machine, and what the user does with it. */

const tasks = createForkTaskAtoms(connectionAtomRuntime, environmentSummariesAtom);
const countAtom = Atom.map(tasks.listAtom, ({ open }) => open.length);
/** Kept, so the list comes back as it was left and the arrows on a task follow it. */
export const forkTaskFiltersAtom = Atom.make<ForkTaskFilters>(NO_FORK_TASK_FILTERS).pipe(
  Atom.keepAlive,
);
export const forkTaskDrafts = createForkTaskDrafts();

export const useForkTasks = () => useAtomValue(tasks.listAtom);
export const useForkTaskCount = () => useAtomValue(countAtom);
export const useCanActOnForkTasks = (environmentId: EnvironmentId) =>
  useAtomValue(tasks.act.permissionAtom(environmentId));

/** Which bot and department each task comes from. */
export function useForkTaskPlaces() {
  const shells = useThreadShells();
  const bots = useAtomValue(inboxBotsAtom);
  const projects = useProjects();
  const projectGrouping = useMobileProjectGroupingSettings();
  const machines = useAtomValue(environmentSummariesAtom);
  const m = useMessages();
  return createForkInboxPlaces({ shells, bots, projects, projectGrouping, machines, m });
}

export interface ForkTaskFailure {
  /** Missing when the server never said. */
  readonly reason?: ForkTaskError["reason"];
}
/** The last thing done with a task, until it was shown for a while. */
export const forkTaskNoticeAtom = Atom.make<
  | { readonly type: "ended"; readonly task: ForkTaskEntry }
  | ({ readonly type: "failed" } & ForkTaskFailure)
  | null
>(null).pipe(Atom.keepAlive);

const isTaskError = Schema.is(ForkTaskError);
async function act(task: ForkTaskEntry, action: ForkTaskAction) {
  const { environmentId, id: taskId, version } = task;
  const result = await runAtomCommand(
    appAtomRegistry,
    tasks.act,
    { environmentId, input: { taskId, version, action } },
    { reportFailure: false },
  );
  if (result._tag === "Success")
    return { type: "ended" as const, task: { ...result.value, environmentId } };
  const error = squashAtomCommandFailure(result);
  return { type: "failed" as const, ...(isTaskError(error) ? { reason: error.reason } : {}) };
}

/** Null once the server has it. What was typed stays until then. */
export async function endForkTask(
  task: ForkTaskEntry,
  action: Exclude<ForkTaskAction, { readonly type: "undo" }>,
): Promise<ForkTaskFailure | null> {
  const result = await act(task, action);
  if (result.type === "failed") return result;
  // Dropping sends no text, so an undo finds it only here.
  if (action.type !== "drop")
    appAtomRegistry.update(forkTaskDrafts.draftsAtom, (drafts) =>
      forkTaskDrafts.clear(drafts, forkTaskKey(task)),
    );
  appAtomRegistry.set(forkTaskNoticeAtom, result);
  return null;
}

/** Checks a task off from the list, with whatever was written on it. */
export async function checkOffForkTask(task: ForkTaskEntry) {
  const draft = forkTaskDrafts.of(
    appAtomRegistry.get(forkTaskDrafts.draftsAtom),
    forkTaskKey(task),
  );
  const failure = await endForkTask(task, forkTaskDone(task, draft));
  if (failure) appAtomRegistry.set(forkTaskNoticeAtom, { type: "failed", ...failure });
}

/** Opens a task again, with what the user had written on it. */
export async function undoForkTask(task: ForkTaskEntry) {
  const result = await act(task, { type: "undo" });
  if (result.type === "failed") return appAtomRegistry.set(forkTaskNoticeAtom, result);
  appAtomRegistry.set(forkTaskNoticeAtom, null);
  appAtomRegistry.update(forkTaskDrafts.draftsAtom, (drafts) =>
    forkTaskDrafts.restore(drafts, task),
  );
}
