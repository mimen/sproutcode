import {
  hideForkRequests,
  placeForkFeed,
  type ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { use } from "react";
import { ForkQuestionsContext } from "../../state/fork-questions-context";

/** fork: inbox. The feed in the order things happened, with an answer at its press. */
export function useForkFeedOrder(feed: ReadonlyArray<ThreadFeedEntry>) {
  return placeForkFeed(feed, use(ForkQuestionsContext)?.pressed);
}

/** fork: inbox. The rows without what the composer shows whole. */
export function useForkShownRows<Row extends { readonly type: string }>(
  rows: ReadonlyArray<Row>,
): ReadonlyArray<Row> {
  return hideForkRequests(rows, use(ForkQuestionsContext)?.onComposerIds ?? "");
}
