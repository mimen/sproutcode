import { RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import {
  type ForkTask,
  type ForkTaskAction,
  forkTaskOutcomes,
  type ForkTaskQuestion,
} from "@t3tools/contracts/forkTasks";

import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
} from "./pendingUserInput.ts";
import { forkPaymentAnswers } from "./forkPaymentCard.ts";
import {
  forkGroupAnswers,
  forkGroupFollowUp,
  forkGroupSent,
  type ForkQuestionGroup,
} from "./forkQuestionGroup.ts";
import { forkTaskChecked } from "./forkTasks.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/**
 * Fork: a task as the question card answers it, the same on every client. Its draft is kept as a
 * question's is, by the request made here, with what is filled in under ids of its own.
 */

const TASK_REQUEST = "fork:task:";
export const isForkTaskRequest = (requestId: string) => requestId.startsWith(TASK_REQUEST);
export const forkTaskRequestId = (task: ForkTask["id"]) =>
  RuntimeRequestId.make(`${TASK_REQUEST}${task}`);
const QUESTION = "outcome";
/** Always offered, by the app. A value no outcome can have, whatever a bot calls its own. */
const HAND_BACK = "fork:hand-back";
const DROP = "fork:drop";

export const FORK_TASK_NOTE_LIMIT = 4000;

/** In the app's own language. */
export interface ForkTaskWords {
  /** For a task that was given without one. */
  readonly question: string;
  /** For a payment, whose card pays it by its own button. */
  readonly off: string;
  /** For a task that was given without outcomes. */
  readonly done: string;
  readonly handBack: string;
  readonly drop: string;
}
type Task = Pick<ForkTask, "id" | "createdAt" | "question" | "outcomes" | "questions" | "payment">;

export function forkTaskRequest(task: Task, words: ForkTaskWords) {
  const outcomes = task.payment ? forkPaymentAnswers(task) : forkTaskOutcomes(task, words.done);
  const question = task.payment ? words.off : (task.question ?? words.question);
  const request = {
    requestId: forkTaskRequestId(task.id),
    createdAt: task.createdAt,
    questions: [
      {
        id: QUESTION,
        header: question,
        question,
        multiSelect: false,
        forkFacts: { words: outcomes.flatMap(({ words, label }) => (words ? [label] : [])) },
        options: [
          // An option without more to say repeats its label, which the card then draws once.
          ...outcomes.map(({ label, description }) => ({
            label,
            description: description ?? label,
          })),
          // No bot can pay.
          ...(task.payment
            ? []
            : [{ value: HAND_BACK, label: words.handBack, description: words.handBack }]),
          { value: DROP, label: words.drop, description: words.drop },
        ],
      },
    ],
    responseMode: "message",
    responseCapability: "message",
    dismissible: false,
  } satisfies ThreadPendingUserInput;
  const card = request.questions[0]!;
  return {
    request,
    question: card,
    /** The same with the questions each outcome brings. */
    group: {
      first: { key: QUESTION, id: QUESTION, card },
      followsOf: (picked) => {
        const { questions = [] } = outcomes.find(({ label }) => label === picked) ?? {};
        return questions.map((asked) =>
          forkGroupFollowUp(forkTaskQuestionKey(picked, asked), asked),
        );
      },
    } satisfies ForkQuestionGroup,
    /** The option the app's own two stand below. A payment can have none. */
    lastOutcome: outcomes.at(-1)?.label,
  };
}
export type ForkTaskRequest = ReturnType<typeof forkTaskRequest>;

/** Where an answer is kept. Two outcomes can ask for the same thing and mean another. */
const forkTaskQuestionKey = (outcome: string, { id }: Pick<ForkTaskQuestion, "id">) =>
  `question:${JSON.stringify([outcome, id])}`;

type Draft = Readonly<Record<string, PendingUserInputDraftAnswer>>;

/** What the user has on the card. Only what belongs to the picked outcome counts. */
export function readForkTaskDraft({ question, group }: ForkTaskRequest, draft: Draft) {
  const [value = null] = normalizeSelectedOptionValues(
    question,
    draft[QUESTION]?.selectedOptionValues,
  );
  return {
    picked: value,
    label: question.options.find(
      (option) => ("value" in option ? option.value : option.label) === value,
    )?.label,
    words: draft[QUESTION]?.customAnswer ?? "",
    filled: forkGroupAnswers(group, draft),
  };
}

/** What Send does with it. Without a pick it goes to the bot and the task stays open. */
export function forkTaskAnswer(
  task: Task,
  { picked, filled }: Pick<ReturnType<typeof readForkTaskDraft>, "picked" | "filled">,
  said: { readonly words: string; readonly files: readonly ChatAttachment[] },
): ForkTaskAction | null {
  const note = said.words.trim();
  const sent = { ...(note ? { note } : {}), ...(said.files.length ? { files: said.files } : {}) };
  if (picked === null) return note || said.files.length ? { type: "reply", ...sent } : null;
  if (picked === DROP) return { type: "drop", ...sent };
  if (picked === HAND_BACK) return { type: "hand-back", ...sent };
  return {
    type: "done",
    // The one outcome of a task given without any is the app's own.
    ...(task.outcomes ? { outcome: picked } : {}),
    ...(Object.keys(filled).length ? { fields: filled } : {}),
    ...sent,
  };
}

/** What the circle in the list does, with what is on its card. Null when it has to be opened. */
export function forkTaskCardChecked(
  task: ForkTask,
  { filled }: Pick<ReturnType<typeof readForkTaskDraft>, "filled">,
  said: { readonly words: string; readonly files: readonly ChatAttachment[] },
): ForkTaskAction | null {
  const answers = Object.fromEntries(
    (task.questions ?? []).map((question, index) => [question, filled[`question-${index}`] ?? ""]),
  );
  const action = forkTaskChecked(task, { note: said.words, answers });
  return action?.type === "done" && said.files.length ? { ...action, files: said.files } : action;
}

/** The card as it was when a task that is open again was sent. Its files went to the bot. */
export function forkTaskSentDraft(task: Pick<ForkTask, "state" | "result"> & Task, done: string) {
  const { answers = [], fields = {}, note = "", outcome = done } = task.result ?? {};
  const picked = { done: outcome, "handed-back": HAND_BACK, dropped: DROP }[task.state as string];
  const filled = { ...fields, ...Object.fromEntries(answers.map((a, i) => [`question-${i}`, a])) };
  const { group } = forkTaskRequest(task, {
    question: "",
    off: "",
    done,
    handBack: "",
    drop: "",
  });
  return {
    ...forkGroupSent(group.followsOf(outcome), filled),
    [QUESTION]: { customAnswer: note, ...(picked ? { selectedOptionValues: [picked] } : {}) },
  } satisfies Draft;
}
