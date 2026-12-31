// fork: bots
import { assert, describe, it } from "@effect/vitest";
import {
  CommandId,
  MessageId,
  NodeId,
  ProjectId,
  RunAttemptId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import {
  makeNode,
  makeRun,
  makeThread,
  makeTurnItem,
  nodeUpdatedEvent,
  runEvent,
  threadCreatedEvent,
  turnItemUpdatedEvent,
} from "../../testkit/PersistenceFixtures.ts";

const layerTest = ProjectionStore.layer.pipe(
  Layer.provide(Layer.merge(SqlitePersistence.layerMemory, NodeCrypto.layer)),
);

describe("usage-limit recovery and bots", () => {
  it.effect("continues an armed thread, but leaves a bot's work to the bot reactor", () =>
    Effect.gen(function* () {
      const store = yield* ProjectionStore.ProjectionStoreV2;
      const t0 = DateTime.makeUnsafe("2026-12-24T10:00:00.000Z");
      const resetAt = DateTime.makeUnsafe("2026-12-24T11:00:00.000Z");
      const afterReset = DateTime.makeUnsafe("2026-12-24T11:05:00.000Z");
      const projectId = ProjectId.make("project:recovery");
      const childId = ThreadId.make("thread:limited");
      const runId = RunId.make("run:limited:1");
      const attemptId = RunAttemptId.make("attempt:limited:1");
      const nodeId = NodeId.make("node:limited:1");
      const instanceId = ProviderInstanceId.make("claudeAgent");
      const modelSelection = { instanceId, model: "claude-opus-5-6" };

      const child = makeThread(childId, t0, {
        projectId,
        providerInstanceId: instanceId,
        modelSelection,
        limitRecovery: {
          runId,
          resetAt: DateTime.formatIso(resetAt),
          autoResume: true,
          requestId: CommandId.make("req:recovery"),
        },
      });
      const run = makeRun(childId, runId, t0, {
        ordinal: 1,
        status: "failed",
        providerInstanceId: instanceId,
        modelSelection,
        userMessageId: MessageId.make("msg:limited:1"),
        rootNodeId: nodeId,
        activeAttemptId: attemptId,
        completedAt: t0,
      });
      const node = makeNode(childId, nodeId, t0, {
        runId,
        status: "failed",
      });
      const errorItem = makeTurnItem(childId, TurnItemId.make("item:limited:err"), t0, {
        type: "error",
        runId,
        nodeId,
        ordinal: 1,
        status: "failed",
        title: "Rate limit",
        failure: {
          class: "usage_limit",
          code: "api_error_429",
          message: "Usage limit reached",
          retryable: false,
          resetAt: DateTime.formatIso(resetAt),
        },
      });

      for (const event of [
        threadCreatedEvent("evt:recovery:2", child, t0),
        runEvent("evt:recovery:3", "run.created", run, t0),
        nodeUpdatedEvent("evt:recovery:4", node, t0),
        turnItemUpdatedEvent("evt:recovery:5", errorItem, t0),
      ]) {
        yield* store.apply(event);
      }

      const candidates = store
        .getLimitRecoveryCandidates({ now: afterReset, autoResume: true, snooze: false })
        .pipe(Effect.map((rows) => rows.map((row) => row.id)));
      assert.deepEqual(yield* candidates, [childId]);

      yield* store.apply({
        ...threadCreatedEvent("evt:recovery:6", { ...child, botId: "ops-bot" as never }, t0),
        type: "thread.metadata-updated",
      });
      assert.deepEqual(yield* candidates, []);
    }).pipe(Effect.provide(layerTest)),
  );
});
