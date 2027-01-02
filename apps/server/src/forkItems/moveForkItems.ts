import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { canonicalJsonDigest } from "@t3tools/contracts/canonicalDigest";
import { ForkBotUpdate } from "@t3tools/contracts/forkUpdates";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";

import { moveForkTasks } from "../forkTasks/forkTasksMove.ts";
import { ensureForkItems, isForkItemMoved, markForkItemMoved } from "./forkItemsTable.ts";
import { forkUpdateWrites, type KeptUpdates, readForkUpdates } from "./forkUpdateItems.ts";

class ForkItemsLost extends Schema.TaggedError<ForkItemsLost>()("ForkItemsLost", {
  message: Schema.String,
}) {}

const decodeUpdates = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(ForkBotUpdate)),
);
const asJson = (updates: readonly ForkBotUpdate[] | undefined) => JSON.stringify(updates ?? []);
const digest = ({ updates = [], pastUpdates = [] }: KeptUpdates) =>
  canonicalJsonDigest({ updates, pastUpdates });

/** Builds from before reviews drop the mark with any change to the thread. An entry never loses it. */
function withReviews(kept: KeptUpdates, known: KeptUpdates | undefined): KeptUpdates {
  const reviews = new Set(
    [...(known?.updates ?? []), ...(known?.pastUpdates ?? [])].flatMap(({ id, review }) =>
      review ? [id] : [],
    ),
  );
  const marked = (updates: readonly ForkBotUpdate[] = []) =>
    updates.map((update) =>
      reviews.has(update.id) && !update.review ? { ...update, review: true as const } : update,
    );
  return { updates: marked(kept.updates), pastUpdates: marked(kept.pastUpdates) };
}

/**
 * Takes updates from the reports. A report and its rows change in one commit, so where they differ an
 * older build wrote last, and what it says stands.
 */
const moveUpdates = Effect.fn("ForkItems.moveUpdates")(function* (sql: SqlClient.SqlClient) {
  const isFirst = !(yield* isForkItemMoved(sql, "updates"));
  const reports = yield* sql<{
    readonly id: string;
    readonly botId: string | null;
    readonly updates: string;
    readonly past: string;
    readonly home: string | null;
  }>`
    SELECT thread_id AS id, json_extract(payload_json, '$.botId') AS "botId",
      coalesce(json_extract(payload_json, '$.botReport.updates'), '[]') AS updates,
      coalesce(json_extract(payload_json, '$.botReport.pastUpdates'), '[]') AS past,
      json_extract(payload_json, '$.botReport.updatesIn') AS home
    FROM orchestration_v2_projection_threads
    WHERE deleted_at IS NULL AND json_valid(payload_json)
      AND (json_type(payload_json, '$.botReport.updates') = 'array'
        OR json_type(payload_json, '$.botReport.pastUpdates') = 'array'
        OR thread_id IN (SELECT thread_id FROM fork_items WHERE type = 'update'))`;
  let count = 0;
  for (const { id, botId, updates, past, home } of reports) {
    const threadId = ThreadId.make(id);
    const known = (yield* readForkUpdates(sql, { threadId })).get(id);
    const [unread, read] = [decodeUpdates(updates), decodeUpdates(past)];
    if (Option.isNone(unread) || Option.isNone(read)) {
      yield* Effect.logWarning("fork items: a report's updates cannot be read", { threadId });
      continue;
    }
    const reported = { updates: unread.value, pastUpdates: read.value };
    // `items`: written by a later release, which no longer keeps them in the report.
    const kept = home === "items" ? (known ?? {}) : withReviews(reported, known);
    count += (kept.updates?.length ?? 0) + (kept.pastUpdates?.length ?? 0);
    if (!isFirst && home !== "items" && digest(kept) === digest(known ?? {})) {
      if (digest(reported) === digest(kept)) continue;
    } else {
      const changed = yield* Effect.forEach(
        forkUpdateWrites(sql, { id, botId }, kept, null),
        (write) => write,
      );
      if (digest((yield* readForkUpdates(sql, { threadId })).get(id) ?? {}) !== digest(kept))
        return yield* new ForkItemsLost({ message: `The updates of thread ${id} do not match.` });
      if (!isFirst)
        yield* Effect.logInfo("fork items: updates taken from an older build", {
          threadId,
          rows: changed.flat().length,
        });
    }
    if (digest(reported) !== digest(kept))
      yield* sql`
        UPDATE orchestration_v2_projection_threads
        SET payload_json = json_remove(json_set(payload_json,
          '$.botReport.updates', json(${asJson(kept.updates)}),
          '$.botReport.pastUpdates', json(${asJson(kept.pastUpdates)})),
          '$.botReport.updatesIn')
        WHERE thread_id = ${id}`;
  }
  return count;
});

/** Every task of the old table has to be here, as new as there and with its history. */
const checkTasks = Effect.fn("ForkItems.checkTasks")(function* (sql: SqlClient.SqlClient) {
  const lost = yield* sql<{ readonly id: string }>`
    SELECT task_id AS id FROM fork_tasks old
    LEFT JOIN fork_items item ON item.item_id = old.task_id AND item.type = 'task'
    WHERE item.item_id IS NULL OR item.version < old.version
    UNION
    SELECT old.task_id FROM fork_task_history old
    JOIN fork_tasks USING (task_id)
    LEFT JOIN fork_item_history item ON item.item_id = old.task_id AND item.version = old.version
    WHERE item.item_id IS NULL`;
  if (lost.length)
    return yield* new ForkItemsLost({
      message: `These tasks are not all here: ${lost.map(({ id }) => id).join(", ")}`,
    });
});

/**
 * Every release before this one makes this index as it opens the database, and this one does not. So
 * where it stands, one of them ran since the last move. Without it, a start would have to read every
 * thread to learn that nothing changed.
 */
const OLDER_BUILD_RAN = "fork_tasks_tell_idx";

/**
 * At every start, all of it or nothing. If it fails, whatever was never moved goes on from its old
 * place. `fork items: MOVE FAILED` is the line to look for.
 */
export const moveForkItems = Effect.fn("ForkItems.move")(function* (sql: SqlClient.SqlClient) {
  const startedAt = yield* Clock.currentTimeMillis;
  yield* Effect.gen(function* () {
    yield* ensureForkItems(sql);
    const now = DateTime.formatIso(yield* DateTime.now);
    const { isFirst, tasks, updates } = yield* sql.withTransaction(
      Effect.gen(function* () {
        const isFirst = !(yield* isForkItemMoved(sql, "updates"));
        const tasks = yield* moveForkTasks(sql, now);
        yield* checkTasks(sql);
        const older = yield* sql`SELECT 1 FROM sqlite_schema WHERE name = ${OLDER_BUILD_RAN}`;
        const updates = isFirst || older.length ? yield* moveUpdates(sql) : 0;
        yield* markForkItemMoved(sql, "updates");
        yield* sql`DROP INDEX IF EXISTS ${sql(OLDER_BUILD_RAN)}`;
        return { isFirst, tasks, updates };
      }),
    );
    if (isFirst) {
      const ms = (yield* Clock.currentTimeMillis) - startedAt;
      yield* Effect.logInfo("fork items: moved", {
        tasks: tasks.added.length,
        endedWithTheirThread: tasks.ended.length,
        updates,
        ms,
      });
    }
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("fork items: MOVE FAILED", { cause: Cause.pretty(cause) }),
    ),
  );
});
