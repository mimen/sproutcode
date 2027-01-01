import { useAtomValue } from "@effect/atom-react";
import { letGoOfChoice, pickChoice, typeWords } from "@t3tools/client-runtime/state/fork-answering";
import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import {
  buildPendingUserInputAnswers,
  type PendingUserInputDraftAnswer,
  setPendingUserInputCustomAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  seedUserInputDraftAnswers,
  type ThreadPendingUserInput,
  type ThreadUserInputQuestion,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Atom from "effect/reactivity/Atom";
import { useMemo } from "react";

import { appAtomRegistry } from "./atom-registry";

/** One request's answers by question. */
export type ForkDrafts = Record<string, PendingUserInputDraftAnswer>;
const NO_DRAFTS: Readonly<Record<string, ForkDrafts>> = {};

/**
 * Upstream's drafts by request. They live here, not in use-selected-thread-requests.ts, because the
 * reply box writes them too and that file imports the reply box.
 */
export const userInputDraftsByRequestKeyAtom = Atom.make<Record<string, ForkDrafts>>({}).pipe(
  Atom.keepAlive,
  Atom.withLabel("mobile:user-input-drafts"),
);

/**
 * Writes start from the suggested answer the user was looking at. The first words let go of a pick,
 * and one made after them stays beside them. On a task words always go with the pick.
 */
export function setUserInputDraftCustomAnswer(
  requestKey: string,
  question: ThreadUserInputQuestion,
  customAnswer: string,
  keepsPick = false,
): void {
  appAtomRegistry.update(userInputDraftsByRequestKeyAtom, (all) => {
    const seeded = seedUserInputDraftAnswers([question], all[requestKey] ?? {})[question.id];
    const answer =
      question.allowCustomAnswer === false
        ? setPendingUserInputCustomAnswer(question, seeded, customAnswer)
        : keepsPick
          ? { ...seeded, customAnswer }
          : typeWords(question, seeded ?? {}, customAnswer);
    return { ...all, [requestKey]: { ...all[requestKey], [question.id]: answer } };
  });
}

/** Picks an option beside the words already typed, or lets go of it. Nothing goes out. */
export function pickBesideWords(
  requestKey: string,
  question: ThreadUserInputQuestion,
  value: string,
): void {
  appAtomRegistry.update(userInputDraftsByRequestKeyAtom, (all) => {
    const seeded = seedUserInputDraftAnswers([question], all[requestKey] ?? {})[question.id];
    return {
      ...all,
      [requestKey]: {
        ...all[requestKey],
        [question.id]: pickChoice(question, seeded ?? {}, value),
      },
    };
  });
}

/** Lets go of a picked option when it is tapped again. False when it was not picked. */
export function letGoOfPick(
  requestKey: string,
  question: ThreadUserInputQuestion,
  value: string,
): boolean {
  const all = appAtomRegistry.get(userInputDraftsByRequestKeyAtom);
  const answer = letGoOfChoice(question, all[requestKey]?.[question.id], value);
  if (!answer) return false;
  appAtomRegistry.set(userInputDraftsByRequestKeyAtom, {
    ...all,
    [requestKey]: { ...all[requestKey], [question.id]: answer },
  });
  return true;
}

/** One request's edits by its key, so a keystroke in another question does not redraw this one. */
export function useRequestDrafts(
  thread: { readonly environmentId: EnvironmentId; readonly id: ThreadId } | null,
  request: ThreadPendingUserInput | undefined,
) {
  const key =
    request && thread
      ? userInputDraftKey(thread.environmentId, thread.id, request.requestId)
      : null;
  const drafts = useAtomValue(userInputDraftsByRequestKeyAtom, (all) =>
    key === null ? undefined : all[key],
  );
  return useMemo(() => (key && drafts ? { [key]: drafts } : NO_DRAFTS), [key, drafts]);
}

/** What a send answers: the drafts, or for a task its outcome in the words already typed. */
export function answersFor(
  selection: {
    readonly active: readonly ThreadPendingUserInput[];
    readonly canSubmit: () => boolean;
  },
  drafts: ForkDrafts,
  done: boolean | undefined,
) {
  const request = selection.active[0];
  if (!request || !selection.canSubmit()) return null;
  const task = request.questions[0];
  if (done === undefined || !task?.forkTask || request.questions.length !== 1)
    return buildPendingUserInputAnswers(request.questions, drafts);
  const customAnswer = forkTaskAnswer(drafts[task.id]?.customAnswer ?? "", done);
  return buildPendingUserInputAnswers([task], {
    [task.id]: { ...drafts[task.id], customAnswer },
  });
}
