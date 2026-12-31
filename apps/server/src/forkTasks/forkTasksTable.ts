import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

/**
 * Fork: tasks agents hand to the user. No event holds these rows, so rebuilding projections must
 * leave them alone. A task stays when its thread is settled, archived or deleted.
 */
export const ensureForkTasks = Effect.fn("ForkTasksTable.ensure")(function* (
  sql: SqlClient.SqlClient,
) {
  // `tell_at`: when its thread is to hear what the user did. Null once it has.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_tasks (
      task_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      state TEXT NOT NULL,
      version INTEGER NOT NULL,
      content_json TEXT NOT NULL,
      result_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      tell_at TEXT
    )`;
  yield* sql`CREATE INDEX IF NOT EXISTS fork_tasks_state_idx ON fork_tasks(state, updated_at)`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_tasks_tell_idx ON fork_tasks(tell_at)
    WHERE tell_at IS NOT NULL`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_task_history (
      task_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      by_user INTEGER NOT NULL,
      state TEXT NOT NULL,
      content_json TEXT NOT NULL,
      result_json TEXT,
      at TEXT NOT NULL,
      PRIMARY KEY (task_id, version)
    )`;
});
