// fork: bots -- tests bot-thread handoff packing, atomic Inbox/schedule import, older-peer refusal, and send forwarding.
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import {
  CommandId,
  EnvironmentId,
  EventId,
  NodeId,
  ProjectId,
  RuntimeRequestId,
  ScheduledTaskId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import { ForkBotId } from "@t3tools/contracts/forkBots";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import { forkRedirectDepartedBotSend } from "../../mcp/forkBotRedirect.ts";
import type * as McpInvocationContext from "../../mcp/McpInvocationContext.ts";
import { CodexProviderCapabilities } from "../../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as CommandReceiptStore from "../../orchestration-v2/CommandReceiptStore.ts";
import * as EventSink from "../../orchestration-v2/EventSink.ts";
import * as EventStore from "../../orchestration-v2/EventStore.ts";
import { makeForkBotQueue } from "../../orchestration-v2/ForkBotQueue.ts";
import { forkImportBotSchedules } from "../../orchestration-v2/forkBotImport.ts";
import { makeForkInboxIndex } from "../../orchestration-v2/ForkInboxIndex.ts";
import * as Orchestrator from "../../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../../orchestration-v2/ProviderAdapterRegistry.ts";
import * as ThreadImportService from "../../orchestration-v2/ThreadImportService.ts";
import * as ThreadManagement from "../../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../../persistence/Sqlite.ts";
import * as ScheduledTaskService from "../../scheduledTasks/ScheduledTaskService.ts";
import * as ServerSettings from "../../serverSettings.ts";
import { makeThread } from "../../../testkit/PersistenceFixtures.ts";
import * as ProviderReplayHarness from "../../../testkit/ProviderReplayHarness.ts";
import { makeScheduledTaskServiceLayer } from "../../../testkit/ScheduledTaskHarness.ts";
import * as PeerForwarding from "../PeerForwarding.ts";
import {
  FORK_BOT_OLDER_PEER_REFUSAL,
  forkBotContinuationSuffix,
  forkBotHandoffServices,
  forkBotImportError,
} from "./forkBotHandoff.ts";

const modelSelection = { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" };

const codexAdapter: ProviderAdapter.ProviderAdapter["Service"] = {
  instanceId: ProviderInstanceId.make("codex"),
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" }),
  openSession: () => Effect.die("forkBotHandoff test does not open provider sessions"),
};

const makeTestLayer = () => {
  const layerDatabase = SqlitePersistence.layerMemory;
  const layerStores = Layer.mergeAll(
    layerDatabase,
    EventStore.layer.pipe(Layer.provideMerge(layerDatabase)),
    ProjectionStore.layer.pipe(Layer.provideMerge(layerDatabase)),
  );
  const layerOrchestrator = ProviderReplayHarness.layerWithRegistry(
    { name: "bot-handoff-test" },
    ProviderAdapterRegistry.layerFromAdapters([codexAdapter]),
    { databaseLayer: layerDatabase, runEffectWorker: false },
  );
  const layerThreads = ThreadManagement.layer.pipe(
    Layer.provideMerge(CommandReceiptStore.layer.pipe(Layer.provide(layerDatabase))),
    Layer.provideMerge(Layer.merge(layerOrchestrator, ServerSettings.layerTest())),
    Layer.provideMerge(EventSink.layer.pipe(Layer.provide(layerStores))),
    Layer.provideMerge(layerStores),
  );
  return ThreadImportService.layer.pipe(
    Layer.provideMerge(layerThreads),
    Layer.provideMerge(NodeCrypto.layer),
  );
};

it.effect(
  "packs bot state, restores pending Inbox items & schedules, and hides departed source from Inbox",
  () =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const threads = yield* ThreadManagement.ThreadManagementService;
      const imports = yield* ThreadImportService.ThreadImportService;
      const sink = yield* EventSink.EventSinkV2;
      const sql = yield* SqlClient.SqlClient;

      const projectId = ProjectId.make("project:bots");
      const sourceThreadId = ThreadId.make("thread:source-bot");
      const now = DateTime.makeUnsafe("2026-12-25T19:00:00.000Z");
      const nowIso = DateTime.formatIso(now);

      yield* orchestrator.dispatch({
        type: "thread.create",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make("cmd:create-bot"),
        threadId: sourceThreadId,
        projectId,
        title: "Infra",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      });
      yield* orchestrator.dispatch({
        type: "thread.bot.set",
        commandId: CommandId.make("cmd:set-bot"),
        threadId: sourceThreadId,
        botId: ForkBotId.make("infra"),
      });
      yield* orchestrator.dispatch({
        type: "thread.bot.report",
        commandId: CommandId.make("cmd:report"),
        threadId: sourceThreadId,
        asks: 1,
        due: false,
        status: "Waiting on move",
        items: [
          {
            id: "INF-1",
            kind: "decide",
            title: "Move to Mini?",
            summary: "Decide whether to migrate Infra to Mac Mini.",
          },
        ],
        updates: [{ text: "The venue paid", story: "venue" }],
      });
      yield* orchestrator.dispatch({
        type: "thread.bot.inbox",
        commandId: CommandId.make("cmd:inbox"),
        threadId: sourceThreadId,
        add: { messageId: "note-1", text: "pending note from peer" },
      });

      const requestId = RuntimeRequestId.make("fork:inbox:move-test:0");
      const nodeId = NodeId.make("node:move-test");
      yield* sink.write({
        events: [
          {
            id: EventId.make("ev:node"),
            type: "node.updated",
            threadId: sourceThreadId,
            nodeId,
            occurredAt: now,
            payload: {
              id: nodeId,
              threadId: sourceThreadId,
              runId: null,
              parentNodeId: null,
              rootNodeId: nodeId,
              kind: "user_input_request",
              status: "waiting",
              countsForRun: false,
              runtimeRequestId: requestId,
              checkpointScopeId: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              startedAt: now,
              completedAt: null,
            },
          },
          {
            id: EventId.make("ev:item"),
            type: "turn-item.updated",
            threadId: sourceThreadId,
            nodeId,
            occurredAt: now,
            payload: {
              id: TurnItemId.make("item:move-test"),
              threadId: sourceThreadId,
              runId: null,
              nodeId,
              parentItemId: null,
              ordinal: 1,
              type: "user_input_request",
              status: "waiting",
              title: null,
              providerThreadId: null,
              providerTurnId: null,
              nativeItemRef: null,
              startedAt: now,
              updatedAt: now,
              completedAt: null,
              requestId,
              responseMode: "message",
              questions: [
                {
                  id: "q1",
                  header: "Move",
                  question: "Approve Mini migration?",
                  options: [{ label: "Yes", description: "Proceed" }],
                },
              ],
            },
          },
          {
            id: EventId.make("ev:req"),
            type: "runtime-request.updated",
            threadId: sourceThreadId,
            nodeId,
            occurredAt: now,
            payload: {
              id: requestId,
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
        ],
      });

      // Seed one enabled interval schedule and one enabled webhook schedule on source.
      yield* sql`
      INSERT INTO scheduled_tasks ${sql.insert([
        {
          task_id: "task:interval-1",
          title: "Hourly infra check",
          prompt: "Check Mini health",
          enabled: 1,
          schedule_json: '{"type":"interval","everyMs":3600000}',
          project_id: projectId,
          thread_id: sourceThreadId,
          thread_mode: "continue",
          send_mode: "queue",
          workspace_strategy_json: '{"type":"root"}',
          model_selection_json: '{"instanceId":"codex","model":"gpt-5.4"}',
          runtime_mode: "full-access",
          interaction_mode: "default",
          gate_script: "/bin/true",
          created_by: "user",
          creation_source: "web",
          created_at: nowIso,
          updated_at: nowIso,
          next_run_at: nowIso,
          last_run_at: null,
          last_run_status: "never",
          last_run_error: null,
          run_count: 0,
        },
        {
          task_id: "task:webhook-1",
          title: "GitHub hook",
          prompt: "Handle hook",
          enabled: 1,
          schedule_json: '{"type":"webhook","signature":null}',
          project_id: projectId,
          thread_id: sourceThreadId,
          thread_mode: "continue",
          send_mode: "queue",
          workspace_strategy_json: '{"type":"root"}',
          model_selection_json: '{"instanceId":"codex","model":"gpt-5.4"}',
          runtime_mode: "full-access",
          interaction_mode: "default",
          gate_script: null,
          created_by: "user",
          creation_source: "web",
          created_at: nowIso,
          updated_at: nowIso,
          next_run_at: null,
          last_run_at: null,
          last_run_status: "never",
          last_run_error: null,
          run_count: 0,
        },
      ])}
    `;

      const services = yield* forkBotHandoffServices;
      const sourceProjection = yield* orchestrator.getThreadProjection(sourceThreadId);
      const packed = yield* services.pack(sourceProjection.thread, threads);
      expect(packed?.botId).toBe("infra");
      expect(packed?.botReport?.status).toBe("Waiting on move");
      expect(packed?.botInbox?.map((m) => m.messageId)).toEqual(["note-1"]);
      expect(packed?.pendingRequests?.map((r) => r.requestId)).toEqual([requestId]);
      // Only the non-webhook schedule is packed for migration.
      expect(packed?.schedules?.map((s) => s.taskId)).toEqual([
        ScheduledTaskId.make("task:interval-1"),
      ]);

      const imported = yield* imports.importThread({
        source: {
          environmentId: EnvironmentId.make("env-source"),
          threadId: sourceThreadId,
          handoffId: "handoff-bot-1",
        },
        projectId,
        title: "Infra",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        messages: [{ role: "user", text: "status?", createdAt: nowIso }],
        continuationPrompt: "Continue on Mini.",
        linkOrigin: undefined,
        forkBot: packed,
      });

      // Verify schedules are recreated idempotently via ScheduledTaskService.
      const upserted: Array<{
        id: string;
        threadId: string | undefined;
        gateScript: string | null | undefined;
      }> = [];
      const fakeScheduler = ScheduledTaskService.ScheduledTaskService.of({
        list: () =>
          Effect.succeed({
            tasks: upserted.map((entry) => ({ id: ScheduledTaskId.make(entry.id) })) as never,
          }),
        upsert: (input: {
          readonly id?: string;
          readonly threadId?: string;
          readonly gateScript?: string | null;
        }) =>
          Effect.sync(() => {
            upserted.push({
              id: input.id ?? "",
              threadId: input.threadId,
              gateScript: input.gateScript,
            });
            return {} as never;
          }),
      } as never);

      yield* forkImportBotSchedules(
        imported,
        projectId,
        { source: { handoffId: "handoff-bot-1" }, forkBot: packed },
        "full-access",
        "default",
      ).pipe(Effect.provideService(ScheduledTaskService.ScheduledTaskService, fakeScheduler));
      // Calling a second time (retry) skips already-created migrated schedules.
      yield* forkImportBotSchedules(
        { ...imported, created: false },
        projectId,
        { source: { handoffId: "handoff-bot-1" }, forkBot: packed },
        "full-access",
        "default",
      ).pipe(Effect.provideService(ScheduledTaskService.ScheduledTaskService, fakeScheduler));

      expect(upserted).toEqual([
        {
          id: "handoff:handoff-bot-1:task:interval-1",
          threadId: imported.threadId,
          gateScript: "/bin/true",
        },
      ]);

      // Mark source departed and disable its migrated schedules.
      yield* orchestrator.dispatch({
        type: "thread.handoff.update",
        commandId: CommandId.make("cmd:depart"),
        threadId: sourceThreadId,
        expected: null,
        handoff: {
          state: "departed",
          handoffId: "handoff-bot-1",
          environmentId: EnvironmentId.make("env-mini"),
          label: "Mac Mini",
          threadId: imported.threadId,
        },
      });
      yield* services.onDeparted(sourceThreadId, packed);

      const taskStates = yield* sql<{ readonly task_id: string; readonly enabled: number }>`
      SELECT task_id, enabled FROM scheduled_tasks ORDER BY task_id
    `;
      expect(taskStates).toEqual([
        { task_id: "task:interval-1", enabled: 0 },
        { task_id: "task:webhook-1", enabled: 1 },
      ]);

      // Inbox and bot queue show only the imported live copy, never the departed source copy.
      const inboxIndex = yield* makeForkInboxIndex;
      const inbox = yield* inboxIndex.list();
      expect(inbox.rows.map((row) => [row.threadId, row.itemId ?? row.key])).toEqual([
        [imported.threadId, requestId],
        [imported.threadId, "INF-1"],
      ]);
      expect(inbox.updates.map(({ threadId, text }) => [threadId, text])).toEqual([
        [imported.threadId, "The venue paid"],
      ]);
      const readQueue = yield* makeForkBotQueue;
      const queue = yield* readQueue;
      expect(queue.entries.map((entry) => [entry.threadId, entry.item.id])).toEqual([
        [imported.threadId, "INF-1"],
      ]);
    }).pipe(Effect.provide(makeTestLayer())),
);

it.effect(
  "redirects t3_thread_send for a departed bot thread to its destination machine and guards against loops",
  () =>
    Effect.gen(function* () {
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const sourceThreadId = ThreadId.make("thread:departed-bot");
      const destinationThreadId = ThreadId.make("thread:import:dest-bot");
      const destinationEnvId = EnvironmentId.make("env-mini");

      yield* orchestrator.dispatch({
        type: "thread.create",
        createdBy: "user",
        creationSource: "web",
        commandId: CommandId.make("cmd:create-departed"),
        threadId: sourceThreadId,
        projectId: ProjectId.make("project:bots"),
        title: "Infra",
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      });
      yield* orchestrator.dispatch({
        type: "thread.bot.set",
        commandId: CommandId.make("cmd:set-departed"),
        threadId: sourceThreadId,
        botId: ForkBotId.make("infra"),
      });
      yield* orchestrator.dispatch({
        type: "thread.handoff.update",
        commandId: CommandId.make("cmd:mark-departed"),
        threadId: sourceThreadId,
        expected: null,
        handoff: {
          state: "departed",
          handoffId: "handoff-redirect-1",
          environmentId: destinationEnvId,
          label: "Mac Mini",
          threadId: destinationThreadId,
        },
      });

      const forwarded = yield* Ref.make<Array<{ environmentId: string; input: unknown }>>([]);
      const fakeForwarding = PeerForwarding.PeerForwarding.of({
        call: (_scope: unknown, _tool: unknown, environmentId: string, input: unknown) =>
          Ref.update(forwarded, (items) => [...items, { environmentId, input }]).pipe(
            Effect.as({
              threadId: destinationThreadId,
              delivery: "inbox",
              messageId: "msg-fwd",
            }),
          ),
      } as never);

      const localScope: McpInvocationContext.McpInvocationScope = {
        environmentId: EnvironmentId.make("env-source"),
        capabilities: new Set(["orchestration"]),
        issuedAt: 0,
        requestNamespace: "test",
        thread: undefined,
        client: undefined,
      };
      const result = yield* forkRedirectDepartedBotSend(localScope, {
        threadId: sourceThreadId,
        message: "hello after move",
        mode: "inbox",
      }).pipe(Effect.provideService(PeerForwarding.PeerForwarding, fakeForwarding));

      expect(result).toEqual({
        threadId: destinationThreadId,
        delivery: "inbox",
        messageId: "msg-fwd",
      });
      expect(yield* Ref.get(forwarded)).toEqual([
        {
          environmentId: destinationEnvId,
          input: {
            threadId: destinationThreadId,
            message: "hello after move",
            mode: "inbox",
          },
        },
      ]);

      // A request already arriving from the destination machine does not loop back.
      const loopScope: McpInvocationContext.McpInvocationScope = {
        ...localScope,
        client: {
          sessionId: "sess-1",
          label: "Mac Mini",
          access: "full-access",
          linked: true,
          senderThread: {
            environmentId: destinationEnvId,
            threadId: destinationThreadId,
            title: "Infra",
          },
        },
      };
      const loopFailure = yield* forkRedirectDepartedBotSend(loopScope, {
        threadId: sourceThreadId,
        message: "loop guard",
        mode: "inbox",
      }).pipe(Effect.provideService(PeerForwarding.PeerForwarding, fakeForwarding), Effect.flip);
      expect(loopFailure.code).toBe("thread_not_sendable");
      expect(loopFailure.message).toContain(destinationThreadId);
    }).pipe(Effect.provide(makeTestLayer())),
);

it.effect("a one-time schedule that comes due while its bot moves is still due there", () =>
  Effect.gen(function* () {
    const sink = yield* EventSink.EventSinkV2;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const scheduler = yield* ScheduledTaskService.ScheduledTaskService;
    const sql = yield* SqlClient.SqlClient;
    const projectId = ProjectId.make("project:once");
    const source = makeThread(ThreadId.make("thread:once-source"), yield* DateTime.now, {
      projectId,
      botId: ForkBotId.make("infra"),
    });
    const moved = makeThread(ThreadId.make("thread:once-moved"), yield* DateTime.now, {
      projectId,
    });
    yield* sink.write({
      events: [source, moved].map((thread) => ({
        id: EventId.make(`seed:${thread.id}`),
        type: "thread.created" as const,
        threadId: thread.id,
        occurredAt: thread.createdAt,
        payload: thread,
      })),
    });
    const add = (id: string, runAt: string) =>
      scheduler.upsert({
        id: ScheduledTaskId.make(id),
        title: id,
        prompt: "Remind me",
        enabled: true,
        schedule: { type: "once", runAt },
        projectId,
        threadId: source.id,
        threadMode: "continue",
        workspaceStrategy: { type: "root" },
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
      });
    yield* add("task:due", "2026-12-25T19:01:00.000Z");
    yield* add("task:later", "2026-12-26T09:00:00.000Z");
    yield* add("task:done", "2026-12-25T19:02:00.000Z");
    // A finished one-time task stays enabled with no next run.
    yield* sql`
      UPDATE scheduled_tasks SET next_run_at = NULL, last_run_status = 'succeeded'
      WHERE task_id = 'task:done'
    `;

    const viaScheduler = yield* forkBotHandoffServices;
    const viaSql = yield* forkBotHandoffServices.pipe(
      Effect.updateContext((context: Context.Context<never>) =>
        Context.omit(ScheduledTaskService.ScheduledTaskService)(context),
      ),
    );
    const packed = yield* viaScheduler.pack(source, threads);
    for (const pack of [packed, yield* viaSql.pack(source, threads)]) {
      expect(pack?.schedules?.map((schedule) => schedule.taskId)).toEqual([
        "task:due",
        "task:later",
      ]);
    }

    // The move takes longer than the time left. The scheduler's own loop is not what is tested.
    yield* sql`UPDATE scheduled_tasks SET enabled = 0`;
    yield* TestClock.setTime(Date.parse("2026-12-25T19:04:00.000Z"));
    // An older source also sends one-time tasks that finished long ago.
    const stale = packed?.schedules?.slice(0, 1).map((schedule) => ({
      ...schedule,
      taskId: ScheduledTaskId.make("task:stale"),
      schedule: { type: "once" as const, runAt: "2026-12-25T18:00:00.000Z" },
    }));
    yield* forkImportBotSchedules(
      { created: true, threadId: moved.id },
      projectId,
      {
        source: { handoffId: "handoff-once" },
        forkBot: packed && {
          ...packed,
          schedules: [...(packed.schedules ?? []), ...(stale ?? [])],
        },
      },
      "full-access",
      "default",
    );
    const { tasks } = yield* scheduler.list();
    expect(
      tasks
        .filter((task) => task.threadId === moved.id)
        .map((task) => [task.id, task.nextRunAt])
        .toSorted(),
    ).toEqual([
      ["handoff:handoff-once:task:due", "2026-12-25T19:04:10.000Z"],
      ["handoff:handoff-once:task:later", "2026-12-26T09:00:00.000Z"],
    ]);
  }).pipe(
    Effect.provide(makeScheduledTaskServiceLayer()),
    // Set before the scheduler starts, or it ticks through every second since 1970.
    (test) => TestClock.setTime(Date.parse("2026-12-25T19:00:00.000Z")).pipe(Effect.andThen(test)),
  ),
);

it("maps older-peer forkBot rejections and keeps webhook-only schedule notices", () => {
  const refusesArg = (failure: OrchestratorMcpFailure, name: string) =>
    failure.message.includes(`"${name}"`);
  const olderPeerFailure = new OrchestratorMcpFailure({
    code: "invalid_request",
    message:
      'Invalid parameters for tool \'t3_thread_import\': Unknown argument "forkBot". Accepted arguments: "source"',
  });
  const mapped = forkBotImportError(olderPeerFailure, refusesArg);
  expect(mapped.code).toBe("invalid_request");
  expect(mapped.message).toBe(FORK_BOT_OLDER_PEER_REFUSAL);

  const suffix = forkBotContinuationSuffix(
    {
      botId: ForkBotId.make("infra"),
      schedules: [
        {
          taskId: ScheduledTaskId.make("task:interval-1"),
          title: "Hourly" as never,
          prompt: "Check" as never,
          schedule: { type: "interval", everyMs: 3_600_000 },
          threadMode: "continue",
          modelSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
        },
      ],
    },
    "\n\nScheduled tasks on the source machine still point to the old thread:\n- Hourly (task:interval-1, interval): Check\n- Hook (task:webhook-1, webhook): Handle",
  );
  expect(suffix).toContain("Bot state moved automatically for `infra`");
  expect(suffix).toContain("1 scheduled task");
  expect(suffix).toContain("Webhook scheduled tasks stay host-specific");
  expect(suffix).toContain("task:webhook-1");
  expect(suffix).not.toContain("task:interval-1");
});
