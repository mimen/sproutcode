import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isAnsweredOnCard } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts/orchestrationV2";

import { scopedThreadKey } from "../environment/scoped.ts";
import { recommendedOption } from "../work-log/forkQuestionPassages.ts";
import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "./pendingUserInput.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/** Fork: which of a thread's requests the composer has open, on web and on the phone. */

type Request = Pick<ThreadPendingUserInput, "requestId" | "questions">;

export interface Answering<R extends Request = ThreadPendingUserInput> {
  /** The request on the composer, by its key in the Inbox. Null is the chat. */
  readonly key: string | null;
  /** The exact version it was opened at, for a question. A draft or a secret has none. */
  readonly request: R | null;
  /** Folded to one line, with the composer back on the chat. */
  readonly isShelved: boolean;
  /** Every open key as last seen, so what follows one that just left is still known. */
  readonly order: readonly string[];
}

export const NOT_ANSWERING: Answering<never> = {
  key: null,
  request: null,
  isShelved: false,
  order: [],
};

export interface AnsweringItem<R extends Request = ThreadPendingUserInput> {
  readonly key: string;
  readonly request: R | null;
  /** Its answer is given on the composer, not on a card of its own. */
  readonly onComposer: boolean;
}

/** A revision replaces the question's id, and an answer is keyed by it. */
const isSameQuestion = (a: Request, b: Request) =>
  a.requestId === b.requestId && a.questions[0]?.id === b.questions[0]?.id;

export const openAnswering = <R extends Request>(
  state: Answering<R>,
  item: Pick<AnsweringItem<R>, "key" | "request">,
): Answering<R> => ({ ...state, key: item.key, request: item.request, isShelved: false });

export const closeAnswering = <R extends Request>(state: Answering<R>): Answering<R> => ({
  ...state,
  key: null,
  request: null,
  isShelved: false,
});

/** The one before or after, around the ends. */
export function stepAnswering<R extends Request>(
  state: Answering<R>,
  items: readonly AnsweringItem<R>[],
  by: 1 | -1,
): AnsweringItem<R> | null {
  if (items.length === 0) return null;
  const at = items.findIndex(({ key }) => key === state.key);
  return items[(at < 0 ? 0 : at + by + items.length) % items.length]!;
}

/**
 * Follows the server. What the user dealt with gives way to the next one the composer can answer.
 * Words typed for a version that changed or closed stay with it until the user does something.
 */
export function followAnswering<R extends Request>(
  state: Answering<R>,
  input: {
    readonly items: readonly AnsweringItem<R>[];
    /** The user answered it, wrote about it or dismissed it. */
    readonly isDone: (key: string) => boolean;
    readonly holdsWords: boolean;
  },
): Answering<R> {
  const { items } = input;
  const order = items.map(({ key }) => key);
  const kept = {
    ...state,
    order:
      order.length === state.order.length && order.every((key, at) => key === state.order[at])
        ? state.order
        : order,
  };
  const { key, request } = state;
  if (key === null) return kept.order === state.order ? state : kept;
  const item = items.find((one) => one.key === key);
  if (item) {
    const isChanged = request !== null && item.request !== null && item.request !== request;
    if (isChanged && (isSameQuestion(item.request!, request!) || !input.holdsWords))
      return { ...kept, request: item.request };
    return kept.order === state.order ? state : kept;
  }
  if (!input.isDone(key)) {
    if (request && input.holdsWords) return state;
    return closeAnswering(kept);
  }
  const at = state.order.indexOf(key);
  for (const next of [...state.order.slice(at + 1), ...state.order.slice(0, Math.max(at, 0))]) {
    const open = items.find((one) => one.key === next && one.onComposer);
    if (open) return openAnswering(kept, open);
  }
  return closeAnswering(kept);
}

/** Why what is typed for the open request can no longer be sent as it is. Null while it can. */
export type AnsweringConflict = "revised" | "answered" | "closed";

