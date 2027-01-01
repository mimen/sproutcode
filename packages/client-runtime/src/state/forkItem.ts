import type { ThreadPendingUserInput } from "./threadRequests.ts";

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
