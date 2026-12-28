import type { MessageId } from "@t3tools/contracts/baseSchemas";
import { isForkInboxAnswer } from "@t3tools/contracts/forkInbox";
import type { OrchestrationV2ConversationMessage } from "@t3tools/contracts/orchestrationV2";

type Messages = ReadonlyArray<OrchestrationV2ConversationMessage>;

/** Without `continues`, threads stay put after a restart, and answers wait in the queue in sight. */
export function forkRecoveryMessageIds(
  messages: Messages,
  retryable: Set<MessageId>,
  system: ReadonlySet<MessageId>,
  continues: boolean,
): ReadonlySet<MessageId> {
  const automatic = new Set(system);
  if (!continues) return automatic;
  for (const message of messages) {
    if (!isForkInboxAnswer(message)) continue;
    retryable.delete(message.id);
    automatic.add(message.id);
  }
  return automatic;
}

/**
 * The user's own queued answers, to leave alone. A hold waits for a turn to end or for the user to review it, and
 * with no turn cut off nothing would ever let an answer go. `ForkQueuedAnswerReactor` sends it.
 */
export const forkUnheldMessageIds = (
  messages: Messages,
  continues: boolean,
  cutTurns: number,
): ReadonlySet<MessageId> =>
  new Set(
    continues && cutTurns === 0
      ? messages.flatMap((message) =>
          message.createdBy === "user" && isForkInboxAnswer(message) ? [message.id] : [],
        )
      : [],
  );
