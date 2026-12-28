import { forkInboxLink } from "@t3tools/client-runtime/work-log/fork-inbox-links";
import type {
  OrchestrationV2ProjectedTurnItem,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { skipsChat } from "./components/chat/forkRequestPlace";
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

/** An open request whose short context sits beside its question on the composer. */
export const forkHidesRequest = (item: OrchestrationV2TurnItem) =>
  item.type === "user_input_request" &&
  item.status === "waiting" &&
  item.responseMode === "message" &&
  item.questions.length === 1 &&
  !item.forkTalk?.messages.length &&
  skipsChat(item.questions[0]!);
