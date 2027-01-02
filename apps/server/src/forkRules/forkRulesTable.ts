import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

// Fork: rules. What agents did under one, how each read, and which the user stopped here. No event
// holds these rows, so rebuilding projections must leave the tables alone.
export const ensureForkRules = Effect.fn("ForkRules.ensure")(function* (sql: SqlClient.SqlClient) {
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_rule_uses (
      rule_id TEXT NOT NULL,
      use_key TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      passage TEXT NOT NULL,
      at TEXT NOT NULL,
      url TEXT,
      label TEXT,
      version INTEGER,
      PRIMARY KEY (rule_id, use_key)
    )`;
  yield* sql`CREATE INDEX IF NOT EXISTS fork_rule_uses_at_idx ON fork_rule_uses (rule_id, at)`;
  yield* sql`CREATE INDEX IF NOT EXISTS fork_rule_uses_thread_idx ON fork_rule_uses (thread_id)`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_rule_versions (
      version INTEGER PRIMARY KEY,
      rule_id TEXT NOT NULL,
      text_json TEXT NOT NULL,
      UNIQUE (rule_id, text_json)
    )`;
  yield* sql`
    CREATE TABLE IF NOT EXISTS fork_rule_stops (
      rule_id TEXT PRIMARY KEY,
      at TEXT NOT NULL
    )`;
});

/** What was done in a deleted thread goes with it. */
export const purgeForkRuleUses = (
  sql: SqlClient.SqlClient,
  threadId: string,
  stillDeleted?: Statement.Fragment,
) =>
  stillDeleted === undefined
    ? sql`DELETE FROM fork_rule_uses WHERE thread_id = ${threadId}`
    : sql`DELETE FROM fork_rule_uses WHERE thread_id = ${threadId} AND ${stillDeleted}`;

export const readForkRuleStops = (sql: SqlClient.SqlClient) =>
  sql<{ readonly id: string; readonly at: string }>`
    SELECT rule_id AS id, at FROM fork_rule_stops`.pipe(
    Effect.map((rows) => new Map(rows.map(({ id, at }) => [id, at]))),
  );
