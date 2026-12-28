import { assert, it } from "@effect/vitest";
import {
  EnvironmentId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  RunId,
  SecretRef,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { forkSecretAnswerMessageId } from "@t3tools/contracts/forkSecretCards";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { SecretRequestAnswerInput } from "@t3tools/contracts/secretRequest";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { makeMcpTestBaseLayer } from "../../testkit/McpToolkitSupport.ts";
import * as ServerConfig from "../config.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SecretRequests from "./SecretRequests.ts";

const instanceId = ProviderInstanceId.make("codex");
const modelSelection = { instanceId, model: "gpt-5.4" };
const projectId = ProjectId.make("lantern-shop");
/** The test clock starts at 0, so everything here is 30 days old. */
const now = DateTime.makeUnsafe(-30 * 24 * 60 * 60 * 1_000);

const idleAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
  instanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
  openSession: () => Effect.die("no turn starts here"),
};

type Card = Extract<OrchestrationV2TurnItem, { type: "secret_request" }>;

/** An open card whose run ended before anyone answered. */
const leaveCard = Effect.fn("leaveCard")(function* (
  name: string,
  card: Partial<Card> = {},
  thread: Partial<OrchestrationV2AppThread> = {},
) {
  const sink = yield* EventSink.EventSinkV2;
  const threadId = ThreadId.make(name);
  const runId = RunId.make(`run:${name}`);
  const nodeId = NodeId.make(`node:${name}`);
  const turnItemId = TurnItemId.make(`turn-item:secret-request:${name}`);
  yield* sink.write({
    events: [
      {
        id: EventId.make(`${name}:thread`),
        type: "thread.created",
        threadId,
        occurredAt: now,
        payload: {
          id: threadId,
          projectId,
          title: "Print the labels",
          providerInstanceId: instanceId,
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          createdBy: "user",
          creationSource: "web",
          activeProviderThreadId: null,
          lineage: { rootThreadId: threadId, parentThreadId: null, relationshipToParent: null },
          forkedFrom: null,
          createdAt: now,
          updatedAt: now,
          archivedAt: null,
          settledOverride: null,
          settledAt: null,
          lastVisitedAt: null,
          deletedAt: null,
          ...thread,
        },
      },
      {
        id: EventId.make(`${name}:run`),
        type: "run.created",
        threadId,
        runId,
        occurredAt: now,
        payload: {
          id: runId,
          threadId,
          ordinal: 1,
          providerInstanceId: instanceId,
          modelSelection,
          providerThreadId: null,
          userMessageId: MessageId.make(`message:${name}`),
          rootNodeId: nodeId,
          activeAttemptId: null,
          status: "completed",
          requestedAt: now,
          startedAt: now,
          completedAt: now,
          checkpointId: null,
          contextHandoffId: null,
        },
      },
      {
        id: EventId.make(`${name}:card`),
        type: "turn-item.updated",
        threadId,
        runId,
        nodeId,
        occurredAt: now,
        payload: {
          id: turnItemId,
          threadId,
          runId,
          nodeId,
          providerThreadId: null,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal: 1,
          status: "waiting",
          title: "Printer key",
          startedAt: now,
          completedAt: null,
          updatedAt: now,
          type: "secret_request",
          label: "Printer key",
          reason: "To print labels.",
          secretStatus: "pending",
          forkRevision: 2,
          ...card,
        },
      },
    ],
  });
  return { threadId, turnItemId };
});

/** What the agent reads, and everything else the thread keeps. */
const wake = Effect.fn("wake")(function* (
  threadId: ThreadId,
  turnItemId: TurnItemId,
  revision?: number,
) {
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const records = yield* threads.getThreadRecords(threadId, ["messages", "turnItems", "runs"]);
  const message = records.messages.find(
    ({ id }) => id === forkSecretAnswerMessageId(turnItemId, revision),
  );
  return { text: message?.text, kept: JSON.stringify(records) };
});

const storedNames = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const { secretsDir } = yield* ServerConfig.ServerConfig;
  const names = yield* fs.readDirectory(secretsDir);
  return names.filter((name) => /^secret-request-[0-9a-f]{32}/.test(name));
});

const layerTest = () =>
  makeMcpTestBaseLayer({
    name: "fork-secret-card",
    prefix: "fork-secret-card-",
    adapterRegistry: ProviderAdapterRegistry.layerFromAdapters([idleAdapter]),
  });
const answer = { type: "save", secret: "lantern-key-42" } as const;

