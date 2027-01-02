import {
  CommandId,
  type EnvironmentId,
  MessageId,
  type ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import {
  OrchestratorMcpThreadReadResult,
  OrchestratorMcpThreadSendResult,
} from "@t3tools/contracts/orchestratorMcp";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";

import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as Threads from "../orchestration-v2/ThreadManagementService.ts";
import * as PeerMcpClient from "../peer/PeerMcpClient.ts";

/** A machine that accepts a call and then says nothing must not hold up every other answer. */
const PEER_ANSWERS_WITHIN = Duration.seconds(30);
/** A bot that moved more often than this since it gave the task is looked for again next time. */
const MAX_MOVES = 5;
const LIMITS = { runtimeMode: "full-access", interactionMode: "default" } as const;
const FROM_BEFORE_THE_MOVE =
  "This comes from the machine you were on before you moved here. What it is about is kept there, where your task tools do not reach, so do not pass its ids. If the user still has something to do, give a new task.";

const withFiles = (words: string, files: readonly ChatAttachment[], where = "") =>
  files.length ? `${words}\n\nFiles: ${files.map(({ name }) => name).join(", ")}${where}` : words;

/** Writes to a bot's thread, on whichever machine the bot is now. */
export const makeForkTaskTeller = Effect.gen(function* () {
  const threads = yield* Threads.ThreadManagementService;
  const peers = yield* PeerMcpClient.PeerMcpClient;
  const here = yield* (yield* ServerEnvironment.ServerEnvironment).getEnvironmentId;

  /** True once it has the message, or no thread is left to have it. */
  const tellHere = Effect.fn("ForkTasks.tellHere")(function* (
    threadId: ThreadId,
    thread: Effect.Success<ReturnType<typeof threads.getThreadShell>>,
    messageId: string,
    words: string,
    attachments: readonly ChatAttachment[],
  ) {
    if (!thread || thread.deletedAt !== null) return true;
    const text = withFiles(words, attachments);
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
      attachments: [...attachments],
      mode: "queue",
      createdBy: "agent",
      creationSource: "server",
    });
    return true;
  });

  /** Nothing once it has the message, or where the bot went from there. */
  const tellThere = Effect.fn("ForkTasks.tellThere")(function* (
    environmentId: EnvironmentId,
    threadId: ThreadId,
    messageId: string,
    message: string,
  ) {
    const call = { environmentId, limits: LIMITS };
    return yield* peers
      .call({
        ...call,
        tool: "t3_thread_send",
        // That machine takes the same key once, so a lost reply never makes it two messages.
        arguments: { threadId, message, mode: "queue", clientRequestId: messageId },
        success: OrchestratorMcpThreadSendResult,
      })
      .pipe(
        Effect.as(undefined),
        Effect.catchIf(
          (refusal) => !PeerMcpClient.isPeerTransportFailure(refusal),
          (refusal) =>
            peers
              .call({
                ...call,
                tool: "t3_thread_read",
                arguments: { threadId, limit: 1 },
                success: OrchestratorMcpThreadReadResult,
              })
              .pipe(
                Effect.flatMap(({ thread }) =>
                  thread.movedTo ? Effect.succeed(thread.movedTo) : Effect.fail(refusal),
                ),
                Effect.mapError(() => refusal),
              ),
        ),
        Effect.timeout(PEER_ANSWERS_WITHIN),
      );
  });

  return Effect.fn("ForkTasks.tellThread")(function* (
    threadId: ThreadId,
    /** The same one again is the same message, so a retry never sends it twice. */
    messageId: string,
    words: string,
    attachments: readonly ChatAttachment[] = [],
    /** Goes with it to a bot that moved to another machine. */
    onceMoved = FROM_BEFORE_THE_MOVE,
  ) {
    let at: { readonly environmentId: EnvironmentId; readonly threadId: ThreadId } = {
      environmentId: here,
      threadId,
    };
    for (let moves = 0; moves <= MAX_MOVES; moves++) {
      if (at.environmentId === here) {
        const thread = yield* threads.getThreadShell(at.threadId);
        // Before archived and deleted, which the copy left behind often is.
        if (thread?.handoff?.state !== "departed")
          return yield* tellHere(at.threadId, thread, messageId, words, attachments);
        const { messages } = yield* threads.getThreadRecords(at.threadId, ["messages"], {
          messageIds: [MessageId.make(messageId)],
        });
        // It took this along when it moved.
        if (messages.length > 0) return true;
        at = thread.handoff;
      } else {
        const next = yield* tellThere(
          at.environmentId,
          at.threadId,
          messageId,
          `${withFiles(words, attachments, ". They are still on that machine. Ask the user for one you need.")}\n\n${onceMoved}`,
        );
        if (!next) return true;
        at = next;
      }
    }
    return false;
  });
});
