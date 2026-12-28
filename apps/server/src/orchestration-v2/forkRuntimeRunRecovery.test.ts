import { assert, it } from "@effect/vitest";
import { CommandId, EventId, MessageId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import {
  makeMcpTestBaseLayer,
  makeScriptedProviderAdapter,
} from "../../testkit/McpToolkitSupport.ts";
import { TEST_PROVIDER_DRIVER } from "../../testkit/PersistenceFixtures.ts";
import { CodexProviderCapabilities } from "./Adapters/CodexAdapterSupport.ts";
import * as EventSink from "./EventSink.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.4",
} satisfies ModelSelection;

const layerTest = makeMcpTestBaseLayer({
  name: "fork-runtime-run-recovery",
  adapterRegistry: ProviderAdapterRegistry.layerSingle(
    makeScriptedProviderAdapter({
      ...modelSelection,
      driver: TEST_PROVIDER_DRIVER,
      cwd: "/tmp/runtime-layer-settle-held-agent",
      capabilities: CodexProviderCapabilities,
      turns: [],
    }),
  ),
});

it.layer(layerTest)("OrchestrationV2LayerLive lifecycle", (it) => {
  it.effect(
    "does not settle a thread or cancel lower-ordinal held agent runs queued before a restart continuation",
    () =>
      Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const eventSink = yield* EventSink.EventSinkV2;
        const threadManagement = yield* ThreadManagementService.ThreadManagementService;
        const projectId = ProjectId.make("runtime-layer-settle-held-agent-project");
        const threadId = ThreadId.make("runtime-layer-settle-held-agent-thread");

        yield* orchestrator.dispatch({
          type: "thread.create",
          createdBy: "user",
          creationSource: "web",
          commandId: CommandId.make("runtime-layer-settle-held-agent-create"),
          threadId,
          projectId,
          title: "Settle held agent run",
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: "/tmp/runtime-layer-settle-held-agent",
        });
        // Run 1 active
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          createdBy: "user",
          creationSource: "web",
          commandId: CommandId.make("runtime-layer-settle-held-agent-m1"),
          threadId,
          messageId: MessageId.make("runtime-layer-settle-held-agent-m1"),
          text: "Start task.",
          attachments: [],
          modelSelection,
          dispatchMode: { type: "start_immediately" },
        });
        // Run 2 queued by another agent while run 1 is active
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          createdBy: "agent",
          creationSource: "mcp",
          commandId: CommandId.make("runtime-layer-settle-held-agent-m2"),
          threadId,
          messageId: MessageId.make("runtime-layer-settle-held-agent-m2"),
          text: "Follow-up work from another agent.",
          attachments: [],
          modelSelection,
          dispatchMode: { type: "queue_after_active" },
        });
        const beforeRestart = yield* orchestrator.getThreadProjection(threadId);
        const run1 = beforeRestart.runs[0]!;
        const run2 = beforeRestart.runs[1]!;
        assert.equal(run2.status, "queued");

        // Simulate restart with unresolved worktree so run 2 stays held while run 3 finishes.
        const now = yield* DateTime.now;
        yield* eventSink.write({
          commandId: CommandId.make("runtime-layer-settle-held-agent-restart"),
          events: [
            {
              id: EventId.make("runtime-layer-settle-held-agent-r1-cancel"),
              type: "run.updated",
              threadId,
              runId: run1.id,
              occurredAt: now,
              payload: {
                ...run1,
                status: "cancelled",
                completedAt: now,
                workspacePreparation: { type: "worktree", baseRef: "main" },
                startedAt: null,
              },
            },
            {
              id: EventId.make("runtime-layer-settle-held-agent-r2-hold"),
              type: "run.updated",
              threadId,
              runId: run2.id,
              occurredAt: now,
              payload: { ...run2, queueHeld: true },
            },
          ],
        });
        yield* orchestrator.dispatch({
          type: "message.dispatch",
          createdBy: "system",
          creationSource: "server",
          commandId: CommandId.make("runtime-layer-settle-held-agent-m3"),
          threadId,
          messageId: MessageId.make("runtime-layer-settle-held-agent-m3"),
          text: "Continue after restart.",
          attachments: [],
          modelSelection,
          dispatchMode: { type: "start_immediately" },
          restartContinuationOfRunId: run1.id,
        });
        const afterRestart = yield* orchestrator.getThreadProjection(threadId);
        const run3 = afterRestart.runs.find((candidate) => candidate.ordinal === 3)!;
        assert.isDefined(run3);

        // Mark worktree unresolved so releaseUnattendedHolds keeps run 2 held when run 3 finishes.
        yield* eventSink.write({
          commandId: CommandId.make("runtime-layer-settle-held-agent-wt-missing"),
          events: [
            {
              id: EventId.make("runtime-layer-settle-held-agent-wt-missing"),
              type: "thread.metadata-updated",
              threadId,
              occurredAt: now,
              payload: { ...afterRestart.thread, worktreePath: null, updatedAt: now },
            },
          ],
        });

        // Agent on run 3 requests self-settle before finishing; await closeAfterRun directly.
        const closing = yield* threadManagement
          .closeAfterRun({
            action: "settle",
            projectId,
            threadId,
            runId: run3.id,
          })
          .pipe(Effect.forkChild({ startImmediately: true }));
        yield* eventSink.write({
          commandId: CommandId.make("runtime-layer-settle-held-agent-r3-complete"),
          events: [
            {
              id: EventId.make("runtime-layer-settle-held-agent-r3-complete"),
              type: "run.updated",
              threadId,
              runId: run3.id,
              occurredAt: now,
              payload: { ...run3, status: "completed", startedAt: now, completedAt: now },
            },
          ],
        });
        yield* Fiber.join(closing);

        const finalProjection = yield* orchestrator.getThreadProjection(threadId);
        const finalRun2 = finalProjection.runs.find((candidate) => candidate.id === run2.id)!;
        assert.notEqual(finalRun2.status, "cancelled");
        assert.isNull(finalProjection.thread.settledOverride);
      }),
  );
});
