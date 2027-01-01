import { useAtomValue } from "@effect/atom-react";
import {
  createForkTaskAtoms,
  createForkTaskDrafts,
  forkTaskChecked,
  type ForkTaskEntry,
  type ForkTaskFilters,
  forkTaskKey,
  forkTaskUndo,
  NO_FORK_TASK_FILTERS,
  splitForkTasks,
} from "@t3tools/client-runtime/state/fork-tasks";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ForkTaskBlock, ForkTaskPlanError } from "@t3tools/contracts/forkTaskPlan";
import { type ForkTaskAction, ForkTaskError } from "@t3tools/contracts/forkTasks";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";

import { connectionAtomRuntime } from "../connection/runtime";
import { useNowMinuteMs } from "../lib/clock";
import { appAtomRegistry } from "./atom-registry";
import { environmentSummariesAtom } from "./presentation";

/** fork: tasks. What bots hand the user on every machine, and what the user does with it. */

const tasks = createForkTaskAtoms(connectionAtomRuntime, environmentSummariesAtom);
/** Kept, so the list comes back as it was left and the arrows on a task follow it. */
export const forkTaskFiltersAtom = Atom.make<ForkTaskFilters>(NO_FORK_TASK_FILTERS).pipe(
  Atom.keepAlive,
);
export const forkTaskDrafts = createForkTaskDrafts();

export const useForkTasks = () => useAtomValue(tasks.listAtom);
export const useForkTaskCount = () =>
  splitForkTasks(useAtomValue(tasks.listAtom).open, useNowMinuteMs()).awake.length;
export const useCanActOnForkTasks = (environmentId: EnvironmentId) =>
  useAtomValue(tasks.act.permissionAtom(environmentId));

export interface ForkTaskFailure {
  /** Missing when the server never said. */
  readonly reason?: ForkTaskError["reason"];
}
/** A time the user just picked, cleared or ignored. */
export interface ForkTaskPlanned {
  readonly environmentId: EnvironmentId;
  readonly block: ForkTaskBlock;
}
/** The last thing done with a task or its time, until it was shown for a while. */
export const forkTaskNoticeAtom = Atom.make<
  | { readonly type: "ended"; readonly task: ForkTaskEntry }
  | ({ readonly type: "failed" } & ForkTaskFailure)
  | ({ readonly type: "planned" } & ForkTaskPlanned)
  | { readonly type: "plan-failed"; readonly reason?: ForkTaskPlanError["reason"] }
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
  appAtomRegistry.update(forkTaskDrafts.draftsAtom, (drafts) =>
    forkTaskDrafts.sent(drafts, forkTaskKey(task), action.type),
  );
  appAtomRegistry.set(forkTaskNoticeAtom, result);
  return null;
}

/** Checks a task off from the list. False when its outcome has something to fill in first. */
export async function checkOffForkTask(task: ForkTaskEntry) {
  const draft = forkTaskDrafts.of(
    appAtomRegistry.get(forkTaskDrafts.draftsAtom),
    forkTaskKey(task),
  );
  const action = forkTaskChecked(task, draft);
  if (!action || action.type === "undo") return false;
  const failure = await endForkTask(task, action);
  if (failure) appAtomRegistry.set(forkTaskNoticeAtom, { type: "failed", ...failure });
  return true;
}

/** Takes back the last thing done with a task, with what the user had written on it. */
export async function undoForkTask(task: ForkTaskEntry) {
  const result = await act(task, forkTaskUndo(task));
  if (result.type === "failed") return appAtomRegistry.set(forkTaskNoticeAtom, result);
  appAtomRegistry.set(forkTaskNoticeAtom, null);
  appAtomRegistry.update(forkTaskDrafts.draftsAtom, (drafts) =>
    forkTaskDrafts.restore(drafts, task),
  );
}
