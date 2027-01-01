import { assert, it } from "@effect/vitest";
import { CommandId, EventId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkItemFeedback } from "@t3tools/contracts/forkFeedback";
import { type ForkInboxAct, forkInboxItemRequestId } from "@t3tools/contracts/forkInbox";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import {
  OrchestrationV2AppThreadJson,
  type OrchestrationV2DomainEvent,
} from "@t3tools/contracts/orchestrationV2";

import * as ForkFeedback from "../mcp/forkFeedback.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { makeThread, threadCreatedEvent } from "../../testkit/PersistenceFixtures.ts";
import * as EventSink from "./EventSink.ts";
import * as EventStore from "./EventStore.ts";
import { actOnInbox } from "./ForkInboxAct.ts";
import { makeForkInboxIndex } from "./ForkInboxIndex.ts";
import { ensureForkItemFeedback, saveForkItemFeedback } from "./forkItemFeedbackTable.ts";
import * as ProjectionStore from "./ProjectionStore.ts";

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T00:00:00.000Z`;
const stores = Layer.mergeAll(
  ForkFeedback.layer,
  EventStore.layer,
  ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest)),
).pipe(Layer.provideMerge(SqlitePersistence.layerMemory));
const TestLayer = EventSink.layer.pipe(Layer.provideMerge(stores));

const insertThread = Effect.fn("insertThread")(function* (id: string, state: object) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO orchestration_v2_projection_threads (
      thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
      created_at, updated_at, archived_at, deleted_at, payload_json
    ) VALUES (${id}, 'project-1', ${id}, 'codex', 'full-access', 'default', ${day(1)}, ${day(1)},
      NULL, NULL, ${JSON.stringify(state)})`;
});
const report = (more: object) => ({ asks: 0, status: "", due: false, reportedAt: day(1), ...more });
const savedRows = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql<
    Record<"thread_id" | "item_id" | "title" | "rating" | "rated_at", string> &
      Record<"kinds_json" | "reason" | "scope", string | null>
  >`
    SELECT thread_id, item_id, title, kinds_json, rating, reason, scope, rated_at
    FROM fork_item_feedback ORDER BY rated_at, item_id`,
);

it.effect("moves every old rating out of the reports once, and only newer ones after that", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const rated = (id: string, n: number, more: object = {}) => ({
      id,
      text: `Ferry ${id} is late`,
      at: day(1),
      botId: "travel",
      kinds: ["Delays"],
      rating: "less",
      ratedAt: day(n),
      ...more,
    });
    const before = report({
      updates: [{ id: "open", text: "North Bay Ferries wrote", at: day(1) }],
      loweredUpdates: [{ id: "low", botId: "travel", at: day(1) }],
    });
    yield* insertThread("travel", {
      botId: "travel",
      botReport: {
        ...before,
        ratedUpdates: [
          rated("a", 2, { reason: "Delays" }),
          rated("b", 3, { scope: "bot", url: "https://example.com" }),
        ],
      },
    });
    yield* insertThread("plain", { botId: null, note: 'says "ratedUpdates" and no more' });
    yield* ensureForkItemFeedback(sql);
    const moved = yield* savedRows;
    assert.deepEqual(
      moved.map((row) => ({ ...row })),
      [
        {
          thread_id: "travel",
          item_id: "a",
          title: "Ferry a is late",
          kinds_json: '["Delays"]',
          rating: "less",
          reason: "Delays",
          scope: null,
          rated_at: day(2),
        },
        {
          thread_id: "travel",
          item_id: "b",
          title: "Ferry b is late",
          kinds_json: '["Delays"]',
          rating: "less",
          reason: null,
          scope: "bot",
          rated_at: day(3),
        },
      ],
    );
    const payload = sql<{ readonly report: string }>`
      SELECT json_extract(payload_json, '$.botReport') AS report
      FROM orchestration_v2_projection_threads WHERE thread_id = 'travel'`;
    assert.deepEqual(JSON.parse((yield* payload)[0]!.report), before);

    yield* ensureForkItemFeedback(sql);
    assert.deepEqual(yield* savedRows, moved);

    // An older build ran in between and wrote a later rating, and one this table changed since.
    yield* sql`UPDATE orchestration_v2_projection_threads
      SET payload_json = json_set(payload_json, '$.botReport.ratedUpdates', json(${JSON.stringify([
        rated("a", 9, { rating: "more" }),
        rated("b", 1, { rating: "more" }),
      ])})) WHERE thread_id = 'travel'`;
    yield* ensureForkItemFeedback(sql);
    assert.deepEqual(
      (yield* savedRows).map(({ item_id, rating }) => [item_id, rating]),
      [
        ["b", "less"],
        ["a", "more"],
      ],
    );
  }).pipe(Effect.provide(TestLayer)),
);

