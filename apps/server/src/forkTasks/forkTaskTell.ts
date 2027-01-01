import { CommandId, MessageId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Effect from "effect/Effect";

import type * as Threads from "../orchestration-v2/ThreadManagementService.ts";

/** Writes to a bot's thread. True once it has the message, or no thread is left to have it. */
export const tellForkTaskThread = Effect.fn("ForkTasks.tellThread")(function* (
  threads: Threads.ThreadManagementService["Service"],
  threadId: ThreadId,
  /** The same one again is the same message, so a retry never sends it twice. */
  messageId: string,
  text: string,
) {
  const thread = yield* threads.getThreadShell(threadId);
  if (!thread || thread.deletedAt !== null) return true;
  const commandId = CommandId.make(`server:${messageId}`);
  // An archived thread takes no turn, so it reads this when it is next opened.
  if (thread.archivedAt !== null) {
    yield* threads.dispatch({
      type: "thread.bot.inbox",
      commandId,
      threadId,
      add: { messageId, text },
    });
    return true;
  }
  yield* threads.sendToThread({
    projectId: thread.projectId,
    commandId,
    threadId,
    messageId: MessageId.make(messageId),
    text,
    attachments: [],
    mode: "queue",
    createdBy: "agent",
    creationSource: "server",
  });
  return true;
});
