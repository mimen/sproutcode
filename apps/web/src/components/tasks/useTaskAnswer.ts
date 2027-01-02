import {
  FORK_TASK_NOTE_LIMIT,
  forkTaskAnswer,
  forkTaskCardChecked,
  forkTaskRequest,
  readForkTaskDraft,
} from "@t3tools/client-runtime/state/fork-task-answer";
import { forkItemLead } from "@t3tools/client-runtime/state/fork-item";
import type { ForkTaskAction } from "@t3tools/contracts/forkTasks";
import {
  forkTaskChecked,
  type ForkTaskEntry,
  forkTaskKey,
} from "@t3tools/client-runtime/state/fork-tasks";
import { asksWords, pickedTags } from "@t3tools/client-runtime/state/fork-answering";
import { forkGroupAfterWords } from "@t3tools/client-runtime/state/fork-question-group";
import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { usePendingUserInputAnswers } from "../../questionAttachments";
import { useEnvironment } from "../../state/environments";
import { inboxThreadRef } from "../../state/forkInbox";
import { DONE, isForkTaskBack, taskDraftKey, UNDO_MS, useForkTaskAct } from "../../state/forkTasks";
import { readForkAnswerFiles, useForkAnswerFiles } from "../chat/forkAnswerFiles";
import { pickOption } from "../chat/forkQuestionDrafts";
import { isInboxSettling, spendInboxClicks } from "../inbox/inboxClicks";
import { useQuestionGroup } from "../inbox/QuestionGroup";
import { useThreadCwd } from "../inbox/useThreadCwd";

/** As the server takes an answer to one of its questions. */
const ANSWER_LIMIT = 2000;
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
    off: gt`If something’s off`,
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
    if (action.type === "reply")
      usePendingUserInputAnswers.setState({
        [draftKey]: forkGroupAfterWords(asked.group, stored),
      });
    // Undo opens the task again with all of this still on it.
    setTimeout(() => {
      if (isForkTaskBack(forkTaskKey(task))) return;
      files.clear();
      if (action.type !== "reply") forgetDraft(draftKey);
    }, UNDO_MS);
    return true;
  };
  return { asked, act, send, error: unsent ?? error, disabled: disabled || isSending };
}

/** What the button of a task's own card does, beside the answers under it. */
export function useTaskAction(task: ForkTaskEntry, bot: string, onEnded: () => void) {
  const { asked, act, error, disabled } = useTaskSend(task, bot);
  const draftKey = taskDraftKey(task);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFT);
  const { picked, words, filled } = readForkTaskDraft(asked, stored);
  const files = useForkAnswerFiles(inboxThreadRef(task), asked.request.requestId, [
    asked.question.id,
  ]);
  const lead = forkItemLead({
    isPicked: picked !== null,
    holdsUnsent:
      words.trim() !== "" ||
      Object.keys(filled).length > 0 ||
      (files.counts[asked.question.id] ?? 0) > 0,
  });
  return {
    lead,
    error,
    disabled,
    press(action: ForkTaskAction) {
      if (disabled || lead === "off" || isInboxSettling(window)) return;
      void act(action).then((isSent) => {
        if (!isSent) return;
        // The next task opens under the pointer, and a second press would pay it too.
        spendInboxClicks(window, true);
        onEnded();
      });
    },
  };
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
  const { picked: value } = readForkTaskDraft(asked, stored);
  const files = useForkAnswerFiles(threadRef, requestId, [question.id]);
  const hasFiles = (files.counts[question.id] ?? 0) > 0;
  const answerable = !disabled;
  const group = useQuestionGroup({
    group: asked.group,
    draft: stored,
    hasFiles,
    limits: { first: FORK_TASK_NOTE_LIMIT, after: ANSWER_LIMIT },
    onSend: () => {
      if (answerable && !files.blocked)
        void send(forkTaskAnswer).then((isSent) => isSent && onEnded());
    },
  });
  const { open, isFirst, words, over } = group;
  const { card } = open;
  const hasOptions = card.options.length > 0;
  const pickedValues = normalizeSelectedOptionValues(card, stored[open.key]?.selectedOptionValues);

  return {
    threadRef,
    cwd,
    supportsAttachments,
    request,
    shown: card,
    step: null,
    onStep: () => {},
    onNext: () => {},
    onReplyBox: true,
    place: group.place,
    isFirst,
    /** What the open question is picked as, as the card calls it. */
    picked: pickedValues.flatMap(
      (value) =>
        card.options.find((option) => (option.value ?? option.label) === value)?.label ?? [],
    ),
    words,
    pick: {
      tags: pickedTags(card, pickedValues),
      asks: asksWords(card, pickedValues),
      onClear: (picked: string) => pickOption(threadRef, requestId, card, picked),
    },
    answerable,
    lastOutcome: asked.lastOutcome,
    draftId: files.keys[0]!,
    placeholder: isFirst ? undefined : hasOptions ? gt`Or type your answer` : gt`Type your answer`,
    canSubmit: answerable && group.canEnter && (group.hasNext || !files.blocked),
    focusesBox: group.focusesBox,
    box: { slot: open.key, hasNext: group.hasNext, onStep: group.step },
    error,
    /** What becomes of the words and files, where that is not plain from the card. */
    sends:
      over !== null
        ? gt`Too long to send. Up to ${{ limit: over }} characters go with it.`
        : !isFirst
          ? null
          : value === null
            ? words.trim() || hasFiles
              ? gt`Goes to ${{ bot }}. The task stays open.`
              : null
            : null,
    onPick: (_: unknown, _id: string, picked: string) => {
      pickOption(threadRef, requestId, card, picked);
      return false;
    },
    // Words go with what is picked. On a request the first of them replace it.
    type: (customAnswer: string) =>
      usePendingUserInputAnswers.setState((state) => ({
        [draftKey]: {
          ...state[draftKey],
          [open.key]: { ...state[draftKey]?.[open.key], customAnswer },
        },
      })),
    submit: group.enter,
  };
}
