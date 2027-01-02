import { NodeId, type RuntimeRequestId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { moveForkBriefingRequest } from "@t3tools/contracts/forkBriefings";
import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts/orchestrationV2";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

type Event = Omit<OrchestrationV2DomainEvent, "id">;
type QuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

/**
 * Fork: asks a closed request anew. The closed one stays as the record of what was answered, and the
 * two point at each other. The user takes an answer back this way, and an agent brings back a pull
 * request that changed after it was approved.
 */
export const askAgain = Effect.fn("ForkInboxAgain.ask")(function* (
  item: QuestionItem,
  question: OrchestrationV2UserInputQuestion,
  askedId: RuntimeRequestId,
  store: Pick<ProjectionStoreV2Shape, "getThread" | "getNextTurnItemOrdinal">,
  now: DateTime.Utc,
) {
  const { threadId } = item;
  const nodeId = NodeId.make(`node:${askedId}`);
  const base = {
    threadId,
    nodeId,
    ...(item.runId ? { runId: item.runId } : {}),
    occurredAt: now,
  };
  const asked: QuestionItem = {
    id: TurnItemId.make(`item:${askedId}`),
    threadId,
    runId: item.runId,
    nodeId,
    providerThreadId: item.providerThreadId,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: yield* store.getNextTurnItemOrdinal(threadId),
    status: "waiting",
    title: null,
    startedAt: now,
    completedAt: null,
    updatedAt: now,
    type: "user_input_request",
    requestId: askedId,
    questions: [question],
    responseMode: "message",
    // Whoever waited for the answer waits for the new one.
    ...(item.forkFollowers ? { forkFollowers: item.forkFollowers } : {}),
  };
  const thread = yield* store.getThread(threadId);
  const briefings = moveForkBriefingRequest(thread.botReport?.briefings, item.requestId, askedId);
  return [
    ...(thread.botReport && briefings && briefings !== thread.botReport.briefings
      ? [
          {
            type: "thread.bot-set" as const,
            threadId,
            providerInstanceId: thread.providerInstanceId,
            occurredAt: now,
            payload: { ...thread, botReport: { ...thread.botReport, briefings } },
          },
        ]
      : []),
    {
      ...base,
      type: "node.updated",
      payload: {
        id: nodeId,
        threadId,
        runId: item.runId,
        parentNodeId: null,
        rootNodeId: nodeId,
        kind: "user_input_request",
        status: "waiting",
        countsForRun: false,
        providerThreadId: item.providerThreadId,
        providerTurnId: null,
        nativeItemRef: null,
        runtimeRequestId: askedId,
        checkpointScopeId: null,
        startedAt: now,
        completedAt: null,
      },
    },
    { ...base, type: "turn-item.updated", payload: asked },
    {
      ...base,
      type: "runtime-request.updated",
      payload: {
        id: askedId,
        nodeId,
        providerTurnId: null,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: now,
        resolvedAt: null,
      },
    },
    {
      threadId,
      ...(item.nodeId ? { nodeId: item.nodeId } : {}),
      ...(item.runId ? { runId: item.runId } : {}),
      occurredAt: now,
      type: "turn-item.updated",
      payload: { ...item, forkReopenedAs: askedId, updatedAt: now },
    },
  ] satisfies Event[];
});
