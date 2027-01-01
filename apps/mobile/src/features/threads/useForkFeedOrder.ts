import {
  hideForkRequests,
  placeForkFeed,
  type ThreadFeedEntry,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { use } from "react";
import { ForkQuestionsContext } from "../../state/fork-questions-context";

/** fork: inbox. The list's props, with the feed in the order things happened. */
export function useForkFeedOrder<Props extends { readonly feed: ReadonlyArray<ThreadFeedEntry> }>(
  props: Props,
): Props {
  const feed = placeForkFeed(props.feed, use(ForkQuestionsContext)?.pressed);
  return feed === props.feed ? props : { ...props, feed };
}

/** fork: inbox. The rows without what the composer shows whole. */
export function useForkShownRows<Row extends { readonly type: string }>(
  rows: ReadonlyArray<Row>,
): ReadonlyArray<Row> {
  return hideForkRequests(rows, use(ForkQuestionsContext)?.onComposerIds ?? "");
}
