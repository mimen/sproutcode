import * as Schema from "effect/Schema";

import { IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";
import {
  ForkUpdateRating,
  ForkUpdateRowFields,
  forkRatedKind,
  type ForkUpdateVerdict,
} from "./forkUpdates.ts";

/**
 * Fork: what the user thought of an Inbox item, kept apart from the item and its bot's report. Only a
 * rating of an update says where later ones go. On a request it never answers or moves anything.
 */

/** Why the user wants less of a request. Agents read these words, so they are not translated. */
export const FORK_NOT_WORTH_ASKING = "Not worth asking";
export const FORK_EXPLAIN_BETTER = "Explain it better";
export const FORK_REQUEST_REASONS = [FORK_NOT_WORTH_ASKING, FORK_EXPLAIN_BETTER] as const;

export const FORK_FEEDBACK_WORDS_MAX = 1000;

/** What the user gave, as a client shows it. */
export const ForkGivenFeedback = Schema.Struct({
  rating: ForkUpdateRating,
  reason: Schema.optional(Schema.String),
  /** `bot`: everything its bot sends, not only this kind. Only on an update. */
  scope: Schema.optional(Schema.String),
  /** The user's own words. They are feedback and never an answer. */
  words: Schema.optional(Schema.String),
});
export type ForkGivenFeedback = typeof ForkGivenFeedback.Type;

/** One item's feedback, with all it takes to put a rated update back unread. */
export const ForkItemFeedback = Schema.Struct({
  ...ForkGivenFeedback.fields,
  /** The update's id, the bot's own id of a request, or the key of any other request or draft. */
  itemId: TrimmedNonEmptyString,
  botId: TrimmedNonEmptyString,
  /** `update`, `question`, `task` or `message`. */
  type: TrimmedNonEmptyString,
  title: TrimmedNonEmptyString,
  url: ForkUpdateRowFields.url,
  kinds: ForkUpdateRowFields.kinds,
  /** When the item itself is from. */
  at: IsoDateTime,
  ratedAt: IsoDateTime,
});
export type ForkItemFeedback = typeof ForkItemFeedback.Type;

/** What a rated update says of its kind. Without a kind there is nothing to match. */
export function forkFeedbackVerdict(feedback: ForkItemFeedback): ForkUpdateVerdict | undefined {
  const { botId, rating: verdict, ratedAt: at, reason } = feedback;
  if (feedback.type !== "update") return undefined;
  if (feedback.scope === "bot") return { botId, verdict, at };
  const kind = forkRatedKind(feedback, reason);
  return kind ? { botId, kind, verdict, at } : undefined;
}
