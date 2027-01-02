import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

import { copyForkTasksBack, FORK_TASKS_MOVE } from "./forkTaskStore.ts";

interface Kept {
  readonly id: string;
  readonly threadId: string;
  readonly state: string;
  readonly version: number;
  readonly content: string;
  readonly result: string | null;
  readonly tellAt: string | null;
}
const isEnded = (state: string) => state !== "preparing" && state !== "ready";

/**
 * Fork: brings tasks into `fork_items`, at every start and inside the caller's transaction. The first
 * time it moves them all. After that the two tables only differ when an older build was used or a
 * copy failed, and each of those is logged by id.
 */
export const moveForkTasks = Effect.fn("ForkTasksMove.move")(function* (
  sql: SqlClient.SqlClient,
  now: string,
) {
  const [mark] = yield* sql`SELECT 1 FROM fork_item_moves WHERE name = ${FORK_TASKS_MOVE}`;
  const before = new Map(
    (yield* sql<Kept>`
      SELECT task_id AS "id", thread_id AS "threadId", state, version, content_json AS "content",
        result_json AS "result", tell_at AS "tellAt"
      FROM fork_tasks`).map((row) => [row.id, row]),
  );
  const items = new Map(
    (yield* sql<Kept>`
      SELECT item_id AS "id", thread_id AS "threadId", state, version, content_json AS "content",
        result_json AS "result", tell_at AS "tellAt"
      FROM fork_items WHERE type = 'task' AND state NOT IN ('paid', 'refused')`).map((row) => [
      row.id,
      row,
    ]),
  );
  const threadIds = [
    ...new Set([...before.values(), ...items.values()].map((row) => row.threadId)),
  ];
  const deleted = new Set(
    threadIds.length === 0
      ? []
      : (yield* sql<{ readonly id: string }>`
          SELECT thread_id AS "id" FROM orchestration_v2_projection_threads
          WHERE deleted_at IS NOT NULL AND thread_id IN ${sql.in(threadIds)}`).map(({ id }) => id),
  );

  const added: string[] = [];
  const taken: string[] = [];
  const paymentKept: string[] = [];
  const differ: { id: string; kept: number; old: number }[] = [];
  const stale: string[] = [];
  for (const old of before.values()) {
    const item = items.get(old.id);
    if (!item) {
      // One that ended and went with its thread must not come back. Nobody has the others yet.
      if (mark && deleted.has(old.threadId) && isEnded(old.state) && !old.tellAt)
        stale.push(old.id);
      else added.push(old.id);
    } else if (old.version > item.version) {
      const [byBot] = yield* sql`
        SELECT 1 FROM fork_task_history
        WHERE task_id = ${old.id} AND version > ${item.version} AND by_user = 0 LIMIT 1`;
      // An older build drops the fields it does not know when it saves what the user did. Only
      // what a bot gave there is content of its own.
      const [lost] = yield* sql`
        SELECT 1 WHERE json_extract(${item.content}, '$.payment') IS NOT NULL
          AND json_extract(${old.content}, '$.payment') IS NULL`;
      // From before payments, where a bot could only make other work of one. Whom to pay, and that
      // the details changed, matter more than what it changed.
      if (byBot && lost) paymentKept.push(old.id);
      const content = byBot && !lost ? old.content : item.content;
      const snoozed = isEnded(old.state) ? null : undefined;
      yield* sql`
        UPDATE fork_items SET (thread_id, state, version, result_json, updated_at, tell_at) = (
            SELECT thread_id, state, version, result_json, updated_at, tell_at
            FROM fork_tasks WHERE task_id = ${old.id}),
          content_json = ${content}, with_bot_since = NULL
          ${snoozed === null ? sql`, snoozed_until = NULL` : sql``}
        WHERE item_id = ${old.id}`;
      taken.push(old.id);
    } else if (
      old.version < item.version ||
      old.state !== item.state ||
      old.content !== item.content
    )
      differ.push({ id: old.id, kept: item.version, old: old.version });
  }
  if (added.length)
    yield* sql`
      INSERT INTO fork_items (item_id, type, thread_id, bot_id, state, version, content_json,
        result_json, created_at, updated_at, tell_at, snoozed_until, with_bot_since)
      SELECT task_id, 'task', thread_id, bot_id, state, version, content_json, result_json,
        created_at, updated_at, tell_at, snoozed_until, waiting_since
      FROM fork_tasks WHERE task_id IN ${sql.in(added)}`;
  const changed = [...added, ...taken];
  if (changed.length)
    yield* sql`
      INSERT OR IGNORE INTO fork_item_history (item_id, version, by_user, state, content_json,
        result_json, at)
      SELECT task_id, version, by_user, state, content_json, result_json, at
      FROM fork_task_history WHERE task_id IN ${sql.in(changed)}`;

  // A deleted thread takes its finished tasks along, once it was told. What is left is enough to
  // refuse the same payment again, and what the user dropped.
  const gone = [...items.keys(), ...added].filter((id) => {
    const row = before.get(id) ?? items.get(id)!;
    return deleted.has(row.threadId);
  });
  const ended = gone.length
    ? yield* sql<{ readonly id: string; readonly left: "paid" | "refused" | null }>`
        SELECT item_id AS "id", CASE
            WHEN state = 'dropped' THEN 'refused'
            -- Nothing was paid when its bot was to ask the payee first, so that one may come back.
            WHEN state = 'done' AND json_extract(content_json, '$.payment') IS NOT NULL
              AND NOT EXISTS (
                SELECT 1 FROM json_each(content_json, '$.outcomes') AS outcome
                WHERE json_extract(outcome.value, '$.label') = json_extract(result_json, '$.outcome')
                  AND json_extract(outcome.value, '$.confirms')) THEN 'paid'
          END AS "left"
        FROM fork_items
        WHERE item_id IN ${sql.in(gone)} AND state NOT IN ('preparing', 'ready')
          AND tell_at IS NULL`
    : [];
  const leaving = (left: "paid" | "refused") =>
    ended.filter((row) => row.left === left).map(({ id }) => id);
  const paid = leaving("paid");
  const refused = leaving("refused");
  const over = ended.map(({ id }) => id);
  if (paid.length)
    yield* sql`
      UPDATE fork_items SET state = 'paid', content_json = json_object('payment', json_object(
          'payee', json_extract(content_json, '$.payment.payee'),
          'amount', json_extract(content_json, '$.payment.amount'),
          'currency', json_extract(content_json, '$.payment.currency'),
          'for', json_extract(content_json, '$.payment.for'))),
        result_json = json_object('outcome', json_extract(result_json, '$.outcome'))
      WHERE item_id IN ${sql.in(paid)}`;
  if (refused.length)
    yield* sql`
      UPDATE fork_items SET state = 'refused', result_json = NULL,
        content_json = json_object('title', json_extract(content_json, '$.title'))
      WHERE item_id IN ${sql.in(refused)}`;
  if (over.length) {
    const rest = over.filter((id) => !paid.includes(id) && !refused.includes(id));
    if (rest.length) yield* sql`DELETE FROM fork_items WHERE item_id IN ${sql.in(rest)}`;
    yield* sql`DELETE FROM fork_item_history WHERE item_id IN ${sql.in(over)}`;
  }
  yield* sql`
    DELETE FROM fork_items WHERE type = 'task' AND state = 'paid'
      AND updated_at < strftime('%Y-%m-%dT%H:%M:%fZ', ${now}, '-60 days')`;
  const forget = [...stale, ...over];
  if (forget.length) {
    yield* sql`DELETE FROM fork_tasks WHERE task_id IN ${sql.in(forget)}`;
    yield* sql`DELETE FROM fork_task_history WHERE task_id IN ${sql.in(forget)}`;
  }

  const missing = [...items.keys()].filter((id) => !before.has(id) && !over.includes(id));
  yield* copyForkTasksBack(
    sql,
    [...taken, ...differ.map(({ id }) => id), ...missing].filter((id) => !over.includes(id)),
  );
  if (!mark)
    yield* sql`INSERT INTO fork_item_moves (name, done_at) VALUES (${FORK_TASKS_MOVE}, ${now})`;
  else if (added.length || taken.length || differ.length || missing.length)
    yield* Effect.logWarning("tasks: the tables of an older build differed", {
      addedFromOlder: added,
      changedInOlder: taken,
      paymentKept,
      kept: differ,
      missingInOlder: missing,
    });
  return { first: !mark, added, taken, differ, missing, ended: over };
});
