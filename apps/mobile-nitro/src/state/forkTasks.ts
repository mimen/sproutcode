import { useAtomValue } from "@effect/atom-react";
import {
  forkTaskEndedLabel,
  forkTaskErrorLabel,
} from "@t3tools/client-runtime/state/fork-task-text";
import {
  createForkTaskAtoms,
  createForkTaskDrafts,
  type ForkTaskEntry,
  type ForkTaskFilters,
  NO_FORK_TASK_FILTERS,
} from "@t3tools/client-runtime/state/fork-tasks";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { type ForkTaskAction, ForkTaskError } from "@t3tools/contracts/forkTasks";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { msg } from "gt-i18n";

import { connectionAtomRuntime } from "../connection/runtime.ts";
import { m } from "../i18n/messages.ts";
import { showToast } from "../ui/uikit.ts";
import { appAtomRegistry } from "./registry.ts";
import { workspaceConnections } from "./threadList.ts";

const atoms = createForkTaskAtoms(connectionAtomRuntime, workspaceConnections.environmentsAtom);
export const useForkTasks = () => useAtomValue(atoms.listAtom);

const countAtom = Atom.map(atoms.listAtom, ({ open }) => open.length);
/** An atom, so Chats draws again when the number changes and not on every task update. */
export const useForkTaskCount = () => useAtomValue(countAtom);

/** Kept while the app runs, and also what the arrows on an open task follow. */
export const taskFiltersAtom = Atom.make<ForkTaskFilters>(NO_FORK_TASK_FILTERS).pipe(
  Atom.keepAlive,
);
export const taskDrafts = createForkTaskDrafts();

export const useCanActOnTasks = (environmentId: EnvironmentId) =>
  useAtomValue(atoms.act.permissionAtom(environmentId));

const isTaskError = Schema.is(ForkTaskError);
type Acted = { readonly task: ForkTaskEntry } | { readonly failure: string };

export async function actOnTask(task: ForkTaskEntry, action: ForkTaskAction): Promise<Acted> {
  const { environmentId, id: taskId, version } = task;
  const result = await runAtomCommand(
    appAtomRegistry,
    atoms.act,
    { environmentId, input: { taskId, version, action } },
    { reportFailure: false },
  );
  if (result._tag === "Success") return { task: { ...result.value, environmentId } };
  const error = squashAtomCommandFailure(result);
  return { failure: forkTaskErrorLabel(isTaskError(error) ? error.reason : undefined, m) };
}

/** As long as the server waits before it tells the bot, so an undo here is one it never hears of. */
const TOAST_MS = 10_000;
function showTaskToast(message: string, actionTitle: string, onAction: () => void) {
  const hide = showToast({
    message,
    actionTitle,
    onAction: () => {
      clearTimeout(expiry);
      onAction();
    },
    onDismiss: () => clearTimeout(expiry),
  });
  const expiry = setTimeout(hide, TOAST_MS);
}

/** Puts a finished task back in the list. */
export async function undoTask(task: ForkTaskEntry) {
  const undone = await actOnTask(task, { type: "undo" });
  if ("failure" in undone) return showTaskToast(undone.failure, m(msg("OK")), () => {});
  appAtomRegistry.update(taskDrafts.draftsAtom, (drafts) => taskDrafts.restore(drafts, task));
}

/** `task` as the server returned it, whose version is the one an undo must name. */
export const offerTaskUndo = (task: ForkTaskEntry) =>
  showTaskToast(forkTaskEndedLabel(task.state, m), m(msg("Undo")), () => void undoTask(task));
