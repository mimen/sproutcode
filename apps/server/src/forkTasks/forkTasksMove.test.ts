// fork: tasks
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { copyForkTasksBack, openForkTaskStore } from "./forkTaskStore.ts";
import { moveForkTasks } from "./forkTasksMove.ts";

const NOW = "2040-03-01T00:00:00.000Z";
/** As a database that never moved. Opening it did that already. */
const tables = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`DELETE FROM fork_item_moves`;
  return sql;
});
const layer = SqlitePersistence.layerMemory.pipe(Layer.provideMerge(NodeServices.layer));

const full = {
  title: "Pay Mara",
  questions: ["When does it arrive?"],
  outcomes: [{ label: "Paid" }, { label: "Not paid" }],
  payment: { payee: "Mara", amount: "84", currency: "USD", for: "Hinges", to: "@mara" },
};
/** One task as a build writes it: the row, and a line of history for its version. */
const write = Effect.fn("test.write")(function* (
  id: string,
  row: {
    state?: string;
    version?: number;
    content?: object;
    byUser?: boolean;
    thread?: string;
    tellAt?: string;
    at?: string;
  } = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const { state = "ready", version = 1, content = full, thread = "t", at = NOW } = row;
  const json = JSON.stringify(content);
  yield* sql`INSERT INTO fork_tasks (task_id, thread_id, bot_id, state, version, content_json,
      created_at, updated_at, tell_at)
    VALUES (${id}, ${thread}, 'books', ${state}, ${version}, ${json}, ${at}, ${at},
      ${row.tellAt ?? null})
    ON CONFLICT (task_id) DO UPDATE SET state = ${state}, version = ${version},
      content_json = ${json}, updated_at = ${at}, tell_at = ${row.tellAt ?? null}`;
  yield* sql`INSERT INTO fork_task_history (task_id, version, by_user, state, content_json, at)
    VALUES (${id}, ${version}, ${row.byUser ? 1 : 0}, ${state}, ${json}, ${at})`;
});
const move = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql.withTransaction(moveForkTasks(sql, NOW));
});
const all = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const items = yield* sql<Record<string, unknown>>`
    SELECT item_id AS id, thread_id, bot_id, state, version, content_json, result_json, created_at,
      updated_at, tell_at, snoozed_until, with_bot_since AS waiting FROM fork_items ORDER BY 1`;
  const old = yield* sql<Record<string, unknown>>`
    SELECT task_id AS id, thread_id, bot_id, state, version, content_json, result_json, created_at,
      updated_at, tell_at, snoozed_until, waiting_since AS waiting FROM fork_tasks ORDER BY 1`;
  return { items, old };
});
const contentOf = (row: Record<string, unknown> | undefined) =>
  JSON.parse(String(row?.content_json)) as Record<string, unknown>;

it.effect("moves every task once, as it was, and a second start changes nothing", () =>
  Effect.gen(function* () {
    const sql = yield* tables;
    for (const state of ["preparing", "ready", "done", "dropped", "handed-back", "withdrawn"])
      yield* write(state, { state, ...(state === "done" ? { tellAt: NOW } : {}) });
    yield* write("ready", { version: 2 });
    yield* sql`UPDATE fork_tasks SET snoozed_until = ${NOW}, waiting_since = ${NOW}
      WHERE task_id = 'preparing'`;
    assert.equal((yield* openForkTaskStore(sql)).table, "fork_tasks");
    const before = (yield* all).old;
    const first = yield* move;
    assert.deepEqual([first.first, first.added.length], [true, 6]);
    const after = yield* all;
    assert.deepEqual(after.items, before);
    assert.deepEqual(after.old, before);
    const [history] = yield* sql`SELECT count(*) AS n FROM fork_item_history`;
    assert.equal(history?.n, 7);
    assert.equal((yield* openForkTaskStore(sql)).table, "fork_items");

    const again = yield* move;
    assert.deepEqual(
      [again.first, again.added, again.taken, again.differ, again.missing, again.ended],
      [false, [], [], [], [], []],
    );
    assert.deepEqual(yield* all, after);
  }).pipe(Effect.provide(layer)),
);

it.effect("a move that fails leaves tasks where they were, until one succeeds", () =>
  Effect.gen(function* () {
    const sql = yield* tables;
    yield* write("a");
    const failed = yield* sql
      .withTransaction(moveForkTasks(sql, NOW).pipe(Effect.andThen(Effect.fail("the rest failed"))))
      .pipe(Effect.exit);
    assert.isTrue(Exit.isFailure(failed));
    assert.deepEqual((yield* all).items, []);
    assert.equal((yield* openForkTaskStore(sql)).table, "fork_tasks");
    // Used meanwhile, in the old place.
    yield* write("a", { version: 2, state: "done", byUser: true });
    yield* move;
    assert.equal((yield* all).items[0]?.state, "done");
  }).pipe(Effect.provide(layer)),
);

