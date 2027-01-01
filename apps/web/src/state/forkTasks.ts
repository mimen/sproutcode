import { useAtomValue } from "@effect/atom-react";
import {
  createForkTaskAtoms,
  createForkTaskDrafts,
  type ForkTaskEntry,
  type ForkTaskFilters,
  forkTaskKey,
  isForkTaskUndo,
  NO_FORK_TASK_FILTERS,
} from "@t3tools/client-runtime/state/fork-tasks";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { forkTaskErrorLabel } from "@t3tools/client-runtime/state/fork-task-text";
import { type ForkTaskAction, ForkTaskError } from "@t3tools/contracts/forkTasks";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { useMessages } from "gt-react";
import { useRef, useState } from "react";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentSummaries } from "./presentation";
import { useAtomCommand } from "./use-atom-command";

/** fork: tasks. What bots hand the user, from every machine. */
const atoms = createForkTaskAtoms(connectionAtomRuntime, environmentSummaries.environmentsAtom);
const drafts = createForkTaskDrafts();
const isTaskError = Schema.is(ForkTaskError);

export const useForkTasks = () => useAtomValue(atoms.listAtom);

const filtersAtom = Atom.make<ForkTaskFilters>(NO_FORK_TASK_FILTERS).pipe(Atom.keepAlive);
export function useForkTaskFilters() {
  const filters = useAtomValue(filtersAtom);
  return [
    filters,
    (change: Partial<ForkTaskFilters>) =>
      appAtomRegistry.set(filtersAtom, { ...appAtomRegistry.get(filtersAtom), ...change }),
  ] as const;
}

export function useForkTaskDraft(task: ForkTaskEntry) {
  const key = forkTaskKey(task);
  const all = useAtomValue(drafts.draftsAtom);
  const set = (next: typeof all) => appAtomRegistry.set(drafts.draftsAtom, next);
  const now = () => appAtomRegistry.get(drafts.draftsAtom);
  return {
    ...drafts.of(all, key),
    setNote: (note: string) => set(drafts.note(now(), key, note)),
    setAnswer: (question: string, answer: string) =>
      set(drafts.answer(now(), key, question, answer)),
  };
}

const UNDO_MS = 10_000;
/** The task the user just finished with, for as long as the page offers to take it back. */
const endedAtom = Atom.make<ForkTaskEntry | null>(null).pipe(Atom.keepAlive);
let endedTimer: ReturnType<typeof setTimeout> | undefined;
function showEnded(task: ForkTaskEntry | null) {
  clearTimeout(endedTimer);
  appAtomRegistry.set(endedAtom, task);
  if (task) endedTimer = setTimeout(() => appAtomRegistry.set(endedAtom, null), UNDO_MS);
}
export const useForkTaskEnded = () => useAtomValue(endedAtom);

/** Does something with a task. Answers whether the server took it. */
export function useForkTaskAct(task: ForkTaskEntry) {
  const m = useMessages();
  const send = useAtomCommand(atoms.act, { label: "act on a task", reportFailure: false });
  const allowed = useAtomValue(atoms.act.permissionAtom(task.environmentId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two clicks can land before a render.
  const inFlight = useRef(false);
  const act = async (action: ForkTaskAction) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const { environmentId, id: taskId, version } = task;
    const result = await send({ environmentId, input: { taskId, version, action } });
    inFlight.current = false;
    setBusy(false);
    if (result._tag === "Success") {
      appAtomRegistry.update(drafts.draftsAtom, (all) =>
        isForkTaskUndo(action)
          ? drafts.restore(all, task)
          : drafts.sent(all, forkTaskKey(task), action.type),
      );
      showEnded(isForkTaskUndo(action) ? null : { ...result.value, environmentId });
      return true;
    }
    const failure = squashAtomCommandFailure(result);
    setError(forkTaskErrorLabel(isTaskError(failure) ? failure.reason : undefined, m));
    return false;
  };
  return { act, error, disabled: busy || !allowed || task.offline === true };
}
