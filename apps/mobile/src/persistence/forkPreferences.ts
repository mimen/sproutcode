import type {
  ForkInboxGroupBy,
  ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";
import type { ForkInboxPlace } from "@t3tools/client-runtime/state/fork-inbox-folders";
import { isForkInboxMessagePlace } from "@t3tools/client-runtime/state/fork-inbox-messages";

const GROUPS: readonly ForkInboxGroupBy[] = ["priority", "kind", "bot", "project", "none"];
const MESSAGES_BY = ["list", "turn", "topic"] as const;
const SORTS: readonly ForkInboxSort[] = ["due", "newest", "oldest"];

export interface ForkPreferences {
  /** fork: bots. Suggestions the user kept, and the ones they turned down. */
  readonly forkKeptBots?: readonly string[];
  readonly forkDismissedBots?: readonly string[];
  /** fork: scratch-machine. Where the last scratch thread was started. */
  readonly forkScratchEnvironmentId?: string;
  /** fork: agent-messages. Threads open without what agents send each other. */
  readonly forkJustMe?: boolean;
  /** fork: inbox. How the Inbox is arranged. What it is narrowed to goes with the app. */
  readonly forkInboxGroup?: ForkInboxGroupBy;
  readonly forkInboxSort?: ForkInboxSort;
  /** Messages by turn or topic, or `list` for the grouping above. */
  readonly forkInboxMessagesBy?: (typeof MESSAGES_BY)[number];
}

/** How a place is arranged. Messages have groupings of their own, which no other place has a use for. */
export function forkInboxOrder(saved: ForkPreferences, place: ForkInboxPlace) {
  const by = isForkInboxMessagePlace(place) ? saved.forkInboxMessagesBy : undefined;
  return {
    group: by && by !== "list" ? by : (saved.forkInboxGroup ?? "priority"),
    sort: saved.forkInboxSort ?? "due",
  };
}

/** What to save when the user picks a grouping in a place. */
export function forkInboxGroupedBy(next: ForkInboxGroupBy, place: ForkInboxPlace): ForkPreferences {
  if (next === "turn" || next === "topic") return { forkInboxMessagesBy: next };
  // Picked elsewhere, it is no choice about messages.
  return {
    forkInboxGroup: next,
    ...(isForkInboxMessagePlace(place) ? { forkInboxMessagesBy: "list" } : {}),
  };
}

const uniqueKeys = (keys: readonly unknown[]) => [
  ...new Set(keys.filter((key): key is string => typeof key === "string" && key.length > 0)),
];

/** The fork's settings out of a saved file, without any that hold something else. */
export function forkPreferences(parsed: ForkPreferences): ForkPreferences {
  const { forkKeptBots, forkDismissedBots, forkScratchEnvironmentId, forkJustMe } = parsed;
  const group = GROUPS.find((id) => id === parsed.forkInboxGroup);
  const messagesBy = MESSAGES_BY.find((id) => id === parsed.forkInboxMessagesBy);
  const sort = SORTS.find((id) => id === parsed.forkInboxSort);
  return {
    ...(Array.isArray(forkKeptBots) ? { forkKeptBots: uniqueKeys(forkKeptBots) } : {}),
    ...(Array.isArray(forkDismissedBots)
      ? { forkDismissedBots: uniqueKeys(forkDismissedBots) }
      : {}),
    ...(typeof forkScratchEnvironmentId === "string" ? { forkScratchEnvironmentId } : {}),
    ...(typeof forkJustMe === "boolean" ? { forkJustMe } : {}),
    ...(group ? { forkInboxGroup: group } : {}),
    ...(sort ? { forkInboxSort: sort } : {}),
    ...(messagesBy ? { forkInboxMessagesBy: messagesBy } : {}),
  };
}
