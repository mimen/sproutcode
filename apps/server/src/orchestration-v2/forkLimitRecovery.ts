// fork: bots
import type * as SqlClient from "effect/sql/SqlClient";

/** Which limited threads aliased `t` T3's recovery may continue. ForkBotRetryReactor owns a bot's work. */
export const forkLimitRecoveryThread = (sql: SqlClient.SqlClient) => sql`
  AND json_extract(t.payload_json, '$.botId') IS NULL`;