const Kept = OrchestrationV2AppThreadJson.mapFields(({ botReport }) => ({ botReport }));
const decodeKept = Schema.decodeSync(Kept);
const encodeKept = Schema.encodeSync(Kept);

it("drops the ratings an event from before still holds when its thread is written again", () => {
  const old = report({
    ratedUpdates: [
      { id: "a", text: "Late", at: day(1), botId: "b", rating: "less", ratedAt: day(2) },
    ],
  });
  const read = decodeKept({ botReport: old });
  assert.deepEqual(encodeKept(read), { botReport: report({}) });
});

const bookings = ThreadId.make("bookings");
/** Sends one Inbox command the way the server does, and writes what it changed. */
const act = Effect.fn("act")(function* (id: string, change: ForkInboxAct["change"]) {
  const sink = yield* EventSink.EventSinkV2;
  const changes = yield* actOnInbox(
    { type: "fork.inbox.act", threadId: bookings, commandId: CommandId.make(id), change },
    yield* ProjectionStore.ProjectionStoreV2,
  );
  const events = changes.map(
    (event, at) => ({ ...event, id: EventId.make(`${id}:${at}`) }) as OrchestrationV2DomainEvent,
  );
  if (events.length) yield* sink.write({ events });
  return events.map(({ type }) => type);
});

