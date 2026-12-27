import { assert, it } from "@effect/vitest";
import { EventId, ProjectId, ScheduledTaskId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import { makeThread } from "../../testkit/PersistenceFixtures.ts";
import { makeScheduledTaskServiceLayer } from "../../testkit/ScheduledTaskHarness.ts";
import * as EventSink from "../orchestration-v2/EventSink.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";

const seedThread = (
  threadId: ThreadId,
  projectId: ProjectId,
  overrides: Parameters<typeof makeThread>[2] = {},
) =>
  Effect.gen(function* () {
    const eventSink = yield* EventSink.EventSinkV2;
    const now = yield* DateTime.now;
    yield* eventSink.write({
      events: [
        {
          id: EventId.make(`seed:thread:${threadId}:${DateTime.toEpochMillis(now)}`),
          type: "thread.created",
          threadId,
          occurredAt: now,
          payload: makeThread(threadId, now, { projectId, ...overrides }),
        },
      ],
    });
  });

it.effect(
  "schedules a bounded retry for a one-time task whose send fails transiently or during departing (D8)",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const projectId = ProjectId.make("project:test");
      const threadId = ThreadId.make("thread:once-retry");
      const layer = makeScheduledTaskServiceLayer({
        sql,
        scheduler: { register: () => Effect.void },
        decorateThreadManagement: (real) => ({
          ...real,
          sendToThread: (input) =>
            Effect.fail(
              new Orchestrator.OrchestratorThreadMovedError({
                commandId: input.commandId,
                threadId: input.threadId,
                label: "Work laptop",
                state: "departing",
              }),
            ),
        }),
      });
      yield* Effect.gen(function* () {
        yield* seedThread(threadId, projectId);
        const service = yield* ScheduledTaskService.ScheduledTaskService;
        const now = yield* DateTime.now;
        const runAt = DateTime.formatIso(DateTime.add(now, { seconds: 10 }));
        const { task } = yield* service.upsert({
          id: ScheduledTaskId.make("task:once-departing-d8"),
          title: "One-shot check",
          prompt: "Verify release",
          enabled: true,
          schedule: { type: "once", runAt },
          projectId,
          threadId,
          workspaceStrategy: { type: "root" },
          modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
          runtimeMode: "full-access",
          interactionMode: "default",
        });
        yield* TestClock.adjust("15 seconds");
        yield* service.runNow({ id: task.id });
        const [stored] = (yield* service.list()).tasks;
        assert.equal(stored?.lastRunStatus, "failed");
        assert.isTrue(stored?.enabled);
        assert.isNotNull(stored?.nextRunAt);
      }).pipe(Effect.provide(layer));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
