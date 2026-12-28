import type {
  OrchestrationV2DomainEvent,
  OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import type * as SqlClient from "effect/sql/SqlClient";

// An open Inbox refetches on the shell timestamp. Editing a card or closing a
// non-leading request may leave every other shell field unchanged.
export function changesForkInbox(event: OrchestrationV2DomainEvent) {
  if (event.type === "runtime-request.updated") return event.payload?.kind === "user_input";
  if (event.type !== "turn-item.updated") return false;
  const type = event.payload?.type;
  return type === "user_input_request" || type === "secret_request" || type === "comma_draft";
}

/**
 * A stamp of what thread `t` has in the Inbox. It moves whenever a card or question opens, changes
 * or closes, and with every draft: the positions add up to something else once one is gone. A client reads its Inbox again when the stamp moves, and not at
 * every step of a run.
 */
export const inboxStamp = (sql: SqlClient.SqlClient) => sql`(
  SELECT max(item.updated_at) || '@' || sum(item.ordinal)
  FROM orchestration_v2_projection_turn_items item INDEXED BY fork_turn_items_inbox_idx
  WHERE item.thread_id = t.thread_id
    AND (item.type = 'comma_draft'
      OR (item.type IN ('secret_request', 'user_input_request') AND item.status = 'waiting')))`;

/** The same stamp from a loaded thread. */
export function inboxStampOf(items: ReadonlyArray<OrchestrationV2TurnItem>): string | null {
  const listed = items.filter(
    ({ type, status }) =>
      type === "comma_draft" ||
      ((type === "secret_request" || type === "user_input_request") && status === "waiting"),
  );
  if (listed.length === 0) return null;
  const latest = Math.max(...listed.map(({ updatedAt }) => DateTime.toEpochMillis(updatedAt)));
  const positions = listed.reduce((sum, { ordinal }) => sum + ordinal, 0);
  return `${DateTime.formatIso(DateTime.makeUnsafe(latest))}@${positions}`;
}

export const inboxStampField = (stamp: string | null) => (stamp ? { inboxStamp: stamp } : {});
