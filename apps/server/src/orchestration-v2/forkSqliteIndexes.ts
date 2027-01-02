import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

import { moveForkItems } from "../forkItems/moveForkItems.ts";
import { ensureForkRules } from "../forkRules/forkRulesTable.ts";
import { ensureForkTasks } from "../forkTasks/forkTasksTable.ts";
import { ensureForkItemFeedback, takeForkRatings } from "./forkItemFeedbackTable.ts";
import { ensureForkUpdateContents } from "./forkUpdateContentsTable.ts";

/**
 * Fork: idempotent indexes, and the fork-owned tables, created at SQLite startup (never as numbered upstream migrations)
 * so fork-owned queries avoid full-table scans without colliding with upstream migration IDs.
 */
export const ensureForkProjectionIndexes = Effect.fn("ForkSqliteIndexes.ensure")(function* (
  sql: SqlClient.SqlClient,
  isCli = false,
) {
  yield* ensureForkUpdateContents(sql);
  yield* ensureForkTasks(sql);
  yield* ensureForkItemFeedback(sql);
  yield* ensureForkRules(sql);
  // After an update a command can run beside the older server, which goes on writing where it knows.
  if (!isCli) {
    yield* moveForkItems(sql);
    yield* takeForkRatings(sql);
  }
  // Unfiltered, this index made the planner scan every run when upstream reads one long thread.
  yield* sql`DROP INDEX IF EXISTS fork_runs_provider_instance_status_completed_idx`;
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_runs_known_provider_status_completed_idx
    ON orchestration_v2_projection_runs(provider_instance_id, status, completed_at)
    WHERE provider_instance_id IS NOT NULL
  `;
  // Every thread list asks each thread for its open secure card. Few items are ever waiting.
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_turn_items_waiting_secret_idx
    ON orchestration_v2_projection_turn_items(thread_id)
    WHERE type = 'secret_request' AND status = 'waiting'
  `;
  // And for when anything it has in the Inbox last changed. `inboxStamp` repeats the condition.
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_turn_items_inbox_idx
    ON orchestration_v2_projection_turn_items(thread_id, type, status, updated_at, ordinal)
    WHERE type = 'comma_draft'
      OR (type IN ('secret_request', 'user_input_request') AND status = 'waiting')
  `;
});