it.effect("an open card is answered long after its run, and hands over a ref, not the value", () =>
  Effect.gen(function* () {
    const service = yield* SecretRequests.SecretRequests;
    const card = yield* leaveCard("printer");
    const stale = yield* service.answer({ ...card, forkRevision: 1, answer }).pipe(Effect.flip);
    assert.equal(stale.reason, "changed");
    assert.deepEqual(yield* storedNames, []);

    yield* service.answer({ ...card, forkRevision: 2, answer });
    const { text, kept } = yield* wake(card.threadId, card.turnItemId);
    assert.notInclude(kept, "lantern-key-42");
    const ref = SecretRef.make(/secret-ref:[0-9a-f]{32}/.exec(text ?? "")?.[0] ?? "");
    assert.equal(yield* service.consume({ ref, projectId }), "lantern-key-42");
    const again = yield* service.consume({ ref, projectId }).pipe(Effect.flip);
    assert.equal(again.reason, "ref_unavailable");
  }).pipe(Effect.provide(layerTest())),
);

it.effect("an open file card hands over one private file per answered field", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const service = yield* SecretRequests.SecretRequests;
    const card = yield* leaveCard("courier", {
      delivery: "file",
      fields: [
        { name: "email", label: "Email" },
        { name: "code", label: "Code", optional: true },
      ],
    });
    // An app from before revisions sends none.
    const values = { email: "ada@example.invalid" };
    yield* service.answer({ ...card, answer: { type: "save", values } });
    const { text = "", kept } = yield* wake(card.threadId, card.turnItemId);
    assert.notInclude(kept, "ada@example.invalid");
    assert.notMatch(text, /^code: /m);
    const file = /^email: (.+)$/m.exec(text)?.[1] ?? "";
    assert.equal(yield* fs.readFileString(file), "ada@example.invalid");
    assert.equal((yield* fs.stat(file)).mode & 0o777, 0o600);
    assert.deepEqual(yield* storedNames, []);
  }).pipe(Effect.provide(layerTest())),
);

// fork: access-card
it.effect(
  "a card takes only a choice it offers, and each step of a sign-in keeps its own file",
  () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const service = yield* SecretRequests.SecretRequests;
      const card = yield* leaveCard("driver", {
        delivery: "file",
        forkAccess: { line: "Install the audio driver", saveIn: ["Agents vault"] },
      });
      const save = { type: "save", secret: "lantern-pass-7" } as const;
      const refused = (more: Partial<SecretRequestAnswerInput>) =>
        service.answer({ ...card, answer: save, ...more }).pipe(
          Effect.flip,
          Effect.map((error) => error.reason),
        );
      assert.equal(
        yield* refused({ forkChoices: { "": "Someone else's vault" } }),
        "fields_mismatch",
      );
      assert.equal(yield* refused({ forkChoices: { Account: "root" } }), "fields_mismatch");
      // A press would tell the agent that a value was given.
      assert.equal(yield* refused({ answer: { type: "act", act: "press" } }), "fields_mismatch");
      assert.equal(yield* refused({ answer: { type: "act", act: "vault" } }), "fields_mismatch");

      yield* service.answer({ ...card, forkChoices: { "": "once" }, answer: save });
      const { text = "", kept } = yield* wake(card.threadId, card.turnItemId, 2);
      assert.include(text, "Save in: nowhere, use it once");
      assert.include(text, "revision 3 and settledAs");
      const file = /^file: (.+)$/m.exec(text)?.[1] ?? "";
      assert.equal(yield* fs.readFileString(file), "lantern-pass-7");
      assert.notInclude(kept, "lantern-pass-7");
    }).pipe(Effect.provide(layerTest())),
);

it.effect("an answer that cannot reach its agent is refused and keeps nothing", () =>
  Effect.gen(function* () {
    const service = yield* SecretRequests.SecretRequests;
    const withdrawn = yield* leaveCard("withdrawn", {
      status: "cancelled",
      secretStatus: "cancelled",
    });
    const closed = yield* service.answer({ ...withdrawn, answer }).pipe(Effect.flip);
    assert.equal(closed.reason, "closed");

    const moved = yield* leaveCard(
      "moved",
      {},
      {
        handoff: {
          state: "departed",
          handoffId: "handoff:moved",
          environmentId: EnvironmentId.make("other-machine"),
          label: "Other machine",
          threadId: ThreadId.make("moved-there"),
        },
      },
    );
    const refused = yield* service.answer({ ...moved, answer }).pipe(Effect.flip);
    assert.equal(refused.reason, "record_failed");
    assert.deepEqual(yield* storedNames, []);
  }).pipe(Effect.provide(layerTest())),
);