export function answeringConflict<R extends Request>(
  request: R | null,
  input: {
    /** The same request as the server has it now, if it is still open. */
    readonly live: R | null | undefined;
    readonly isDone: boolean;
    /** The server has an answer to it. */
    readonly isResolved: boolean;
  },
): AnsweringConflict | null {
  if (!request || input.isDone) return null;
  if (!input.live) return input.isResolved ? "answered" : "closed";
  return isSameQuestion(input.live, request) ? null : "revised";
}

/** Far more than are ever open at once, so only ones that are long over are forgotten. */
const CLOSED_LIMIT = 300;

/** Names what the user closed. Other words in the question or on its options make it another one. */
export const answeringId = (threadRef: ScopedThreadRef, request: Request) => {
  const { question, options } = request.questions[0]!;
  return JSON.stringify([
    scopedThreadKey(threadRef),
    request.requestId,
    question,
    ...options.map(({ label }) => label),
  ]);
};

/**
 * What the user puts away with the card: the open one and all it can step to, or the next one would
 * come up in its place as soon as they are back. One that has a card of its own in the chat never
 * opens here by itself.
 */
export const putAwayIds = <R extends Request>(
  threadRef: ScopedThreadRef,
  open: R | null,
  stepsTo: readonly R[],
): readonly string[] => [
  ...new Set(
    [...(open ? [open] : []), ...stepsTo].flatMap((request) =>
      isAnsweredOnCard(request.questions[0]!) ? [] : [answeringId(threadRef, request)],
    ),
  ),
];

/** The closed ones with one more, to be kept on the device. The same list when it was in it. */
export const withClosedAnswering = (closed: readonly string[], id: string): readonly string[] =>
  closed.includes(id) ? closed : [...closed, id].slice(-CLOSED_LIMIT);

interface Due<Item> {
  readonly item: Item;
  /** Names it at what makes it due, so that each is opened or passed over once. */
  readonly id: string;
}

/**
 * What may open by itself now, the first to open first: what came back to the user, then a question
 * that is still open once its agent is done. It stays closed once the user closed it.
 */
export function dueToOpen<Item>(input: {
  /** An agent's answer, or words or an answer of the user that did not go out. */
  readonly news: readonly Due<Item>[];
  /** The thread's own open questions, by `answeringId`. */
  readonly asks: readonly Due<Item>[];
  /** The turn that ended last. Null while the agent works. */
  readonly endedTurn: string | null;
  /** The user just came to the thread. */
  readonly isReturn: boolean;
  readonly isClosed: (id: string) => boolean;
  /** It was due before, and opened then or was passed over while the user was busy. */
  readonly isWeighed: (id: string) => boolean;
}): readonly Due<Item>[] {
  const { endedTurn } = input;
  const asks =
    input.isReturn || endedTurn !== null
      ? input.asks.flatMap(({ item, id }) =>
          input.isClosed(id) ? [] : [{ item, id: `${endedTurn}\n${id}` }],
        )
      : [];
  return [...input.news, ...asks].filter(({ id }) => !input.isWeighed(id));
}

type Asked = ThreadPendingUserInput["questions"][number];

/**
 * Whether a choice goes out with the words typed beside it. One that ships approves only as it
 * stands, so it never does: where such an option is still among the answers, words go alone.
 */
export const sendsChoice = ({ forkFacts, options }: Asked) => {
  if (forkFacts?.pullRequest === undefined) return true;
  const { ships = [] } = forkFacts.pullRequest;
  return ships.length > 0 && !options.some(({ label }) => ships.includes(label));
};

/** What is picked, as the reply box shows it beside the words that go out with it. */
export const pickedTags = (question: Asked, picked: readonly string[]) =>
  sendsChoice(question)
    ? question.options.flatMap((option) => {
        const value = option.value ?? option.label;
        return picked.includes(value) ? [{ value, label: recommendedOption(option).label }] : [];
      })
    : [];

/** Whether something picked says little by itself, such as "Something's off". */
export const asksWords = ({ forkFacts }: Asked, picked: readonly string[]) =>
  picked.some((value) => forkFacts?.words?.includes(value) === true);