it.effect("keeps what was done in an older build, without what that build strips", () =>
  Effect.gen(function* () {
    const sql = yield* tables;
    for (const id of ["by-user", "copy-failed", "same-version"]) yield* write(id);
    yield* write("by-bot", { content: { title: "Call Mara", part: "Ask for the date." } });
    yield* move;
    yield* sql`UPDATE fork_items SET with_bot_since = ${NOW}, snoozed_until = ${NOW}`;
    const stripped = { title: full.title, questions: full.questions };
    yield* write("by-user", { version: 2, state: "done", content: stripped, byUser: true });
    yield* write("by-bot", { version: 2, content: { title: "Mail Mara" } });
    yield* write("new-there", { content: stripped });
    yield* sql`UPDATE fork_items SET version = 2, state = 'dropped' WHERE item_id = 'copy-failed'`;
    yield* sql`UPDATE fork_tasks SET state = 'done' WHERE task_id = 'same-version'`;

    const seen = yield* move;
    assert.deepEqual(seen.added, ["new-there"]);
    assert.deepEqual(seen.taken.toSorted(), ["by-bot", "by-user"]);
    assert.deepEqual(seen.differ, [
      { id: "copy-failed", kept: 2, old: 1 },
      { id: "same-version", kept: 1, old: 1 },
    ]);
    const { items, old } = yield* all;
    const item = (id: string) => items.find((row) => row.id === id);
    assert.deepEqual([item("by-user")?.state, item("by-user")?.version], ["done", 2]);
    assert.deepEqual(contentOf(item("by-user")).payment, full.payment);
    assert.deepEqual(
      [item("by-user")?.waiting, item("by-user")?.snoozed_until, item("by-bot")?.snoozed_until],
      [null, null, NOW],
    );
    assert.deepEqual(contentOf(item("by-bot")), { title: "Mail Mara" });
    assert.equal(item("copy-failed")?.state, "dropped");
    assert.equal(item("same-version")?.state, "ready");
    // And an older build now reads the same.
    assert.deepEqual(old, items);
    const [history] = yield* sql`
      SELECT count(*) AS n FROM fork_item_history WHERE item_id = 'by-user'`;
    assert.equal(history?.n, 2);
  }).pipe(Effect.provide(layer)),
);

it.effect("keeps a payment that a bot could only rewrite as other work in an older build", () => {
  const logged: string[] = [];
  const logger = Logger.make(({ message }) => void logged.push(JSON.stringify(message)));
  return Effect.gen(function* () {
    const sql = yield* tables;
    const changed = { ...full, payment: { ...full.payment, payeeDetails: "changed" } };
    yield* write("theo", { content: changed });
    yield* write("plain", { content: { title: "Call Mara" } });
    yield* move;
    // That build has no payments, so the warning that the details changed is gone there.
    const { payment: _payment, ...stripped } = changed;
    yield* write("theo", { version: 2, content: { ...stripped, part: "Pay by Zelle." } });
    yield* write("theo", { version: 3, state: "done", byUser: true, content: stripped });
    yield* write("plain", { version: 2, content: { title: "Call Mara again" } });
    yield* move;
    const kept = yield* sql<{
      readonly id: string;
      readonly state: string;
      readonly version: number;
      readonly content: string;
    }>`
      SELECT item_id AS id, state, version, content_json AS content FROM fork_items ORDER BY 1`;
    assert.deepEqual(
      kept.map(({ content, ...row }) => ({ ...row, content: JSON.parse(content) })),
      [
        { id: "plain", state: "ready", version: 2, content: { title: "Call Mara again" } },
        { id: "theo", state: "done", version: 3, content: changed },
      ],
    );
    const old = yield* sql`SELECT content_json FROM fork_tasks WHERE task_id = 'theo'`;
    assert.deepEqual(old, [{ content_json: JSON.stringify(changed) }]);
    assert.isTrue(
      logged.some((line) => line.includes('"paymentKept":["theo"]')),
      logged.join(),
    );
  }).pipe(Effect.provide(Layer.merge(layer, Logger.layer([logger]))));
});

it.effect("a deleted thread takes finished tasks along, but not what guards against a repeat", () =>
  Effect.gen(function* () {
    const sql = yield* tables;
    const states = { open: "ready", paid: "done", dropped: "dropped", back: "withdrawn" };
    for (const [id, state] of Object.entries(states)) yield* write(id, { state, thread: "gone" });
    yield* write("untold", { state: "done", thread: "gone", tellAt: NOW });
    yield* write("long-ago", { state: "done", thread: "gone", at: "2039-12-01T00:00:00.000Z" });
    yield* write("other-thread", { state: "done" });
    yield* move;
    // Only which threads are deleted matters here.
    yield* sql`DROP TABLE orchestration_v2_projection_threads`;
    yield* sql`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, deleted_at TEXT)`;
    yield* sql`INSERT INTO orchestration_v2_projection_threads VALUES ('gone', ${NOW}), ('t', NULL)`;
    yield* move;
    const { items, old } = yield* all;
    assert.deepEqual(
      items.map(({ id, state }) => [id, state]),
      [
        ["dropped", "refused"],
        ["open", "ready"],
        ["other-thread", "done"],
        ["paid", "paid"],
        ["untold", "done"],
      ],
    );
    assert.deepEqual(contentOf(items.find(({ id }) => id === "paid")), {
      payment: { payee: "Mara", amount: "84", currency: "USD", for: "Hinges" },
    });
    assert.deepEqual(contentOf(items.find(({ id }) => id === "dropped")), { title: "Pay Mara" });
    assert.deepEqual(
      old.map(({ id }) => id),
      ["open", "other-thread", "untold"],
    );
    // Nothing of them is left in the history, and a third start brings nothing back.
    const [history] = yield* sql`SELECT count(*) AS n FROM fork_item_history
      WHERE item_id IN ('paid', 'dropped', 'back', 'long-ago')`;
    assert.equal(history?.n, 0);
    assert.deepEqual((yield* move).added, []);
  }).pipe(Effect.provide(layer)),
);

it.effect("copies a change back for an older build", () =>
  Effect.gen(function* () {
    const sql = yield* tables;
    yield* write("a");
    yield* move;
    yield* sql`UPDATE fork_items SET state = 'done', version = 2 WHERE item_id = 'a'`;
    yield* copyForkTasksBack(sql, ["a"]);
    const { items, old } = yield* all;
    assert.deepEqual(old, items);
  }).pipe(Effect.provide(layer)),
);
