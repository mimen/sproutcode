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
  // A server and a command can open the database at once, and only one of them may add a column.
  yield* sql.withTransaction(
    Effect.gen(function* () {
      const known = yield* sql<{
        readonly name: string;
      }>`SELECT name FROM pragma_table_info('fork_tasks')`;
      for (const column of ["snoozed_until", "waiting_since"])
        if (!known.some(({ name }) => name === column))
          yield* sql`ALTER TABLE fork_tasks ADD COLUMN ${sql(column)} TEXT`;
    }),
  );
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
  // `before_json`: what an undo brings back, until the scheduler is told. `told`: whether it ever was.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_task_blocks (
      block_id TEXT PRIMARY KEY,
      state TEXT NOT NULL,
      version INTEGER NOT NULL,
      block_json TEXT NOT NULL,
      before_json TEXT,
      told INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      tell_at TEXT
    )`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_task_blocks_state_idx ON fork_task_blocks(state, updated_at)`;
  // One row: the calendar as the scheduler last read it. Nothing older is kept.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_task_week (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      thread_id TEXT NOT NULL,
      week_json TEXT NOT NULL,
      asked_at TEXT
    )`;
});
