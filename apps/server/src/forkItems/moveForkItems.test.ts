import { assert, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { forkBotReport, type ForkBotReport } from "@t3tools/contracts/forkBots";
import {
  clearForkUpdates,
  forkUpdateKey,
  lowerForkUpdate,
  rateForkUpdate,
  restoreForkUpdates,
  talkedForkUpdate,
} from "@t3tools/contracts/forkUpdates";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Logger from "effect/Logger";
import * as SqlClient from "effect/sql/SqlClient";

import { makeForkInboxIndex } from "../orchestration-v2/ForkInboxIndex.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { forkUpdateWrites, readForkUpdates } from "./forkUpdateItems.ts";
import { moveForkItems } from "./moveForkItems.ts";

const at = (minute: number) => DateTime.makeUnsafe(1_798_800_000_000 + minute * 60_000);
const sends = (
  previous: ForkBotReport | null,
  minute: number,
  ...updates: NonNullable<Parameters<typeof forkBotReport>[0]["updates"]>
) => forkBotReport({ asks: 0, status: "", due: false, updates }, at(minute), previous);

/** Stories that go on, are read, asked about, lowered, rated and brought back. */
function busy(steps: number): readonly ForkBotReport[] {
  const reports: ForkBotReport[] = [];
  let report: ForkBotReport | null = null;
  for (let step = 0; step < steps; step++) {
    report = sends(report, step, {
      text: `News ${step}`,
      kinds: ["Refunds"],
      ...(step % 3 ? { story: `story-${step % 7}` } : {}),
      ...(step % 5 ? {} : { review: true as const, content: true as const, detail: "media" }),
    });
    const update = report.updates![(step * 5) % report.updates!.length]!;
    const ids = new Set([update.id]);
    const change = { botId: "bookings", updateId: update.id };
    switch (step % 6) {
      case 0:
        report = clearForkUpdates(report, ids);
        break;
      case 1:
        report = lowerForkUpdate(report, change, at(step));
        break;
      case 2:
        report = talkedForkUpdate(report, forkUpdateKey(update), {
          id: `talk-${step}`,
          messages: [{ id: `m${step}`, from: "user", text: "Why?", at: update.at, revision: 1 }],
          awaiting: `m${step}` as never,
          waitingSince: update.at,
        });
        break;
      case 3:
        report = rateForkUpdate(report, { ...change, rating: "less" }, at(step));
        break;
      case 4:
        report = restoreForkUpdates(
          report,
          new Set(report.pastUpdates?.slice(0, 1).map(({ id }) => id)),
        );
        break;
    }
    reports.push(report);
  }
  return reports;
}

const kept = (report?: Pick<ForkBotReport, "updates" | "pastUpdates">) => ({
  updates: [...(report?.updates ?? [])],
  pastUpdates: [...(report?.pastUpdates ?? [])],
});
const all = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql`SELECT * FROM fork_items ORDER BY item_id`,
);
const list = Effect.gen(function* () {
  const index = yield* makeForkInboxIndex;
  return (yield* index.list()).updates;
});
const thread = Effect.fnUntraced(function* (
  id: string,
  botReport: ForkBotReport,
  {
    botId = "bookings",
    deletedAt = null,
  }: { botId?: string | null; deletedAt?: string | null } = {},
) {
  const sql = yield* SqlClient.SqlClient;
  const now = DateTime.formatIso(at(0));
  yield* sql`DELETE FROM orchestration_v2_projection_threads WHERE thread_id = ${id}`;
  yield* sql`
    INSERT INTO orchestration_v2_projection_threads (
      thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
      created_at, updated_at, archived_at, deleted_at, payload_json
    ) VALUES (${id}, 'project-1', ${id}, 'codex', 'full-access', 'default', ${now}, ${now}, NULL,
      ${deletedAt}, ${JSON.stringify({ botId, botReport })})`;
});
/** As a database that has never had the table. */
const olderBuildRan = Effect.flatMap(
  SqlClient.SqlClient,
  (sql) => sql`CREATE INDEX IF NOT EXISTS fork_tasks_tell_idx ON fork_tasks(tell_at)`,
);
const neverMoved = Effect.flatMap(SqlClient.SqlClient, (sql) =>
  sql`DROP TABLE IF EXISTS fork_items`.pipe(Effect.andThen(sql`DELETE FROM fork_item_moves`)),
);

