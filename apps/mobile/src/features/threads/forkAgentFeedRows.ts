// fork: agent-messages. The feed's rows with what agents send each other, for one filter.
import {
  type ForkAgentFilter,
  type ForkAgentMessage,
  forkAgentMessageOf,
  forkAgentPeers,
  type ForkArrangedRow,
  forkArrangeRows,
  type ForkRowFacts,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import {
  type ThreadFeedEntry,
  threadFeedEntryMatchesSource,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { threadMessageJumpStep } from "@t3tools/client-runtime/thread-message-jump";
import { type EnvironmentId, RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { isThreadMoveMessage } from "@t3tools/contracts/orchestratorMcp";

import type { PendingThreadFeedEntry } from "./pending-thread-feed";

type Entry = PendingThreadFeedEntry;
type Stretch = Extract<ForkArrangedRow<Entry>, { type: "stretch" }>;

export interface ForkAgentRow {
  readonly message: ForkAgentMessage;
  readonly first: boolean;
  readonly last: boolean;
  /** Two lines that open in place, for Everything. */
  readonly compact: boolean;
}
export interface ForkStretchRow extends Omit<Stretch, "type"> {
  /** The row that keeps its place when the stretch closes from below. */
  readonly holds: string;
}
/**
 * The list and everything that reads its rows know only T3's own row types. A message that came in
 * stays a message, one that went out is a sent message, and a stretch borrows a type the phone has
 * no other use for.
 */
export type ForkFeedRow = Entry & {
  readonly forkAgent?: ForkAgentRow;
  readonly forkStretch?: ForkStretchRow;
};

export type ForkAgentPeers = ReturnType<typeof forkAgentPeers>;

export const FORK_EVERYTHING: ForkAgentFilter = { show: "everything" };
export const forkStretchGroup = (id: string) => `agent-stretch:${id}`;

const NO_MESSAGES: readonly ForkAgentMessage[] = [];
const NO_PEERS: ForkAgentPeers = [];

const sameList = <Value>(left: readonly Value[], right: readonly Value[]) =>
  left.length === right.length && left.every((value, index) => value === right[index]);

interface ReadEntry {
  readonly environmentId: EnvironmentId;
  /** The entry without the calls that sent a message. Null when nothing else is in it. */
  readonly entry: ThreadFeedEntry | null;
  readonly messages: readonly ForkAgentMessage[];
}
const readEntries = new WeakMap<ThreadFeedEntry, ReadEntry>();
const ordinals = new WeakMap<ForkAgentMessage, number>();

function readEntry(entry: ThreadFeedEntry, environmentId: EnvironmentId): ReadEntry {
  const cached = readEntries.get(entry);
  if (cached?.environmentId === environmentId) return cached;
  const messages: ForkAgentMessage[] = [];
  const read = (item: OrchestrationV2TurnItem | undefined, direction: "in" | "out") => {
    const message = item ? forkAgentMessageOf(item, environmentId) : null;
    if (!item || message?.direction !== direction) return false;
    ordinals.set(message, item.ordinal);
    messages.push(message);
    return true;
  };
  let left: ThreadFeedEntry | null = entry;
  if (entry.type === "message") {
    if (!isThreadMoveMessage(entry.message)) read(entry.message.projectedItem?.item, "in");
  } else if (entry.type === "activity-group") {
    const activities = entry.activities.filter(({ projectedItem: { item } }) => {
      // Work that is still on the server loads through its first call, which has to stay.
      return item.deferredWork !== undefined || !read(item, "out");
    });
    if (activities.length === 0) left = null;
    else if (activities.length < entry.activities.length) left = { ...entry, activities };
  }
  const result = { environmentId, entry: left, messages };
  readEntries.set(entry, result);
  return result;
}

/** Takes the calls that sent a message out of the work log, whose rows would show them again. */
export function createForkAgentReader() {
  let last: {
    readonly source: ReadonlyArray<ThreadFeedEntry>;
    readonly environmentId: EnvironmentId;
    readonly feed: ReadonlyArray<ThreadFeedEntry>;
    readonly messages: readonly ForkAgentMessage[];
    readonly peers: ForkAgentPeers;
  } | null = null;
  return (source: ReadonlyArray<ThreadFeedEntry>, environmentId: EnvironmentId) => {
    if (last?.source === source && last.environmentId === environmentId) return last;
    const found: ForkAgentMessage[] = [];
    let feed: ThreadFeedEntry[] | null = null;
    for (const [index, entry] of source.entries()) {
      const read = readEntry(entry, environmentId);
      found.push(...read.messages);
      if (read.entry !== entry) feed ??= source.slice(0, index);
      if (feed && read.entry) feed.push(read.entry);
    }
    const kept = last && sameList(last.messages, found) ? last : null;
    last = {
      source,
      environmentId,
      feed: feed ?? source,
      messages: kept?.messages ?? (found.length === 0 ? NO_MESSAGES : found),
      peers: kept?.peers ?? (found.length === 0 ? NO_PEERS : forkAgentPeers(found)),
    };
    return last;
  };
}

const rowFacts = new WeakMap<Entry, ForkRowFacts>();

/** A part of a turn after the user steered it folds under a key of its own. */
const ownRun = (runId: RunId | null) => {
  const steer = runId === null ? -1 : runId.indexOf(":steer:");
  return steer < 0 ? runId : RunId.make(runId!.slice(0, steer));
};

function factsOf(row: Entry): ForkRowFacts {
  const cached = rowFacts.get(row);
  if (cached) return cached;
  const item = row.type === "message" ? row.message.projectedItem?.item : undefined;
  const facts: ForkRowFacts = {
    items:
      row.type === "activity-group"
        ? row.activities.map(({ projectedItem }) => projectedItem.item)
        : item
          ? [item]
          : [],
    runId:
      row.type === "message"
        ? row.message.runId
        : // What is going on right now, and the way to the thread's agents, show in every filter.
          row.type === "thinking" || (row.type === "run-fold" && row.agentsOnly)
          ? null
          : ownRun(row.runId),
    isFold: row.type === "run-fold",
  };
  rowFacts.set(row, facts);
  return facts;
}

const sameFields = <Value extends object>(left: Value, right: Value) =>
  (Object.keys(right) as (keyof Value)[]).every((key) => {
    const [a, b] = [left[key], right[key]];
    return a === b || (Array.isArray(a) && Array.isArray(b) && sameList(a, b));
  });

interface ArrangeInput {
  readonly rows: ReadonlyArray<Entry>;
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly messages: readonly ForkAgentMessage[];
  readonly filter: ForkAgentFilter;
  readonly expandedGroups: Readonly<Record<string, boolean>>;
}

/** Keeps every row that did not change, so a streamed word redraws nothing but its own row. */
export function createForkAgentArranger() {
  let input: ArrangeInput | null = null;
  let result: ReadonlyArray<ForkFeedRow> = [];
  let drawn = new Map<string, { readonly source: Entry | null; readonly row: ForkFeedRow }>();
  return (next: ArrangeInput): ReadonlyArray<ForkFeedRow> => {
    if (next.messages.length === 0) return next.rows;
    if (input && sameFields(input, next)) return result;
    input = next;
    const received = new Map<string, Entry>();
    for (const row of next.rows) {
      const item = row.type === "message" ? row.message.projectedItem?.item : undefined;
      if (item?.type === "user_message") received.set(item.id, row);
    }
    const prefix = forkStretchGroup("");
    const arranged = forkArrangeRows({
      rows: next.rows,
      facts: factsOf,
      items: next.items,
      messages: next.messages,
      filter: next.filter,
      openStretches: new Set(
        Object.entries(next.expandedGroups).flatMap(([id, open]) =>
          open && id.startsWith(prefix) ? [id.slice(prefix.length)] : [],
        ),
      ),
    });
    const before = drawn;
    drawn = new Map();
    const compact = next.filter.show === "everything";
    const idOf = (row: ForkArrangedRow<Entry> | undefined) =>
      row === undefined
        ? null
        : row.type === "row"
          ? row.row.id
          : row.type === "stretch"
            ? `${forkStretchGroup(row.id)}${row.state === "end" ? ":end" : ""}`
            : (received.get(row.message.itemId)?.id ?? `agent-message:${row.message.itemId}`);
    const rows = arranged.map((row, index): ForkFeedRow => {
      if (row.type === "row") return row.row;
      const id = idOf(row)!;
      const known = before.get(id);
      if (row.type === "stretch") {
        const { type: _type, ...stretch } = row;
        const forkStretch = {
          ...stretch,
          holds: (row.state === "end" && idOf(arranged[index + 1])) || forkStretchGroup(row.id),
        };
        const old = known?.row.forkStretch;
        const same =
          old &&
          sameFields({ ...old, peers: 0 }, { ...forkStretch, peers: 0 }) &&
          sameList(
            old.peers.map(({ key, title }) => `${key}\n${title}`),
            stretch.peers.map(({ key, title }) => `${key}\n${title}`),
          );
        const drawnRow: ForkFeedRow = same
          ? known.row
          : { type: "home-widget", widgetId: "", id, createdAt: "", runId: null, forkStretch };
        drawn.set(id, { source: null, row: drawnRow });
        return drawnRow;
      }
      const { message, first, last } = row;
      const source = received.get(message.itemId) ?? null;
      const forkAgent = { message, first, last, compact };
      const drawnRow: ForkFeedRow =
        known?.source === source &&
        known.row.forkAgent &&
        sameFields(known.row.forkAgent, forkAgent)
          ? known.row
          : source
            ? { ...source, forkAgent }
            : {
                type: "sent-message",
                id,
                createdAt: message.at,
                historyEndOrdinal: ordinals.get(message),
                runId: message.runId,
                itemId: message.itemId,
                text: message.text,
                forkAgent,
              };
      drawn.set(id, { source, row: drawnRow });
      return drawnRow;
    });
    // A filter that leaves nothing at all would read as an empty thread.
    const shown = rows.length === 0 ? next.rows : rows;
    if (!sameList(result, shown)) result = shown;
    return result;
  };
}

/** A filter leaves out something a search, a link or "Show in thread" points to. */
export function forkFilterHides(
  target: string,
  shown: ReadonlyArray<ForkFeedRow>,
  all: Omit<Parameters<typeof threadMessageJumpStep>[0], "sourceId"> & {
    readonly messages: readonly ForkAgentMessage[];
  },
): boolean {
  if (shown.some((row) => threadFeedEntryMatchesSource(row, target))) return false;
  const step = threadMessageJumpStep({ ...all, sourceId: target });
  // A turn that is folded in the filter too opens there, as it does without one.
  if (step._tag === "unfold") return !shown.some((row) => row.id === step.fold.id);
  return (
    step._tag === "show" ||
    all.messages.some((message) => message.itemId === target || message.messageId === target)
  );
}
