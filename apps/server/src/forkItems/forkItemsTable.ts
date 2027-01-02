import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

/**
 * Fork: what no chat holds, one row each: the tasks agents hand to the user and the updates they
 * send. No event holds these rows, so rebuilding projections must leave them alone.
 */
export const ensureForkItems = Effect.fn("ForkItems.ensure")(function* (sql: SqlClient.SqlClient) {
  // `content_json` has the whole shape of its type. `position` is an update's place in its thread's
  // list, and `tell_at` is when a task's thread is to hear what the user did.
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_items (
      item_id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      bot_id TEXT,
      state TEXT NOT NULL,
      version INTEGER NOT NULL,
      content_json TEXT NOT NULL,
      result_json TEXT,
      talk_json TEXT,
      position INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      tell_at TEXT,
      snoozed_until TEXT,
      with_bot_since TEXT
    )`;
  yield* sql`CREATE INDEX IF NOT EXISTS fork_items_state_idx ON fork_items(type, state, updated_at)`;
  yield* sql`CREATE INDEX IF NOT EXISTS fork_items_thread_idx ON fork_items(thread_id, type)`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_items_tell_idx ON fork_items(tell_at)
    WHERE tell_at IS NOT NULL`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_item_history (
      item_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      by_user INTEGER NOT NULL,
      state TEXT NOT NULL,
      content_json TEXT NOT NULL,
      result_json TEXT,
      at TEXT NOT NULL,
      PRIMARY KEY (item_id, version)
    )`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_item_moves (name TEXT PRIMARY KEY, done_at TEXT NOT NULL)`;
});

type ForkItemMove = "tasks" | "updates" | "feedback";

/**
 * Whether items of this kind live here. False only until their first move succeeds, and while it is
 * their old place is the one to use. It never turns back: from then on this is the newer one.
 */
export const isForkItemMoved = (sql: SqlClient.SqlClient, name: ForkItemMove) =>
  sql`SELECT 1 FROM fork_item_moves WHERE name = ${name}`.pipe(
    Effect.map((rows) => rows.length > 0),
    // The tables themselves could not be made.
    Effect.orElseSucceed(() => false),
  );

/** In the transaction of the move itself. */
export const markForkItemMoved = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  name: ForkItemMove,
) {
  const now = DateTime.formatIso(yield* DateTime.now);
  yield* sql`
    INSERT INTO fork_item_moves (name, done_at) VALUES (${name}, ${now})
    ON CONFLICT (name) DO NOTHING`;
});
