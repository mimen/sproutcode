import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
  togglePendingUserInputOptionSelection,
} from "./pendingUserInput.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/** Fork: which of a thread's requests the composer has open. The phones still use `forkQuestionReply`. */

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
export const isSameQuestion = (a: Request, b: Request) =>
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

/**
 * Whether picking an option is the whole answer, so it can go out at once. Not beside words or files,
 * which may still be changing, and never for a pull request or a choice its agent marked, which need a
 * press of their own. One whose agent did not say waits too.
 */
export const sendsOnPick = (
  question: Request["questions"][number],
  draft: { readonly holdsWords: boolean; readonly onCard: boolean },
) =>
  !question.multiSelect &&
  question.forkFacts?.pullRequest === undefined &&
  question.forkFacts?.confirm === false &&
  !draft.holdsWords &&
  !draft.onCard;

const SHORT_CONTEXT = 160;

/** One plain paragraph that fits beside its question, so the chat need not print it. */
export function isShortContext(context: string | undefined): boolean {
  const text = context?.trim() ?? "";
  return (
    text.length <= SHORT_CONTEXT && !/[\n|`]|!\[|\]\(|https?:\/\/|^(?:[-*+>#]|\d+[.)])\s/.test(text)
  );
}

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
 * Sets the typed words. The first of them make it a reply, so they let go of a single choice. One
 * picked after that goes out with them. Several checked options are too much to lose to a key press.
 */
export function typeWords(
  question: ChoiceQuestion,
  draft: PendingUserInputDraftAnswer,
  words: string,
): PendingUserInputDraftAnswer {
  if (question.multiSelect || draft.customAnswer?.trim() || !words.trim())
    return { ...draft, customAnswer: words };
  const { selectedOptionValues: _, ...rest } = draft;
  return { ...rest, customAnswer: words };
}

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
