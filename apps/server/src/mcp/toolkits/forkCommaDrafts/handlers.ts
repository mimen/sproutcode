// fork: comma-drafts
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";

import * as CommaDrafts from "../../../forkCommaDrafts/CommaDrafts.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import { settleForkTopic } from "../../forkMessageTopics.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { CommaDraftToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(CommaDraftToolkit, {
  t3_comma_register: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const { thread } = yield* McpInvocationContext.McpInvocationContext;
      if (!thread || thread.subagent) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "Register this draft from its owning thread.",
        });
      }
      const drafts = yield* CommaDrafts.CommaDrafts;
      const result = yield* drafts
        .register(input, thread.threadId)
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
          ),
        );
      return {
        ...result,
        note: "The existing draft is on a card in this thread. Nothing was sent.",
      };
    }),
  ),
  t3_gmail_draft: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const drafts = yield* CommaDrafts.CommaDrafts;
      const topic = yield* settleForkTopic(input);
      const result = yield* drafts
        .prepareGmail(topic.input, {
          threadId: scope.thread?.threadId,
          subagent: scope.thread?.subagent,
        })
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
          ),
        );
      return {
        ...result,
        note: `${
          result.card
            ? input.wakeOnSend === true
              ? "The Gmail draft is on an editable card in this thread. The user sends it; a run will be queued with the sent email when it goes out."
              : "The Gmail draft is on an editable card in this thread. You are told when it goes out. Nothing was sent."
            : "The Gmail draft was saved in Gmail. Open it from this thread's active run to show a card."
        }${topic.note}`,
      };
    }),
  ),
  t3_comma_draft: McpToolAccess.writes((input) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const drafts = yield* CommaDrafts.CommaDrafts;
      const topic = yield* settleForkTopic(input);
      const result = yield* drafts
        .prepare(topic.input, { threadId: scope.thread?.threadId })
        .pipe(
          Effect.mapError(
            (error) =>
              new OrchestratorMcpFailure({ code: "invalid_request", message: error.message }),
          ),
        );
      const startNote = result.newConversation === true ? " (Send starts a new thread)" : "";
      return {
        ...result,
        note: `${
          result.card
            ? input.wakeOnSend === true
              ? `The draft is in Comma and on a card in this thread${startNote}. The user sends it; a run will be queued with the sent text when it goes out.`
              : `The draft is in Comma and on a card in this thread${startNote}. You are told when it goes out. If the user's words already said to send it with this very change, send it now: t3_update_request with sendDraft and the requestId from their message. Otherwise leave it for them to read.`
            : `The draft is waiting in Comma's Drafts${startNote} for the user to send.`
        }${topic.note}`,
      };
    }),
  ),
});
