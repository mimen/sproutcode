import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

/** The name its move to `fork_items` is marked done under, in the same transaction. */
export const FORK_TASKS_MOVE = "tasks";

/**
 * Fork: where tasks are kept. Until they have moved to `fork_items` once, that is the table they were
 * always in, so a move that fails changes nothing for the user. Only names differ between the two.
 */
export const openForkTaskStore = Effect.fn("ForkTaskStore.open")(function* (
  sql: SqlClient.SqlClient,
) {
  const marked = yield* sql`SELECT 1 FROM sqlite_schema WHERE name = 'fork_item_moves'`;
  const moved =
    marked.length > 0 &&
    (yield* sql`SELECT 1 FROM fork_item_moves WHERE name = ${FORK_TASKS_MOVE}`).length > 0;
  return moved
    ? ({
        moved,
        table: "fork_items",
        history: "fork_item_history",
        id: "item_id",
        waiting: "with_bot_since",
        own: { type: "task" },
      } as const)
    : ({
        moved,
        table: "fork_tasks",
        history: "fork_task_history",
        id: "task_id",
        waiting: "waiting_since",
        own: {},
      } as const);
});
export type ForkTaskStore = Effect.Success<ReturnType<typeof openForkTaskStore>>;

/**
 * Writes tasks from `fork_items` to the tables an older build reads, for one release. In code and not
 * in triggers: a trigger that fails takes the user's own change with it.
 */
export const copyForkTasksBack = Effect.fn("ForkTaskStore.copyBack")(function* (
  sql: SqlClient.SqlClient,
  ids: readonly string[],
) {
  if (ids.length === 0) return;
  yield* sql`
    INSERT OR REPLACE INTO fork_tasks (task_id, thread_id, bot_id, state, version, content_json,
      result_json, created_at, updated_at, tell_at, snoozed_until, waiting_since)
    SELECT item_id, thread_id, bot_id, state, version, content_json, result_json, created_at,
      updated_at, tell_at, snoozed_until, with_bot_since
    FROM fork_items WHERE type = 'task' AND item_id IN ${sql.in(ids)}`;
  // What an older build wrote under the same version stays to be read there.
  yield* sql`
    INSERT OR IGNORE INTO fork_task_history (task_id, version, by_user, state, content_json,
      result_json, at)
    SELECT item_id, version, by_user, state, content_json, result_json, at
    FROM fork_item_history WHERE item_id IN ${sql.in(ids)}`;
});