it.effect("keeps every update as its report has it, whatever was done to it", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const id = ThreadId.make("bot");
    for (const report of busy(90)) {
      const write = Effect.forEach(
        forkUpdateWrites(sql, { id, botId: "bookings" }, report, null),
        (statement) => statement,
      );
      yield* write;
      const rows = yield* all;
      assert.deepEqual(kept((yield* readForkUpdates(sql, { threadId: id })).get(id)), kept(report));
      assert.deepEqual(yield* write, [[], []]);
      assert.deepEqual(yield* all, rows);
    }
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("moves updates once, and takes what an older build did since", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const review = sends(null, 1, { text: "Fixed the door list", review: true });
    yield* neverMoved;
    yield* thread("bot", busy(50).at(-1)!);
    yield* thread("no-bot", review, { botId: null });
    yield* thread("deleted", review, { deletedAt: DateTime.formatIso(at(2)) });
    const before = yield* list;
    assert.isAbove(before.length, 2);

    yield* moveForkItems(sql);
    const rows = yield* all;
    assert.isFalse(rows.some((row) => row["thread_id"] === "deleted"));
    assert.deepEqual(yield* list, before);
    yield* moveForkItems(sql);
    assert.deepEqual(yield* all, rows);

    // It reads one update, and drops the mark of a review it does not know.
    const { review: _mark, ...unmarked } = review.updates![0]!;
    const older = busy(50).at(-1)!;
    const [first] = older.updates!;
    yield* thread("bot", clearForkUpdates(older, new Set([first!.id])));
    yield* thread("no-bot", { ...review, updates: [unmarked] }, { botId: null });
    yield* olderBuildRan;
    yield* moveForkItems(sql);
    assert.deepEqual(
      yield* list,
      before.filter(({ id }) => id !== first!.id),
    );
    const [report] = yield* sql<{ readonly review: number | null }>`
      SELECT json_extract(payload_json, '$.botReport.updates[0].review') AS review
      FROM orchestration_v2_projection_threads WHERE thread_id = 'no-bot'`;
    assert.strictEqual(report!.review, 1);
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("gives reports back what a later release keeps only here", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const report = busy(40).at(-1)!;
    yield* thread("bot", report);
    yield* olderBuildRan;
    yield* moveForkItems(sql);
    const { updates: _unread, pastUpdates: _read, ...rest } = report;
    yield* thread("bot", { ...rest, updatesIn: "items" } as ForkBotReport);
    const rows = yield* all;
    yield* olderBuildRan;
    yield* moveForkItems(sql);
    assert.deepEqual(yield* all, rows);
    const [stored] = yield* sql<{ readonly report: string }>`
      SELECT json_extract(payload_json, '$.botReport') AS report
      FROM orchestration_v2_projection_threads`;
    assert.deepEqual(JSON.parse(stored!.report), JSON.parse(JSON.stringify(report)));
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect(
  "changes nothing when a move fails, and goes on from the reports until one succeeds",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* neverMoved;
      yield* thread("a", sends(null, 1, { text: "First" }));
      yield* thread("b", sends(null, 2, { text: "Second" }), { botId: "venues" });
      const before = yield* list;
      assert.strictEqual(before.length, 2);
      yield* moveForkItems(sql);
      yield* sql`DELETE FROM fork_items`;
      yield* sql`DELETE FROM fork_item_moves`;
      yield* sql`
      CREATE TRIGGER full BEFORE INSERT ON fork_items WHEN NEW.thread_id = 'b'
      BEGIN SELECT RAISE(ABORT, 'disk full'); END`;
      const again = yield* makeForkInboxIndex;
      yield* moveForkItems(sql);
      assert.deepEqual(yield* all, []);
      assert.deepEqual(yield* sql`SELECT * FROM fork_item_moves`, []);
      assert.deepEqual((yield* again.list()).updates, before);
      yield* sql`DROP TRIGGER full`;
      yield* moveForkItems(sql);
      assert.strictEqual((yield* all).length, 2);
      assert.deepEqual(yield* list, before);
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);

it.effect("takes the write lock only where there is something to move", () =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    /** Whether a start tries to write. query_only refuses the transaction, which it then logs. */
    const wants = Effect.gen(function* () {
      const said: string[] = [];
      yield* sql`PRAGMA query_only = ON`;
      yield* moveForkItems(sql).pipe(
        Effect.provide(
          Logger.layer([Logger.make(({ message }) => void said.push(JSON.stringify(message)))]),
        ),
      );
      yield* sql`PRAGMA query_only = OFF`;
      return said.some((line) => line.includes("MOVE FAILED"));
    });
    const now = DateTime.formatIso(at(0));
    const task = (id: string, state: string, content = "{}") => sql`
      INSERT INTO fork_tasks (task_id, thread_id, bot_id, state, version, content_json, created_at,
        updated_at)
      VALUES (${id}, ${`for-${id}`}, 'bookings', ${state}, 1, ${content}, ${now}, ${now})`;
    yield* neverMoved;
    assert.isTrue(yield* wants);
    yield* thread("for-over", sends(null, 1, { text: "News" }));
    yield* task("over", "done");
    yield* task("open", "ready");
    yield* moveForkItems(sql);
    assert.isFalse(yield* wants);

    const causes = {
      "an older build ran": olderBuildRan,
      "it gave a task": task("new", "ready"),
      "it changed one": sql`UPDATE fork_tasks SET version = 2 WHERE task_id = 'open'`,
      "a copy failed": sql`UPDATE fork_items SET version = 3, state = 'preparing' WHERE item_id = 'open'`,
      "a copy was never made": sql`DELETE FROM fork_tasks WHERE task_id = 'new'`,
      "a thread with a finished task was deleted": sql`
        UPDATE orchestration_v2_projection_threads SET deleted_at = ${now}
        WHERE thread_id = 'for-over'`,
      "a payment was kept for 60 days": sql`
        INSERT INTO fork_items (item_id, type, thread_id, state, version, content_json, created_at,
          updated_at)
        VALUES ('paid', 'task', 'gone', 'paid', 1, '{}', '1969-01-01T00:00:00.000Z',
          '1969-01-01T00:00:00.000Z')`,
    };
    for (const [what, happens] of Object.entries(causes)) {
      yield* happens;
      assert.isTrue(yield* wants, what);
      yield* moveForkItems(sql);
      assert.isFalse(yield* wants, `after: ${what}`);
    }
  }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
