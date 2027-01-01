// fork: agent-messages. The timeline's rows with what agents send each other in rows of their own.
import {
  type ForkAgentFilter,
  type ForkAgentMessage,
  type ForkAgentPeer,
  forkAgentMessagesIn,
  forkArrangeRows,
  type ForkRowFacts,
} from "@t3tools/client-runtime/work-log/fork-agent-messages";
import type { EnvironmentId, RunId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";

import type { TimelineEntry } from "../../session-logic";
import type { ChatMessage } from "../../types";
import { type MessagesTimelineRow, timelineEntryRunId } from "./MessagesTimeline.logic";

export type ForkAgentRow =
  | {
      kind: "fork-agent-message";
      id: string;
      createdAt: string;
      message: ForkAgentMessage;
      /** Neighbours with the same agent share one box. */
      first: boolean;
      last: boolean;
      /** One line that opens in place. */
      compact: boolean;
      /** The files that came with it, as the client shows them. */
      attachments: ChatMessage["attachments"];
    }
  | {
      kind: "fork-agent-stretch";
      id: string;
      createdAt: string;
      /** What opening it is remembered by. */
      stretchId: string;
      peers: ReadonlyArray<ForkAgentPeer>;
      count: number;
      state: "closed" | "open" | "end";
    };

export const isForkAgentRow = (
  row: MessagesTimelineRow,
): row is Extract<MessagesTimelineRow, { kind: ForkAgentRow["kind"] }> =>
  row.kind === "fork-agent-message" || row.kind === "fork-agent-stretch";

const samePeers = (left: ReadonlyArray<ForkAgentPeer>, right: ReadonlyArray<ForkAgentPeer>) =>
  left.length === right.length &&
  left.every((peer, index) => peer.key === right[index]!.key && peer.title === right[index]!.title);

/** Whether a row can keep its old object, so that it does not draw again. */
export function sameForkAgentRow(before: ForkAgentRow, after: MessagesTimelineRow): boolean {
  if (before.kind === "fork-agent-message")
    return (
      after.kind === before.kind &&
      before.message === after.message &&
      before.first === after.first &&
      before.last === after.last &&
      before.compact === after.compact &&
      before.attachments === after.attachments
    );
  return (
    after.kind === before.kind &&
    before.stretchId === after.stretchId &&
    before.count === after.count &&
    before.state === after.state &&
    samePeers(before.peers, after.peers)
  );
}

export interface ForkAgentThread {
  readonly items: ReadonlyArray<OrchestrationV2TurnItem>;
  readonly messages: ReadonlyArray<ForkAgentMessage>;
}

export function readForkAgentThread(
  entries: ReadonlyArray<TimelineEntry>,
  environmentId: EnvironmentId,
): ForkAgentThread {
  const items = entries.flatMap((entry) => {
    const projected =
      entry.kind === "work"
        ? entry.entry.projectedItem
        : entry.kind === "message" || entry.kind === "event"
          ? entry.projectedItem
          : undefined;
    return projected ? [projected.item] : [];
  });
  return { items, messages: forkAgentMessagesIn(items, environmentId) };
}

const WORK_GROUP = /^work-group:/;

/** What each row draws and which turn it belongs to, which some rows only say through an entry. */
function readRows(
  rows: ReadonlyArray<MessagesTimelineRow>,
  entries: ReadonlyArray<TimelineEntry>,
): ReadonlyMap<MessagesTimelineRow, ForkRowFacts> {
  const indexes = new Map(entries.map((entry, index) => [entry.id, index]));
  const facts = new Map<MessagesTimelineRow, ForkRowFacts>();
  const status = { items: [], runId: null, isFold: false };
  let above: RunId | null = null;
  const read = (row: MessagesTimelineRow): ForkRowFacts => {
    switch (row.kind) {
      case "message": {
        const item = row.projectedItem?.item;
        // Just sent from here, so it is the user's.
        if (!item) return status;
        return { items: [item], runId: item.runId, isFold: false, at: row.createdAt };
      }
      case "event": {
        const { item } = row.projectedItem;
        return {
          items: [item, ...(row.subagents ?? []).map((subagent) => subagent.item)],
          runId: item.runId,
          isFold: false,
          at: row.createdAt,
        };
      }
      case "work":
      case "work-live": {
        const items = row.groupedEntries.flatMap(({ projectedItem }) => projectedItem?.item ?? []);
        const runId = row.groupedEntries[0]?.runId ?? items[0]?.runId ?? null;
        return { items, runId, isFold: false, at: row.createdAt };
      }
      case "work-toggle": {
        const start = indexes.get(row.groupId.replace(WORK_GROUP, ""));
        const grouped = start === undefined ? [] : entries.slice(start, start + row.hiddenCount);
        return {
          items: grouped.flatMap((entry) =>
            entry.kind === "work" ? (entry.entry.projectedItem?.item ?? []) : [],
          ),
          runId: row.runId ?? null,
          isFold: false,
          at: row.createdAt,
        };
      }
      case "turn-fold":
      case "attempt-fold":
        return { items: [], runId: row.runId, isFold: true };
      case "assistant-meta":
        return { items: [], runId: row.message.runId ?? null, isFold: false };
      case "working":
      case "thinking":
      case "worktree-setup":
        return status;
      case "viewed-images":
      case "context-compaction":
        return { items: [], runId: above, isFold: false };
      default: {
        const index = indexes.get(row.id);
        const runId = index === undefined ? above : timelineEntryRunId(entries[index]!);
        return { items: [], runId, isFold: false, at: row.createdAt };
      }
    }
  };
  for (const row of rows) {
    const fact = read(row);
    facts.set(row, fact);
    above = fact.runId;
  }
  return facts;
}

/** Without messages between agents, the same array comes back. */
export function arrangeForkAgentRows(input: {
  readonly rows: MessagesTimelineRow[];
  readonly entries: ReadonlyArray<TimelineEntry>;
  readonly thread: ForkAgentThread;
  readonly filter: ForkAgentFilter;
  readonly openStretches: ReadonlySet<string>;
}): MessagesTimelineRow[] {
  const { rows, entries, thread, filter, openStretches } = input;
  if (thread.messages.length === 0) return rows;
  const facts = readRows(rows, entries);
  const attachments = new Map(
    rows.flatMap((row) =>
      row.kind === "message" && row.message.attachments
        ? [[String(row.message.id), row.message.attachments] as const]
        : [],
    ),
  );
  return forkArrangeRows({
    rows,
    facts: (row) => facts.get(row)!,
    items: thread.items,
    messages: thread.messages,
    filter,
    openStretches,
  }).map((arranged): MessagesTimelineRow => {
    if (arranged.type === "row") return arranged.row;
    if (arranged.type === "agent") {
      const { message, first, last } = arranged;
      return {
        kind: "fork-agent-message",
        // One that came in keeps the id its bubble had, which find and links know it by.
        id: message.messageId ?? `fork-agent:${message.itemId}`,
        createdAt: message.at,
        message,
        first,
        last,
        compact: filter.show === "everything",
        attachments: attachments.get(message.messageId ?? ""),
      };
    }
    const { id, peers, count, state } = arranged;
    return {
      kind: "fork-agent-stretch",
      id: `fork-stretch:${id}${state === "end" ? ":end" : ""}`,
      createdAt: "",
      stretchId: id,
      peers,
      count,
      state,
    };
  });
}

export const rowHolds = (row: MessagesTimelineRow, id: string): boolean =>
  row.id === id ||
  (row.kind === "fork-agent-message" && String(row.message.itemId) === id) ||
  ((row.kind === "work" || row.kind === "work-live") &&
    row.groupedEntries.some((entry) => entry.id === id));

/** The stretch to open for Just me to show `id`, or null when it is in none. */
export function stretchHolding(
  input: Omit<Parameters<typeof arrangeForkAgentRows>[0], "filter" | "openStretches">,
  id: string,
): string | null {
  const openStretches = new Set(input.thread.messages.map(({ itemId }) => String(itemId)));
  let stretch: string | null = null;
  for (const row of arrangeForkAgentRows({ ...input, filter: { show: "me" }, openStretches })) {
    if (row.kind === "fork-agent-stretch") stretch = row.state === "end" ? null : row.stretchId;
    else if (rowHolds(row, id)) return stretch;
  }
  return null;
}
