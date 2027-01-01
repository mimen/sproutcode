import { choiceWithWords, splitChoice } from "./forkAnswering.ts";
import {
  normalizeSelectedOptionValues,
  type PendingUserInputDraftAnswer,
} from "./pendingUserInput.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

/**
 * Fork: several questions answered one after the other on one card, the same on every client. Each
 * option of the first can bring questions of its own, which its bot planned. Nothing goes out before
 * the last one, and then everything does.
 */

type CardQuestion = ThreadPendingUserInput["questions"][number];

/** A question an option brings, as a bot gives it. */
export interface ForkFollowUp {
  readonly id: string;
  /** What it is called once it is answered. An old task has the whole question here. */
  readonly label: string;
  readonly question: string;
  readonly options?:
    | readonly { readonly label: string; readonly description?: string | undefined }[]
    | undefined;
}

export interface ForkGroupQuestion {
  /** Where its answer is kept. Two options can bring the same question and mean another. */
  readonly key: string;
  readonly id: string;
  /** Null for a first question without a name of its own, whose answer says enough. */
  readonly label: string | null;
  /** As the card draws it. */
  readonly card: CardQuestion;
}

export interface ForkQuestionGroup {
  readonly first: ForkGroupQuestion;
  /** What the picked option brings. A question it brings brings no more. */
  readonly followsOf: (picked: string) => readonly ForkGroupQuestion[];
}

/** Answers by the key of their question, as the card's draft is kept. */
export type ForkGroupDraft = Readonly<Record<string, PendingUserInputDraftAnswer>>;

/** A second press of the key that moved on must not answer, skip or send the next question. */
export const FORK_GROUP_SETTLE_MS = 500;

export const forkGroupFollowUp = (
  key: string,
  { id, label, question, options = [] }: ForkFollowUp,
): ForkGroupQuestion => ({
  key,
  id,
  label,
  card: {
    id: key,
    header: label,
    question,
    multiSelect: false,
    // An option without more to say repeats its label, which the card then draws once.
    options: options.map(({ label: option, description }) => ({
      label: option,
      description: description ?? option,
    })),
  },
});

const pickedOf = ({ key, card }: ForkGroupQuestion, draft: ForkGroupDraft): string | null =>
  normalizeSelectedOptionValues(card, draft[key]?.selectedOptionValues)[0] ?? null;

/** What a question is answered with, on one line or more. Empty when it is not. */
function answerOf(question: ForkGroupQuestion, draft: ForkGroupDraft): string {
  const value = pickedOf(question, draft);
  const option = question.card.options.find((one) => (one.value ?? one.label) === value);
  return choiceWithWords(option ? [option.label] : [], draft[question.key]?.customAnswer ?? "");
}

/** Every question that is asked now. Another pick on the first changes those after it. */
function askedIn(group: ForkQuestionGroup, draft: ForkGroupDraft): readonly ForkGroupQuestion[] {
  const picked = pickedOf(group.first, draft);
  return [group.first, ...(picked === null ? [] : group.followsOf(picked))];
}

/** The card as it is with the question `at` open, or the first when that is not asked any more. */
export function readForkGroup(group: ForkQuestionGroup, draft: ForkGroupDraft, at: string) {
  const asked = askedIn(group, draft);
  const index = Math.max(
    asked.findIndex(({ key }) => key === at),
    0,
  );
  return {
    open: asked[index]!,
    isFirst: index === 0,
    /** The answered ones, a line each, to go back to. */
    before: asked.slice(0, index).map((question) => ({
      key: question.key,
      label: question.label,
      /** Null for one that was skipped. */
      answer:
        (question.key === group.first.key
          ? (question.card.options.find(
              (option) => (option.value ?? option.label) === pickedOf(question, draft),
            )?.label ?? null)
          : answerOf(question, draft).replace(/\s+/g, " ")) || null,
    })),
    /** The names of those that follow. None before something is picked that brings them. */
    next: asked.slice(index + 1).flatMap(({ label }) => (label === null ? [] : [label])),
  };
}

/**
 * What Enter and the arrow do. The first question needs a pick, words or a file. Words alone go to
 * the bot at once, and no more is asked. Any question after it is skipped when it is empty.
 */
export function enterForkGroup(
  group: ForkQuestionGroup,
  draft: ForkGroupDraft,
  at: string,
  hasFiles: boolean,
): { readonly type: "next"; readonly to: string } | { readonly type: "send" } | null {
  const asked = askedIn(group, draft);
  const index = Math.max(
    asked.findIndex(({ key }) => key === at),
    0,
  );
  const next = asked[index + 1];
  if (next) return { type: "next", to: next.key };
  if (index === 0 && !hasFiles && !answerOf(group.first, draft)) return null;
  return { type: "send" };
}

/**
 * The question to open on a card that has answers from before, such as after an undo: the first one
 * that is still to answer, or else the last, from where one press sends it all again.
 */
export function startForkGroup(group: ForkQuestionGroup, draft: ForkGroupDraft): string {
  const asked = askedIn(group, draft);
  return (asked.find((question) => !answerOf(question, draft)) ?? asked.at(-1)!).key;
}

/** What goes out beside the first answer, by the question's id. Skipped ones are left out. */
export const forkGroupAnswers = (
  group: ForkQuestionGroup,
  draft: ForkGroupDraft,
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    askedIn(group, draft)
      .slice(1)
      .flatMap((question) => {
        const answer = answerOf(question, draft);
        return answer ? [[question.id, answer]] : [];
      }),
  );

/** What was sent, as it was on the card: an option is picked again, and words are typed again. */
export function forkGroupSent(
  questions: readonly ForkGroupQuestion[],
  answers: Readonly<Record<string, string>>,
): ForkGroupDraft {
  return Object.fromEntries(
    questions.flatMap(({ key, id, card }) => {
      const answer = answers[id];
      if (!answer) return [];
      const [first = "", ...words] = splitChoice(card, answer);
      const isPicked = card.options.some((option) => (option.value ?? option.label) === first);
      return [
        [
          key,
          isPicked
            ? { selectedOptionValues: [first], customAnswer: words.join("\n\n") }
            : { customAnswer: answer },
        ],
      ];
    }),
  );
}

/** What stays once words alone went to the bot: answers given for an option, should it be picked. */
export const forkGroupAfterWords = (
  { first }: ForkQuestionGroup,
  { [first.key]: _, ...rest }: ForkGroupDraft,
): ForkGroupDraft => rest;

/** The card after an undo. Anything still on it wins over what was sent. */
export const forkGroupUndone = (
  left: ForkGroupDraft | undefined,
  sent: ForkGroupDraft,
): ForkGroupDraft => ({ ...sent, ...left });
