import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

const addColumns = Effect.fn("ForkTasksTable.addColumns")(function* (
  sql: SqlClient.SqlClient,
  table: string,
  columns: readonly string[],
) {
  const missing = sql<{ readonly name: string }>`
    SELECT name FROM pragma_table_info(${table})`.pipe(
    Effect.map((known) => columns.filter((column) => !known.some(({ name }) => name === column))),
  );
  // Looked at again inside, as a server and a command can open the database at once. Not only there:
  // a transaction takes the write lock, which every command would then wait for on a live database.
  if ((yield* missing).length)
    yield* sql.withTransaction(
      Effect.gen(function* () {
        for (const column of yield* missing)
          yield* sql`ALTER TABLE ${sql(table)} ADD COLUMN ${sql(column)} TEXT`;
      }),
    );
});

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
  yield* addColumns(sql, "fork_tasks", ["snoozed_until", "waiting_since"]);
  yield* sql`CREATE INDEX IF NOT EXISTS fork_tasks_state_idx ON fork_tasks(state, updated_at)`;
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
  // `asked_json`: the block as the scheduler was last told of it, until it says how that went.
  // `picked_over`: whether something lay there when the user picked it, so they saw it.
  yield* addColumns(sql, "fork_task_blocks", ["asked_json", "asked_at", "picked_over"]);
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_task_blocks_state_idx ON fork_task_blocks(state, updated_at)`;
  // One row: the calendar as the scheduler or T3 last read it. Nothing older is kept.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_task_week (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      thread_id TEXT NOT NULL,
      week_json TEXT NOT NULL,
      asked_at TEXT
    )`;
});
