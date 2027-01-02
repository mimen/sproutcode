import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkItemFeedback } from "@t3tools/contracts/forkFeedback";
import { ForkUpdateRating } from "@t3tools/contracts/forkUpdates";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import {
  readRecentFeedback,
  saveForkItemFeedback,
  takeForkRatings,
} from "../orchestration-v2/forkItemFeedbackTable.ts";

/** What the user thought of an item, as an agent reads it before it writes one of its own. */
export const FeedbackForAgents = Schema.Struct({
  on: Schema.String,
  text: Schema.String,
  bot: Schema.String,
  rating: ForkUpdateRating,
  reason: Schema.optional(Schema.String),
  words: Schema.optional(Schema.String),
  ratedAt: Schema.String,
});

/** fork: item-feedback. The latest feedback on any agent's items, and what moves in with a bot. */
export class ForkFeedback extends Context.Reference<{
  readonly recent: Effect.Effect<ReadonlyArray<typeof FeedbackForAgents.Type>>;
  readonly receive: (
    threadId: ThreadId,
    feedback: readonly ForkItemFeedback[] | undefined,
  ) => Effect.Effect<void>;
}>("t3/mcp/ForkFeedback", {
  defaultValue: () => ({ recent: Effect.succeed([]), receive: () => Effect.void }),
}) {}

export const layer = Layer.effect(
  ForkFeedback,
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    return ForkFeedback.of({
      recent: readRecentFeedback(sql).pipe(
        Effect.map((given) =>
          given.map(({ type, title, botId, rating, reason, words, ratedAt }) => ({
            on: type,
            text: title,
            bot: botId,
            rating,
            ...(reason ? { reason } : {}),
            ...(words ? { words } : {}),
            ratedAt,
          })),
        ),
        Effect.catchCause((cause) =>
          Effect.logWarning("inbox: feedback read failed", { cause }).pipe(Effect.as([])),
        ),
      ),
      receive: Effect.fn("ForkFeedback.receive")(
        function* (threadId, feedback) {
          for (const given of feedback ?? []) yield* saveForkItemFeedback(sql, threadId, given);
          // From a machine on an older build they came in the report alone.
          if (!feedback) yield* takeForkRatings(sql);
        },
        (effect, threadId) =>
          effect.pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("inbox: feedback did not move in", { threadId, cause }),
            ),
          ),
      ),
    });
  }),
);
