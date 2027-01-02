import {
  forkRatedKind,
  forkUpdateKey,
  type ForkUpdateVerdict,
} from "@t3tools/contracts/forkUpdates";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";

import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHeld,
  forkInboxSection,
  type ForkInboxUpdateEntry,
} from "./forkInboxList.ts";

/**
 * Fork: where updates go. Bots say what happened and T3 decides who sees it when, from what the user
 * said of earlier ones, so no bot can place itself.
 */

/** The most updates in front of the user, beside those that belong to an open request. */
const FORK_GOOD_TO_KNOW_MAX = 5;
/** Older news waits in Quiet, so what is in front of the user comes to an end. */
const FRESH_MS = 3 * 24 * 60 * 60_000;

/** An update as the reads and actions of an Inbox item take it. */
export const forkInboxUpdateItem = (update: ForkInboxUpdateEntry) => ({
  environmentId: update.environmentId,
  threadId: update.threadId,
  key: forkUpdateKey(update),
  type: "update",
  title: update.text,
  talk: update.talk,
});
/** What the user's unsent words about it are filed under. */
export const forkInboxUpdateTalkId = (update: ForkInboxUpdateEntry) =>
  forkInboxEntryId(forkInboxUpdateItem(update));

/**
 * The updates with the one on screen still marked as answered. Opening it tells the server that the
 * answer was read, and it would leave from under the reader. It moves once something else is open.
 */
export const holdForkUpdateNews = (
  updates: readonly ForkInboxUpdateEntry[],
  open: ForkInboxUpdateEntry | null,
): readonly ForkInboxUpdateEntry[] => {
  const talk = open?.talk;
  if (!talk?.news) return updates;
  const id = forkInboxUpdateTalkId(open!);
  return updates.map((update) =>
    forkInboxUpdateTalkId(update) === id && !update.talk?.waitingSince && !update.talk?.news
      ? { ...update, talk }
      : update,
  );
};

const CHOICES = ["gotIt", "lower", "less", "more"] as const;
export type ForkUpdateChoice = (typeof CHOICES)[number];

/** What to do with an update besides asking about it. More or less of a review means nothing. */
export const forkUpdateChoices = (
  update: Pick<ForkInboxUpdateEntry, "review">,
): readonly ForkUpdateChoice[] => (update.review ? CHOICES.slice(0, 2) : CHOICES);

type Standing = "quiet" | "more" | "plain";

/** The last word on each kind counts. Less of a kind goes for every bot, lower priority for one. */
function forkUpdateStanding(
  update: Pick<ForkInboxUpdateEntry, "botId" | "kinds" | "lowered">,
  verdicts: readonly ForkUpdateVerdict[],
): Standing {
  if (update.lowered) return "quiet";
  const last = new Map<string, ForkUpdateVerdict>();
  const kinds = new Set(update.kinds?.map((kind) => kind.toLowerCase()));
  for (const verdict of verdicts) {
    const kind = verdict.kind?.toLowerCase();
    if (verdict.botId !== update.botId && (kind === undefined || verdict.verdict === "lower"))
      continue;
    if (kind !== undefined && !kinds.has(kind)) continue;
    const known = last.get(kind ?? "");
    if (!known || known.at < verdict.at) last.set(kind ?? "", verdict);
  }
  const said = Array.from(last.values(), ({ verdict }) => verdict);
  if (said.includes("less") || said.includes("lower")) return "quiet";
  return said.includes("more") ? "more" : "plain";
}

export interface ForkInboxRequestLine<T extends ForkInboxEntry> {
  readonly entry: T;
  /** Updates about the same thing, newest first. They sit beside it. */
  readonly updates: readonly ForkInboxUpdateEntry[];
}

const newestFirst = (left: ForkInboxUpdateEntry, right: ForkInboxUpdateEntry) =>
  right.at.localeCompare(left.at) || left.id.localeCompare(right.id);

/** Whether its bot has the user's words about it, or is about to. Such an update is not to read now. */
export const isForkUpdateWithBot = (
  update: ForkInboxUpdateEntry,
  held: ForkInboxHeld | undefined,
): boolean =>
  Boolean(update.talk?.waitingSince || held?.sending.has(forkInboxUpdateTalkId(update)));

