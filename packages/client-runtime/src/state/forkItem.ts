import { forkInboxLabel, type ThreadPendingUserInput } from "./threadRequests.ts";

/**
 * Fork: an open item has one action at most, and answers beside it. An answer is words to the bot. The
 * action does the thing itself, by its own button, to exactly what is on screen.
 */

type Question = ThreadPendingUserInput["questions"][number];

/**
 * How the action's button stands. `filled`: it is the next thing to press. `quiet`: the reply box is,
 * since an answer is picked. `off`: words or files wait in the box, and would be left behind.
 */
export type ForkItemLead = "filled" | "quiet" | "off";

export const forkItemLead = (box: {
  readonly isPicked: boolean;
  /** Words or files that were not sent, for any question of the item and not only the one shown. */
  readonly holdsUnsent: boolean;
}): ForkItemLead => (box.holdsUnsent ? "off" : box.isPicked ? "quiet" : "filled");

/**
 * The ways to ship a question offers, apart from its answers. The first is its button. A pick from
 * before they stood apart is then no option of the question any more, and never goes out by itself.
 */
export function splitForkShips(question: Question): {
  readonly ships: readonly Question["options"][number][];
  readonly question: Question;
} {
  const labels = question.forkFacts?.pullRequest?.ships ?? [];
  const ships = question.options.filter(({ label }) => labels.includes(label));
  return ships.length === 0
    ? { ships, question }
    : {
        ships,
        question: {
          ...question,
          options: question.options.filter((option) => !ships.includes(option)),
        },
      };
}

/** A request as its answers show it, where the card has the button that ships. */
export function withoutForkShips<Request extends Pick<ThreadPendingUserInput, "questions">>(
  request: Request,
): Request {
  const split = request.questions.map(splitForkShips);
  return split.some(({ ships }) => ships.length > 0)
    ? { ...request, questions: split.map(({ question }) => question) }
    : request;
}

/** Times to offer have their own button. Checking none of them is no answer, as it is elsewhere. */
export function withForkTimes<Request extends Pick<ThreadPendingUserInput, "questions">>(
  request: Request,
): Request {
  const isTimes = ({ forkFacts, multiSelect }: Request["questions"][number]) =>
    forkFacts?.category === "date" && multiSelect;
  return request.questions.some(isTimes)
    ? {
        ...request,
        questions: request.questions.map((one) =>
          isTimes(one) ? { ...one, required: true } : one,
        ),
      }
    : request;
}

/**
 * What still has its own card in the chat: a task, and on the phone for now an invite and times to
 * offer. Any other request is on the composer.
 */
export const staysOnCard = ({ forkTask, forkPreparedAction, forkFacts, multiSelect }: Question) =>
  (forkTask === true && forkPreparedAction === undefined) ||
  (forkFacts?.category === "date" && (forkFacts.accepts !== undefined || multiSelect));

/** A sign-in or a command prepared for one. */
export const asksForAccess = (question: Question | null | undefined) =>
  question?.forkSignInInstanceId !== undefined || question?.forkPreparedAction !== undefined;

/** Words that only ask to ship, whatever the change is. */
const SHIP_WORDS = new Set(
  "a and as can change i in is it land me merge now ok okay pr pull ready release request shall ship should the this to we".split(
    " ",
  ),
);
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Whether the question of a card with a Ship button only says again what the title, the card and the
 * button say. One word more, such as a day or "without", and it stays. So does any other language.
 */
export function forkShipRepeats(question: Question, title: string): boolean {
  const pullRequest = question.forkFacts?.pullRequest;
  if (!pullRequest) return false;
  const known = wordsOf([title, pullRequest.number, ...(pullRequest.ships ?? [])].join(" "));
  return wordsOf(question.question).every(
    (word) =>
      SHIP_WORDS.has(word) ||
      known.some((one) => one === word || one === `${word}s` || `${one}s` === word),
  );
}

/**
 * What a bot calls its question beside the title. Of a pull request that is "Ship it", which only
 * repeats the button, so there it is empty and the folder's name stands in its place.
 */
export const forkItemTopic = (request: ThreadPendingUserInput): string =>
  request.questions[0]?.forkFacts?.pullRequest ? "" : (forkInboxLabel(request) ?? "");