it.effect("keeps feedback on a request wherever the request goes, and never moves it", () =>
  Effect.gen(function* () {
    const sink = yield* EventSink.EventSinkV2;
    const store = yield* ProjectionStore.ProjectionStoreV2;
    const index = yield* makeForkInboxIndex;
    const now = yield* DateTime.now;
    const at = DateTime.formatIso(now);
    const price = {
      id: "price",
      kind: "decide" as const,
      summary: "Price the pass",
      question: "What should the ferry pass cost?",
      options: [
        { label: "$20", description: "As last year" },
        { label: "$25", description: "Covers the fuel" },
      ],
    };
    const update = (id: string) => ({ id, text: `News ${id}`, at, kinds: ["Ferries"] });
    yield* sink.write({
      events: [
        threadCreatedEvent(
          "created",
          makeThread(bookings, now, {
            botId: "bookings",
            botReport: {
              asks: 1,
              status: "",
              due: false,
              reportedAt: at,
              items: [price],
              updates: [update("one"), update("two")],
            },
          }),
        ),
      ],
    });
    const key = forkInboxItemRequestId(bookings, price);
    const rate = (id: string, more: object, updateId: string = key) =>
      act(id, { type: "rate", updateId, rating: "less", ...more });
    const row = Effect.map(index.list(), ({ rows }) => rows[0]);
    const words = "Ask only when it changes by more than $10";

    // Still in the report. Another device rates it again, and the last one counts.
    yield* rate("more", { rating: "more" });
    assert.deepEqual((yield* row)?.feedback, { rating: "more" });
    yield* rate("less", { reason: "Not worth asking", words });
    const given = { rating: "less" as const, reason: "Not worth asking", words };
    assert.deepEqual((yield* row)?.feedback, given);
    assert.equal((yield* row)?.reported, true);
    assert.lengthOf((yield* store.getThread(bookings)).botInbox ?? [], 0);

    // Asked as a request of its own, and then answered.
    yield* act("promote", { type: "promote", requestId: key });
    assert.equal((yield* row)?.reported, undefined);
    assert.deepEqual((yield* row)?.feedback, given);
    const before = (yield* store.getRuntimeResponseContext(bookings, key)).item!;
    assert.deepEqual(yield* rate("again", { reason: "Explain it better" }), ["turn-item.updated"]);
    const { item, request } = yield* store.getRuntimeResponseContext(bookings, key);
    assert.deepEqual({ ...item, updatedAt: null }, { ...before, updatedAt: null });
    yield* sink.write({
      events: [
        {
          id: EventId.make("answered"),
          type: "turn-item.updated",
          threadId: bookings,
          occurredAt: now,
          payload: { ...item!, status: "completed", completedAt: now },
        },
        {
          id: EventId.make("resolved"),
          type: "runtime-request.updated",
          threadId: bookings,
          occurredAt: now,
          payload: { ...request!, status: "resolved" },
        },
      ] as OrchestrationV2DomainEvent[],
    });
    const closed = Effect.map(index.history(), ({ rows }) => rows[0]);
    assert.deepEqual((yield* closed)?.feedback, { rating: "less", reason: "Explain it better" });
    // Taken back from the history. Nothing opens again.
    assert.deepEqual(yield* rate("undo", { rating: null }), []);
    assert.notProperty(yield* closed, "feedback");
    assert.isEmpty((yield* index.list()).rows);

    // As an app from before sends it: an update's id, and no words.
    yield* rate("old-app", { reason: "Ferries" }, "one");
    const list = yield* index.list();
    assert.deepEqual(
      list.updates.map(({ id }) => id),
      ["two"],
    );
    assert.deepEqual(list.verdicts, [{ botId: "bookings", kind: "Ferries", verdict: "less", at }]);
    // A second device that still shows it says so too, and then takes it back.
    yield* rate("other-device", { scope: "bot" }, "one");
    assert.deepEqual((yield* index.list()).verdicts, [{ botId: "bookings", verdict: "less", at }]);
    yield* rate("undo-update", { rating: null }, "one");
    const back = yield* index.list();
    assert.sameMembers(
      back.updates.map(({ id }) => id),
      ["one", "two"],
    );
    assert.notProperty(back, "verdicts");
    assert.isEmpty(yield* savedRows);
    assert.deepEqual(yield* rate("undo-twice", { rating: null }, "one"), []);
    // One that is already cleared elsewhere cannot be rated.
    yield* act("read", { type: "acknowledge", updateIds: ["two"] });
    assert.deepEqual(yield* rate("late", {}, "two"), []);
  }).pipe(Effect.provide(TestLayer)),
);

it.effect("gives agents the latest 20, and older ones that are not worth asking", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* insertThread("bot", { botId: "bot" });
    const save = (itemId: string, n: number, more: Partial<ForkItemFeedback> = {}) =>
      saveForkItemFeedback(sql, ThreadId.make("bot"), {
        itemId,
        botId: "bot",
        type: "update",
        title: `News ${itemId}`,
        at: day(1),
        rating: "less",
        ratedAt: day(n),
        ...more,
      });
    yield* save("lasts", 1, {
      type: "question",
      reason: "Not worth asking",
      words: "Pick the cheaper one",
    });
    for (let n = 2; n <= 24; n++) yield* save(String(n), n);
    const recent = yield* (yield* ForkFeedback.ForkFeedback).recent;
    assert.lengthOf(recent, 21);
    assert.equal(recent[0]?.text, "News 24");
    assert.deepEqual(recent[20], {
      on: "question",
      text: "News lasts",
      bot: "bot",
      rating: "less",
      reason: "Not worth asking",
      words: "Pick the cheaper one",
      ratedAt: day(1),
    });
  }).pipe(Effect.provide(TestLayer)),
);
