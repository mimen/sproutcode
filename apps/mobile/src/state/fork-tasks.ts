import type { ForkFeedbackInput } from "@t3tools/client-runtime/state/fork-item-feedback";
import { useAtomValue } from "@effect/atom-react";
import {
  createForkTaskAtoms,
  type ForkTaskEntry,
  type ForkTaskFilters,
  forkTaskKey,
  forkTaskUndo,
  NO_FORK_TASK_FILTERS,
  splitForkTasks,
} from "@t3tools/client-runtime/state/fork-tasks";
import {
  forkTaskAnswer,
  forkTaskCardChecked,
  forkTaskRequest,
  forkTaskSentDraft,
  type ForkTaskWords,
  readForkTaskDraft,
} from "@t3tools/client-runtime/state/fork-task-answer";
import {
  forkGroupAfterWords,
  type ForkGroupDraft,
  forkGroupUndone,
} from "@t3tools/client-runtime/state/fork-question-group";
import { userInputDraftKey } from "@t3tools/client-runtime/state/thread-requests";
import { runAtomCommand, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import type { ForkTaskBlock, ForkTaskPlanError } from "@t3tools/contracts/forkTaskPlan";
import { type ForkTaskAction, ForkTaskError } from "@t3tools/contracts/forkTasks";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";
import { getMessages, type M, msg } from "gt-react-native";

import { connectionAtomRuntime } from "../connection/runtime";
import { useNowMinuteMs } from "../lib/clock";
import { appAtomRegistry } from "./atom-registry";
import { userInputDraftsByRequestKeyAtom } from "./fork-answer-drafts";
import { uploadedFiles } from "./fork-answer-files";
import { adoptSavedReply, replyDraftKey } from "./fork-question-replies";
import { environmentSummariesAtom } from "./presentation";
import {
  clearComposerDraft,
  getComposerDraftSnapshot,
  removeComposerDraftAttachment,
  setComposerDraftText,
} from "./use-composer-drafts";

/** fork: tasks. What bots hand the user on every machine, and what the user does with it. */

const tasks = createForkTaskAtoms(connectionAtomRuntime, environmentSummariesAtom);
/** Kept, so the list comes back as it was left and the arrows on a task follow it. */
export const forkTaskFiltersAtom = Atom.make<ForkTaskFilters>(NO_FORK_TASK_FILTERS).pipe(
  Atom.keepAlive,
);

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

/** Null once the server has it. */
export async function endForkTask(
  task: ForkTaskEntry,
  action: Exclude<ForkTaskAction, { readonly type: "undo" }>,
): Promise<ForkTaskFailure | null> {
  const result = await act(task, action);
  if (result.type === "failed") return result;
  appAtomRegistry.set(forkTaskNoticeAtom, result);
  return null;
}

/** What the user thought of being handed it. It stays where it is. */
export async function rateForkTask(task: ForkTaskEntry, given: ForkFeedbackInput | null) {
  const result = await act(task, {
    type: "rate",
    rating: given?.rating ?? null,
    ...(given?.reason ? { reason: given.reason } : {}),
    ...(given?.words ? { words: given.words } : {}),
  });
  if (result.type === "failed") appAtomRegistry.set(forkTaskNoticeAtom, result);
}

/** What the card always says, whatever its bot wrote. */
const forkTaskWords = (m: M, bot: string): ForkTaskWords => ({
  question: m(msg("How did it go?")),
  off: m(msg("If something’s off")),
  done: m(msg({ context: "a task the user finished" })`Done`),
  handBack: m(msg`${{ bot }} should do it`),
  drop: m(msg("I won’t do it")),
});

/** A task as the question card answers it, and where what the user has on that is kept. */
export function forkTaskCard(task: ForkTaskEntry, m: M, bot = "") {
  const ref = { environmentId: task.environmentId, threadId: task.threadId };
  const asked = forkTaskRequest(task, forkTaskWords(m, bot));
  const { requestId } = asked.request;
  return {
    ref,
    asked,
    requestKey: userInputDraftKey(ref.environmentId, ref.threadId, requestId),
    /** What is typed and attached. */
    draftKey: replyDraftKey(ref, { requestId, questionId: asked.question.id }),
  };
}

/**
 * Words from before the app last closed are only with the composer's drafts, which do not say what
 * question they answered. Once the card holds anything, that is where its words are.
 */
export function adoptTaskWords(task: ForkTaskEntry, m: M) {
  const { ref, asked, requestKey } = forkTaskCard(task, m);
  if (!appAtomRegistry.get(userInputDraftsByRequestKeyAtom)[requestKey])
    adoptSavedReply(ref, asked.request);
}

/** As long as its bot is not told, which is how long an undo brings everything back. */
const UNDO_MS = 10_000;
const leaving = new Map<string, ReturnType<typeof setTimeout>>();
const isBack = (task: ForkTaskEntry) =>
  appAtomRegistry
    .get(tasks.listAtom)
    .open.some((open) => forkTaskKey(open) === forkTaskKey(task) && !open.waitingSince);

/**
 * Sends what is on a task's card, as `toAction` reads it. Null once the server has it, and "nothing"
 * where there is nothing to send yet.
 */
async function sendCard(
  task: ForkTaskEntry,
  m: M,
  toAction: typeof forkTaskAnswer | typeof forkTaskCardChecked,
): Promise<ForkTaskFailure | "nothing" | null> {
  const { asked, requestKey, draftKey } = forkTaskCard(task, m);
  adoptTaskWords(task, m);
  const stored = appAtomRegistry.get(userInputDraftsByRequestKeyAtom)[requestKey] ?? {};
  const draft = readForkTaskDraft(asked, stored);
  const files = uploadedFiles(draftKey, task.environmentId);
  const action = files && toAction(task, draft, { words: draft.words, files });
  if (!action || action.type === "undo") return "nothing";
  const sent = getComposerDraftSnapshot(draftKey).attachments.map(({ id }) => id);
  const failure = await endForkTask(task, action);
  if (failure) return failure;
  const keep = (left: ForkGroupDraft) =>
    appAtomRegistry.update(userInputDraftsByRequestKeyAtom, ({ [requestKey]: _, ...rest }) =>
      Object.keys(left).length > 0 ? { ...rest, [requestKey]: left } : rest,
    );
  const stays = action.type === "reply";
  // The task stays open, where the same words must not go out twice. Undo brings them back.
  if (stays) {
    setComposerDraftText(draftKey, "");
    keep(forkGroupAfterWords(asked.group, stored));
  }
  clearTimeout(leaving.get(draftKey));
  leaving.set(
    draftKey,
    setTimeout(() => {
      leaving.delete(draftKey);
      if (isBack(task)) return;
      // By then the user can be writing the next thing on a task that is still open.
      if (stays) return sent.forEach((id) => removeComposerDraftAttachment(draftKey, id));
      clearComposerDraft(draftKey);
      keep({});
    }, UNDO_MS),
  );
  return null;
}

export const sendForkTask = (task: ForkTaskEntry, m: M) => sendCard(task, m, forkTaskAnswer);

/** Checks a task off from the list, with what is on its card. False when it has to be opened. */
export async function checkOffForkTask(task: ForkTaskEntry) {
  const failure = await sendCard(task, await getMessages(), forkTaskCardChecked);
  if (failure === "nothing") return false;
  if (failure) appAtomRegistry.set(forkTaskNoticeAtom, { type: "failed", ...failure });
  return true;
}

/** Takes back the last thing done with a task, with what the user had on its card. */
export async function undoForkTask(task: ForkTaskEntry) {
  const action = forkTaskUndo(task);
  const result = await act(task, action);
  if (result.type === "failed") return appAtomRegistry.set(forkTaskNoticeAtom, result);
  appAtomRegistry.set(forkTaskNoticeAtom, null);
  if (action.type !== "undo") return;
  const m = await getMessages();
  const { requestKey } = forkTaskCard(task, m);
  appAtomRegistry.update(userInputDraftsByRequestKeyAtom, (drafts) => ({
    ...drafts,
    [requestKey]: forkGroupUndone(
      drafts[requestKey],
      forkTaskSentDraft(task, forkTaskWords(m, "").done),
    ),
  }));
}
