import { type ForkFoldedRule, foldedForkRules } from "@t3tools/shared/forkRuleLinks";

import type { TimelineEntry } from "../../session-logic";

/** Fork: the rules a fold hides and the replies left open do not name. */
export function forkFoldRules(
  fold: { readonly hiddenEntryIds: ReadonlySet<string>; readonly entryIds: ReadonlySet<string> },
  entries: ReadonlyMap<string, TimelineEntry>,
): { readonly forkRules?: ReadonlyArray<ForkFoldedRule> } {
  const replies = (ids: Iterable<string>) =>
    [...ids].flatMap((id) => {
      const entry = entries.get(id);
      return entry?.kind === "message" && entry.message.role === "assistant" ? [entry.message] : [];
    });
  const forkRules = foldedForkRules(
    replies(fold.hiddenEntryIds),
    replies([...fold.entryIds].filter((id) => !fold.hiddenEntryIds.has(id))),
  );
  return forkRules.length > 0 ? { forkRules } : {};
}
