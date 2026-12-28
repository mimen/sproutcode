import type { MessageId } from "@t3tools/contracts/baseSchemas";
import { isForkInboxAnswer } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";

export function forkRecoveryMessageIds(
  messages: ReadonlyArray<OrchestrationV2ConversationMessage>,
  retryable: Set<MessageId>,
  system: ReadonlySet<MessageId>,
): ReadonlySet<MessageId> {
  const automatic = new Set(system);
  for (const message of messages) {
    if (!isForkInboxAnswer(message)) continue;
    retryable.delete(message.id);
    automatic.add(message.id);
  }
  return automatic;
}