/** The same, and there is nothing beside it yet. Then it does not go out. */
export const lacksWords = (
  question: Asked,
  given: {
    readonly picked: readonly string[];
    readonly words: string;
    readonly hasFiles: boolean;
  },
) => asksWords(question, given.picked) && !given.words.trim() && !given.hasFiles;

type ChoiceQuestion = Parameters<typeof togglePendingUserInputOptionSelection>[0];

/** Picks an option, or lets go of it when it was picked. Words already typed stay beside it. */
export function pickChoice(
  question: ChoiceQuestion,
  { customAnswer, selectedOptionValues, ...draft }: PendingUserInputDraftAnswer,
  value: string,
): PendingUserInputDraftAnswer {
  const before = normalizeSelectedOptionValues(question, selectedOptionValues);
  const { selectedOptionValues: after = [] } = togglePendingUserInputOptionSelection(
    question,
    { selectedOptionValues: before },
    value,
  );
  const isRepeat = !question.multiSelect && after[0] === before[0];
  return {
    ...draft,
    ...(customAnswer === undefined ? {} : { customAnswer }),
    ...(isRepeat || after.length === 0 ? {} : { selectedOptionValues: after }),
  };
}

/**
 * What of a draft to show as picked. A choice stays picked beside the words it goes out with, where
 * a provider's form lets the words take its place.
 */
export const shownChoice = (
  question: ThreadPendingUserInput["questions"][number],
  draft: PendingUserInputDraftAnswer | undefined,
): PendingUserInputDraftAnswer | undefined =>
  sendsChoice(question)
    ? { selectedOptionValues: normalizeSelectedOptionValues(question, draft?.selectedOptionValues) }
    : draft;

/** The draft without the single choice, when `value` is what it holds, or null for a new pick. */
export function letGoOfChoice(
  question: ChoiceQuestion,
  draft: PendingUserInputDraftAnswer | undefined,
  value: string,
): PendingUserInputDraftAnswer | null {
  const [picked] = normalizeSelectedOptionValues(question, draft?.selectedOptionValues);
  return !question.multiSelect && draft && picked === value
    ? pickChoice(question, draft, value)
    : null;
}

/**
 * Sets the typed words, beside what is picked. Only in a provider's own form do they take its place,
 * since there the provider decides what it accepts.
 */
export const typeWords = (
  requestId: string,
  question: ChoiceQuestion,
  draft: PendingUserInputDraftAnswer | undefined,
  words: string,
): PendingUserInputDraftAnswer =>
  requestId.startsWith("fork:") && question.allowCustomAnswer !== false
    ? { ...draft, customAnswer: words }
    : setPendingUserInputCustomAnswer(question, draft, words);

/** What goes out for a choice and the words typed beside it. */
export const choiceWithWords = (picked: readonly string[], words: string) =>
  [picked.join(", "), words.trim()].filter(Boolean).join("\n\n");

/** The other way round: what was picked, then the words. All of it is words when nothing was picked. */
export function splitChoice(
  question:
    | {
        readonly options: readonly {
          readonly label: string;
          readonly value?: string | undefined;
        }[];
        readonly multiSelect?: boolean | undefined;
      }
    | undefined,
  answer: string,
): readonly string[] {
  const [first = "", ...rest] = answer.split("\n\n");
  const values = question?.options.map((option) => option.value ?? option.label) ?? [];
  const picked = question?.multiSelect && !values.includes(first) ? first.split(", ") : [first];
  if (!picked.every((value) => values.includes(value))) return [answer];
  return rest.length > 0 ? [...picked, rest.join("\n\n")] : picked;
}

/** What the user said, on one line, with a picked option by its name. */
export const forkAnswerOutcome = (
  question: ThreadPendingUserInput["questions"][number] | OrchestrationV2UserInputQuestion,
  answer: string,
): string =>
  splitChoice(question, answer)
    .map((said) => {
      const option = question.options.find(({ label, value }) => (value ?? label) === said);
      return option ? recommendedOption(option).label : said;
    })
    .join(", ")
    .replace(/\s+/g, " ")
    .trim();
