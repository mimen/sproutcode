import { assert, it } from "@effect/vitest";
import { CommandId, EventId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkItemFeedback } from "@t3tools/contracts/forkFeedback";
import { type ForkInboxAct, forkInboxItemRequestId } from "@t3tools/contracts/forkInbox";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import type { OrchestrationV2DomainEvent } from "@t3tools/contracts/orchestrationV2";

import * as ForkFeedback from "../mcp/forkFeedback.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { makeThread, threadCreatedEvent } from "../../testkit/PersistenceFixtures.ts";
import * as EventSink from "./EventSink.ts";
import * as EventStore from "./EventStore.ts";
import { actOnInbox } from "./ForkInboxAct.ts";
import { makeForkInboxIndex } from "./ForkInboxIndex.ts";
import { saveForkItemFeedback, takeForkRatings } from "./forkItemFeedbackTable.ts";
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

it.effect("takes the ratings bots' reports have, and later what an older build did to them", () =>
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
    const ratings = (...ratedUpdates: ReadonlyArray<object>) =>
      sql`UPDATE orchestration_v2_projection_threads
        SET payload_json = ${JSON.stringify({ botId: "travel", botReport: report({ ratedUpdates }) })}
        WHERE thread_id = 'travel'`;
    // A database without the table is open already, so its first move comes now.
    yield* sql`DELETE FROM fork_item_moves WHERE name = 'feedback'`;
    yield* insertThread("travel", { botId: "travel" });
    yield* insertThread("plain", { botId: null, note: 'says "ratedUpdates" and no more' });
    yield* ratings(
      rated("a", 2, { reason: "Delays" }),
      rated("b", 3, { scope: "bot", url: "https://example.com" }),
      rated("c", 4),
    );
    const payload = sql`SELECT payload_json FROM orchestration_v2_projection_threads ORDER BY 1`;
    const before = yield* payload;
    yield* takeForkRatings(sql);
    const moved = yield* savedRows;
    assert.deepEqual({ ...moved[0] }, {
      thread_id: "travel",
      item_id: "a",
      title: "Ferry a is late",
      kinds_json: '["Delays"]',
      rating: "less",
      reason: "Delays",
      scope: null,
      rated_at: day(2),
    } as never);
    assert.deepEqual(
      moved.map(({ item_id, scope }) => [item_id, scope]),
      [
        ["a", null],
        ["b", "bot"],
        ["c", null],
      ],
    );
    // The reports keep theirs for an older build.
    assert.deepEqual(yield* payload, before);

    // With nothing to take, a start writes nothing, so it waits for nobody.
    yield* sql`PRAGMA query_only = 1`;
    yield* takeForkRatings(sql);
    yield* sql`PRAGMA query_only = 0`;
    assert.deepEqual(yield* savedRows, moved);

    // An older build rated one again, took one back and rated another.
    yield* saveForkItemFeedback(sql, ThreadId.make("travel"), {
      itemId: "a",
      botId: "travel",
      type: "update",
      title: "Ferry a is late",
      at: day(1),
      rating: "less",
      words: "Only when it is over an hour",
      ratedAt: day(2),
    });
    yield* ratings(rated("a", 2), rated("b", 9, { rating: "more" }), rated("d", 8));
    yield* takeForkRatings(sql);
    const rows = yield* sql`SELECT item_id, rating, words FROM fork_item_feedback ORDER BY 1`;
    assert.deepEqual(
      rows.map((row) => Object.values(row)),
      [
        ["a", "less", "Only when it is over an hour"],
        ["b", "more", null],
        ["d", "less", null],
      ],
    );

    // A report keeps its latest 50. What fell out of it is still what the user thinks.
    yield* ratings(rated("e", 10));
    yield* takeForkRatings(sql);
    assert.deepEqual(
      (yield* savedRows).map(({ item_id }) => item_id),
      ["a", "d", "b", "e"],
    );
  }).pipe(Effect.provide(TestLayer)),
);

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
    assert.isEmpty(yield* savedRows);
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
