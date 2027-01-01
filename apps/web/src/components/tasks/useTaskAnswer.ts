import {
  FORK_TASK_NOTE_LIMIT,
  forkTaskAnswer,
  forkTaskCardChecked,
  forkTaskRequest,
  readForkTaskDraft,
} from "@t3tools/client-runtime/state/fork-task-answer";
import {
  forkTaskChecked,
  type ForkTaskEntry,
  forkTaskKey,
} from "@t3tools/client-runtime/state/fork-tasks";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { usePendingUserInputAnswers } from "../../questionAttachments";
import { useEnvironment } from "../../state/environments";
import { inboxThreadRef } from "../../state/forkInbox";
import { DONE, isForkTaskBack, taskDraftKey, UNDO_MS, useForkTaskAct } from "../../state/forkTasks";
import { readForkAnswerFiles, useForkAnswerFiles } from "../chat/forkAnswerFiles";
import { pickOption } from "../chat/forkQuestionDrafts";
import { useThreadCwd } from "../inbox/useThreadCwd";

const NO_DRAFT: Record<string, PendingUserInputDraftAnswer> = {};

const forgetDraft = (key: string) =>
  usePendingUserInputAnswers.setState(({ [key]: _, ...rest }) => rest, true);

/** A task as a question and the way to send its answer, from its card or from the list. */
function useTaskSend(task: ForkTaskEntry, bot: string) {
  const gt = useGT();
  const m = useMessages();
  const { act, error, disabled } = useForkTaskAct(task);
  const [isSending, setSending] = useState(false);
  const [unsent, setUnsent] = useState<string | null>(null);
  const asked = forkTaskRequest(task, {
    question: gt`How did it go?`,
    done: m(DONE),
    handBack: gt`${{ bot }} should do it`,
    drop: gt`I won’t do it`,
  });
  const { requestId } = asked.request;
  const { id } = asked.question;
  const send = async (toAction: typeof forkTaskAnswer | typeof forkTaskCardChecked) => {
    setSending(true);
    setUnsent(null);
    const draftKey = taskDraftKey(task);
    const stored = usePendingUserInputAnswers.getState()[draftKey] ?? NO_DRAFT;
    const draft = readForkTaskDraft(asked, stored);
    const files = readForkAnswerFiles(inboxThreadRef(task), requestId, [id]);
    const prepared = await files.prepare(draftKey, stored, { [id]: draft.words });
    if ("error" in prepared) {
      setSending(false);
      setUnsent(prepared.error ?? null);
      return false;
    }
    const said = prepared.answers[id];
    const action = toAction(task, draft, {
      words: typeof said === "string" ? said : draft.words,
      files: prepared.attachmentsByQuestionId?.[id] ?? [],
    });
    const isSent = action !== null && (await act(action));
    setSending(false);
    if (!isSent) return false;
    // The task stays open, where the same words must not go out twice. Undo brings them back.
    if (action.type === "reply") forgetDraft(draftKey);
    // Undo opens the task again with all of this still on it.
    setTimeout(() => {
      if (isForkTaskBack(forkTaskKey(task))) return;
      files.clear();
      if (action.type !== "reply") forgetDraft(draftKey);
    }, UNDO_MS);
    return true;
  };
  return { asked, send, error: unsent ?? error, disabled: disabled || isSending };
}

/** Checks a task off without opening it. What is on its card goes along. */
export function useTaskCheck(task: ForkTaskEntry, bot: string) {
  const { send, ...rest } = useTaskSend(task, bot);
  return {
    ...rest,
    /** Its likeliest outcome has something to fill in first. */
    opens: forkTaskChecked(task, { note: "", answers: {} }) === null,
    check: () => send(forkTaskCardChecked),
  };
}

/** What answers a task on the question card. Its draft lives where the drafts of questions do. */
export function useTaskAnswer(task: ForkTaskEntry, bot: string, onEnded: () => void) {
  const gt = useGT();
  const { asked, send, error, disabled } = useTaskSend(task, bot);
  const threadRef = inboxThreadRef(task);
  const cwd = useThreadCwd(threadRef);
  const supportsAttachments = (useEnvironment(task.environmentId)?.serverConfig ?? null) !== null;
  const { request, question } = asked;
  const { requestId } = request;
  const draftKey = taskDraftKey(task);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFT);
  const { picked: value, label, words } = readForkTaskDraft(asked, stored);
  const files = useForkAnswerFiles(threadRef, requestId, [question.id]);
  const hasFiles = (files.counts[question.id] ?? 0) > 0;
  const answerable = !disabled;
  const isTooLong = words.trim().length > FORK_TASK_NOTE_LIMIT;
  const hasSaid = words.trim() !== "" || hasFiles;
  const canSubmit = answerable && (value !== null || hasSaid) && !files.blocked && !isTooLong;

  const submit = async () => {
    if (canSubmit && (await send(forkTaskAnswer))) onEnded();
  };

  const fill = (key: string, customAnswer: string) =>
    usePendingUserInputAnswers.setState((state) => ({
      [draftKey]: { ...state[draftKey], [key]: { ...state[draftKey]?.[key], customAnswer } },
    }));

  return {
    threadRef,
    cwd,
    supportsAttachments,
    request,
    shown: question,
    step: null,
    onStep: () => {},
    onNext: () => {},
    onReplyBox: true,
    /** The option that is picked, by its value, and what the card calls it. */
    value,
    picked: label === undefined ? [] : [label],
    words,
    answerable,
    fields: value === null ? [] : asked.fieldsOf(value),
    lastOutcome: asked.lastOutcome,
    draftId: files.keys[0]!,
    canSubmit,
    error,
    /** What becomes of the words and files, where that is not plain from the card. */
    sends: isTooLong
      ? gt`Too long to send. Up to ${{ limit: FORK_TASK_NOTE_LIMIT }} characters go with it.`
      : !hasSaid
        ? null
        : value === null
          ? gt`Goes to ${{ bot }}. The task stays open.`
          : words.trim()
            ? gt`Your words go out with ${{ choice: label ?? "" }}`
            : null,
    onPick: (_: unknown, _id: string, picked: string) => {
      pickOption(threadRef, requestId, question, picked);
      return false;
    },
    // Words go with the picked outcome. On a question the first of them replaces it.
    type: (text: string) => fill(question.id, text),
    valueOf: (key: string) => stored[key]?.customAnswer ?? "",
    fill,
    submit: () => void submit(),
  };
}
