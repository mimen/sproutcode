import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  FORK_NOT_WORTH_ASKING,
  type ForkGivenFeedback,
  ForkItemFeedback,
} from "@t3tools/contracts/forkFeedback";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

import { isForkItemMoved, markForkItemMoved } from "../forkItems/forkItemsTable.ts";

// Fork: what the user thought of Inbox items, one row for each. No event holds these rows, so
// rebuilding projections must leave this table alone.
const createTable = (sql: SqlClient.SqlClient) => sql`
  CREATE TABLE IF NOT EXISTS fork_item_feedback (
    thread_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    bot_id TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT,
    kinds_json TEXT,
    rating TEXT NOT NULL,
    reason TEXT,
    scope TEXT,
    words TEXT,
    at TEXT NOT NULL,
    rated_at TEXT NOT NULL,
    PRIMARY KEY (thread_id, item_id)
  )`;

export const ensureForkItemFeedback = Effect.fn("ForkItemFeedback.ensure")(function* (
  sql: SqlClient.SqlClient,
) {
  yield* createTable(sql);
  yield* sql`CREATE INDEX IF NOT EXISTS fork_item_feedback_rated_idx
    ON fork_item_feedback (rated_at)`;
});

/**
 * Ratings of updates, from the bots' reports, which keep them as well for one release. So an older
 * build still has them, and what it rates or takes back is found here at the next start. It looks
 * without the write lock, and only at the threads with updates once all have been gone through.
 */
export const takeForkRatings = Effect.fn("ForkItemFeedback.take")(
  function* (sql: SqlClient.SqlClient) {
    const isFirst = !(yield* isForkItemMoved(sql, "feedback"));
    const whose = isFirst
      ? sql`instr(t.payload_json, '"ratedUpdates"') > 0`
      : sql`t.thread_id IN (SELECT thread_id FROM fork_items WHERE type = 'update'
        UNION SELECT thread_id FROM fork_item_feedback WHERE type = 'update')`;
    const rated = sql.literal(`json_extract(CASE WHEN json_valid(t.payload_json)
    THEN t.payload_json ELSE '{}' END, '$.botReport.ratedUpdates')`);
    const newer = sql`
    FROM orchestration_v2_projection_threads t, json_each(${rated}) r
    LEFT JOIN fork_item_feedback f ON f.thread_id = t.thread_id AND f.item_id = r.value ->> '$.id'
    WHERE ${whose} AND (f.item_id IS NULL OR r.value ->> '$.ratedAt' > f.rated_at)`;
    // A report keeps its latest 50. One that is later than its oldest and not in it was taken back.
    const undone = sql`
    SELECT f.rowid FROM fork_item_feedback f
    JOIN orchestration_v2_projection_threads t ON t.thread_id = f.thread_id
    WHERE f.type = 'update' AND t.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM json_each(${rated}) r WHERE r.value ->> '$.id' = f.item_id)
      AND f.rated_at > coalesce(
        (SELECT min(r.value ->> '$.ratedAt') FROM json_each(${rated}) r), '')`;
    const [found] = yield* sql<{ readonly work: number }>`
    SELECT EXISTS (SELECT 1 ${newer}) OR EXISTS (${undone}) AS work`;
    if (!isFirst && !found?.work) return;
    yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql`DELETE FROM fork_item_feedback WHERE rowid IN (${undone})`;
        yield* sql`
        INSERT INTO fork_item_feedback (thread_id, item_id, bot_id, type, title, url, kinds_json,
          rating, reason, scope, at, rated_at)
        SELECT t.thread_id, r.value ->> '$.id', r.value ->> '$.botId', 'update',
          r.value ->> '$.text', r.value ->> '$.url', r.value -> '$.kinds', r.value ->> '$.rating',
          r.value ->> '$.reason', r.value ->> '$.scope', r.value ->> '$.at',
          r.value ->> '$.ratedAt' ${newer}
        ON CONFLICT (thread_id, item_id) DO UPDATE SET
          rating = excluded.rating, reason = excluded.reason, scope = excluded.scope,
          words = NULL, rated_at = excluded.rated_at`;
        yield* markForkItemMoved(sql, "feedback");
      }),
    );
    const [kept] = yield* sql<{ readonly n: number }>`
    SELECT count(*) AS n FROM fork_item_feedback WHERE type = 'update'`;
    yield* Effect.logInfo(
      isFirst ? "fork feedback: moved" : "fork feedback: taken from an older build",
      { ratings: kept?.n ?? 0 },
    );
  },
  Effect.catchCause((cause) =>
    Effect.logError("fork feedback: MOVE FAILED", { cause: Cause.pretty(cause) }),
  ),
);

interface Row {
  readonly threadId: string;
  readonly itemId: string;
  readonly kinds: string | null;
}
const decodeKinds = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Array(Schema.String)));
const decodeFeedback = Schema.decodeUnknownOption(ForkItemFeedback);

/** The rows that match, newest rating first. One that cannot be read is left out. */
const readRows = (sql: SqlClient.SqlClient, where: Statement.Fragment, limit: number) =>
  sql<Row>`
    SELECT thread_id AS "threadId", item_id AS "itemId", bot_id AS "botId", type, title, url,
      kinds_json AS kinds, rating, reason, scope, words, at, rated_at AS "ratedAt"
    FROM fork_item_feedback WHERE ${where}
    ORDER BY rated_at DESC, item_id LIMIT ${limit}`.pipe(
    Effect.map((rows) =>
      rows.flatMap(({ threadId, kinds, ...row }) => {
        const said = Object.fromEntries(
          Object.entries({
            ...row,
            kinds: Option.getOrNull(decodeKinds(kinds)),
          }).filter(([, value]) => value !== null),
        );
        return Option.match(decodeFeedback(said), {
          onNone: () => [],
          onSome: (feedback) => [{ threadId, feedback }],
        });
      }),
    ),
  );

