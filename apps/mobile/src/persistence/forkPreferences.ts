import type {
  ForkInboxGroupBy,
  ForkInboxSort,
} from "@t3tools/client-runtime/state/fork-inbox-filter";

const GROUPS: readonly ForkInboxGroupBy[] = ["priority", "kind", "bot", "project", "none"];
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
}

const uniqueKeys = (keys: readonly unknown[]) => [
  ...new Set(keys.filter((key): key is string => typeof key === "string" && key.length > 0)),
];

/** The fork's settings out of a saved file, without any that hold something else. */
export function forkPreferences(parsed: ForkPreferences): ForkPreferences {
  const { forkKeptBots, forkDismissedBots, forkScratchEnvironmentId, forkJustMe } = parsed;
  const group = GROUPS.find((id) => id === parsed.forkInboxGroup);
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
  };
}
