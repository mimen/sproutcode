import {
  FORK_EXPLAIN_BETTER,
  FORK_NOT_WORTH_ASKING,
  type ForkGivenFeedback,
} from "@t3tools/contracts/forkFeedback";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import type { ForkInboxEntry, ForkInboxUpdateEntry } from "./forkInboxList.ts";
import type { ForkInboxQuestionItem } from "./forkInboxText.ts";

/**
 * Fork: more or less like this, for any item. It is said about being sent the item, so on a request
 * it answers nothing, and the item stays where it is.
 */

/** One press after "Less like this" that says what about. `value` is what agents read. */
export interface ForkFeedbackReason {
  readonly value: string;
  readonly label: string;
  /** Everything its bot sends, not only this kind. */
  readonly scope?: "bot";
}

export const forkRequestReasons = (m: M): readonly ForkFeedbackReason[] => [
  { value: FORK_NOT_WORTH_ASKING, label: m(msg("Not worth asking")) },
  { value: FORK_EXPLAIN_BETTER, label: m(msg("Explain it better")) },
];

export const forkUpdateReasons = (
  update: Pick<ForkInboxUpdateEntry, "kinds">,
  bot: string,
  m: M,
): readonly ForkFeedbackReason[] => [
  ...(update.kinds ?? []).map((kind) => ({ value: kind, label: kind })),
  { value: "Everything", label: m(msg`Everything from ${{ bot }}`), scope: "bot" },
];

/** Whether an open request takes it. Its server has to know how, and a password is no question. */
export const takesForkFeedback = (entry: Pick<ForkInboxEntry, "type" | "rates">) =>
  entry.rates === true && (entry.type === "question" || entry.type === "draft");

/** A password or a sign-in is no question, so there is nothing to ask more or less of. */
export const isForkAccessCard = ({ questions }: Pick<ForkInboxQuestionItem, "questions">) =>
  questions.length === 1 &&
  Boolean(questions[0]!.forkSignInInstanceId || questions[0]!.forkManualAuth);

/** What goes out. `scope` is only ever said of an update. */
export type ForkFeedbackInput = Omit<ForkGivenFeedback, "scope"> & {
  readonly scope?: "bot" | undefined;
};