/** What the user thought of one item, or undefined. */
export const readForkItemFeedback = (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  itemId: string,
) =>
  readRows(sql, sql`thread_id = ${threadId} AND item_id = ${itemId}`, 1).pipe(
    Effect.map(([row]) => row?.feedback),
  );

/** The feedback on these items, by `forkFeedbackKey`. */
export const readForkFeedbackOn = (
  sql: SqlClient.SqlClient,
  items: ReadonlyArray<{ readonly threadId: string; readonly itemId: string }>,
) =>
  items.length
    ? readRows(
        sql,
        sql`(thread_id, item_id) IN (
          SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
          FROM json_each(${JSON.stringify(items.map(({ threadId, itemId }) => [threadId, itemId]))}))`,
        items.length,
      ).pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.map(({ threadId, feedback }) => [
                forkFeedbackKey(threadId, feedback.itemId),
                feedback,
              ]),
            ),
        ),
      )
    : Effect.succeed(new Map<string, ForkItemFeedback>());

/** What of it an app shows. */
export const givenFeedback = ({ rating, reason, words }: ForkItemFeedback): ForkGivenFeedback => ({
  rating,
  ...(reason ? { reason } : {}),
  ...(words ? { words } : {}),
});

export const removeForkItemFeedback = (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  itemId: string,
) => sql`DELETE FROM fork_item_feedback WHERE thread_id = ${threadId} AND item_id = ${itemId}`;

export const forkFeedbackKey = (threadId: string, itemId: string) => `${threadId}\n${itemId}`;

/** The most of one thread that moves along with it. */
const PACKED = 1000;
const RECENT = 20;
/**
 * What an agent reads: the latest, and older "Not worth asking" beside them, since that one lasts. A
 * settled or archived bot's ratings still say what the user likes.
 */
export const readRecentFeedback = Effect.fn("ForkItemFeedback.recent")(function* (
  sql: SqlClient.SqlClient,
) {
  const kept = sql`EXISTS (SELECT 1 FROM orchestration_v2_projection_threads t
    WHERE t.thread_id = fork_item_feedback.thread_id AND t.deleted_at IS NULL)`;
  const latest = yield* readRows(sql, kept, RECENT);
  if (latest.length < RECENT) return latest.map(({ feedback }) => feedback);
  const known = new Set(
    latest.map(({ threadId, feedback }) => forkFeedbackKey(threadId, feedback.itemId)),
  );
  const lasting = yield* readRows(
    sql,
    sql`rating = 'less' AND reason = ${FORK_NOT_WORTH_ASKING} AND ${kept}`,
    2 * RECENT,
  );
  return [
    ...latest,
    ...lasting
      .filter(({ threadId, feedback }) => !known.has(forkFeedbackKey(threadId, feedback.itemId)))
      .slice(0, RECENT),
  ].map(({ feedback }) => feedback);
});

/** Everything on one thread's items, for a bot that moves to another machine. */
export const packForkItemFeedback = (sql: SqlClient.SqlClient, threadId: string) =>
  readRows(sql, sql`thread_id = ${threadId}`, PACKED).pipe(
    Effect.map((rows) => rows.map(({ feedback }) => feedback)),
    Effect.catchCause((cause) =>
      Effect.logWarning("inbox: feedback stays behind", { threadId, cause }).pipe(Effect.as([])),
    ),
  );

export const saveForkItemFeedback = (
  sql: SqlClient.SqlClient,
  threadId: ThreadId,
  feedback: ForkItemFeedback,
) => sql`
  INSERT INTO fork_item_feedback ${sql.insert({
    thread_id: threadId,
    item_id: feedback.itemId,
    bot_id: feedback.botId,
    type: feedback.type,
    title: feedback.title,
    url: feedback.url ?? null,
    kinds_json: feedback.kinds?.length ? JSON.stringify(feedback.kinds) : null,
    rating: feedback.rating,
    reason: feedback.reason ?? null,
    scope: feedback.scope ?? null,
    words: feedback.words ?? null,
    at: feedback.at,
    rated_at: feedback.ratedAt,
  })}
  ON CONFLICT (thread_id, item_id) DO UPDATE SET
    type = excluded.type, title = excluded.title, url = excluded.url,
    kinds_json = excluded.kinds_json, rating = excluded.rating, reason = excluded.reason,
    scope = excluded.scope, words = excluded.words, rated_at = excluded.rated_at`;

/** What the commands on an item need of this table. */
export const forkItemFeedbackStore = <E>(
  sql: SqlClient.SqlClient,
  failed: (threadId: ThreadId) => (cause: unknown) => E,
) => ({
  read: (threadId: ThreadId, itemId: string) =>
    readForkItemFeedback(sql, threadId, itemId).pipe(Effect.mapError(failed(threadId))),
  save: (threadId: ThreadId, feedback: ForkItemFeedback) =>
    saveForkItemFeedback(sql, threadId, feedback).pipe(
      Effect.mapError(failed(threadId)),
      Effect.asVoid,
    ),
  remove: (threadId: ThreadId, itemId: string) =>
    removeForkItemFeedback(sql, threadId, itemId).pipe(
      Effect.mapError(failed(threadId)),
      Effect.asVoid,
    ),
});
export type ForkItemFeedbackStore<E> = ReturnType<typeof forkItemFeedbackStore<E>>;
