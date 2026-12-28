import { forkInboxLink } from "@t3tools/client-runtime/work-log/fork-inbox-links";
import { forkInboxDecisions } from "@t3tools/contracts/forkInbox";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { isOnComposerOnly } from "./components/chat/forkRequestPlace";
import type { TimelineEntry } from "./session-logic";

export { forkInboxPeers } from "@t3tools/client-runtime/work-log/fork-inbox-links";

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

/** One with older versions may still have those to show, which `placeForkRequests` sorts out. */
export const forkHidesRequest = (item: OrchestrationV2TurnItem) =>
  isOnComposerOnly(item) &&
  item.type === "user_input_request" &&
  forkInboxDecisions(item).length < 2;
