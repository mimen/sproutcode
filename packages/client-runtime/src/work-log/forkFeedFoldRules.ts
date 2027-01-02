import { type ForkFoldedRule, foldedForkRules } from "@t3tools/shared/forkRuleLinks";

import type { ThreadFeedEntry } from "./threadFeed.ts";

/** Fork: the rules a fold hides and the replies left open do not name. */
export function forkFeedFoldRules(
  entries: ReadonlyArray<ThreadFeedEntry>,
  hidden: ReadonlySet<string>,
): { readonly forkRules?: ReadonlyArray<ForkFoldedRule> } {
  const replies = (isHidden: boolean) =>
    entries.flatMap((entry) =>
      entry.type === "message" &&
      entry.message.role === "assistant" &&
      hidden.has(entry.id) === isHidden
        ? [entry.message]
        : [],
    );
  const forkRules = foldedForkRules(replies(true), replies(false));
  return forkRules.length > 0 ? { forkRules } : {};
}
