import { forkInboxLink, forkInboxPeers } from "@t3tools/client-runtime/work-log/fork-inbox-links";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { TimelineEntry, WorkLogEntry } from "./session-logic";

export { forkInboxPeers };

export function forkInboxDelivery(
  row: OrchestrationV2ProjectedTurnItem,
  ask: OrchestrationV2ProjectedTurnItem,
): TimelineEntry {
  const { answeredAt: createdAt, topic, target } = forkInboxLink(row, ask);
  const id = target + ":delivery";
  return {
    id,
    kind: "work",
    createdAt,
    historyOrdinal: row.item.ordinal,
    entry: { id, createdAt, tone: "info", label: topic },
  };
}

/** Marks work linked to a question. A reused entry can still carry the mark of an earlier pass. */
export function forkLinkedWorkEntry(
  row: OrchestrationV2ProjectedTurnItem,
  peers: ReturnType<typeof forkInboxPeers>,
  entry: WorkLogEntry,
): WorkLogEntry {
  const linked =
    peers.has(row) && (row.item.type === "command_execution" || row.item.type === "file_change");
  if (linked) return entry.forkLinkedWork ? entry : { ...entry, forkLinkedWork: true };
  if (!entry.forkLinkedWork) return entry;
  const { forkLinkedWork: _, ...rest } = entry;
  return rest;
}
