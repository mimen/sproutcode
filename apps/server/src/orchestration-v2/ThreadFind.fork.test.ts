import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it, describe } from "@effect/vitest";
import {
  EventId,
  MessageId,
  RunId,
  RuntimeRequestId,
  TurnItemId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import {
  makeThread,
  makeRun,
  makeTurnItem,
  threadCreatedEvent,
  runEvent,
  turnItemUpdatedEvent,
} from "../../testkit/PersistenceFixtures.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as EventStore from "./EventStore.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProjectStore from "./ProjectStore.ts";

const layerTest = Layer.mergeAll(
  EventStore.layer,
  ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest)),
  ProjectStore.layer,
).pipe(Layer.provideMerge(SqlitePersistence.layerMemory));

const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 8, 27, 0, minute));

const createProject = (projectId: ProjectId) =>
  Effect.flatMap(ProjectStore.ProjectStoreV2, (projects) =>
    projects.apply({
      sequence: 0,
      eventId: EventId.make(`created:${projectId}`),
      aggregateKind: "project",
      aggregateId: projectId,
      occurredAt: DateTime.formatIso(at(0)),
      commandId: null,
      causationEventId: null,
      correlationId: null,
      metadata: {},
      type: "project.created",
      payload: {
        projectId,
        title: projectId,
        workspaceRoot: `/work/${projectId}`,
        defaultModelSelection: null,
        scripts: [],
        createdAt: DateTime.formatIso(at(0)),
        updatedAt: DateTime.formatIso(at(0)),
      },
    }),
  );

const threadId = ThreadId.make("thread:find");
const projectId = ProjectId.make("project:find");
const runId = RunId.make("run:find");

const commit = Effect.fn("ThreadFindTest.commit")(function* (
  events: readonly OrchestrationV2DomainEvent[],
) {
  const store = yield* EventStore.EventStoreV2;
  const projection = yield* ProjectionStore.ProjectionStoreV2;
  yield* store.append({ events });
  yield* Effect.forEach(events, projection.apply, { discard: true });
});

describe("V2 thread find", () => {
  it.effect("finds the context and answer on the same decision card", () =>
    Effect.gen(function* () {
      yield* createProject(projectId);
      yield* commit([
        threadCreatedEvent("thread:find-created", makeThread(threadId, at(0), { projectId })),
        runEvent("run:find-created", "run.created", makeRun(threadId, runId, at(1))),
      ]);
      const projection = yield* ProjectionStore.ProjectionStoreV2;
      const requestId = RuntimeRequestId.make("fork:inbox:demo:0");
      const id = "item:" + requestId;
      const item = makeTurnItem(threadId, TurnItemId.make(id), at(1), {
        runId,
        type: "user_input_request",
        requestId,
        responseMode: "message",
        questions: [
          {
            id: "decision-1",
            question: "Which intro?",
            header: "Concertina arrangement",
            forkRevision: 1,
            forkContext: "The **accordion** is louder.",
            options: [],
          },
        ],
        questionAnswer: {
          requestId,
          answers: { "decision-1": "acoustic" },
          attachmentsByQuestionId: {},
        },
      });
      yield* commit([turnItemUpdatedEvent(id, item)]);
      for (const query of ["accordion", "acoustic", "Concertina arrangement", "Which intro?"]) {
        const hit = yield* projection.searchThread({ threadId, query });
        assert.equal(hit.totalMatches, 1);
        assert.equal(hit.navigation?.[0]?.entryId, id);
      }
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("finds a replaced decision on its own row, and nothing of the open one", () =>
    Effect.gen(function* () {
      yield* createProject(projectId);
      yield* commit([
        threadCreatedEvent("thread:find-created", makeThread(threadId, at(0), { projectId })),
        runEvent("run:find-created", "run.created", makeRun(threadId, runId, at(1))),
      ]);
      const projection = yield* ProjectionStore.ProjectionStoreV2;
      const requestId = RuntimeRequestId.make("fork:inbox:demo:0");
      const id = "item:" + requestId;
      const version = (revision: number, question: string, forkContext: string) => ({
        id: `decision-${revision}`,
        question,
        header: "Venue",
        forkRevision: revision,
        forkContext,
        options: [{ label: "Yes", description: "Pay for the loft" }],
      });
      yield* commit([
        turnItemUpdatedEvent(
          id,
          makeTurnItem(threadId, TurnItemId.make(id), at(1), {
            runId,
            type: "user_input_request",
            requestId,
            responseMode: "message",
            status: "waiting",
            completedAt: null,
            forkPriorQuestions: [
              version(1, "Book the barn?", "The barn holds ninety."),
              version(2, "Book the barn?", "The barn holds eighty."),
            ],
            questions: [version(3, "Book the loft?", "The loft holds sixty.")],
          }),
        ),
      ]);
      const find = (query: string) =>
        projection
          .searchThread({ threadId, query })
          .pipe(
            Effect.map(({ navigation }) =>
              navigation?.map(({ entryId, count }) => [entryId, count]),
            ),
          );
      assert.deepEqual(yield* find("eighty"), [[`${id}:v2`, 1]]);
      // A small edit replaced it in place, so nothing shows it any more.
      assert.isEmpty((yield* find("ninety")) ?? []);
      assert.deepEqual(yield* find("the loft"), [[`${id}:v2`, 1]]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("goes through answers in the order they arrived", () =>
    Effect.gen(function* () {
      yield* createProject(projectId);
      yield* commit([
        threadCreatedEvent("thread:find-created", makeThread(threadId, at(0), { projectId })),
        runEvent("run:find-created", "run.created", makeRun(threadId, runId, at(1))),
      ]);
      const projection = yield* ProjectionStore.ProjectionStoreV2;
      const requestId = RuntimeRequestId.make("fork:inbox:demo:0");
      const id = TurnItemId.make("item:" + requestId);
      const text = "The loft is free.";
      yield* commit([
        turnItemUpdatedEvent(
          id,
          makeTurnItem(threadId, id, at(1), {
            runId,
            ordinal: 1,
            type: "user_input_request",
            requestId,
            responseMode: "message",
            questions: [
              {
                id: "decision-1",
                question: "Book it?",
                header: "Venue",
                forkRevision: 1,
                forkContext: text,
                options: [],
              },
            ],
            questionAnswer: {
              requestId,
              answers: { "decision-1": "Yes" },
              attachmentsByQuestionId: {},
            },
          }),
        ),
        turnItemUpdatedEvent(
          "reply",
          makeTurnItem(threadId, TurnItemId.make("reply"), at(2), {
            runId,
            ordinal: 2,
            type: "assistant_message",
            messageId: MessageId.make("reply"),
            text,
            streaming: false,
          }),
        ),
        turnItemUpdatedEvent(
          "answer",
          makeTurnItem(threadId, TurnItemId.make("answer"), at(3), {
            runId,
            ordinal: 3,
            type: "user_message",
            messageId: MessageId.make(`async-answer:${requestId}`),
            createdBy: "user",
            creationSource: "web",
            inputIntent: "turn_start",
            text,
            attachments: [],
          }),
        ),
      ]);
      const hits = yield* projection.searchThread({ threadId, query: "loft" });
      assert.deepEqual(
        hits.navigation?.map(({ entryId }) => String(entryId)),
        ["reply", String(id)],
      );
    }).pipe(Effect.provide(layerTest)),
  );
});
