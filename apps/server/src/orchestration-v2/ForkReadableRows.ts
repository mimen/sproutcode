// fork: inbox, bots, comma-drafts
import type * as SqlClient from "effect/sql/SqlClient";

/** A saved payload, or NULL when it is damaged. SQLite fails a whole statement over one bad JSON text. */
export const readablePayload = (sql: SqlClient.SqlClient, alias: string) => {
  const payload = sql.literal(`${alias}.payload_json`);
  return sql`CASE WHEN json_valid(${payload}) THEN ${payload} END`;
};

/**
 * Turn items for a read across threads: a damaged one loses its details, and the other threads
 * keep theirs. SQLite flattens the subquery, so the table's indexes still serve it.
 */
export const readableItems = (sql: SqlClient.SqlClient) => sql`(
  SELECT stored.turn_item_id, stored.thread_id, stored.run_id, stored.node_id, stored.ordinal,
    stored.type, stored.status, stored.updated_at, ${readablePayload(sql, "stored")} AS payload_json
  FROM orchestration_v2_projection_turn_items stored)`;
