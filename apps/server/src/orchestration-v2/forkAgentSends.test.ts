import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { EventId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as Sqlite from "../persistence/Sqlite.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

const layerTest = ProjectionStore.layer.pipe(
  Layer.provideMerge(NodeCrypto.layer),
  Layer.provideMerge(Sqlite.layerMemory),
);

it.effect(
  "a message to another agent is stored as output that never folds into deferred work",
  () =>
    Effect.gen(function* () {
      const store = yield* ProjectionStore.ProjectionStoreV2;
      const sql = yield* SqlClient.SqlClient;
      const at = DateTime.makeUnsafe("2026-12-01T00:00:00.000Z");
      const threadId = ThreadId.make("thread:sends");
      const runId = RunId.make("run:sends");
      const calls = [
        ["mcp__t3-code__t3_thread_send", { threadId: "other", message: "Hi" }],
        ["t3-code.t3_thread_send", { threadId: "other", message: "Hi" }],
        // Naming the tool in its words does not make a call one.
        ["mcp__docs__search", { query: "t3_thread_send" }],
      ] as const;
      for (const [index, [toolName, input]] of calls.entries()) {
        const event: OrchestrationV2DomainEvent = {
          id: EventId.make(`event:${index}`),
          type: "turn-item.updated",
          threadId,
          runId,
          occurredAt: at,
          payload: {
            id: TurnItemId.make(`item:${index}`),
            threadId,
            runId,
            nodeId: null,
            providerThreadId: null,
            providerTurnId: null,
            nativeItemRef: null,
            parentItemId: null,
            ordinal: index + 1,
            status: "completed",
            title: null,
            startedAt: at,
            completedAt: at,
            updatedAt: at,
            type: "dynamic_tool",
            toolName,
            input,
          },
        };
        yield* store.apply(event);
      }
      const stored = yield* sql<{ readonly inline: number }>`
      SELECT inline_work_output AS inline FROM orchestration_v2_projection_turn_items
      WHERE thread_id = ${threadId} ORDER BY ordinal
    `;
      assert.deepEqual(
        stored.map((row) => row.inline),
        [1, 1, 0],
      );
    }).pipe(Effect.provide(layerTest)),
);