/**
 * The Inbox as one stream: requests due today, up to five updates worth knowing, later requests, and
 * the quiet rest. `open` comes ordered and stays so. Only requests count as open.
 */
export function placeForkInbox<T extends ForkInboxEntry>(
  inbox: {
    readonly open: readonly T[];
    readonly updates: readonly ForkInboxUpdateEntry[];
    readonly verdicts?: readonly ForkUpdateVerdict[] | undefined;
  },
  nowMs: number,
  held?: ForkInboxHeld,
) {
  const verdicts = inbox.verdicts ?? [];
  const beside = new Map<T, ForkInboxUpdateEntry[]>();
  const answered: ForkInboxUpdateEntry[] = [];
  const reviews: ForkInboxUpdateEntry[] = [];
  const more: ForkInboxUpdateEntry[] = [];
  const plain: ForkInboxUpdateEntry[] = [];
  const quiet: ForkInboxUpdateEntry[] = [];
  const waiting: ForkInboxUpdateEntry[] = [];
  for (const update of [...inbox.updates].sort(newestFirst)) {
    if (isForkUpdateWithBot(update, held)) {
      waiting.push(update);
      continue;
    }
    if (update.talk?.news) {
      answered.push(update);
      continue;
    }
    const { request } = update;
    // One that closed or never was finds nothing, and the update is an ordinary one.
    const asked =
      request === undefined
        ? undefined
        : inbox.open.find(
            (entry) =>
              entry.threadId === update.threadId &&
              entry.environmentId === update.environmentId &&
              (entry.itemId === request || entry.key === request),
          );
    if (asked) {
      beside.set(asked, [...(beside.get(asked) ?? []), update]);
      continue;
    }
    // Work the user has not seen stays in front until they say so, however old it gets.
    if (update.review) {
      (update.lowered ? quiet : reviews).push(update);
      continue;
    }
    const standing = forkUpdateStanding(update, verdicts);
    if (standing === "quiet" || nowMs - Date.parse(update.at) > FRESH_MS) quiet.push(update);
    else (standing === "more" ? more : plain).push(update);
  }
  const line = (entry: T): ForkInboxRequestLine<T> => ({
    entry,
    updates: beside.get(entry) ?? [],
  });
  const isToday = (entry: T) => forkInboxSection(entry, nowMs) === "today";
  // An answer the user asked for is never the one that has to wait.
  const front = [...reviews, ...more, ...plain];
  const room = Math.max(0, FORK_GOOD_TO_KNOW_MAX - answered.length);
  return {
    today: inbox.open.filter(isToday).map(line),
    goodToKnow: [...answered, ...front.slice(0, room)],
    later: inbox.open.filter((entry) => !isToday(entry)).map(line),
    quiet: [...front.slice(room), ...quiet].sort(newestFirst),
    /** With their bot, beside the requests that are. */
    waiting,
  };
}
export type ForkInboxPlaced<T extends ForkInboxEntry = ForkInboxEntry> = ReturnType<
  typeof placeForkInbox<T>
>;

/** What a choice did, in the one line that says so. */
export function forkUpdateOutcome(
  choice: "lower" | "less" | "more",
  update: Pick<ForkInboxUpdateEntry, "kinds" | "review">,
  options: {
    readonly m: M;
    readonly reason?: string | undefined;
    /** Set when it is about everything this bot sends. */
    readonly bot?: string | undefined;
  },
): string {
  const { m, bot } = options;
  // A review comes back in front whatever was said of its kind.
  const kind = update.review ? undefined : forkRatedKind(update, options.reason);
  switch (choice) {
    case "lower":
      return kind
        ? m(msg`This and later updates about ${{ kind }} wait in Quiet`)
        : m(msg("This waits in Quiet"));
    case "less":
      if (bot !== undefined) return m(msg`Later updates from ${{ bot }} go to Quiet`);
      return kind
        ? m(msg`Later updates about ${{ kind }} go to Quiet`)
        : m(msg("Bots will send fewer like this"));
    case "more":
      return kind
        ? m(msg`Updates about ${{ kind }} come first`)
        : m(msg("Bots will send more like this"));
  }
}
